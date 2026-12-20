# TaskFlow 2.0 — Database Testing Strategy

## 1. Disposable Test Database Architecture

TaskFlow 2.0 enforces strict database separation between development and testing environments:

| Environment          | Database Name      | Connection Variable | Purpose                                                      |
| :------------------- | :----------------- | :------------------ | :----------------------------------------------------------- |
| **Development**      | `taskflow_v2_dev`  | `DATABASE_URL`      | Local API serving, manual feature testing, synthetic seeding |
| **Integration Test** | `taskflow_v2_test` | `TEST_DATABASE_URL` | Automated unit and integration test runner (Vitest)          |

---

## 2. Hardened Database Safety Guards

To eliminate any risk of accidental truncation of development or production databases, `tests/helpers/db-test-client.js` executes an active runtime verification:

```javascript
const parsedUrl = new URL(testDatabaseUrl);
if (!parsedUrl.pathname.includes('test')) {
  throw new Error(
    `CRITICAL DATABASE SAFETY GUARD: Refusing to run tests against non-test database: ${parsedUrl.pathname}`
  );
}
```

If `TEST_DATABASE_URL` points to any database lacking `test` in its name, the test runner halts instantly before executing any query.

---

## 3. Sequential Execution Configuration (`fileParallelism: false`)

Because integration tests execute against a single PostgreSQL test database and rely on clean isolation between suites, running test files concurrently in parallel worker processes leads to race conditions where one file's `cleanTestDatabase()` (`TRUNCATE TABLE ... CASCADE`) wipes tables during another file's active transaction.

TaskFlow 2.0 configures `server/vitest.config.js`:

```javascript
export default defineConfig({
  test: {
    fileParallelism: false, // Ensures deterministic database test suite isolation
    testTimeout: 15000,
  },
});
```

---

## 4. Test Suite Coverage & Verification Matrix

The Phase 2 database integration test suite contains 45 tests across 12 test files:

### 1. `tests/integration/database/user-auth.test.js`

- Case-insensitive email uniqueness enforcement (`LOWER(email)`).
- Required field validation (rejection of null email / display name).
- Unique refresh token hashes & session lookup.
- Unique password reset token hashes.
- Cascade deletion of sessions and tokens upon user removal.

### 2. `tests/integration/database/workspace-membership.test.js`

- Unique workspace slugs.
- Prevention of duplicate memberships for a user in the same workspace (`@@id([workspaceId, userId])`).
- Foreign key referential integrity on non-existent users or workspaces.
- Prevention of duplicate active (PENDING) invitations via partial unique index.
- Cascade deletion of memberships when workspace is deleted.

### 3. `tests/integration/database/project.test.js`

- Project key uniqueness within a workspace, allowing key reuse across separate workspaces (`@@unique([workspaceId, key])`).
- Prevention of duplicate project memberships (`@@unique([projectId, userId])`).
- Database-level rejection of project membership for users who do not belong to the containing workspace.
- Atomic, concurrency-safe task sequence counter increment (`UPDATE ... RETURNING`).

### 4. `tests/integration/database/task.test.js`

- Sequential, concurrency-safe task key generation (`WEB-1`, `WEB-2`).
- Prevention of duplicate task assignments (`@@id([taskId, userId])`).
- Subtask creation, fractional position ordering, and cascade deletion.
- PostgreSQL check constraints: rejection of negative position or task numbers.
- Task comment and structured audit activity logging.

### 5. `tests/integration/database/multi-tenant-isolation.test.js`

- Rejection of cross-workspace task-to-project references.
- Rejection of cross-workspace task comments.
- Rejection of cross-workspace subtask creation.
- Rejection of cross-workspace task assignments.
- Rejection of assigning non-member users to tasks.
- Rejection of cross-workspace attachments.
- Rejection of cross-workspace project memberships.
- Rejection of non-member users as project members.

### 6. `tests/integration/database/transactions.test.js`

- Atomic transaction rollback upon mid-transaction failure (zero dirty records).
- Atomic commit on full completion.
- Transient error code classification (`40001`, `40P01`, `P2034`, `P2024`).

### 7. `tests/integration/database/delete-policy.test.js`

- Deletion restriction on users who are creators of workspaces or reporters of tasks (`onDelete: RESTRICT`).
- Cascade deletion of tasks, subtasks, and comments when project is removed.
- Cascade deletion of projects and tasks when workspace is removed.

### 8. `tests/integration/database/rls.test.js`

- Verification of transaction-scoped `SET LOCAL` context clearing upon commit/rollback.
- Negative testing: missing or foreign tenant context returns zero rows under tenant predicate.

---

## 5. Execution Commands

Run all server integration tests:

```bash
npm run test:server
```

Run tests across all workspaces:

```bash
npm test
```
