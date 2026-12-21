#!/bin/bash
# Nightly backup of the second node's /DATA/AppData to its own Backblaze B2
# bucket, with restic in a container. Runs as root from homelab-backup.timer.
# See docs/backup.md, "The Mac (Second Node)".
#
#   backup.sh                run a backup, apply retention, and check the
#                            repository on Sundays
#   backup.sh restic <args>  run any restic command against the repository,
#                            for example: backup.sh restic snapshots
set -euo pipefail

ENV_FILE=${ENV_FILE:-/etc/homelab-backup/restic.env}
DATA_DIR=${DATA_DIR:-/DATA/AppData}
CACHE_DIR=${CACHE_DIR:-/var/cache/homelab-backup}
TEXTFILE_DIR=${TEXTFILE_DIR:-/DATA/Infrastructure/node-exporter/textfile_collector}
RESTIC_IMAGE=restic/restic:0.20.0
# Containers whose SQLite database changes all the time. They're stopped for
# the backup, so the copy is consistent. Prometheus isn't stopped: its data
# blocks never change once written, and losing the last minutes of its
# write-ahead log costs little. Home Assistant isn't stopped: it
# makes its own consistent backups, and those are in DATA_DIR too.
read -r -a PAUSE_DURING_BACKUP <<< "${PAUSE_DURING_BACKUP:-uptime-kuma grafana vaultwarden}"
RETENTION=(--keep-daily 7 --keep-weekly 4 --keep-monthly 6)

STOPPED=()
STATUS_FILE=homelab_backup.prom

restic() {
  docker run --rm --hostname "$(uname -n)" --env-file "$ENV_FILE" \
    -v "$DATA_DIR:/data/appdata:ro" \
    -v "$CACHE_DIR:/root/.cache/restic" \
    "$RESTIC_IMAGE" "$@"
}

restart_paused() {
  local c
  for c in "${STOPPED[@]}"; do
    docker start "$c" >/dev/null || echo "Could not start $c again" >&2
  done
  STOPPED=()
}

# The last success survives a failed run, so "overdue" can be measured.
write_status() {
  local failed=$1 last=0 tmp="$TEXTFILE_DIR/$STATUS_FILE.tmp"
  if [ "$failed" = 0 ]; then
    last=$(date +%s)
  elif [ -f "$TEXTFILE_DIR/$STATUS_FILE" ]; then
    last=$(awk '/^homelab_backup_last_success_timestamp_seconds /{print $2}' "$TEXTFILE_DIR/$STATUS_FILE")
  fi
  {
    echo "# HELP homelab_backup_failed Whether the most recent backup run failed (1) or succeeded (0)"
    echo "# TYPE homelab_backup_failed gauge"
    echo "homelab_backup_failed $failed"
    echo "# HELP homelab_backup_last_success_timestamp_seconds When the last backup run succeeded"
    echo "# TYPE homelab_backup_last_success_timestamp_seconds gauge"
    echo "homelab_backup_last_success_timestamp_seconds ${last:-0}"
  } > "$tmp"
  chmod 644 "$tmp"
  mv "$tmp" "$TEXTFILE_DIR/$STATUS_FILE"
}

# The caller tests the result, which turns "set -e" off in here, so every step
# needs its own "|| return 1".
run_backup() {
  local c
  for c in "${PAUSE_DURING_BACKUP[@]}"; do
    if [ "$(docker ps --filter "name=^$c\$" --format '{{.State}}')" = running ]; then
      docker stop "$c" >/dev/null || return 1
      STOPPED+=("$c")
    fi
  done
  restic backup --one-file-system /data/appdata || return 1
  restart_paused
  restic forget --prune "${RETENTION[@]}" || return 1
  if [ "$(date +%u)" = 7 ]; then
    restic check || return 1
  fi
}

main() {
  if [ ! -r "$ENV_FILE" ]; then
    echo "Cannot read $ENV_FILE. See docs/second-node.md, \"Backup\"." >&2
    exit 1
  fi
  mkdir -p "$CACHE_DIR"
  if [ "${1:-}" = restic ]; then
    shift
    restic "$@"
    return
  fi
  trap restart_paused EXIT
  if run_backup; then
    write_status 0
    echo "Backup finished"
  else
    restart_paused
    write_status 1
    echo "Backup failed" >&2
    exit 1
  fi
}

main "$@"
