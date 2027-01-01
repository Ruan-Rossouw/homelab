#!/bin/bash
# The one automatic repair we trust: restart a container that Docker reports
# unhealthy for two checks in a row (10 minutes). Deliberately narrow:
#  - only containers on the allowlist, which are stateless enough to restart
#    (not Decypharr, whose FUSE mount the media apps share, not Jellyfin, not
#    Backrest in the middle of a run);
#  - never during a backup or a deploy, which stop containers on purpose;
#  - at most 3 restarts per container per hour, so a crash loop is left for a
#    human instead of hammered;
#  - every restart is logged and counted, and Grafana tells you ("Container
#    Auto-Restarted"), so a quiet fix is never an invisible one.
# Runs as root from homelab-remediate.timer on both machines.
# See docs/monitoring.md, "Automatic repair".
set -uo pipefail

STATE_DIR=${STATE_DIR:-/var/lib/homelab-remediate}
TEXTFILE_DIR=${TEXTFILE_DIR:-/DATA/Infrastructure/node-exporter/textfile_collector}
ALLOW=${REMEDIATE_ALLOW:-"caddy grafana prometheus uptime-kuma home-assistant music-assistant adguard node-exporter cadvisor newt portainer byparr sftpgo trailarr seerr prowlarr sonarr radarr sonarr-1080p radarr-1080p prefetcharr"}
MAX_PER_HOUR=${MAX_PER_HOUR:-3}

mkdir -p "$STATE_DIR"
now=$(date +%s)

busy() {
  systemctl is-active --quiet homelab-backup.service || systemctl is-active --quiet homelab-deploy.service
}

total=0
[ -r "$STATE_DIR/total" ] && total=$(cat "$STATE_DIR/total")

if ! busy; then
  for c in $ALLOW; do
    health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$c" 2>/dev/null) || continue
    strikes_file=$STATE_DIR/$c.strikes
    if [ "$health" != unhealthy ]; then
      rm -f "$strikes_file"
      continue
    fi
    strikes=$(( $(cat "$strikes_file" 2>/dev/null || echo 0) + 1 ))
    echo "$strikes" > "$strikes_file"
    [ "$strikes" -ge 2 ] || continue

    hist=$STATE_DIR/$c.restarts
    touch "$hist"
    awk -v cut=$((now - 3600)) '$1 >= cut' "$hist" > "$hist.new" && mv "$hist.new" "$hist"
    if [ "$(wc -l < "$hist")" -ge "$MAX_PER_HOUR" ]; then
      echo "$c is still unhealthy after $MAX_PER_HOUR restarts this hour: leaving it for a human"
      continue
    fi
    echo "Restarting $c: unhealthy for $strikes checks"
    if docker restart "$c" >/dev/null; then
      echo "$now" >> "$hist"
      total=$((total + 1))
      rm -f "$strikes_file"
    fi
  done

  # Containers bound to the LAN address can lose the race with the network at
  # boot and then stay down. Docker records why, so only that case is started:
  # a container stopped by hand has no error and is left alone.
  for c in ${REMEDIATE_BIND_RETRY:-docker-guard}; do
    state=$(docker inspect -f '{{.State.Status}} {{.State.Error}}' "$c" 2>/dev/null) || continue
    case $state in
      exited*"cannot assign requested address"*)
        echo "Starting $c: it could not bind its address at boot"
        docker start "$c" >/dev/null && total=$((total + 1)) ;;
    esac
  done
fi
echo "$total" > "$STATE_DIR/total"

tmp=$(mktemp "$TEXTFILE_DIR/.homelab_remediate.XXXXXX")
{
  echo "# HELP homelab_autoheal_restarts_total Containers restarted automatically since the state file was created"
  echo "# TYPE homelab_autoheal_restarts_total counter"
  echo "homelab_autoheal_restarts_total $total"
} > "$tmp"
chmod 644 "$tmp"
mv "$tmp" "$TEXTFILE_DIR/homelab_remediate.prom"
