CREATE TABLE IF NOT EXISTS field_stats (
  project_id    TEXT NOT NULL,
  event_name    TEXT NOT NULL,
  field         TEXT NOT NULL,
  window_start  TIMESTAMPTZ NOT NULL,
  total         BIGINT NOT NULL DEFAULT 0,
  missing       BIGINT NOT NULL DEFAULT 0,
  alerted       BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (project_id, event_name, field, window_start)
);

CREATE INDEX IF NOT EXISTS idx_field_stats_eval
  ON field_stats (project_id, alerted, window_start);
