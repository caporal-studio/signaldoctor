CREATE TABLE IF NOT EXISTS hourly_event_counts (
  project_id  TEXT NOT NULL,
  event_name  TEXT NOT NULL,
  hour_start  TIMESTAMPTZ NOT NULL,
  count       BIGINT NOT NULL DEFAULT 0,
  evaluated   BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (project_id, event_name, hour_start)
);
CREATE INDEX IF NOT EXISTS idx_hourly_counts_eval
  ON hourly_event_counts (project_id, evaluated, hour_start);

CREATE TABLE IF NOT EXISTS volume_baseline (
  project_id    TEXT NOT NULL,
  event_name    TEXT NOT NULL,
  dow           SMALLINT NOT NULL,
  hour          SMALLINT NOT NULL,
  sample_count  BIGINT NOT NULL DEFAULT 0,
  avg_count     NUMERIC NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, event_name, dow, hour)
);
