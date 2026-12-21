# TaskFlow 2.0 — Authentication Architecture & Concurrency Lock Hierarchy

## 1. Universal Monotonic Lock Hierarchy

To prevent database deadlocks under high concurrent loads, all database transactions modifying authentication, session, or credential state strictly adhere to the following monotonic lock acquisition hierarchy:

```
Level 1: users                 (SELECT id FROM "users" WHERE id = $id FOR UPDATE)
   │
   ▼
Level 2: password_reset_tokens (SELECT id FROM "password_reset_tokens" WHERE id = $id FOR UPDATE)
   │
   ▼
Level 3: session_families      (SELECT id FROM "session_families" WHERE id = $id FOR UPDATE)
   │
   ▼
Level 4: sessions              (SELECT id FROM "sessions" WHERE id = $id FOR UPDATE)
```

No transaction may ever acquire a lock on a higher level after holding a lock on a lower level. Transactions requiring multiple resources at the same level sort identifiers deterministically before acquisition.

---

## 2. Workflow-by-Workflow Locking & Concurrency Mechanics

| Workflow            | Pre-Transaction Work                                                                                                               | Lock Levels Acquired                                                                                             | Concurrency & Mutation Guards                                                                                                                                                                                                                                                                                                                                                                                                       |
| :------------------ | :--------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Login**           | Timing-safe credential verification via Argon2id. If `needsRehash: true`, precompute upgraded hash outside transaction.            | **Level 1** (`users` row lock)                                                                                   | In-transaction guard strictly requires `activeUser.passwordHash === verifiedPasswordHash`. If any concurrent mutation occurred (reset, change, deactivation, or concurrent rehash), rejects as stale (`401 INVALID_CREDENTIALS`). Zero Argon2 computations under lock. If snapshot matches and `upgradedPasswordHash` is present, upgrades password hash under lock. Atomically inserts Level 3 family and Level 4 initial session. |
| **Token Refresh**   | Hash raw refresh token; pre-transaction session lookup.                                                                            | **Level 1** (`users` row lock) -> **Level 3** (`session_families` row lock) -> **Level 4** (`sessions` row lock) | **Acquires `users` row lock first.** Serializes rotation with `logoutAll`, `deactivateUser`, and `resetPassword`. Eliminates foreign key lock inversion and `FOR KEY SHARE` contention when inserting into `sessions`. 3-second grace window allows network retry deduplication; reuse outside window triggers family revocation.                                                                                                   |
| **Current Logout**  | Validate JWT / active session.                                                                                                     | **Level 3** (`session_families` row lock)                                                                        | Scoped strictly to the specific device `SessionFamily`. Atomically revokes current device `SessionFamily` and child `sessions`. Does not require `users` row lock.                                                                                                                                                                                                                                                                  |
| **Logout All**      | Authenticate user.                                                                                                                 | **Level 1** (`users` row lock)                                                                                   | Under user row lock, bulk revokes all `session_families` and child `sessions` owned by the user using `clock_timestamp()`.                                                                                                                                                                                                                                                                                                          |
| **Forgot Password** | Normalize email; non-locking user discovery (constant-time response).                                                              | **Level 1** (`users` row lock) -> **Level 2** (token invalidation & insert)                                      | If active user, locks user row, invalidates previous unconsumed reset tokens using `clock_timestamp()`, inserts new token with `expires_at = clock_timestamp() + INTERVAL '15 minutes'`. Post-commit ephemeral email dispatch fails open.                                                                                                                                                                                           |
| **Reset Password**  | Validate token format; non-locking lookup with DB clock expiration check; pre-hash new password with Argon2id outside transaction. | **Level 1** (`users` row lock) -> **Level 2** (`password_reset_tokens` row lock)                                 | Under row locks, evaluates token validity with DB `clock_timestamp()`. Marks token used, invalidates siblings, updates user password hash, and revokes all Level 3 families and Level 4 sessions with `clock_timestamp()`.                                                                                                                                                                                                          |
| **Change Password** | Validate password rules; check non-reuse; verify current password; pre-hash new password with Argon2id outside transaction.        | **Level 1** (`users` row lock)                                                                                   | Under user row lock, validates `lockedUser.passwordHash === snapshotHash` (throws 409 `CONCURRENT_CREDENTIAL_MUTATION` if modified concurrently). Updates password hash, invalidates Level 2 tokens, revokes Level 3 families and Level 4 sessions with `clock_timestamp()`.                                                                                                                                                        |

---

## 3. Credential Rehash & Stale-Snapshot Invariants

1. **Strict Snapshot Equality:**
   A login transaction must verify that `activeUser.passwordHash === verifiedPasswordHash`. If any concurrent operation modified `passwordHash` (even to the exact same plaintext password via password reset, or via another login's rehash), the transaction immediately rejects with HTTP 401 `INVALID_CREDENTIALS`.
2. **Defense Against Reset to the Same Password:**
   Password reset generates a new cryptographic salt for the password hash. By rejecting whenever `activeUser.passwordHash !== verifiedPasswordHash`, a stale login that completed credential verification before a password reset cannot establish a new active session after the reset commits.
3. **No Password Hashing Inside Transactions:**
   Argon2 operations require significant CPU and memory time (~50-100ms). All password verification and hashing is performed outside database transactions before acquiring row locks, preventing database connection exhaustion.
4. **Future Credential Versioning Architecture (Zero-Downtime Rehash Upgrade):**
   To allow concurrent rehash logins to both succeed without requiring a 401 retry, future schema evolution may introduce an integer column `credential_version INT NOT NULL DEFAULT 1`. User-initiated password changes and resets increment `credential_version`, while routine maintenance rehashes update `password_hash` while preserving `credential_version`. Under the current schema, strict snapshot equality is the primary safe invariant.

---

## 4. Database Clock Invariants (`clock_timestamp()`)

To eliminate clock skew between Node.js application instances and the PostgreSQL database cluster:

1. **Evaluation**: Token expiration is checked at the database level using `(expires_at <= clock_timestamp()) AS "isExpired"`.
2. **Generation**: Reset tokens are issued with `expires_at = clock_timestamp() + INTERVAL '15 minutes'`.
3. **Revocation**: Consumption and revocation timestamps (`used_at`, `revoked_at`) are assigned using `clock_timestamp()`.
4. **Distinction from `CURRENT_TIMESTAMP`**: Unlike `CURRENT_TIMESTAMP` (which is frozen at transaction start time and may lag if waiting for locks), `clock_timestamp()` reflects true real-time wall clock at the exact instant of statement execution.

---

## 5. Rate Limiting Keying Security

Account-based rate limiters (such as `forgotPasswordAccountLimiter`) hash the normalized target email using HMAC-SHA-256 keyed with `env.RATE_LIMIT_SECRET`:

- **Entropy Requirement**: Production environments enforce a minimum 32-byte (256-bit) cryptographic secret for `RATE_LIMIT_SECRET`.
- **Rainbow Table Defense**: Prevents attackers or log readers from precomputing SHA-256 rainbow tables to deanonymize target accounts from rate limit keys.

## 6. Multiple browser tabs

Tabs share the HttpOnly refresh cookie and keep their own access tokens in memory. The API client takes the browser's Web Lock once per refresh or synchronization. A successful refresh consumes a session row and creates a successor in the same family.

A protected request or socket handshake using a consumed session receives `SESSION_ROTATED`. The tab can call `POST /api/v1/auth/sync` with its signed, unexpired bearer token, the current cookie, and the usual origin and CSRF checks. The server verifies the active account, family, and successor together. The replacement JWT keeps the original expiry. Synchronization leaves the cookie and session rows unchanged. Normal expiry still triggers refresh, and logout or replay revocation invalidates the family.
