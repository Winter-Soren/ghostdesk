#!/bin/sh
# One command for the demo: the CEO daemon and the Watch Command console, then the browser. Ctrl-C stops both.
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "up: no .env here (cp .env.example .env and fill the three secrets)" >&2; exit 1; }
WEB_PORT=${WEB_PORT:-3000}
DAEMON_PORT=${CEO_DAEMON_PORT:-$(sed -n 's/^CEO_DAEMON_PORT=//p' .env)}
# SCRATCH=1 (pnpm start:scratch): a new state db and a new HCS topic, so genesis starts a firm that never ran.
# The old db stays on disk; only this run uses the new one.
if [ "${SCRATCH:-}" = 1 ]; then
  GHOSTDESK_DB_PATH="data/scratch-$(date +%Y%m%d-%H%M%S).db"
  GHOSTDESK_SCRATCH=1
  export GHOSTDESK_DB_PATH GHOSTDESK_SCRATCH
  echo "up: scratch run: fresh db $GHOSTDESK_DB_PATH and a new HCS topic"
fi
# Stop everything this script started (the whole process group), however it exits.
trap 'trap - EXIT INT TERM; kill 0' EXIT INT TERM

pnpm --filter @ghostdesk/ceo-daemon start &
# The console only reads its own folder's env files, so hand it the root .env.
(set -a; . ./.env; set +a; exec pnpm --filter web exec next dev -p "$WEB_PORT") &

wait_for() {
  i=0
  until curl -sf -o /dev/null "$1"; do
    i=$((i + 1))
    [ "$i" -le 120 ] || { echo "up: $2 did not answer at $1 within 120 s" >&2; exit 1; }
    sleep 1
  done
}
wait_for "http://localhost:$DAEMON_PORT/health" "ceo-daemon"
wait_for "http://localhost:$WEB_PORT" "the console"

url="http://localhost:$WEB_PORT"
echo "up: daemon on :$DAEMON_PORT, console at $url (Ctrl-C stops both)"
if command -v open >/dev/null; then
  open "$url" 2>/dev/null || echo "up: open $url in your browser"
elif command -v xdg-open >/dev/null; then
  xdg-open "$url" 2>/dev/null || echo "up: open $url in your browser"
fi
wait
