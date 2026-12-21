#!/bin/bash
# Pulls a snapshot of the Pangolin VPS to this Mac, so the nightly restic
# backup (scripts/second-node-backup) carries it to Backblaze B2. The VPS holds
# no cloud credentials: this machine reaches in over Tailscale SSH, never the
# other way round. See docs/vps.md, "Backup".
#
# Snapshot: Pangolin's database (a consistent copy made with SQLite's backup
# call, not a file copy), the Pangolin .env, Gerbil's key, the certificates and
# the Traefik config. CrowdSec's data is left out: it regenerates.
#
# Runs as the user who owns the VPS SSH key, from vps-pull-backup.timer.
set -euo pipefail

DEST=${DEST:-/DATA/AppData/vps-backup}
KEY=${VPS_KEY:-$HOME/.ssh/id_ed25519_vps}
VPS_TAILNET_IP=${VPS_TAILNET_IP:?set VPS_TAILNET_IP, the VPS Tailscale address}
VPS_USER=${VPS_USER:-ruan}
# The name the VPS's host key is stored under in ~/.ssh/known_hosts.
VPS_HOST_KEY_ALIAS=${VPS_HOST_KEY_ALIAS:-homelab-vps-tailnet}
KEEP=${KEEP:-7}
TEXTFILE_DIR=${TEXTFILE_DIR:-/DATA/Infrastructure/node-exporter/textfile_collector}
STATUS_FILE=homelab_vps_pull_backup.prom

write_status() { # $1 = 1 on success, 0 on failure
  local tmp
  tmp=$(mktemp "$TEXTFILE_DIR/.$STATUS_FILE.XXXXXX") || return 0
  {
    echo "# HELP homelab_vps_pull_backup_success 1 if the last pull of the VPS snapshot worked."
    echo "# TYPE homelab_vps_pull_backup_success gauge"
    echo "homelab_vps_pull_backup_success $1"
    if [ "$1" = 1 ]; then
      echo "# HELP homelab_vps_pull_backup_last_success_timestamp_seconds When it last worked."
      echo "# TYPE homelab_vps_pull_backup_last_success_timestamp_seconds gauge"
      echo "homelab_vps_pull_backup_last_success_timestamp_seconds $(date +%s)"
    fi
  } > "$tmp" && chmod 644 "$tmp" && mv "$tmp" "$TEXTFILE_DIR/$STATUS_FILE"
}
fail() { echo "vps-pull-backup: $*" >&2; write_status 0; exit 1; }

# Not in Prometheus, so the pull doubles as the VPS's daily health check:
# disk, updates, a pending restart, failed units and containers that are down.
# A failure here never fails the backup. Grafana alerts on the file.
vps_health() {
  local out tmp f="$TEXTFILE_DIR/homelab_vps_health.prom"
  # shellcheck disable=SC2016
  out=$("${SSH[@]}" 'sh -s' <<'REMOTE'
echo "restart_required $([ -e /var/run/reboot-required ] && echo 1 || echo 0)"
echo "disk_used_percent $(df --output=pcent / | tail -n1 | tr -dc 0-9)"
echo "upgradable_packages $(apt-get -s upgrade 2>/dev/null | grep -c '^Inst ')"
echo "failed_units $(systemctl --failed --no-legend --plain | grep -c .)"
stopped=$(sudo docker ps -a --format '{{.State}}' | grep -vc '^running')
unhealthy=$(sudo docker ps --format '{{.Status}}' | grep -c unhealthy)
echo "containers_not_running $((stopped + unhealthy))"
REMOTE
  ) || return 1
  tmp=$(mktemp "$TEXTFILE_DIR/.vps_health.XXXXXX") || return 1
  echo "$out" | awk '$1 ~ /^[a-z_]+$/ && $2 ~ /^[0-9]+$/ {
    printf "# TYPE homelab_vps_%s gauge\nhomelab_vps_%s %s\n", $1, $1, $2 }' > "$tmp"
  [ -s "$tmp" ] && chmod 644 "$tmp" && mv "$tmp" "$f"
}

# The Mac's Tailscale runs in a container with no tailscale0 device, so ssh
# goes through it.
SSH=(ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=20
  -o StrictHostKeyChecking=yes -o "HostKeyAlias=$VPS_HOST_KEY_ALIAS"
  -o "ProxyCommand=docker exec -i tailscale tailscale nc %h %p"
  "$VPS_USER@$VPS_TAILNET_IP")

STAMP=$(date +%Y-%m-%d)
TMP="$DEST/.incoming-$STAMP"
rm -rf "$TMP"; mkdir -p "$TMP"; chmod 700 "$DEST" "$TMP"

# Everything on the VPS side runs from this one script, sent over stdin.
# shellcheck disable=SC2016
"${SSH[@]}" 'sudo bash -s' > "$TMP/snapshot.tar" <<'REMOTE' || fail "ssh or tar on the VPS failed"
set -euo pipefail
S=$(mktemp -d); trap 'rm -rf "$S"' EXIT
A=/DATA/AppData/pangolin/config
mkdir -p "$S/db"
python3 - "$A/db/db.sqlite" "$S/db/db.sqlite" <<'PY'
import sqlite3, sys
src = sqlite3.connect(sys.argv[1]); dst = sqlite3.connect(sys.argv[2])
src.backup(dst); dst.close(); src.close()
PY
cp -a "$A/config.yml" "$A/key" "$S/" 2>/dev/null || true
cp -a "$A/letsencrypt" "$S/letsencrypt"
mkdir -p "$S/traefik"
find "$A/traefik" -maxdepth 1 -type f -exec cp -a {} "$S/traefik/" \;
cp -a /DATA/Infrastructure/homelab/services/pangolin/.env "$S/pangolin.env"
tar -C "$S" -cf - .
REMOTE

[ -s "$TMP/snapshot.tar" ] || fail "empty snapshot"
mkdir "$TMP/files"
tar -C "$TMP/files" -xf "$TMP/snapshot.tar" || fail "could not unpack the snapshot"
rm -f "$TMP/snapshot.tar"
chmod -R go-rwx "$TMP"

# The copy must open and pass SQLite's own check, and hold the tables we rely on.
python3 - "$TMP/files/db/db.sqlite" <<'PY' || fail "the database copy failed its check"
import sqlite3, sys
c = sqlite3.connect("file:%s?mode=ro" % sys.argv[1], uri=True)
assert c.execute("pragma integrity_check").fetchone()[0] == "ok"
n = c.execute("select count(*) from sqlite_master where type='table' and name in ('resources','sites','user')").fetchone()[0]
assert n == 3, "expected tables are missing"
PY
for f in pangolin.env key; do [ -s "$TMP/files/$f" ] || fail "$f missing from the snapshot"; done

rm -rf "${DEST:?}/$STAMP"; mv "$TMP" "$DEST/$STAMP"
# Keep the newest $KEEP snapshots.
# shellcheck disable=SC2012
ls -1d "$DEST"/20??-??-?? 2>/dev/null | head -n "-$KEEP" | xargs -r rm -rf
write_status 1
vps_health || echo "vps-pull-backup: could not read the VPS's health (the backup itself worked)" >&2
echo "vps-pull-backup: ok, $(du -sh "$DEST/$STAMP" | cut -f1) in $DEST/$STAMP"
