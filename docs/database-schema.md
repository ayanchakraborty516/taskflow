# TaskFlow 2.0 — Database Schema Reference

This document provides the complete reference specification for all models, relationships, constraints, and indexes implemented in Phase 2.

---

## 1. Global Identity Models

### `users`

Global user identity table. Users exist across the SaaS platform and can be members of multiple workspaces.

| Column           | Type        | Constraints                     | Description                                      |
| :--------------- | :---------- | :------------------------------ | :----------------------------------------------- |
| `id`             | `UUID`      | `PRIMARY KEY`, default `uuid()` | Unique user identifier                           |
| `email`          | `TEXT`      | `NOT NULL`, `UNIQUE`            | Normalized lowercased email address              |
| `display_name`   | `TEXT`      | `NOT NULL`                      | User full name or display name                   |
| `avatar_url`     | `TEXT`      | `NULLABLE`                      | S3 / Cloud storage avatar URL                    |
| `password_hash`  | `TEXT`      | `NULLABLE`                      | Argon2id / Bcrypt password hash (null for OAuth) |
| `is_active`      | `BOOLEAN`   | `DEFAULT true`                  | User account active flag                         |
| `deactivated_at` | `TIMESTAMP` | `NULLABLE`                      | Deactivation timestamp                           |
| `created_at`     | `TIMESTAMP` | `DEFAULT CURRENT_TIMESTAMP`     | Account creation timestamp                       |
| `updated_at`     | `TIMESTAMP` | `ON UPDATE CURRENT_TIMESTAMP`   | Last profile update timestamp                    |

**Indexes & Constraints**:

- `users_email_key`: Unique index on `email`.
- `users_email_lower_idx`: Unique functional index on `LOWER(email)` enforcing case-insensitive uniqueness at the PostgreSQL engine level.

---

### `sessions`

Tracks active user authentication sessions and refresh token rotation families.

| Column               | Type        | Constraints                                     | Description                               |
| :------------------- | :---------- | :---------------------------------------------- | :---------------------------------------- |
| `id`                 | `UUID`      | `PRIMARY KEY`                                   | Session identifier                        |
| `user_id`            | `UUID`      | `NOT NULL`, `FK -> users(id) ON DELETE CASCADE` | Owning user                               |
| `refresh_token_hash` | `TEXT`      | `NOT NULL`, `UNIQUE`                            | SHA-256 hash of refresh token             |
| `family_id`          | `UUID`      | `NOT NULL`                                      | Token rotation family for reuse detection |
| `expires_at`         | `TIMESTAMP` | `NOT NULL`                                      | Session expiry                            |
| `revoked_at`         | `TIMESTAMP` | `NULLABLE`                                      | Explicit revocation timestamp             |
| `user_agent`         | `TEXT`      | `NULLABLE`                                      | Client user agent string                  |
| `ip_address`         | `TEXT`      | `NULLABLE`                                      | Client IP address                         |
| `created_at`         | `TIMESTAMP` | `DEFAULT CURRENT_TIMESTAMP`                     | Session creation timestamp                |
| `last_used_at`       | `TIMESTAMP` | `DEFAULT CURRENT_TIMESTAMP`                     | Last active timestamp                     |

**Indexes**:

- `sessions_user_id_expires_at_revoked_at_idx`: Fast session validation.
- `sessions_family_id_idx`: Fast family-wide revocation upon reuse detection.

---

### `password_reset_tokens`

Stores securely hashed one-time recovery tokens.

| Column       | Type        | Constraints                                     | Description                    |
| :----------- | :---------- | :---------------------------------------------- | :----------------------------- |
| `id`         | `UUID`      | `PRIMARY KEY`                                   | Token identifier               |
| `user_id`    | `UUID`      | `NOT NULL`, `FK -> users(id) ON DELETE CASCADE` | Target user                    |
| `token_hash` | `TEXT`      | `NOT NULL`, `UNIQUE`                            | SHA-256 hash of recovery token |
| `expires_at` | `TIMESTAMP` | `NOT NULL`                                      | Expiry timestamp               |
| `used_at`    | `TIMESTAMP` | `NULLABLE`                                      | Consumption timestamp          |
| `created_at` | `TIMESTAMP` | `DEFAULT CURRENT_TIMESTAMP`                     | Token generation timestamp     |

---

## 2. Multi-Tenant Workspace Models

### `workspaces`

The primary tenant boundary in TaskFlow 2.0.

| Column       | Type        | Constraints                                      | Description                 |
| :----------- | :---------- | :----------------------------------------------- | :-------------------------- |
| `id`         | `UUID`      | `PRIMARY KEY`                                    | Workspace identifier        |
| `name`       | `TEXT`      | `NOT NULL`                                       | Workspace name              |
| `slug`       | `TEXT`      | `NOT NULL`, `UNIQUE`                             | URL slug (e.g. `acme-corp`) |
| `creator_id` | `UUID`      | `NOT NULL`, `FK -> users(id) ON DELETE RESTRICT` | Workspace creator           |
| `created_at` | `TIMESTAMP` | `DEFAULT CURRENT_TIMESTAMP`                      | Creation timestamp          |
| `updated_at` | `TIMESTAMP` | `ON UPDATE CURRENT_TIMESTAMP`                    | Last update timestamp       |

---

### `workspace_members`

Associates users with workspaces and defines their role.

| Column         | Type            | Constraints                              | Description                          |
| :------------- | :-------------- | :--------------------------------------- | :----------------------------------- |
| `workspace_id` | `UUID`          | `FK -> workspaces(id) ON DELETE CASCADE` | Workspace reference                  |
| `user_id`      | `UUID`          | `FK -> users(id) ON DELETE CASCADE`      | User reference                       |
| `role`         | `WorkspaceRole` | `DEFAULT 'MEMBER'`                       | `OWNER`, `ADMIN`, `MEMBER`, `VIEWER` |
| `joined_at`    | `TIMESTAMP`     | `DEFAULT CURRENT_TIMESTAMP`              | Membership join date                 |

**Primary Key & Constraints**:

- `PRIMARY KEY (workspace_id, user_id)`: Prevents duplicate memberships.
- Referenced by `project_members(workspace_id, user_id)` and `task_assignees(workspace_id, user_id)`.

---

### `workspace_invitations`

Pending workspace invitations sent via email.

| Column         | Type               | Constraints                              | Description                                             |
| :------------- | :----------------- | :--------------------------------------- | :------------------------------------------------------ |
| `id`           | `UUID`             | `PRIMARY KEY`                            | Invitation identifier                                   |
| `workspace_id` | `UUID`             | `FK -> workspaces(id) ON DELETE CASCADE` | Workspace reference                                     |
| `email`        | `TEXT`             | `NOT NULL`                               | Invited email (normalized)                              |
| `role`         | `WorkspaceRole`    | `DEFAULT 'MEMBER'`                       | Granted role upon acceptance                            |
| `token_hash`   | `TEXT`             | `NOT NULL`, `UNIQUE`                     | Secure invitation token hash                            |
| `status`       | `InvitationStatus` | `DEFAULT 'PENDING'`                      | `PENDING`, `ACCEPTED`, `DECLINED`, `REVOKED`, `EXPIRED` |
| `inviter_id`   | `UUID`             | `FK -> users(id) ON DELETE RESTRICT`     | Inviter reference                                       |
| `expires_at`   | `TIMESTAMP`        | `NOT NULL`                               | Token expiry timestamp                                  |
| `accepted_at`  | `TIMESTAMP`        | `NULLABLE`                               | Acceptance timestamp                                    |

**Indexes & Constraints**:

- `workspace_invitations_active_idx`: Partial unique index `UNIQUE (workspace_id, LOWER(email)) WHERE status = 'PENDING'`.

---

## 3. Project Models

### `projects`

Tenant-scoped project container.

| Column          | Type            | Constraints                              | Description                             |
| :-------------- | :-------------- | :--------------------------------------- | :-------------------------------------- |
| `id`            | `UUID`          | `PRIMARY KEY`                            | Project identifier                      |
| `workspace_id`  | `UUID`          | `FK -> workspaces(id) ON DELETE CASCADE` | Owning workspace                        |
| `name`          | `TEXT`          | `NOT NULL`                               | Project name                            |
| `key`           | `TEXT`          | `NOT NULL`                               | Project prefix key (e.g. `CORE`, `APP`) |
| `description`   | `TEXT`          | `NULLABLE`                               | Project description                     |
| `status`        | `ProjectStatus` | `DEFAULT 'ACTIVE'`                       | `ACTIVE`, `ARCHIVED`, `COMPLETED`       |
| `task_sequence` | `INTEGER`       | `NOT NULL`, `DEFAULT 0`                  | Atomic task counter                     |
| `creator_id`    | `UUID`          | `FK -> users(id) ON DELETE RESTRICT`     | Project creator                         |

**Constraints & Indexes**:

- `UNIQUE (workspace_id, key)`: Project key is unique per workspace, allowing identical keys across different tenants.
- `UNIQUE (workspace_id, id)`: Composite unique key required for composite foreign key references from tasks and members.
- `projects_task_sequence_non_negative`: Check constraint `CHECK (task_sequence >= 0)`.

---

### `project_members`

Project-level role assignment.

| Column         | Type                | Constraints             | Description                     |
| :------------- | :------------------ | :---------------------- | :------------------------------ |
| `id`           | `UUID`              | `PRIMARY KEY`           | Project member identifier       |
| `workspace_id` | `UUID`              | `NOT NULL`              | Workspace reference             |
| `project_id`   | `UUID`              | `NOT NULL`              | Project reference               |
| `user_id`      | `UUID`              | `NOT NULL`              | User reference                  |
| `role`         | `ProjectMemberRole` | `DEFAULT 'CONTRIBUTOR'` | `LEAD`, `CONTRIBUTOR`, `VIEWER` |

**Foreign Keys & Constraints**:

- `FK (workspace_id, project_id) -> projects(workspace_id, id) ON DELETE CASCADE`
- `FK (workspace_id, user_id) -> workspace_members(workspace_id, user_id) ON DELETE CASCADE`
- `UNIQUE (project_id, user_id)`

---

## 4. Task Management Models

### `tasks`

Core task model.

| Column         | Type               | Constraints                          | Description                                             |
| :------------- | :----------------- | :----------------------------------- | :------------------------------------------------------ |
| `id`           | `UUID`             | `PRIMARY KEY`                        | Task identifier                                         |
| `workspace_id` | `UUID`             | `NOT NULL`                           | Workspace reference                                     |
| `project_id`   | `UUID`             | `NOT NULL`                           | Project reference                                       |
| `task_number`  | `INTEGER`          | `NOT NULL`                           | Sequential task number within project                   |
| `key`          | `TEXT`             | `NOT NULL`                           | Formatted key (e.g. `CORE-1`)                           |
| `title`        | `TEXT`             | `NOT NULL`                           | Task title                                              |
| `description`  | `TEXT`             | `NULLABLE`                           | Rich description                                        |
| `status`       | `TaskStatus`       | `DEFAULT 'TODO'`                     | `TODO`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`, `CANCELLED` |
| `priority`     | `TaskPriority`     | `DEFAULT 'MEDIUM'`                   | `LOW`, `MEDIUM`, `HIGH`, `URGENT`                       |
| `reporter_id`  | `UUID`             | `FK -> users(id) ON DELETE RESTRICT` | Task creator/reporter                                   |
| `due_date`     | `TIMESTAMP`        | `NULLABLE`                           | Task due date                                           |
| `position`     | `DOUBLE PRECISION` | `DEFAULT 0`                          | Fractional position for drag-and-drop                   |

**Constraints & Indexes**:

- `FK (workspace_id, project_id) -> projects(workspace_id, id) ON DELETE CASCADE`
- `UNIQUE (workspace_id, id)`
- `UNIQUE (project_id, task_number)`
- `UNIQUE (project_id, key)`
- `tasks_position_non_negative`: `CHECK (position >= 0)`
- `tasks_task_number_positive`: `CHECK (task_number > 0)`

---

### `task_assignees`

Assigns users to tasks within the tenant boundary.

| Column         | Type        | Constraints                 | Description          |
| :------------- | :---------- | :-------------------------- | :------------------- |
| `workspace_id` | `UUID`      | `NOT NULL`                  | Workspace reference  |
| `task_id`      | `UUID`      | `NOT NULL`                  | Task reference       |
| `user_id`      | `UUID`      | `NOT NULL`                  | User reference       |
| `assigned_at`  | `TIMESTAMP` | `DEFAULT CURRENT_TIMESTAMP` | Assignment timestamp |

**Foreign Keys & Constraints**:

- `PRIMARY KEY (task_id, user_id)`
- `FK (workspace_id, task_id) -> tasks(workspace_id, id) ON DELETE CASCADE`
- `FK (workspace_id, user_id) -> workspace_members(workspace_id, user_id) ON DELETE CASCADE`

---

### `subtasks`

Lightweight checklist item attached to a task.

| Column         | Type               | Constraints     | Description           |
| :------------- | :----------------- | :-------------- | :-------------------- |
| `id`           | `UUID`             | `PRIMARY KEY`   | Subtask identifier    |
| `workspace_id` | `UUID`             | `NOT NULL`      | Workspace reference   |
| `task_id`      | `UUID`             | `NOT NULL`      | Parent task reference |
| `title`        | `TEXT`             | `NOT NULL`      | Checklist item title  |
| `is_completed` | `BOOLEAN`          | `DEFAULT false` | Completion flag       |
| `position`     | `DOUBLE PRECISION` | `DEFAULT 0`     | Order index           |

**Constraints**:

- `FK (workspace_id, task_id) -> tasks(workspace_id, id) ON DELETE CASCADE`
- `subtasks_position_non_negative`: `CHECK (position >= 0)`

---

## 5. Collaboration & Audit Models

### `task_comments`

Discussion comments on tasks.

- `FK (workspace_id, task_id) -> tasks(workspace_id, id) ON DELETE CASCADE`
- `FK (author_id) -> users(id) ON DELETE RESTRICT`

### `task_activities`

Structured audit log of task mutations.

- `FK (workspace_id, task_id) -> tasks(workspace_id, id) ON DELETE CASCADE`
- `FK (actor_id) -> users(id) ON DELETE SET NULL`
- `metadata JSONB DEFAULT '{}'` (contains old/new state values; zero credentials or tokens)

### `attachments`

Metadata for task file attachments.

- `FK (workspace_id, task_id) -> tasks(workspace_id, id) ON DELETE CASCADE`
- `storage_key TEXT UNIQUE` (object storage identifier)
- `attachments_file_size_positive`: `CHECK (file_size > 0)`

### `notifications`

In-app user notifications.

- `FK (recipient_id) -> users(id) ON DELETE CASCADE`
- Indexed on `(recipient_id, read_at)` and `(recipient_id, created_at)`
