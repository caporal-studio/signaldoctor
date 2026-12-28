-- Non-privileged role the collector, worker and dashboard connect as, so row-level security
-- (db/init/008_row_level_security.sql) applies to them. Run once per database as the owner:
--   psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v app_password="$SIGNALDOCTOR_APP_PASSWORD" -f db/init/roles/app_role.sql
-- then point DATABASE_URL at postgres://signaldoctor_app:<password>@postgres:5432/<db>.
SELECT format('CREATE ROLE signaldoctor_app LOGIN PASSWORD %L NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'signaldoctor_app') \gexec
SELECT format('ALTER ROLE signaldoctor_app LOGIN PASSWORD %L NOSUPERUSER NOBYPASSRLS', :'app_password') \gexec

GRANT CONNECT ON DATABASE :"DBNAME" TO signaldoctor_app;
GRANT USAGE ON SCHEMA public TO signaldoctor_app;
-- Data tables: rows are limited by row-level security.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  events, incidents, reconciliations, project_settings, discovered_events,
  field_stats, hourly_event_counts, volume_baseline, event_destinations, destination_windows,
  destination_events
  TO signaldoctor_app;
-- Dashboard-edited plans: written by editors, history is append-only.
GRANT SELECT, INSERT, UPDATE ON project_plans TO signaldoctor_app;
GRANT SELECT, INSERT ON project_plan_history TO signaldoctor_app;
GRANT SELECT, INSERT, UPDATE ON project_alert_settings TO signaldoctor_app;
-- Credential tables: read-only lookups by token or secret hash; never written by the app.
GRANT SELECT ON projects, project_webhook_secrets TO signaldoctor_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO signaldoctor_app;
