# Deploy TaskFlow: Vercel + separate backend

## Architecture

The React app is hosted on Vercel. A long-running Node process hosts Express and Socket.IO; Prisma uses a persistent PostgreSQL database. Vercel rewrites `/api/:path*` to that backend. Cookies remain scoped to the Vercel frontend host and use `HttpOnly; Secure; SameSite=Lax` in production.

This configuration uses [Vercel external rewrites](https://vercel.com/docs/routing/rewrites), [Render Blueprints](https://render.com/docs/blueprint-spec), and [Render pre-deploy commands](https://render.com/docs/deploys).

## 1. Prepare the repository

Push this project to your Git provider after reviewing the changes. Keep real environment files and secrets out of Git. Use Node 22.x on both hosts. The committed npm lockfile is required.

The GitHub Actions workflow must pass before release. It uses a disposable database and does not touch production.

## 2. Create the backend and database

Import `render.yaml` as a Blueprint. It creates a single Node web service and a PostgreSQL 17 database. **The selected plans incur hosting charges**; review the plan names in the template before provisioning.

Set `CLIENT_URL` to the exact frontend origin you plan to use, for example `https://taskflow-yourteam.vercel.app`. Use a stable Vercel project domain or custom domain. Multiple explicit origins can be comma-separated. Do not include paths, trailing slashes, wildcards, or every Vercel preview domain.

The Blueprint supplies:

- Build: `npm ci && npm run build:server`
- Pre-deploy: `npm run db:migrate`
- Start: `npm start`
- Readiness path: `/api/health`
- `NODE_ENV=production`, `JWT_EXPIRES_IN=15m`, `COOKIE_SAMESITE=lax`
- A generated JWT secret and the database's internal connection string.
- `TRUST_PROXY=1`, trusting Render's immediate ingress proxy.
- One API instance and deploys after CI checks pass.

On another Node host, use the same commands and provide those values yourself. `PORT` comes from the host. Generate a secret using:

```sh
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Use the database provider's TLS settings for external connections. Do not disable certificate verification globally. Never run `prisma migrate reset`, `db push --force-reset`, or the demo seed against production.

After the service is healthy, copy its HTTPS URL.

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
npm run smoke -- https://your-vercel-site.vercel.app
```

The smoke check is read-only. It verifies readiness, liveness, protected routes, API 404 responses, and SPA deep links.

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

Apply migrations once in the pre-deploy step, not independently in every application replica. The server connects before accepting requests and drains socket connections on termination.

The current rate limiter and socket implementation are process-local. Keep one API replica. Before scaling, add a shared rate-limit store and Socket.IO adapter, and exercise session rotation under concurrent traffic.

With Vercel's proxy in front of Render, some IP limits may apply to groups of requests sharing a proxy address. Do not blindly raise `TRUST_PROXY`: the backend is also reachable directly, and trusting extra forwarded hops can allow client IP spoofing. Configure a trusted ingress and a shared edge rate limiter before increasing traffic or replicas.

Vercel's rewrite is used for HTTP API traffic. The frontend currently uses REST and does not connect to the backend's socket endpoint; do not advertise push updates as an existing browser feature.

## Rollback

Roll back the frontend and backend to the last known-good deployment in their hosting dashboards. Confirm the previous code is compatible with the current schema first; Prisma migrations are not automatically reversed. Prefer additive, backward-compatible database changes. Restore a backup only through a planned recovery procedure, since a restore can discard newer workspace data.

Rotating `JWT_SECRET` invalidates access tokens; revoke refresh sessions as well if the rotation follows a security incident.

## Current boundaries

Email verification and email password recovery are not present. There are no payments, attachments, or external identity integrations. Invitations are for existing accounts and invite-code joins, not outbound email. Set up these capabilities before a launch that promises them.

The current audit has six low-severity development-only findings in Jest's deepmerge dependency chain, with no available patched deepmerge release at validation time. Production dependencies have no reported vulnerabilities. CI blocks new moderate-or-higher findings; monitor advisories and update the test tooling when a supported fix is available.
