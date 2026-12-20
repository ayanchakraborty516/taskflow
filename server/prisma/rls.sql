-- =============================================================================
-- TaskFlow 2.0 — PostgreSQL Row-Level Security (RLS) Architecture Specification
-- Phase 2: Schema Foundation & RLS Blueprint
-- =============================================================================

-- 1. Restricted Application Runtime Role (Least Privilege)
-- This role has NO superuser, NO bypassrls, and NO DDL privileges.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taskflow_app') THEN
    CREATE ROLE taskflow_app WITH LOGIN PASSWORD 'synthetic_taskflow_app_local_pwd';
  END IF;
END $$;

-- Grant minimal permissions to runtime role
GRANT USAGE ON SCHEMA public TO taskflow_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO taskflow_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO taskflow_app;

-- 2. Enable Row-Level Security on Tenant-Scoped Tables
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_assignees ENABLE ROW LEVEL SECURITY;
ALTER TABLE subtasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE attachments ENABLE ROW LEVEL SECURITY;

-- 3. Tenant Isolation Policies
-- Evaluated against transaction-local session variable: `app.current_workspace_id`
-- Set dynamically on each authenticated transaction via:
-- SET LOCAL app.current_workspace_id = '<workspace_uuid>';

DROP POLICY IF EXISTS tenant_isolation_projects ON projects;
CREATE POLICY tenant_isolation_projects ON projects
  FOR ALL
  TO taskflow_app
  USING (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  );

DROP POLICY IF EXISTS tenant_isolation_project_members ON project_members;
CREATE POLICY tenant_isolation_project_members ON project_members
  FOR ALL
  TO taskflow_app
  USING (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  );

DROP POLICY IF EXISTS tenant_isolation_tasks ON tasks;
CREATE POLICY tenant_isolation_tasks ON tasks
  FOR ALL
  TO taskflow_app
  USING (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  );

DROP POLICY IF EXISTS tenant_isolation_task_assignees ON task_assignees;
CREATE POLICY tenant_isolation_task_assignees ON task_assignees
  FOR ALL
  TO taskflow_app
  USING (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  );

DROP POLICY IF EXISTS tenant_isolation_subtasks ON subtasks;
CREATE POLICY tenant_isolation_subtasks ON subtasks
  FOR ALL
  TO taskflow_app
  USING (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  );

DROP POLICY IF EXISTS tenant_isolation_task_comments ON task_comments;
CREATE POLICY tenant_isolation_task_comments ON task_comments
  FOR ALL
  TO taskflow_app
  USING (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  );

DROP POLICY IF EXISTS tenant_isolation_task_activities ON task_activities;
CREATE POLICY tenant_isolation_task_activities ON task_activities
  FOR ALL
  TO taskflow_app
  USING (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  );

DROP POLICY IF EXISTS tenant_isolation_attachments ON attachments;
CREATE POLICY tenant_isolation_attachments ON attachments
  FOR ALL
  TO taskflow_app
  USING (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
  );

