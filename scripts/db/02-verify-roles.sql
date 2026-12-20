-- =============================================================================
-- TaskFlow 2.0 — Database Role Verification Queries
-- Purpose:
-- Validates role flags, object ownership, grant boundaries, and default privileges.
-- =============================================================================

-- 1. VERIFY ROLE ATTRIBUTES (Must show NO SUPERUSER, NO CREATEDB, NO BYPASSRLS)
SELECT
  rolname,
  rolcanlogin,
  rolsuper,
  rolcreaterole,
  rolcreatedb,
  rolbypassrls,
  rolreplication
FROM pg_roles
WHERE rolname IN ('taskflow_app', 'taskflow_migrator')
ORDER BY rolname;

-- 2. VERIFY SCHEMA PERMISSIONS
SELECT
  n.nspname AS schema_name,
  r.rolname AS grantee,
  p.perm AS privilege_type
FROM pg_namespace n
CROSS JOIN pg_roles r
CROSS JOIN LATERAL (
  VALUES
    ('USAGE', has_schema_privilege(r.rolname, n.nspname, 'USAGE')),
    ('CREATE', has_schema_privilege(r.rolname, n.nspname, 'CREATE'))
) p(perm, has_priv)
WHERE n.nspname = 'public'
  AND r.rolname IN ('taskflow_app', 'taskflow_migrator')
  AND p.has_priv = true
ORDER BY r.rolname, p.perm;

-- 3. VERIFY TABLE OWNERSHIP (taskflow_migrator must own all public tables)
SELECT
  schemaname,
  tablename,
  tableowner
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 4. VERIFY TABLE PRIVILEGES FOR taskflow_app (Must have SELECT/INSERT/UPDATE/DELETE, NO TRUNCATE)
SELECT
  table_name,
  privilege_type
FROM information_schema.role_table_grants
WHERE grantee = 'taskflow_app'
  AND table_schema = 'public'
ORDER BY table_name, privilege_type;

-- 5. VERIFY DEFAULT PRIVILEGES (Check that taskflow_migrator automatically grants to taskflow_app)
SELECT
  r.rolname AS grantor,
  d.defaclobjtype AS object_type,
  d.defaclacl AS default_permissions
FROM pg_default_acl d
JOIN pg_roles r ON d.defaclrole = r.oid
WHERE r.rolname = 'taskflow_migrator';
