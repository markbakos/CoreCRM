#!/bin/sh
set -eu

psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set ON_ERROR_STOP=1 <<'SQL'
\getenv app_password APP_DATABASE_PASSWORD
CREATE ROLE corecrm_app LOGIN PASSWORD :'app_password';
GRANT corecrm_runtime TO corecrm_app;
SQL
