-- =============================================================================
-- TaskFlow 2.0 — Database Role Rollback Script
-- STATUS: PENDING AUTHORIZATION — EMERGENCY RECOVERY ONLY
-- =============================================================================
-- Purpose:
-- Reverts database ownership to postgres superuser, revokes custom role grants,
-- drops default privileges, and safely cleans up roles.
-- =============================================================================

\set ON_ERROR_STOP on

BEGIN;

-- 1. Revert ownership of all tables and sequences back to postgres
DO $$
DECLARE
  tbl record;
  seq record;
BEGIN
  FOR tbl IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO postgres;', tbl.tablename);
  END LOOP;

  FOR seq IN
    SELECT sequencename FROM pg_sequences WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER SEQUENCE public.%I OWNER TO postgres;', seq.sequencename);
  END LOOP;
END $$;

-- 2. Revoke default privileges configured for taskflow_migrator
ALTER DEFAULT PRIVILEGES FOR ROLE taskflow_migrator IN SCHEMA public
  REVOKE ALL ON TABLES FROM taskflow_app;

ALTER DEFAULT PRIVILEGES FOR ROLE taskflow_migrator IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM taskflow_app;

-- 3. Revoke all privileges on public tables and sequences from taskflow_app
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM taskflow_app;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM taskflow_app;

-- 4. Revoke schema privileges
REVOKE ALL ON SCHEMA public FROM taskflow_app;
REVOKE ALL ON SCHEMA public FROM taskflow_migrator;

-- 5. Terminate any active connections holding these roles
SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE usename IN ('taskflow_app', 'taskflow_migrator')
  AND pid <> pg_backend_pid();

-- 6. Drop the roles
DROP ROLE IF EXISTS taskflow_app;
DROP ROLE IF EXISTS taskflow_migrator;

COMMIT;
