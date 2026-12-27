-- Slack alerts. The worker sends each new incident at or above the project's min_severity to the
-- project's Slack incoming webhook, once. The webhook URL is a secret: stored AES-256-GCM
-- encrypted under WEBHOOK_SECRETS_KEY, never shown again after it is saved.
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS notify_attempts INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_incidents_pending_notify ON incidents (project_id, first_seen) WHERE notified_at IS NULL;

CREATE TABLE IF NOT EXISTS project_alert_settings (
  project_id               TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
  slack_webhook_encrypted  TEXT,
  slack_webhook_hint       TEXT,        -- last 4 characters, to recognise it
  min_severity             TEXT NOT NULL DEFAULT 'high' CHECK (min_severity IN ('medium', 'high', 'critical')),
  enabled                  BOOLEAN NOT NULL DEFAULT false,
  enabled_at               TIMESTAMPTZ, -- only incidents first seen after this are sent
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by               TEXT NOT NULL
);

ALTER TABLE project_alert_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_alert_settings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_isolation ON project_alert_settings;
CREATE POLICY project_isolation ON project_alert_settings
  USING (project_id = current_setting('app.project_id', true))
  WITH CHECK (project_id = current_setting('app.project_id', true));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'signaldoctor_app') THEN
    GRANT SELECT, INSERT, UPDATE ON project_alert_settings TO signaldoctor_app;
  END IF;
END $$;
