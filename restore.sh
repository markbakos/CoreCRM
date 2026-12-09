#!/usr/bin/env bash
# Replaces the CoreCRM database with a backup made by ./backup.sh.
#   ./restore.sh backups/corecrm-20260101-120000.sql.gz
# Everything currently in CoreCRM is replaced. Add --yes to skip the question.
set -euo pipefail
cd "$(dirname "$0")"
file="${1:-}"
[ -n "$file" ] && [ -f "$file" ] || { echo "Usage: ./restore.sh <backup file> [--yes]" >&2; exit 2; }
gzip -t "$file" || { echo "That file is not a valid backup." >&2; exit 1; }
if [ "${2:-}" != "--yes" ]; then
  read -r -p "This replaces ALL current CoreCRM data with $file. Type yes to continue: " answer
  [ "$answer" = "yes" ] || { echo "Cancelled."; exit 1; }
fi
docker compose stop app >/dev/null
# The backup refers to this role; a brand new database does not have it yet.
docker compose exec -T db psql -U corecrm -d corecrm -v ON_ERROR_STOP=1 -q -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'corecrm_runtime') then create role corecrm_runtime nologin; end if; end \$\$" >/dev/null
gzip -dc "$file" | docker compose exec -T db psql -U corecrm -d corecrm -v ON_ERROR_STOP=1 -q --single-transaction >/dev/null
docker compose up -d --wait app
echo "Restored from $file."
