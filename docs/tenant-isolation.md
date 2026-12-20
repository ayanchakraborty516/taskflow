# TaskFlow 2.0 — Multi-Tenant Isolation Architecture

## 1. The Multi-Tenancy Challenge

In multi-tenant SaaS applications, data leaks between workspaces represent a catastrophic security failure. Relying solely on application-level filtering (such as developer-written `where: { workspaceId }` clauses) is notoriously fragile: a single missed query or poorly constructed join immediately exposes private customer data.

TaskFlow 2.0 implements **Defense-in-Depth Multi-Tenancy**:

```
+---------------------------------------------------------------------------------+
| Layer 1: Application-Level Tenant Scoping (Repositories & Auth Middleware)     |
+---------------------------------------------------------------------------------+
                                       |
                                       v
+---------------------------------------------------------------------------------+
| Layer 2: PostgreSQL Row-Level Security (RLS) via SET LOCAL Context (Phase 3)   |
+---------------------------------------------------------------------------------+
                                       |
                                       v
+---------------------------------------------------------------------------------+
| Layer 3: Database-Level Composite Foreign Keys & Unique Constraints (Phase 2)  |
+---------------------------------------------------------------------------------+
```

---

## 2. Layer 3: Database-Level Composite Foreign Keys (Active in Phase 2)

Even if application code attempts to insert or update an association that crosses workspaces, PostgreSQL immediately aborts the transaction at the database engine level via composite foreign keys.

### Concrete Schema Invariants

1. **Project & Task Consistency**:
   - `projects` defines `UNIQUE (workspace_id, id)`.
   - `tasks` references `projects` using composite foreign key:
     ```sql
     FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id)
     ```
   - _Result_: A task labeled `workspace_id = wsB` CANNOT point to a project belonging to `wsA`.

2. **Task Child Entity Consistency**:
   - `tasks` defines `UNIQUE (workspace_id, id)`.
   - `task_comments`, `subtasks`, `task_activities`, and `attachments` reference `tasks` via:
     ```sql
     FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id)
     ```
   - _Result_: Comments, checklists, or uploads cannot be attached to another tenant's tasks.

3. **Workspace Membership Consistency**:
   - `workspace_members` defines `PRIMARY KEY (workspace_id, user_id)`.
   - `project_members` and `task_assignees` reference `workspace_members` via:
     ```sql
     FOREIGN KEY (workspace_id, user_id) REFERENCES workspace_members(workspace_id, user_id)
     ```
   - _Result_: A user CANNOT be assigned to a project or task unless they are an active member of that exact containing workspace.

---

## 3. Layer 2: PostgreSQL Row-Level Security (RLS) Blueprint

### 1. Database Role Segregation

- **Migration / Owner Role (`postgres`)**: Has full DDL privileges and can bypass RLS for schema changes and maintenance.
- **Application Runtime Role (`taskflow_app`)**: Restricted least-privilege role with `NOINHERIT`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, and `NOBYPASSRLS`. All web requests will execute under this role.

### 2. Transaction-Scoped Context (`SET LOCAL`)

When connection pooling is used, settings applied via `SET` can leak to subsequent requests reusing that physical socket. TaskFlow 2.0 uses `SET LOCAL`:

```sql
BEGIN;
SET LOCAL app.current_workspace_id = '<authenticated_workspace_uuid>';
-- Queries executed here are automatically filtered by RLS
COMMIT; -- Context is automatically erased upon commit or rollback
```

### 3. Policy Specification

Policies are defined on all tenant-scoped tables:

```sql
CREATE POLICY tenant_isolation_tasks ON tasks
  FOR ALL
  TO taskflow_app
  USING (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  );
```

### 4. Threat Model & Spoofing Evaluation

- **Threat**: What if an attacker passes an arbitrary `workspace_id` in an HTTP header or query parameter?
- **Protection**: The application runtime role alone connects to PostgreSQL. The backend service layer resolves `app.current_workspace_id` exclusively from the verified JWT / session cookie and confirms user membership in `workspace_members` before issuing `SET LOCAL`.
- **Phase 2 Status**: The SQL specification is prepared in `prisma/rls.sql`. Activation is scheduled for Phase 3 alongside authentication middleware to prevent creating premature or misleading bypass policies.

---

## 4. Verification & Negative Integration Tests

The test suite in `tests/integration/database/multi-tenant-isolation.test.js` deliberately validates:

1. Rejection of cross-workspace task-to-project references.
2. Rejection of cross-workspace task comments.
3. Rejection of cross-workspace subtask creation.
4. Rejection of cross-workspace task assignments.
5. Rejection of assigning a non-member user to a task.
6. Rejection of cross-workspace attachments.
7. Rejection of cross-workspace project memberships.
8. Rejection of non-member users as project members.
