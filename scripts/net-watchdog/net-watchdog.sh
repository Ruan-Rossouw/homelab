#!/bin/bash
# Gets the Mac back on the network by itself. On 2026-12-24 its USB Ethernet
# adapter stopped sending while the machine kept running, and it stayed off the
# network for six days until it booted again.
#
# Runs as root every minute (homelab-net-watchdog.timer). The network counts as
# up if ANY target answers a ping, so one switched-off box is not a fault.
#  - after 3 failed checks, and every 5th after that: reset the USB adapter;
#  - after 10 failed checks: restart the machine, but only on mains power (in a
#    power cut the router is off too), never during a backup, deploy or package
#    install, at most once an hour and 3 times a day.
# See docs/monitoring.md, "Network watchdog".
set -uo pipefail

TARGETS=${TARGETS:-"192.168.68.1 192.168.68.110"}
SYS=${SYS:-/sys}
STATE_DIR=${STATE_DIR:-/var/lib/homelab-net-watchdog}
RUN_DIR=${RUN_DIR:-/run/homelab-net-watchdog} # cleared at every boot
TEXTFILE_DIR=${TEXTFILE_DIR:-/DATA/Infrastructure/node-exporter/textfile_collector}
RESET_AFTER=${RESET_AFTER:-3}
REBOOT_AFTER=${REBOOT_AFTER:-10}
REPLUG_WAIT=${REPLUG_WAIT:-5}

mkdir -p "$STATE_DIR" "$RUN_DIR"
now=$(date +%s)

network_up() {
  local t
  for t in $TARGETS; do
    ping -c 2 -W 2 -q "$t" >/dev/null 2>&1 && return 0
  done
  return 1
}

# The USB device behind the r8152 adapter, e.g. /sys/bus/usb/devices/2-1.
# Remembered, because a dead adapter can lose its network interface entirely.
find_adapter() {
  local net intf
  for net in "$SYS"/class/net/*; do
    [ "$(basename "$(readlink -f "$net/device/driver")")" = r8152 ] || continue
    intf=$(basename "$(readlink -f "$net/device")") # 2-1:1.0
    echo "${intf%%:*}" > "$STATE_DIR/adapter"
    break
  done
  [ -s "$STATE_DIR/adapter" ] && echo "$SYS/bus/usb/devices/$(cat "$STATE_DIR/adapter")"
}

# The same as unplugging the adapter and plugging it back in.
reset_adapter() {
  local dev
  dev=$(find_adapter) && [ -w "$dev/authorized" ] || { echo "No USB adapter to reset"; return 1; }
  echo "Resetting the USB network adapter ($(basename "$dev"))"
  echo 0 > "$dev/authorized"
  sleep "$REPLUG_WAIT"
  echo 1 > "$dev/authorized"
}

on_mains() {
  local f
  for f in "$SYS"/class/power_supply/*/online; do
    [ "$(cat "$f" 2>/dev/null)" = 1 ] && return 0
  done
  return 1
}

busy() {
  systemctl is-active --quiet homelab-backup.service \
    || systemctl is-active --quiet homelab-deploy.service \
    || pgrep -x dpkg >/dev/null
}

may_restart() {
  on_mains || { echo "On battery, probably a power cut: not restarting"; return 1; }
  busy && { echo "Backup, deploy or package install running: not restarting yet"; return 1; }
  touch "$STATE_DIR/restarts"
  local day hour
  day=$(awk -v cut=$((now - 86400)) '$1 >= cut' "$STATE_DIR/restarts" | wc -l)
  hour=$(awk -v cut=$((now - 3600)) '$1 >= cut' "$STATE_DIR/restarts" | wc -l)
  [ "$hour" -eq 0 ] && [ "$day" -lt 3 ] || { echo "Restarted recently: not restarting again yet"; return 1; }
}

count() { # <name>: add one to a counter that survives a restart
  echo $(( $(cat "$STATE_DIR/$1" 2>/dev/null || echo 0) + 1 )) > "$STATE_DIR/$1"
}

write_metrics() {
  [ -d "$TEXTFILE_DIR" ] || return 0
  local tmp
  tmp=$(mktemp "$TEXTFILE_DIR/.homelab_net_watchdog.XXXXXX") || return 0
  {
    echo "# TYPE homelab_net_watchdog_resets_total counter"
    echo "homelab_net_watchdog_resets_total $(cat "$STATE_DIR/reset_count" 2>/dev/null || echo 0)"
    echo "# TYPE homelab_net_watchdog_restarts_total counter"
    echo "homelab_net_watchdog_restarts_total $(cat "$STATE_DIR/restart_count" 2>/dev/null || echo 0)"
  } > "$tmp"
  chmod 644 "$tmp"
  mv "$tmp" "$TEXTFILE_DIR/homelab_net_watchdog.prom"
}

fails=$(cat "$RUN_DIR/fails" 2>/dev/null || echo 0)
if network_up; then
  [ "$fails" -lt "$RESET_AFTER" ] || echo "Network is back after $fails failed checks"
  echo 0 > "$RUN_DIR/fails"
  find_adapter >/dev/null
  write_metrics
  exit 0
fi

fails=$((fails + 1))
echo "$fails" > "$RUN_DIR/fails"
echo "No answer from any of: $TARGETS (check $fails)"

if [ "$fails" -ge "$REBOOT_AFTER" ] && may_restart; then
  echo "$now" >> "$STATE_DIR/restarts"
  count restart_count
  write_metrics
  echo "Restarting the machine: no network for $fails checks"
  sync
  systemctl reboot
elif [ "$fails" -ge "$RESET_AFTER" ] && [ $(( (fails - RESET_AFTER) % 5 )) -eq 0 ]; then
  reset_adapter && count reset_count
  write_metrics
fi
