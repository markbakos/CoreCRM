#!/usr/bin/env bash
# Writes a compressed copy of the whole CoreCRM database to ./backups/.
#   ./backup.sh                 create backups/corecrm-<date>.sql.gz
# Restore with ./restore.sh <file>. Keep copies somewhere other than this machine.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups
umask 077
file="backups/corecrm-$(date -u +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T db pg_dump -U corecrm -d corecrm --no-owner --clean --if-exists | gzip > "$file.partial"
gzip -t "$file.partial"
mv "$file.partial" "$file"
echo "Backup written: $file"
