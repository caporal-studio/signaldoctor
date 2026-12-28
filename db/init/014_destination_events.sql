-- One row per browser event that carries an event_id: the base event and, when it arrives, the
-- SDK's destination complement (which analytics tools the browser sent a request to around it).
-- Either side may arrive first; both are matched here by (project_id, event_id). Reception times
-- are the server's, never the browser's.
CREATE TABLE IF NOT EXISTS destination_events (
  project_id              TEXT NOT NULL,
  event_id                UUID NOT NULL,
  event_name              TEXT,
  hour_start              TIMESTAMPTZ,
  base_received_at        TIMESTAMPTZ,
  base_origin             TEXT,
  complement_received_at  TIMESTAMPTZ,
  complement_origin       TEXT,
  observed                TEXT[] NOT NULL DEFAULT '{}',
  ambiguous               TEXT[] NOT NULL DEFAULT '{}',
  partial                 BOOLEAN NOT NULL DEFAULT false,
  -- pending: waiting for the other side; applied: complement counted; ignored: complement refused
  state                   TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'applied', 'ignored')),
  ignored_reason          TEXT,
  extra_complements       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, event_id)
);
CREATE INDEX IF NOT EXISTS idx_destination_events_hour ON destination_events (project_id, event_name, hour_start);

-- Browser events that arrive with an event_id are counted here instead of destination_windows.total.
ALTER TABLE destination_windows ADD COLUMN IF NOT EXISTS correlated_total BIGINT NOT NULL DEFAULT 0;

ALTER TABLE destination_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE destination_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_isolation ON destination_events;
CREATE POLICY project_isolation ON destination_events
  USING (project_id = current_setting('app.project_id', true))
  WITH CHECK (project_id = current_setting('app.project_id', true));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'signaldoctor_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON destination_events TO signaldoctor_app;
  END IF;
END $$;
