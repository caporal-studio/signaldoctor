CREATE TABLE IF NOT EXISTS reconciliations (
  project_id        TEXT NOT NULL,
  order_id          TEXT NOT NULL,
  status            TEXT NOT NULL,
  backend_event_id  UUID,
  browser_event_id  UUID,
  backend_value     NUMERIC,
  browser_value     NUMERIC,
  first_seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  reconciled_at     TIMESTAMPTZ,
  PRIMARY KEY (project_id, order_id)
);

CREATE INDEX IF NOT EXISTS idx_reconciliations_status
  ON reconciliations (project_id, status, first_seen_at DESC);

CREATE TABLE IF NOT EXISTS project_settings (
  project_id                     TEXT PRIMARY KEY,
  backend_is_source_of_truth     BOOLEAN NOT NULL DEFAULT false,
  reconciliation_window_minutes  INTEGER NOT NULL DEFAULT 60,
  value_mismatch_tolerance       NUMERIC NOT NULL DEFAULT 0.01
);

-- Seed settings for the local dev project (matches projects seed in 001_init.sql).
INSERT INTO project_settings (project_id)
VALUES ('project_local')
ON CONFLICT (project_id) DO NOTHING;
