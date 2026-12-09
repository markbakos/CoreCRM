#!/usr/bin/env bash
# Starts CoreCRM with Docker, creating its private settings on the first run.
#   ./install.sh                       run on this computer at http://localhost:3000
#   ./install.sh --domain crm.acme.com run on a server with automatic HTTPS for your domain
# Safe to run again: existing settings are kept and the app is updated and restarted.
set -euo pipefail
cd "$(dirname "$0")"

domain=""
port="${CORECRM_PORT:-3000}"
while [ $# -gt 0 ]; do
  case "$1" in
    --domain) domain="${2:-}"; shift 2 ;;
    --port) port="${2:-}"; shift 2 ;;
    -h|--help) sed -n 2,6p "$0"; exit 0 ;;
    *) echo "Unknown option: $1 (try --help)" >&2; exit 2 ;;
  esac
done

fail() { echo "Problem: $1" >&2; exit 1; }
command -v docker >/dev/null 2>&1 || fail "Docker is not installed. Install it from https://docs.docker.com/get-docker/ and run this again."
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 is missing. Update Docker and run this again."
docker info >/dev/null 2>&1 || fail "Docker is installed but not running, or you lack permission to use it."
case "$port" in ''|*[!0-9]*) fail "--port must be a number." ;; esac
if [ -n "$domain" ]; then
  printf '%s' "$domain" | grep -Eq '^([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$' \
    || fail "'$domain' does not look like a domain name, for example crm.example.com."
fi

random() { LC_ALL=C tr -dc 'a-f0-9' < /dev/urandom | head -c 64; }
set_default() { # key value: append to .env only when the key is missing
  grep -q "^$1=" .env || printf '%s=%s\n' "$1" "$2" >> .env
}
umask 077
touch .env
chmod 600 .env
set_default POSTGRES_PASSWORD "$(random)"
set_default AUTH_SECRET "$(random)"
if [ -n "$domain" ]; then
  set_default APP_ORIGIN "https://$domain"
  set_default CORECRM_DOMAIN "$domain"
  files=(-f compose.yaml -f compose.domain.yaml)
else
  set_default APP_ORIGIN "http://localhost:$port"
  set_default CORECRM_PORT "$port"
  files=(-f compose.yaml)
fi
[ -n "${CORECRM_EXTRA_COMPOSE:-}" ] && files+=(-f "$CORECRM_EXTRA_COMPOSE") # optional advanced overrides
origin="$(grep '^APP_ORIGIN=' .env | cut -d= -f2-)"

echo "Building and starting CoreCRM (the first time takes a few minutes)..."
docker compose "${files[@]}" up -d --build --wait --wait-timeout 300 \
  || { docker compose "${files[@]}" logs --tail 30 app >&2; fail "CoreCRM did not become healthy. The log above shows why."; }

state="$(docker compose "${files[@]}" exec -T app node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(r=>r.json()).then(j=>console.log(j.setup))" 2>/dev/null || true)"
code=""
if [ "$state" = "pending" ]; then
  code="$(docker compose "${files[@]}" logs app 2>/dev/null | grep -o 'Setup code: [0-9a-f-]*' | tail -1 | cut -d' ' -f3 || true)"
fi
echo
echo "CoreCRM is running at: $origin"
if [ -n "$code" ]; then
  echo "Open it to finish setup. Setup code: $code"
else
  echo "Setup is already complete. Sign in at the address above."
fi
[ -n "$domain" ] && echo "HTTPS is issued automatically once $domain points at this server and ports 80 and 443 are open."
echo "Back up with ./backup.sh. Settings are in .env, keep that file private."
