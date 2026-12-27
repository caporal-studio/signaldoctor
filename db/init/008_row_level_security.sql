-- Row-level security: a second wall between projects, under the WHERE project_id = ... that
-- every query already has. The application sets app.project_id at the start of each
-- transaction (worker: scoped(), dashboard: scopedQuery()); rows of any other project are then
-- invisible and cannot be written. Without the setting, no rows are visible (fail closed).
--
-- RLS does not apply to superusers or roles with BYPASSRLS, and the Docker image's
-- POSTGRES_USER is a superuser. For the wall to hold, the app must connect as a separate
-- non-privileged role: see db/init/roles/app_role.sql and docs/MULTI_PROJECT.md.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'events', 'incidents', 'reconciliations', 'project_settings', 'discovered_events',
    'field_stats', 'hourly_event_counts', 'volume_baseline', 'event_destinations'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS project_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY project_isolation ON %I USING (project_id = current_setting(''app.project_id'', true)) '
      'WITH CHECK (project_id = current_setting(''app.project_id'', true))', t);
  END LOOP;
END $$;
