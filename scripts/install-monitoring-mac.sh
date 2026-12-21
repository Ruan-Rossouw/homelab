#!/bin/bash
# Installs the monitoring timers on the Mac (run once, with sudo):
#   sudo bash scripts/install-monitoring-mac.sh
# - homelab-host-health.timer   restart/update/unit/container/disk-error metrics
# - homelab-digest.timer        the 07:40 "all quiet" message
# - homelab-restore-test.timer  the monthly Backblaze restore test
# - homelab-audit.timer        06:45 report of who used the public services
# - homelab-scan.timer         Sunday exposure check and image scan
# - homelab-remediate.timer    restarts containers that stay unhealthy
# - logind: the power key and a long press do nothing (the Mac was powered off
#   by a short key press on 2026-12-21). Holding it ~5 s still forces power off.
# Safe to run again. See docs/monitoring.md.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo" >&2; exit 1; }

REPO=${REPO:-/DATA/Infrastructure/homelab}
cd "$REPO/scripts"

install -m 644 host-health/homelab-host-health.service host-health/homelab-host-health.timer /etc/systemd/system/
install -m 644 daily-digest/homelab-digest.service daily-digest/homelab-digest.timer /etc/systemd/system/
install -m 644 second-node-backup/homelab-restore-test.service second-node-backup/homelab-restore-test.timer /etc/systemd/system/

install -m 644 access-audit/homelab-audit.service access-audit/homelab-audit.timer /etc/systemd/system/
install -m 644 security-scan/homelab-scan.service security-scan/homelab-scan.timer /etc/systemd/system/
install -m 644 auto-remediate/homelab-remediate.service auto-remediate/homelab-remediate.timer /etc/systemd/system/

install -d /etc/systemd/logind.conf.d
printf '[Login]\nHandlePowerKey=ignore\nHandlePowerKeyLongPress=ignore\n' > /etc/systemd/logind.conf.d/power-key.conf

systemctl daemon-reload
systemctl kill -s HUP systemd-logind
systemctl enable --now homelab-host-health.timer homelab-digest.timer homelab-restore-test.timer \
  homelab-audit.timer homelab-scan.timer homelab-remediate.timer
systemctl start homelab-host-health.service
echo "Installed. Next: sudo systemctl start homelab-restore-test.service  (about 5 minutes; then journalctl -u homelab-restore-test)"
systemctl list-timers 'homelab-*' --no-pager
