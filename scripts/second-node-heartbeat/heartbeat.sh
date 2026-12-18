#!/bin/bash
# Outside heartbeat for the second node: checks that this machine's key
# services answer, then pings healthchecks.io. If the pings stop (the Mac is
# down, or the house has lost power or internet), healthchecks.io alerts.
# A failed check is reported at once. Runs from homelab-heartbeat.timer.
# See docs/second-node.md, "Heartbeat".
set -uo pipefail

: "${HEARTBEAT_URL:?Set HEARTBEAT_URL (in /etc/homelab-heartbeat/heartbeat.env)}"
RETRY_WAIT=${RETRY_WAIT:-30}

http_ok() { # <name> <url>: any answer below 400 counts
  local code
  code=$(curl -s -o /dev/null -m 5 -w '%{http_code}' "$2") || code=000
  [ "$code" -ge 200 ] && [ "$code" -lt 400 ] || { echo "$1 answered $code"; return 1; }
}

dns_ok() {
  [ -n "$(dig +short +time=3 +tries=1 @127.0.0.1 example.com A 2>/dev/null)" ] \
    || { echo "AdGuard DNS gave no answer"; return 1; }
}

check_all() {
  local failed=0
  http_ok Prometheus http://localhost:9090/-/ready || failed=1
  http_ok Grafana http://localhost:3002/api/health || failed=1
  http_ok "Uptime Kuma" http://localhost:3001/ || failed=1
  http_ok "Home Assistant" http://localhost:8123/ || failed=1
  dns_ok || failed=1
  return $failed
}

# The nightly backup and auto-deploy stop containers on purpose for a moment.
busy() {
  systemctl is-active --quiet homelab-backup.service \
    || systemctl is-active --quiet homelab-deploy.service
}

ping_hc() { # [/fail] [message]
  curl -fsS -m 10 --retry 3 -o /dev/null --data-raw "${2:-}" "$HEARTBEAT_URL${1:-}"
}

if problems=$(check_all); then
  ping_hc || { echo "Could not reach healthchecks.io"; exit 1; }
  echo "All checks passed"
  exit 0
fi
# One retry, to ride out a restart or a slow answer.
sleep "$RETRY_WAIT"
if problems=$(check_all); then
  ping_hc || { echo "Could not reach healthchecks.io"; exit 1; }
  echo "All checks passed on the second try"
elif busy; then
  echo "Checks failed during a backup or deploy, so nothing was reported: $problems"
else
  echo "Checks failed: $problems"
  ping_hc /fail "$(uname -n): $problems" || echo "Could not reach healthchecks.io"
  exit 1
fi
