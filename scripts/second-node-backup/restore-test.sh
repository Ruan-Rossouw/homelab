#!/bin/bash
# Monthly proof that the Mac's Backblaze backup can really be restored: reads a
# sample of the repository's data (restic check --read-data-subset), restores
# Home Assistant's .storage and Uptime Kuma's database from the newest
# snapshot into a scratch folder, and checks that the JSON parses and the
# SQLite file passes its integrity check. The result goes to node-exporter, so
# Grafana can alert if the test fails or is skipped for too long. Runs as root
# from homelab-restore-test.timer. See docs/backup.md, "Restore test".
set -uo pipefail

ENV_FILE=${ENV_FILE:-/etc/homelab-backup/restic.env}
CACHE_DIR=${CACHE_DIR:-/var/cache/homelab-backup}
TEXTFILE_DIR=${TEXTFILE_DIR:-/DATA/Infrastructure/node-exporter/textfile_collector}
RESTIC_IMAGE=restic/restic:0.20.0
SUBSET=${SUBSET:-5%}
SCRATCH=$(mktemp -d /var/tmp/homelab-restore-test.XXXXXX)
trap 'rm -rf "$SCRATCH"' EXIT

restic() {
  docker run --rm --hostname "$(uname -n)" --env-file "$ENV_FILE" \
    -v "$CACHE_DIR:/root/.cache/restic" -v "$SCRATCH:/restore" \
    "$RESTIC_IMAGE" "$@"
}

write_status() { # failed
  local failed=$1 last=0 f="$TEXTFILE_DIR/homelab_restore_test.prom"
  if [ "$failed" = 0 ]; then
    last=$(date +%s)
  elif [ -f "$f" ]; then
    last=$(awk '/^homelab_restore_test_last_success_timestamp_seconds /{print $2}' "$f")
  fi
  {
    echo "# HELP homelab_restore_test_failed Whether the latest restore test failed (1) or passed (0)"
    echo "# TYPE homelab_restore_test_failed gauge"
    echo "homelab_restore_test_failed $failed"
    echo "# HELP homelab_restore_test_last_success_timestamp_seconds When a restore test last passed"
    echo "# TYPE homelab_restore_test_last_success_timestamp_seconds gauge"
    echo "homelab_restore_test_last_success_timestamp_seconds ${last:-0}"
  } > "$f.tmp"
  chmod 644 "$f.tmp"
  mv "$f.tmp" "$f"
}

verify() {
  restic check --read-data-subset="$SUBSET" || { echo "restic check failed"; return 1; }
  restic restore latest --target /restore \
    --include /data/appdata/home-assistant/config/.storage \
    --include /data/appdata/uptime-kuma/kuma.db || { echo "restore failed"; return 1; }

  local storage=$SCRATCH/data/appdata/home-assistant/config/.storage n=0 f
  [ -d "$storage" ] || { echo "Home Assistant .storage is missing from the snapshot"; return 1; }
  for f in "$storage"/*; do
    [ -f "$f" ] || continue
    case $f in
      *.ics) # the local To-do list is a calendar file, not JSON
        IFS= read -r first < "$f" || true
        [[ $first == BEGIN:VCALENDAR* ]] \
          || { echo "Not a valid calendar after restore: $(basename "$f")"; return 1; }
        n=$((n + 1)); continue ;;
    esac
    python3 -I -c 'import json,sys; json.load(open(sys.argv[1]))' "$f" 2>/dev/null \
      || { echo "Not valid JSON after restore: $(basename "$f")"; return 1; }
    n=$((n + 1))
  done
  [ "$n" -gt 5 ] || { echo "Only $n files in .storage; expected more"; return 1; }

  python3 -I - "$SCRATCH/data/appdata/uptime-kuma/kuma.db" <<'PY' || { echo "kuma.db failed its integrity check"; return 1; }
import sqlite3, sys
c = sqlite3.connect("file:%s?mode=ro" % sys.argv[1], uri=True)
assert c.execute("pragma integrity_check").fetchone()[0] == "ok"
assert c.execute("select count(*) from monitor").fetchone()[0] > 5
PY
  echo "Restore test passed: $n Home Assistant files parse, kuma.db is intact"
}

if [ ! -r "$ENV_FILE" ]; then
  echo "Cannot read $ENV_FILE" >&2
  exit 1
fi
mkdir -p "$CACHE_DIR"
if verify; then
  write_status 0
else
  write_status 1
  echo "Restore test FAILED" >&2
  exit 1
fi
