#!/bin/sh
# Runs last (099) so every table already exists when the grants run.
# Creates the non-privileged application role on a fresh Docker volume when
# SIGNALDOCTOR_APP_PASSWORD is set (see db/init/roles/app_role.sql). Without it, nothing happens.
set -e
if [ -z "$SIGNALDOCTOR_APP_PASSWORD" ]; then
  echo "SIGNALDOCTOR_APP_PASSWORD not set: skipping signaldoctor_app role (row-level security will not apply to a superuser connection)"
  exit 0
fi
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -v app_password="$SIGNALDOCTOR_APP_PASSWORD" \
  -f /docker-entrypoint-initdb.d/roles/app_role.sql
