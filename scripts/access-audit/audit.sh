#!/bin/bash
# Daily evidence that nobody unauthorised got in through the public services.
# Collects the last 24 hours from the VPS (Traefik's access log, CrowdSec,
# SSH), the Dell (SFTPGo logins, SSH) and this Mac (SSH), then analyze.py
# writes a report and CSV extracts to /DATA/AppData/security-audit/<date>/
# (so the nightly backup keeps them offsite), updates the baseline of known
# login sources, and writes metrics for Grafana. The raw data never leaves
# the machines it was read from, except into a scratch folder that is deleted.
# Runs as ruan from homelab-audit.timer on the Mac. See docs/monitoring.md.
set -uo pipefail

REPO=${REPO:-/DATA/Infrastructure/homelab}
OUT_ROOT=${OUT_ROOT:-/DATA/AppData/security-audit}
TEXTFILE_DIR=${TEXTFILE_DIR:-/DATA/Infrastructure/node-exporter/textfile_collector}
KEEP_DAYS=${KEEP_DAYS:-90}
KEY=${VPS_KEY:-$HOME/.ssh/id_ed25519_vps}
VPS_ENV=${VPS_ENV:-$HOME/.config/homelab/vps-pull-backup.env}
# shellcheck disable=SC1090
[ -r "$VPS_ENV" ] && . "$VPS_ENV"
VPS_TAILNET_IP=${VPS_TAILNET_IP:?set VPS_TAILNET_IP (in $VPS_ENV)}
VPS_USER=${VPS_USER:-ruan}
VPS_HOST_KEY_ALIAS=${VPS_HOST_KEY_ALIAS:-homelab-vps-tailnet}

umask 077
RAW=$(mktemp -d)
trap 'rm -rf "$RAW"' EXIT
mkdir -p "$OUT_ROOT"
chmod 700 "$OUT_ROOT"

VPS=(ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=20
  -o StrictHostKeyChecking=yes -o "HostKeyAlias=$VPS_HOST_KEY_ALIAS"
  -o "ProxyCommand=docker exec -i tailscale tailscale nc %h %p"
  "$VPS_USER@$VPS_TAILNET_IP")

failed=0
# The Traefik log lines of the last 24 hours, cut down to the fields we need.
# Headers (cookies, tokens) are redacted by Traefik already and not copied.
# shellcheck disable=SC2016
"${VPS[@]}" 'sudo python3 -' > "$RAW/vps_traefik.jsonl" <<'REMOTE' || { echo "VPS Traefik log failed" >&2; failed=1; }
import datetime, json
cut = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%S")
keep = ("ClientHost", "DownstreamStatus", "RequestMethod", "RequestPath", "ServiceName", "time", "request_User-Agent")
for line in open("/DATA/AppData/pangolin/config/traefik/logs/access.log", errors="replace"):
    try:
        d = json.loads(line)
    except ValueError:
        continue
    if d.get("time", "") >= cut:
        print(json.dumps({k: d.get(k) for k in keep}))
REMOTE
"${VPS[@]}" 'sudo docker exec crowdsec cscli alerts list -o json --since 24h' > "$RAW/vps_crowdsec.json" 2>/dev/null || failed=1
"${VPS[@]}" 'sudo journalctl -u ssh -u sshd --since "-24h" --no-pager' > "$RAW/vps_ssh.txt" 2>/dev/null || failed=1
ssh -o BatchMode=yes -o ConnectTimeout=15 dell \
  'docker logs --since 24h sftpgo 2>&1 | grep "\"sender\":\"login\""' > "$RAW/dell_sftpgo.txt" 2>/dev/null
ssh -o BatchMode=yes -o ConnectTimeout=15 dell 'sudo journalctl -u ssh --since "-24h" --no-pager' > "$RAW/dell_ssh.txt" 2>/dev/null || failed=1
# The redirect is meant to be written by this user, not by root.
# shellcheck disable=SC2024
sudo journalctl -u ssh --since "-24h" --no-pager > "$RAW/mac_ssh.txt" 2>/dev/null || failed=1

if [ ! -s "$RAW/vps_traefik.jsonl" ]; then
  echo "No Traefik data from the VPS: not writing a report" >&2
  exit 1
fi

DAY=$(date +%F)
python3 -I "$REPO/scripts/access-audit/analyze.py" "$RAW" "$OUT_ROOT/$DAY" \
  "$OUT_ROOT/known-logins.json" "$TEXTFILE_DIR/homelab_audit.prom"

# Keep three months of reports.
find "$OUT_ROOT" -maxdepth 1 -type d -name '20??-??-??' -mtime +"$KEEP_DAYS" -exec rm -rf {} + 2>/dev/null
[ "$failed" = 0 ] || { echo "Some sources were unreadable (see above); the report is partial" >&2; exit 1; }
