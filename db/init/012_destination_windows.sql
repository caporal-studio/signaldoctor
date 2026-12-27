-- Expected destinations: how many browser events of an event with expected_destinations arrived
-- per hour (the denominator; event_destinations already counts how many reached each tool).
CREATE TABLE IF NOT EXISTS destination_windows (
  project_id  TEXT NOT NULL,
  event_name  TEXT NOT NULL,
  hour_start  TIMESTAMPTZ NOT NULL,
  total       BIGINT NOT NULL DEFAULT 0,
  evaluated   BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (project_id, event_name, hour_start)
);
CREATE INDEX IF NOT EXISTS idx_destination_windows_eval ON destination_windows (project_id, evaluated, hour_start);

ALTER TABLE destination_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE destination_windows FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_isolation ON destination_windows;
CREATE POLICY project_isolation ON destination_windows
  USING (project_id = current_setting('app.project_id', true))
  WITH CHECK (project_id = current_setting('app.project_id', true));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'signaldoctor_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON destination_windows TO signaldoctor_app;
  END IF;
END $$;
