-- Generic reconciliation: the existing order_id column now holds the configurable match key.
-- Add JSONB columns to store each side's compared fields (replacing the numeric-only
-- backend_value/browser_value, which remain nullable and unused for backward tolerance).
ALTER TABLE reconciliations ADD COLUMN IF NOT EXISTS backend_fields JSONB;
ALTER TABLE reconciliations ADD COLUMN IF NOT EXISTS browser_fields JSONB;
ALTER TABLE reconciliations ADD COLUMN IF NOT EXISTS event_name TEXT;

-- discovered_events: event_names seen but not declared in the plan, with observed fields.
CREATE TABLE IF NOT EXISTS discovered_events (
  project_id     TEXT NOT NULL,
  event_name     TEXT NOT NULL,
  observed_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  count          BIGINT NOT NULL DEFAULT 0,
  first_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, event_name)
);
