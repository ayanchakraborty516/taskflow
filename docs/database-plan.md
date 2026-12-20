# TaskFlow 2.0 — Database Architecture & Prisma Integration Plan

## 1. Planned ORM Version & Decision Rationale

- **ORM**: **Prisma 5.22.0 (Stable LTS)**
- **Database Engine**: **PostgreSQL 14+** (Local verification performed on PostgreSQL 18.x).
- **Rationale**:
  - Prisma 5.22.0 is the proven, stable Long Term Support release with full support for pure JavaScript / ES Modules.
  - It avoids breaking API shifts and experimental flags present in newer pre-release lines.
  - It supports PostgreSQL composite foreign keys (`@@unique([workspaceId, id])`, `fields: [workspaceId, projectId]`), connection pooling (PgBouncer / Supavisor), and BigInt numeric sequence queries out of the box.

---

## 2. Directory Structure & Environment Conventions

```text
server/
├── prisma/
│   ├── schema.prisma        # Datasource, client generator, and future domain models
│   └── migrations/          # Version-controlled SQL migrations (Phase 2+)
└── src/
    └── database/
        └── connection.js    # Connection pool, readiness check, and lifecycle
```

### Environment Variable Format

```env
DATABASE_URL="postgresql://<user>:<password>@<host>:<port>/<dbname>?schema=public"
```

- **Connection Pool Settings**: Max pool connections default to `10` in production/development and `2` in test mode.
- **Credentials Isolation**: Passwords and connection URIs must never be committed to Git. Only `.env.example` with placeholder strings is tracked.

---

## 3. Multi-Tenant Schema Architecture (Planned for Phase 2)

The application enforces **strict multi-tenant isolation** using composite foreign keys anchored on `workspaceId`. Every child entity is guaranteed by the database schema to belong to the exact same workspace as its parent.

```text
┌────────────────────────────────────────────────────────┐
│                       Workspace                        │
│   (id, name, slug, ownerId, color, createdAt)          │
└───────────────────────────┬────────────────────────────┘
                            │
              ┌─────────────┴─────────────┐
              │ 1:N                       │ 1:N
              ▼                           ▼
┌───────────────────────────┐   ┌────────────────────────┐
│      WorkspaceMember      │   │        Project         │
│ (workspaceId, userId,     │   │ (workspaceId, id, key, │
│  role: Owner|Admin|...)   │   │  status, leadId)       │
└─────────────┬─────────────┘   └───────────┬────────────┘
              │                             │
              │ 1:N                         │ 1:N
              └──────────────┬──────────────┘
                             ▼
              ┌─────────────────────────────┐
              │            Task             │
              │ (workspaceId, id, projectId,│
              │  key, status, order, ...)   │
              └──────────────┬──────────────┘
                             │
                             ▼ 1:N
              ┌─────────────────────────────┐
              │           Subtask           │
              │ (workspaceId, taskId, ...)  │
              └─────────────────────────────┘
```

### Planned Model Specifications

#### 1. `User`

- Primary identity record (email, hashed password, name, avatar).
- Has many `WorkspaceMember` records across workspaces.

#### 2. `Workspace`

- Top-level tenant boundary (`id`, `name`, `slug`, `ownerId`).
- Cascade deletes child records when a workspace is terminated.

#### 3. `WorkspaceMember`

- Composite unique constraint: `@@unique([workspaceId, userId])`.
- Tenant roles: `Owner`, `Admin`, `Member`, `Viewer`.
- Acts as the anchor for all user actions within a workspace.

#### 4. `Project`

- Composite unique constraints:
  - `@@unique([workspaceId, key])` (e.g. key `ENG` must be unique per workspace).
  - `@@unique([workspaceId, id])` (enables composite child references).
- Composite foreign key enforcing that the project lead must be a member of the workspace:
  `fields: [workspaceId, leadId], references: [workspaceId, userId]`.

#### 5. `Task`

- Composite unique constraints:
  - `@@unique([workspaceId, id])`
  - `@@unique([projectId, key])` (e.g. `ENG-1` unique within project).
- Contiguous integer column ordering (`order`) within `[workspaceId, projectId, status]`.
- Suffix generation via atomic database transactions.

#### 6. `Subtask`, `Comment`, `Activity`, `Notification`

- Every sub-entity stores `workspaceId` and references parent entities via composite keys `[workspaceId, taskId]` or `[workspaceId, id]`.

---

## 4. Phase 1 Strict Boundary Notice

Per non-negotiable architectural rules:

- **No business models** have been added in Phase 1.
- **No migration files** have been generated.
- **No database push** or destructive operations have been executed.
- `schema.prisma` contains only the PostgreSQL datasource declaration and Prisma Client generator.
- Full schema authoring, migration creation, and seed data initialization are scheduled for Phase 2.

---

## 5. Development Roadmap

| Phase       | Milestone                 | Scope                                                            | Status       |
| :---------- | :------------------------ | :--------------------------------------------------------------- | :----------- |
| **Phase 1** | **Foundation**            | Monorepo, Express 5, React/Vite, UI shell, health probes, tests  | **Complete** |
| **Phase 2** | **Data & Auth**           | Prisma schema, migrations, user auth (JWT), workspace membership | Upcoming     |
| **Phase 3** | **Project & Task Engine** | Projects, Tasks, Subtasks, Kanban reordering math, transactions  | Future       |
| **Phase 4** | **Collaboration**         | Comments, Notifications, Activity audit trail, WebSockets        | Future       |
| **Phase 5** | **Metrics & Polish**      | Dashboard analytics, performance tuning, production hardening    | Future       |
