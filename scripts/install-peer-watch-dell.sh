#!/bin/bash
# Installs the Mac watcher on the Dell (run once, with sudo). First create
# /etc/homelab-peer-watch.env with NTFY_TOPIC=..., mode 600.
# Safe to run again. See docs/monitoring.md.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo" >&2; exit 1; }
[ -r /etc/homelab-peer-watch.env ] || { echo "Missing /etc/homelab-peer-watch.env" >&2; exit 1; }

REPO=${REPO:-/DATA/Infrastructure/homelab}
install -m 644 "$REPO/scripts/peer-watch/homelab-peer-watch.service" \
  "$REPO/scripts/peer-watch/homelab-peer-watch.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now homelab-peer-watch.timer
systemctl list-timers 'homelab-peer-watch*' --no-pager
