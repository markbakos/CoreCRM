#!/usr/bin/env bash
# Installs and starts CoreCRM with Docker. Nothing to configure.
#
#   ./install.sh                        run on this computer at http://localhost:3000
#   ./install.sh --domain crm.acme.com  run on a server with automatic HTTPS for your domain
#   ./install.sh --setup-code my-secret choose the code asked for at first sign-up (default: generated)
#   ./install.sh --check                only check that this machine is ready, change nothing
#
# Without a copy of the repository:
#   curl -fsSL https://raw.githubusercontent.com/markbakos/CoreCRM/main/install.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/markbakos/CoreCRM/main/install.sh | bash -s -- --domain crm.acme.com
#
# Safe to run again: existing settings and data are kept and the app is updated and restarted.
# The last lines are machine readable: CORECRM_STATUS, CORECRM_URL and CORECRM_SETUP_CODE.
set -euo pipefail

raw_base="${CORECRM_RAW:-https://raw.githubusercontent.com/markbakos/CoreCRM/main}"
domain=""
setup_code=""
port="${CORECRM_PORT:-3000}"
check_only=0
while [ $# -gt 0 ]; do
  case "$1" in
    --domain) domain="${2:-}"; shift 2 ;;
    --port) port="${2:-}"; shift 2 ;;
    --setup-code) setup_code="${2:-}"; shift 2 ;;
    --check) check_only=1; shift ;;
    -h|--help) sed -n 2,14p "$0" 2>/dev/null || true; exit 0 ;;
    *) echo "Unknown option: $1 (try --help)" >&2; exit 2 ;;
  esac
done

fail() { echo "CORECRM_STATUS=failed" >&2; echo "Problem: $1" >&2; exit 1; }

# Run without a copy of the repository: fetch the few files needed, then continue from that folder.
here="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
if [ -z "$here" ] || [ ! -f "$here/compose.yaml" ]; then
  target="${CORECRM_DIR:-$HOME/corecrm}"
  fetch() { # name destination
    if command -v curl >/dev/null 2>&1; then curl -fsSL "$raw_base/$1" -o "$2"
    elif command -v wget >/dev/null 2>&1; then wget -qO "$2" "$raw_base/$1"
    else fail "curl or wget is needed to download CoreCRM."; fi
  }
  mkdir -p "$target"
  echo "Downloading CoreCRM into $target ..."
  fetch compose.image.yaml "$target/compose.yaml" || fail "Could not download from $raw_base."
  for file in compose.domain.yaml install.sh backup.sh restore.sh; do
    fetch "$file" "$target/$file" || fail "Could not download $file from $raw_base."
  done
  chmod +x "$target/install.sh" "$target/backup.sh" "$target/restore.sh"
  args=()
  [ -n "$domain" ] && args+=(--domain "$domain")
  [ "$port" != "3000" ] && args+=(--port "$port")
  [ -n "$setup_code" ] && args+=(--setup-code "$setup_code")
  [ "$check_only" = 1 ] && args+=(--check)
  exec "$target/install.sh" ${args[@]+"${args[@]}"}
fi
cd "$here"

ok() { echo "  ok    $1"; }
bad() { echo "  FAIL  $1" >&2; problems=$((problems + 1)); }
problems=0

echo "Checking this machine..."
if command -v docker >/dev/null 2>&1; then ok "Docker is installed"; else bad "Docker is not installed. Install it from https://docs.docker.com/get-docker/"; fi
if docker compose version >/dev/null 2>&1; then ok "Docker Compose v2 is available"; else bad "Docker Compose v2 is missing. Update Docker."; fi
if docker info >/dev/null 2>&1; then ok "Docker is running and you may use it"; else bad "Docker is not running, or your user may not use it (try: sudo usermod -aG docker \$USER, then log in again)."; fi
case "$port" in ''|*[!0-9]*) bad "--port must be a number." ;; esac
if [ -n "$setup_code" ] && ! printf '%s' "$setup_code" | grep -Eq '^[A-Za-z0-9-]{8,64}$'; then
  bad "--setup-code must be 8 to 64 letters, digits or dashes."
fi
if [ -n "$domain" ]; then
  if printf '%s' "$domain" | grep -Eq '^([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$'; then
    ok "$domain looks like a domain name"
    resolved="$(getent hosts "$domain" 2>/dev/null | awk '{print $1}' | head -1 || true)"
    if [ -z "$resolved" ]; then
      echo "  warn  $domain does not resolve yet. Point its DNS A record at this server; HTTPS starts once it does." >&2
    else
      ok "$domain resolves to $resolved"
    fi
    for p in 80 443; do
      if command -v ss >/dev/null 2>&1 && ss -ltn "sport = :$p" 2>/dev/null | grep -q LISTEN; then
        if ! docker compose ps --format '{{.Service}}' 2>/dev/null | grep -q '^proxy$'; then
          bad "Port $p is already used by another program. Stop it, then run this again."
        fi
      fi
    done
  else
    bad "'$domain' does not look like a domain name, for example crm.example.com."
  fi
fi
[ "$problems" -eq 0 ] || fail "Fix the items marked FAIL above, then run this again."
if [ "$check_only" = 1 ]; then echo "CORECRM_STATUS=ready-to-install"; exit 0; fi

random() { LC_ALL=C tr -dc 'a-f0-9' < /dev/urandom | head -c 64; }
set_default() { # key value: append to .env only when the key is missing
  grep -q "^$1=" .env || printf '%s=%s\n' "$1" "$2" >> .env
}
umask 077
touch .env
chmod 600 .env
set_default POSTGRES_PASSWORD "$(random)"
set_default AUTH_SECRET "$(random)"
[ -n "$setup_code" ] && set_default SETUP_CODE "$setup_code"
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

# A copy with the source code builds its own image; otherwise the published image is downloaded.
if [ -f Dockerfile ]; then
  echo "Building and starting CoreCRM (the first time takes a few minutes)..."
  up=(up -d --build --wait --wait-timeout 300)
else
  echo "Downloading and starting CoreCRM..."
  up=(up -d --pull "${CORECRM_PULL:-always}" --wait --wait-timeout 300)
fi
docker compose "${files[@]}" "${up[@]}" \
  || { docker compose "${files[@]}" logs --tail 30 app >&2; fail "CoreCRM did not become healthy. The log above shows why."; }

state="$(docker compose "${files[@]}" exec -T app node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(r=>r.json()).then(j=>console.log(j.setup))" 2>/dev/null || true)"
code=""
if [ "$state" = "pending" ]; then
  code="$(docker compose "${files[@]}" logs app 2>/dev/null | grep -o 'Setup code: [0-9A-Za-z-]*' | tail -1 | cut -d' ' -f3 || true)"
fi
echo
echo "CoreCRM is running at: $origin"
if [ -n "$code" ]; then
  echo "Open it and enter the setup code to create your workspace: $code"
else
  echo "Setup is already complete. Sign in at the address above."
fi
[ -n "$domain" ] && echo "HTTPS is issued automatically once $domain points at this server and ports 80 and 443 are open."
echo "Back up with ./backup.sh. Settings are in .env in $(pwd); keep that file private."
echo
echo "CORECRM_STATUS=running"
echo "CORECRM_URL=$origin"
echo "CORECRM_SETUP_CODE=${code:-none}"
