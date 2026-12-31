#!/bin/bash
# Runs on the Dell and says by ntfy when the Mac stops answering, and when it is
# back. The Mac hosts Grafana and Uptime Kuma, so it cannot report this itself.
# Says nothing while the Dell cannot reach the router either: that is the Dell's
# problem or the house's, and healthchecks.io covers it.
# See docs/monitoring.md, "Network watchdog".
set -uo pipefail

: "${NTFY_TOPIC:?Set NTFY_TOPIC (in /etc/homelab-peer-watch.env)}"
NTFY_URL=${NTFY_URL:-https://ntfy.sh}
PEER=${PEER:-192.168.68.114}
GATEWAY=${GATEWAY:-192.168.68.1}
ALERT_AFTER=${ALERT_AFTER:-5}
STATE_DIR=${STATE_DIR:-/var/lib/homelab-peer-watch}

mkdir -p "$STATE_DIR"
fails=$(cat "$STATE_DIR/fails" 2>/dev/null || echo 0)

up() { ping -c 3 -W 2 -q "$1" >/dev/null 2>&1; }
notify() { # <title> <priority> <message>
  curl -fsS -m 10 -o /dev/null -H "Title: $1" -H "Priority: $2" -d "$3" "$NTFY_URL/$NTFY_TOPIC"
}

if up "$PEER"; then
  # The flag stays until the message is really sent, so it is retried.
  if [ -e "$STATE_DIR/alerted" ]; then
    notify "Mac is back" default "The Mac answers again." && rm -f "$STATE_DIR/alerted"
  fi
  echo 0 > "$STATE_DIR/fails"
  exit 0
fi
up "$GATEWAY" || exit 0
fails=$((fails + 1))
echo "$fails" > "$STATE_DIR/fails"
if [ "$fails" -ge "$ALERT_AFTER" ] && [ ! -e "$STATE_DIR/alerted" ]; then
  notify "Mac is unreachable" high \
    "The Dell cannot reach the Mac. It should reset its adapter or restart by itself; if no 'back' message follows within 30 minutes, it needs a person." \
    && touch "$STATE_DIR/alerted"
fi
