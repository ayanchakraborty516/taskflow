# TaskFlow

TaskFlow is a team project management app built with React 18, Vite 8, Express 5, Prisma, and PostgreSQL. It includes workspaces, role-based membership, projects, Kanban boards, tasks, subtasks, comments, notifications, a calendar, and a dashboard.

## Run locally

Use Node.js 22.12+ (22.x) and PostgreSQL 17 or newer.

1. Run `npm ci` at the repository root.
2. Copy `server/.env.example` to `server/.env`, then set `DATABASE_URL` for your development database.
3. Create that database in PostgreSQL and run `npm run db:migrate`.
4. In separate terminals, run `npm run dev:server` and `npm run dev:client`.
5. Open `http://localhost:5173` and register your first account.

On Windows PowerShell, use `npm.cmd` if your execution policy blocks `npm.ps1`.

Optional development demo data: `npm run seed`. This is disabled when `NODE_ENV=production` and never runs during deployment. It creates `alex@taskflow.dev` with the development password `Password123!`. Keep demo data out of your production database.

## Deploy

The supported release configuration uses **Vercel for the frontend** and **a separate Node backend with PostgreSQL**. A Render Blueprint is included. See [the deployment guide](docs/DEPLOYMENT.md) for the exact sequence, environment variables, backups, and rollback instructions.

The browser calls `/api` on the frontend origin. Vercel proxies those requests to the backend, keeping authentication cookies first-party. You must configure the actual backend URL before a Vercel build:

```sh
npm run deploy:configure -- https://your-actual-backend.onrender.com
```

No production services are created by these scripts. The Render template targets the existing free backend and accepts Neon connection strings through secret environment variables. Production migrations run separately and require owner authorization plus a verified backup.

## Build and validate

```sh
npm run build
npm test
npm audit --omit=dev
npm run smoke -- https://your-vercel-site.vercel.app
```

`npm run build` generates the Prisma client and optimized frontend. `npm start` starts Express and also serves `client/dist` if present. Production startup fails when the database is unreachable or required configuration is unsafe.

API tests use a **separate disposable database whose name ends in `_test`**. They delete its data. They never inherit your application's `DATABASE_URL`.

```sh
# Create taskflow_test first, then set this in your shell:
export TEST_DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:5432/taskflow_test?schema=public'
npm run test:prepare
npm test
```

PowerShell:

```powershell
$env:TEST_DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/taskflow_test?schema=public'
npm.cmd run test:prepare
npm.cmd test
```

The GitHub Actions workflow creates an isolated PostgreSQL service, applies all migrations, runs both test suites, builds the app, and checks dependencies.

## Project structure

- `client/src/pages`: application screens and public authentication pages.
- `client/src/components`: shared UI, task drawer, forms, and error handling.
- `client/src/api/client.js`: bounded requests and serialized session refresh.
- `server/src/routes`, `controllers`, `services`, `repositories`: API layers.
- `server/prisma`: database schema, tracked migrations, and development seed.
- `server/tests`: integration, validation, repository, and security regressions.
- `vercel.json`, `client/vercel.json`: root or client-directory Vercel configuration.
- `render.yaml`: Render backend configuration; Neon hosts PostgreSQL separately.

## Security and operational behavior

- Exact frontend origin allowlists, JSON-only browser writes, bounded request bodies, and security headers.
- Short-lived access tokens in memory and HttpOnly cookies; rotating refresh cookies remain HttpOnly.
- Access tokens are tied to database sessions. Logout, password changes, and refresh-token reuse revoke the affected sessions.
- Workspace authorization covers REST data, user directories, and authenticated socket room membership.
- Readiness: `/api/health` returns 503 when PostgreSQL is unavailable. Liveness: `/api/health/live`.
- Structured production logs redact authentication headers and cookies; responses include request IDs.
- Demo credentials are absent from the login UI and demo seeding is prohibited in production.
- Rate limiting and socket delivery currently support one API instance. See the deployment guide before scaling.

Email verification, email-based password recovery, file uploads, billing, and third-party identity providers are not implemented. The login page only advertises supported authentication. Browser screens refresh through REST; the backend socket API is authenticated, but the frontend does not subscribe to it.
