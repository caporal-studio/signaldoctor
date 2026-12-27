-- Tracking plans edited in the dashboard. A stored plan replaces the file-based plan for its
-- project (TRACKING_PLAN_DIR/<id>.yaml, then the shared signaldoctor.yaml); collector and worker
-- pick up a change within PLAN_REFRESH_MS, with no restart. Every save is kept in the history.
CREATE TABLE IF NOT EXISTS project_plans (
  project_id  TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
  yaml        TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_plan_history (
  id          BIGSERIAL PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  yaml        TEXT NOT NULL,
  saved_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  saved_by    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plan_history_project ON project_plan_history (project_id, saved_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['project_plans', 'project_plan_history'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS project_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY project_isolation ON %I USING (project_id = current_setting(''app.project_id'', true)) '
      'WITH CHECK (project_id = current_setting(''app.project_id'', true))', t);
  END LOOP;
END $$;

-- Grants for the app role, when it already exists (new volumes create it later, in 099_app_role.sh; the
-- role script grants these tables too).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'signaldoctor_app') THEN
    GRANT SELECT, INSERT, UPDATE ON project_plans TO signaldoctor_app;
    GRANT SELECT, INSERT ON project_plan_history TO signaldoctor_app;
    GRANT USAGE, SELECT ON SEQUENCE project_plan_history_id_seq TO signaldoctor_app;
  END IF;
END $$;
