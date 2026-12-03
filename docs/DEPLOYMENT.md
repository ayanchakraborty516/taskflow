# Deploy TaskFlow: Vercel + Render + Neon

## Architecture

The React app is hosted on Vercel. A long-running Node process hosts Express and Socket.IO; Prisma uses a persistent PostgreSQL database. Vercel rewrites `/api/:path*` to that backend. Cookies remain scoped to the Vercel frontend host and use `HttpOnly; Secure; SameSite=Lax` in production.

This configuration uses [Vercel external rewrites](https://vercel.com/docs/routing/rewrites), [Render Blueprints](https://render.com/docs/blueprint-spec), and [Neon PostgreSQL](https://neon.com/docs/guides/prisma). The repository remains on Prisma 5.22; its datasource uses `directUrl` instead of Prisma 7 configuration.

## 1. Prepare the repository

Push this project to your Git provider after reviewing the changes. Keep real environment files and secrets out of Git. Use Node 22.x on both hosts. The committed npm lockfile is required.

The GitHub Actions workflow must pass before release. It uses a disposable database and does not touch production.

## 2. Create the backend and database

Reuse the existing `taskflow-2` Render service and the existing Neon production project. `render.yaml` describes a single free Node web service and does not create a Render database. Do not create a replacement database or overwrite a connection string until the original database and its data have been identified. Any paid resource or upgrade requires explicit owner approval.

Neon runtime connections use `DATABASE_URL` with the pooled endpoint, `sslmode=require`, a bounded connection pool (for example `connection_limit=5`), and a connection timeout appropriate for a suspended compute (for example `connect_timeout=30`). Set `DIRECT_URL` to the same database's unpooled endpoint with TLS for migrations and backups. Store both as secret provider environment values; never put them in Vercel's browser variables or Git. Keep Neon near the existing Render service (Ohio) when selecting a region for an approved new database.

Set `CLIENT_URL` to the exact frontend origin you plan to use, for example `https://taskflow-yourteam.vercel.app`. Use a stable Vercel project domain or custom domain. Multiple explicit origins can be comma-separated. Do not include paths, trailing slashes, wildcards, or every Vercel preview domain.

The Blueprint supplies:

- Build: `npm ci && npm run build:server`
- No automatic migration in build, startup, or pre-deploy.
- Start: `npm start`
- Readiness path: `/api/health`
- `NODE_ENV=production`, `JWT_EXPIRES_IN=15m`, `COOKIE_SAMESITE=lax`
- Preserve the existing strong JWT secret; configure pooled and direct Neon connection strings securely. New services can generate a random secret in Render.
- `TRUST_PROXY=1`, trusting Render's immediate ingress proxy.
- One API instance and deploys after CI checks pass.

On another Node host, use the same commands and provide those values yourself. `PORT` comes from the host. Generate a secret using:

```sh
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Use the database provider's TLS settings for external connections. Do not disable certificate verification globally. Never run `prisma migrate reset`, `db push --force-reset`, or the demo seed against production.

Before any production schema change, inspect `_prisma_migrations`, identify pending SQL and data constraints, create a backup, rehearse the migration on a separate restored database, and obtain the owner's explicit authorization. Historical migrations add tenant foreign keys and a unique task-key index; orphan rows or duplicate keys can prevent them from applying. Never rewrite already-applied migration files to bypass a failure.

With the PostgreSQL client tools installed and `DATABASE_URL`/`DIRECT_URL` set privately:

```sh
npm run db:status
npm run db:backup
# Only after explicit authorization, using the backup path returned above:
npm run db:migrate -- --approve-production --backup /private/path/taskflow-TIMESTAMP.dump
```

The backup command stores a custom-format archive and checksum manifest under ignored `.backups/`, verifies the archive with `pg_restore --list`, and never places passwords in command arguments. Set `PG_BIN` if PostgreSQL tools are not on PATH. The migration command rejects pooled direct connections, insecure remote connections, missing approval, backups for another database, corrupt or stale archives, and migration files changed since backup. Archive validation is not a restore rehearsal: restore into a new isolated database and verify row counts before approving production migration. Keep backup files access-controlled and copy them to durable private storage. Do not upload them to GitHub or CI artifacts.

After migrations are authorized and applied, deploy the backend and verify `/api/health` returns 200 with both application and database status `healthy`. The existing backend address is `https://taskflow-2-4sln.onrender.com`; an assigned address alone does not prove deployment success.

## 3. Connect Vercel

From the repository root:

```sh
npm run deploy:configure -- https://your-actual-backend.onrender.com
```

This updates both Vercel configuration files. Commit those changes. It does not deploy or create an account.

Import the repository into Vercel with:

- Root Directory: repository root (recommended).
- Framework: Vite.
- Install command: `npm ci`.
- Build command: `npm run build:vercel`.
- Output directory: `client/dist`.
- Node.js: 22.x.
- `VITE_API_URL=/api`, or leave it unset.

A project already using `client` as its Root Directory can use `client/vercel.json`; enable access to source files outside the Root Directory so npm workspaces and the root lockfile are available.

Do not put `DATABASE_URL`, `JWT_SECRET`, or other secrets in any `VITE_*` variable. Do not change the browser API URL to the Render host: cross-site cookies can be blocked by browsers, and the configured frontend CSP intentionally permits same-origin API calls.

The Vercel build intentionally fails while its API destination is still a placeholder. Normal local builds do not need a live backend URL.

Once Vercel assigns the frontend domain, ensure the backend's `CLIENT_URL` exactly matches it and redeploy the backend if needed. Preview deployments need their own explicitly allowed origin and preferably their own staging database.

## 4. Verify the deployed release

```sh
npm run smoke -- https://your-vercel-site.vercel.app https://taskflow-2-4sln.onrender.com
```

The smoke check does not write application data. It verifies readiness payloads (not just HTTP status), liveness, protected routes, API 404 responses, cache controls, SPA deep links, exact CORS origins, and the Socket.IO transport handshake. The automated server suite also exercises an actual authenticated WebSocket and rejects foreign workspaces and revoked sessions.

Then use a normal and a private browser window to verify:

1. Register your first real owner account; no seeded credentials are needed.
2. Create a project, a task, a subtask, and a comment.
3. Reload a project or board URL directly.
4. Sign out, sign in, and confirm protected pages require a session.
5. Invite an already registered colleague through the team page or share the workspace invite code.
6. Check the mobile navigation and a keyboard-only login.
7. Verify the workspace role restrictions using a Viewer account.
8. Confirm HTTPS cookies and no authentication responses cached by a CDN.

## 5. Operations

Configure uptime monitoring for `/api/health` on both the frontend proxy and backend. A 503 means the database is unavailable; liveness remains separate. Configure host log retention and alerts for repeated 5xx responses and failed deploys. Use the `X-Request-Id` response header to correlate a report with server logs.

Enable managed PostgreSQL backups and point-in-time recovery according to your provider's plan. Take a backup before schema changes and periodically test a restore into a separate database. Backups contain private workspace data and must be access-controlled.

Apply migrations once in an explicitly approved maintenance operation, separate from automatic code deploys. Production startup verifies database connectivity and refuses pending or failed migrations before accepting requests. The server drains socket connections on termination. GitHub Actions tests migrations only against a fresh disposable PostgreSQL service. Render's `checksPass` setting waits for those checks before deploying code. Verify the setting on the existing service; merely committing `render.yaml` does not apply it to a service not managed by that Blueprint.

The current rate limiter and socket implementation are process-local. Keep one API replica. Before scaling, add a shared rate-limit store and Socket.IO adapter, and exercise session rotation under concurrent traffic.

With Vercel's proxy in front of Render, some IP limits may apply to groups of requests sharing a proxy address. Do not blindly raise `TRUST_PROXY`: the backend is also reachable directly, and trusting extra forwarded hops can allow client IP spoofing. Configure a trusted ingress and a shared edge rate limiter before increasing traffic or replicas.

Vercel's `/api` rewrite is used for HTTP traffic. WebSocket clients connect directly to `wss://taskflow-2-4sln.onrender.com/socket.io/` using Socket.IO's Engine.IO 4 protocol, with an in-memory access token in the Socket.IO `auth.token` handshake. Do not put tokens in URLs. Vercel's CSP permits only that backend's HTTPS/WSS origins in addition to self. CORS and WebSocket handshake origins use the exact same allowlist. The backend revalidates the database session and workspace membership for room joins and delivery. The local Vite proxy supports `/socket.io` upgrades. Existing browser screens use REST and do not subscribe to push events; their interface and behavior are preserved.

The existing Render free service sleeps when idle and can exceed the frontend's request timeout on a cold start. It provides no always-on production availability guarantee. An always-on paid plan needs explicit cost approval; do not silently upgrade or claim free-tier availability is equivalent.

## Rollback

Roll back the frontend and backend to the last known-good deployment in their hosting dashboards. Confirm the previous code is compatible with the current schema first; Prisma migrations are not automatically reversed. Prefer additive, backward-compatible database changes. Restore a backup only through a planned recovery procedure, since a restore can discard newer workspace data.

Rotating `JWT_SECRET` invalidates access tokens; revoke refresh sessions as well if the rotation follows a security incident.

## Current boundaries

Email verification and email password recovery are not present. There are no payments, attachments, or external identity integrations. Invitations are for existing accounts and invite-code joins, not outbound email. Set up these capabilities before a launch that promises them.

The 2026-12-03 dependency audit identified vulnerable versions of `cross-spawn`, `engine.io`, `socket.io-adapter`, and `ws`. Compatible lockfile updates fixed all reported findings; `npm audit` returned zero vulnerabilities afterward. CI checks both production and development dependencies at moderate severity or higher. Re-run the audit for each release.
