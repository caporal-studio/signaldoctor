CREATE TABLE IF NOT EXISTS projects (
  id          TEXT PRIMARY KEY,
  token       TEXT UNIQUE NOT NULL,
  name        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed a default project for local dev / 0.1 single-project mode.
INSERT INTO projects (id, token, name)
VALUES ('project_local', 'local-dev-token', 'Local Dev')
ON CONFLICT (id) DO NOTHING;

-- Events: partitioned by received_at so high volume stays manageable.
CREATE TABLE IF NOT EXISTS events (
  id           UUID NOT NULL DEFAULT gen_random_uuid(),
  project_id   TEXT NOT NULL,
  event_name   TEXT NOT NULL,
  event_type   TEXT,
  occurred_at  TIMESTAMPTZ,
  received_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  order_id     TEXT,
  payload      JSONB NOT NULL,
  PRIMARY KEY (id, received_at)
) PARTITION BY RANGE (received_at);

-- Default partition catches everything in 0.1; production adds monthly partitions.
CREATE TABLE IF NOT EXISTS events_default PARTITION OF events DEFAULT;

CREATE INDEX IF NOT EXISTS idx_events_project_received
  ON events (project_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_order
  ON events (project_id, order_id);

CREATE TABLE IF NOT EXISTS incidents (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  TEXT NOT NULL,
  event_id    UUID,
  check_name  TEXT NOT NULL,
  severity    TEXT NOT NULL,
  title       TEXT NOT NULL,
  evidence    JSONB NOT NULL DEFAULT '{}'::jsonb,
  status      TEXT NOT NULL DEFAULT 'open',
  first_seen  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_incidents_project_status
  ON incidents (project_id, status, last_seen DESC);
