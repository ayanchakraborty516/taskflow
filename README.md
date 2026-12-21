# TaskFlow 2.0

A full-stack, multi-tenant project and task management SaaS platform built with **React 18**, **Node.js 22 / Express 5**, **PostgreSQL 18 / Prisma 7**, and **Socket.IO**.

Designed around strict workspace/project tenant isolation, concurrency-safe PostgreSQL locking, session-family refresh-token rotation, real-time collaboration, and zero fake data.

---

## Key Features

- **Authentication & Session Security:** Argon2id password hashing, short-lived in-memory JWT access tokens, HttpOnly SHA-256-hashed rotating refresh cookies with session-family replay detection, 3-second concurrent-refresh grace window, CSRF custom header + Origin enforcement, cross-tab Web Locks synchronization, and password reset/change flows.
- **Multi-Tenant Workspaces & Invitations:** Create/switch/rename workspaces, role-based access control (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`), hashed fragment-token email invitations (`#token=...` scrubbed immediately from URL), member management, and atomic ownership transfer.
- **Projects & Membership:** Project creation with server-generated keys, lifecycle status management (`ACTIVE`, `COMPLETED`, `ARCHIVED`), project roles (`LEAD`, `CONTRIBUTOR`, `VIEWER`), Workspace Admin lead-recovery, and canonical lock ordering (`workspaces -> projects -> workspace_members -> project_members -> tasks`).
- **Tasks, Kanban Board & Collaboration:** Atomic project-scoped task keys (`OPS-1`, `OPS-2`), Kanban board with mid-column drag-and-drop reordering and precision rebalancing, sortable List view, filters & pagination, task deletion, multi-user assignees, subtask checklists with progress tracking, comments with 15-minute edit window, full task activity timeline, and **safe file attachments** (MIME allowlist, magic-byte check, 5 MB limit, `nosniff` + sandboxed download).
- **Live Dashboard & My Tasks:** Database-backed KPI cards, task status breakdown, recent projects, upcoming deadlines, activity feed, and a personal cross-project work queue (`Assigned to me`, `Reported by me`, `All mine`).
- **Notifications & Real-Time Updates:** Persistent database-backed notification bell with unread counts, mark-read / mark-all-read, and DB-authorized Socket.IO rooms for instant task, comment, subtask, assignee, attachment, and notification updates.

---

## Technology Stack

| Layer                 | Technologies                                                                                                          |
| :-------------------- | :-------------------------------------------------------------------------------------------------------------------- |
| **Frontend**          | React 18, Vite 6, React Router 6, Tailwind CSS 3, Lucide Icons, Socket.IO Client                                      |
| **Backend**           | Node.js 22 (ESM), Express 5, Prisma 7 (`@prisma/adapter-pg`), Socket.IO, Zod, Pino, Helmet, Multer, `@node-rs/argon2` |
| **Database**          | PostgreSQL 18 (composite foreign keys, partial unique indexes, CHECK constraints)                                     |
| **Testing**           | Vitest, Supertest, React Testing Library, Playwright (Chromium), `@axe-core/playwright`                               |
| **Deployment Target** | Vercel (frontend) · Render (API + WebSockets) · Neon (PostgreSQL) · Resend (email) · S3/R2 (optional attachments)     |

---

## Monorepo Layout

```text
taskflow-v2/
├── client/                  # React 18 + Vite 6 SPA (vercel.json included)
│   └── src/
│       ├── app/             # App router (lazy code splitting + ErrorBoundary) & AuthProvider
│       ├── components/      # Shell layout & shared accessible UI primitives
│       ├── features/        # auth, workspaces, projects, tasks, dashboard, notifications
│       ├── lib/             # apiClient, apiError, tokenStore, tabCoordinator, socketClient
│       ├── routes/          # DashboardPage, ProjectsPage, MyTasksPage, SettingsPage, guards
│       └── tests/           # Vitest + React Testing Library suites
├── server/                  # Express 5 modular monolith
│   ├── prisma/              # schema.prisma, migrations/, rls.sql, seed.js
│   ├── src/
│   │   ├── config/          # env validation, CORS, DB config/SSL, Pino logger + redaction
│   │   ├── database/        # Unified pg.Pool + PrismaClient, health probe, transactions
│   │   ├── middleware/      # Sanitized centralized error handler & 404 handler
│   │   ├── modules/         # health, auth, users, workspaces, projects, tasks,
│   │   │                    # dashboard, notifications, attachments
│   │   └── realtime/        # DB-authenticated Socket.IO server
│   └── tests/               # Unit, integration, security & PostgreSQL concurrency suites
├── e2e/                     # 19 Playwright real-browser acceptance suites
├── scripts/db/              # Least-privilege role provisioning/verification/rollback SQL
├── docs/                    # Architecture, database, tenant-isolation & deployment docs
└── render.yaml              # Render web-service blueprint
```

---

## Local Development

```powershell
# 1. Install dependencies
npm install

# 2. Configure backend env (set local PostgreSQL URLs)
Copy-Item server/.env.example server/.env

# 3. Apply migrations & generate Prisma client
npm run prisma:generate --workspace=server
npx --workspace=server prisma migrate deploy

# 4. Run frontend (http://localhost:5173) and backend (http://localhost:5000)
npm run dev
```

### Quality & Test Commands

```powershell
npm run format:check
npm run lint
npm run test          # Server + Client Vitest suites (mutating tests use TEST_DATABASE_URL)
npm run build         # Production Vite build
npm run test:e2e      # Playwright Chromium suites against taskflow_v2_test
```

See [docs/deployment.md](docs/deployment.md) for the complete **Vercel + Render + Neon** deployment checklist.

---

## Security Highlights

- **Log Redaction:** `req.headers.authorization`, `req.headers.cookie`, `res.headers['set-cookie']`, emails, IPs, User-Agents, and tokens are redacted.
- **Production Fail-Closed Config:** Rejects weak/default JWT & rate-limit secrets, missing `DATABASE_URL`, non-HTTPS `CLIENT_ORIGIN`, and `COOKIE_TOPOLOGY=local` when `NODE_ENV=production`.
- **Upload Safety:** Strict MIME + extension allowlist (blocks HTML/SVG/JS/executables), magic-byte signature validation, randomized UUID storage keys, path-traversal guards, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and `Content-Security-Policy: sandbox`.
- **Tenant Isolation:** Every backend query scopes by `workspaceId`, reinforced by PostgreSQL composite foreign keys and anti-enumeration `404` responses. Hardened least-privilege role & RLS blueprints live in `server/prisma/rls.sql` and `scripts/db/`.
