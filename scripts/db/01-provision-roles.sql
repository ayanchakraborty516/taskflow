-- =============================================================================
-- TaskFlow 2.0 — Production Database Role Provisioning Script
-- STATUS: PENDING AUTHORIZATION — DO NOT EXECUTE WITHOUT APPROVAL
-- =============================================================================
-- Purpose:
-- Establishes least-privilege security separation between application runtime (DML)
-- and migration execution (DDL).
--
-- Roles:
-- 1. taskflow_app: Runtime application role. NO DDL, NOBYPASSRLS, DML only.
-- 2. taskflow_migrator: Migration runner role. Table/Sequence owner, NOBYPASSRLS.
-- =============================================================================

\set ON_ERROR_STOP on

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. CREATE ROLES (Replace placeholder passwords before execution)
-- -----------------------------------------------------------------------------
-- Application runtime role
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'taskflow_app') THEN
    CREATE ROLE taskflow_app WITH
      LOGIN
      PASSWORD 'REPLACE_WITH_SECURE_VAULT_PASSWORD_APP'
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOBYPASSRLS
      NOREPLICATION;
  END IF;
END $$;

-- Migration / CI-CD runner role (NOBYPASSRLS by default)
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'taskflow_migrator') THEN
    CREATE ROLE taskflow_migrator WITH
      LOGIN
      PASSWORD 'REPLACE_WITH_SECURE_VAULT_PASSWORD_MIGRATOR'
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOBYPASSRLS
      NOREPLICATION;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. SCHEMA PRIVILEGES
-- -----------------------------------------------------------------------------
-- taskflow_migrator needs CREATE on public schema to create/alter tables and types
GRANT USAGE, CREATE ON SCHEMA public TO taskflow_migrator;

-- taskflow_app needs USAGE on public schema to query and execute DML
GRANT USAGE ON SCHEMA public TO taskflow_app;
REVOKE CREATE ON SCHEMA public FROM taskflow_app;

-- -----------------------------------------------------------------------------
-- 3. REASSIGN EXISTING OBJECT OWNERSHIP TO taskflow_migrator
-- (Required because PostgreSQL requires table ownership to execute ALTER TABLE DDL)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  tbl record;
  seq record;
BEGIN
  -- Reassign all tables in public schema to taskflow_migrator
  FOR tbl IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO taskflow_migrator;', tbl.tablename);
  END LOOP;

  -- Reassign all sequences in public schema to taskflow_migrator
  FOR seq IN
    SELECT sequencename FROM pg_sequences WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER SEQUENCE public.%I OWNER TO taskflow_migrator;', seq.sequencename);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 4. GRANT RUNTIME DML PRIVILEGES TO taskflow_app
-- -----------------------------------------------------------------------------
-- Grant SELECT, INSERT, UPDATE, DELETE on existing tables
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO taskflow_app;

-- Grant USAGE, SELECT on existing sequences (for auto-increment/default IDs)
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO taskflow_app;

-- Explicitly revoke TRUNCATE to prevent catastrophic runtime data erasure
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM taskflow_app;

-- -----------------------------------------------------------------------------
-- 5. CONFIGURE DEFAULT PRIVILEGES FOR FUTURE MIGRATION ARTIFACTS
-- -----------------------------------------------------------------------------
-- When taskflow_migrator creates new tables during migrations, automatically grant DML to taskflow_app
ALTER DEFAULT PRIVILEGES FOR ROLE taskflow_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO taskflow_app;

-- When taskflow_migrator creates new sequences, automatically grant USAGE to taskflow_app
ALTER DEFAULT PRIVILEGES FOR ROLE taskflow_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO taskflow_app;

-- Ensure TRUNCATE is never granted on future tables
ALTER DEFAULT PRIVILEGES FOR ROLE taskflow_migrator IN SCHEMA public
  REVOKE TRUNCATE ON TABLES FROM taskflow_app;

COMMIT;
