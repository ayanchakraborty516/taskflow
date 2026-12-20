# TaskFlow 2.0 — Migration Strategy & Disaster Recovery

## 1. Prisma 7 Migration Architecture

In Prisma ORM 7, migration workflows are governed by `prisma.config.ts` and tracked in the `_prisma_migrations` table inside each PostgreSQL database.

```typescript
// server/prisma.config.ts
import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
```

---

## 2. Standard Migration Workflow

### Step 1: Schema Modification & Generation

When schema changes are proposed:

1. Update `server/prisma/schema.prisma`.
2. Generate the migration SQL file without immediately applying it:
   ```bash
   npx prisma migrate dev --create-only --name <descriptive_name>
   ```
3. Review the generated `migration.sql`.
4. Append any custom PostgreSQL constraints, triggers, or partial indexes that Prisma cannot represent natively (e.g. check constraints, partial unique indexes).

### Step 2: Local Application & Verification

Apply the migration to the local development database (`taskflow_v2_dev`):

```bash
npx prisma migrate dev
```

Regenerate the Prisma Client:

```bash
npx prisma generate
```

### Step 3: CI/CD & Test Deployment

In automated pipelines and against disposable test databases (`taskflow_v2_test`):

```bash
DATABASE_URL=$TEST_DATABASE_URL npx prisma migrate deploy
```

_Note: `prisma migrate deploy` executes only unapplied migrations without prompting for interactive confirmation._

---

## 3. Strict Database Safety Rules

The following actions are strictly prohibited in TaskFlow 2.0 development and production operations:

1. **NEVER run `prisma migrate reset`** in shared, staging, or production environments. It drops the database schema and deletes all data.
2. **NEVER run `prisma db push --force-reset`**. Schema changes must always produce tracked SQL migration artifacts.
3. **NEVER run `DROP DATABASE`** on existing PostgreSQL clusters.
4. **NEVER import legacy databases** or bypass migration history.

---

## 4. Rollback & Disaster Recovery Procedures

### The Fallacy of "Automatic Down-Migrations"

Relational schema migrations that alter column types, split tables, or delete data cannot simply be "reversed" with an automated script without risking catastrophic data corruption.

### Recommended Recovery Paths

#### Path A: Forward Migration (Preferred)

In 95% of production incidents, the safest recovery is generating a new forward migration that reverses the unintended schema alteration or restores missing constraints.

```bash
npx prisma migrate dev --create-only --name revert_unintended_change
```

#### Path B: Point-in-Time Database Restore

If a migration corrupts production data:

1. Disconnect the application server to prevent ongoing writes:
   ```bash
   # Stop application services
   ```
2. Restore from the most recent verified logical backup:
   ```bash
   pg_restore -h localhost -p 5432 -U postgres -d taskflow_v2_dev backup_pre_migration.dump
   ```
3. Mark the failed migration as rolled back in the migration log:
   ```bash
   npx prisma migrate resolve --rolled-back "20261116143519_init_database_foundation"
   ```

---

## 5. Migration History for Phase 2

- **Migration**: `20261116143519_init_database_foundation`
  - Creates all 15 core multi-tenant tables.
  - Establishes composite foreign keys (`[workspace_id, project_id]`, `[workspace_id, task_id]`, `[workspace_id, user_id]`).
  - Creates functional index `users_email_lower_idx` for case-insensitive email uniqueness.
  - Creates partial index `workspace_invitations_active_idx` for pending invitations.
  - Adds check constraints for non-negative task sequence, position, and positive file size.
