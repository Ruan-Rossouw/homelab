#!/bin/bash
# Writes the checks node-exporter can't make by itself to its textfile folder:
# a pending restart, waiting updates, failed systemd units, containers that
# should be running but aren't, disk link errors in the kernel log, and how
# long the Tailscale key has left. Grafana alerts on them (see the "Host
# Health" rules). Runs as root from homelab-host-health.timer on both
# machines. See docs/monitoring.md.
#
# HEALTH_IGNORE_CONTAINERS: space-separated names that are stopped on purpose.
# BACKREST_OPLOG: path to Backrest's oplog.sqlite (the Dell only).
set -uo pipefail

TEXTFILE_DIR=${TEXTFILE_DIR:-/DATA/Infrastructure/node-exporter/textfile_collector}
OUT=$TEXTFILE_DIR/homelab_host.prom
IGNORE=" ${HEALTH_IGNORE_CONTAINERS:-} "
tmp=$(mktemp "$OUT.XXXXXX")
trap 'rm -f "$tmp"' EXIT

metric() { # name help value
  printf '# HELP %s %s\n# TYPE %s gauge\n%s %s\n' "$1" "$2" "$1" "$1" "$3"
}

# Containers that should be up: stopped, restarting or unhealthy ones.
containers_down() {
  local name state status n=0
  while IFS='|' read -r name state status; do
    [ -n "$name" ] || continue
    case "$IGNORE" in *" $name "*) continue ;; esac
    if [ "$state" != running ] || [[ "$status" == *"(unhealthy)"* ]]; then
      n=$((n + 1))
    fi
  done < <(docker ps -a --format '{{.Names}}|{{.State}}|{{.Status}}' 2>/dev/null)
  echo "$n"
}

tailscale_expiry() { # epoch seconds, or nothing
  docker exec tailscale tailscale status --json 2>/dev/null | python3 -c '
import json, sys, datetime as d
k = json.load(sys.stdin)["Self"].get("KeyExpiry")
if k:
    print(int(d.datetime.fromisoformat(k.replace("Z", "+00:00")).timestamp()))
' 2>/dev/null
}

# Backrest keeps its history in a SQLite file. Status 3 is success, 4 is error.
# Prints "<last snapshot success, epoch s> <errors in the last 7 days>".
backrest_state() {
  local dir
  dir=$(mktemp -d) || return 1
  cp "$BACKREST_OPLOG"* "$dir"/ 2>/dev/null
  python3 -I - "$dir/$(basename "$BACKREST_OPLOG")" <<'PY'
import sqlite3, sys, time
c = sqlite3.connect("file:%s?mode=ro" % sys.argv[1], uri=True)
last = c.execute("select coalesce(max(start_time_ms),0) from operations where status=3 and snapshot_id != ''").fetchone()[0]
errs = c.execute("select count(*) from operations where status=4 and start_time_ms > ?", ((time.time() - 7 * 86400) * 1000,)).fetchone()[0]
print(last // 1000, errs)
PY
  local rc=$?
  rm -rf "$dir"
  return $rc
}

{
  restart_needed=0
  [ -e /var/run/reboot-required ] && restart_needed=1
  metric homelab_restart_required "1 when the system says a restart is needed (kernel or library update)" "$restart_needed"

  # What the daily "apt update" last found.
  upgradable=$(apt-get -s -o Debug::NoLocking=1 upgrade 2>/dev/null | grep -c '^Inst ')
  metric homelab_apt_upgradable_packages "Packages with an update waiting" "$upgradable"

  failed_units=$(systemctl --failed --no-legend --plain 2>/dev/null | grep -c .)
  metric homelab_systemd_failed_units "systemd units in the failed state" "$failed_units"

  metric homelab_containers_not_running "Containers stopped, restarting or unhealthy, minus the ignore list" "$(containers_down)"

  # Link resets and freezes were how the Dell's disk trouble showed up.
  disk_errors=$(journalctl -k --since '-1h' --no-pager 2>/dev/null \
    | grep -c -E 'ata[0-9]+(\.[0-9]+)?: .*(hard resetting link|exception Emask|failed command|frozen)|I/O error, dev|EXT4-fs error|Buffer I/O error')
  metric homelab_disk_errors_last_hour "Kernel log lines about disk link resets or I/O errors in the last hour" "$disk_errors"

  expiry=$(tailscale_expiry)
  if [ -n "$expiry" ]; then
    metric homelab_tailscale_key_expiry_timestamp_seconds "When this machine's Tailscale key expires" "$expiry"
  fi

  if [ -n "${BACKREST_OPLOG:-}" ] && [ -r "$BACKREST_OPLOG" ] && state=$(backrest_state); then
    read -r last errs <<< "$state"
    metric homelab_backrest_last_success_timestamp_seconds "When Backrest last made a snapshot" "$last"
    metric homelab_backrest_errors_last_7d "Backrest operations that ended in error in the last 7 days" "$errs"
  fi

  metric homelab_host_health_last_run_timestamp_seconds "When this script last ran" "$(date +%s)"
} > "$tmp"

chmod 644 "$tmp"
mv "$tmp" "$OUT"
