CREATE TABLE IF NOT EXISTS event_destinations (
  project_id   TEXT NOT NULL,
  event_name   TEXT NOT NULL,
  destination  TEXT NOT NULL,
  hour_start   TIMESTAMPTZ NOT NULL,
  count        BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, event_name, destination, hour_start)
);
CREATE INDEX IF NOT EXISTS idx_event_destinations_lookup
  ON event_destinations (project_id, event_name, hour_start);
