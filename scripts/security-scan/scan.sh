#!/bin/bash
# Weekly security scan, no human needed:
#  1. what the internet can see (scripts/public-exposure-check/check.sh)
#  2. known flaws in every image running on the Mac and the Dell (Trivy, only
#     flaws that already have a fixed version, so every finding is actionable)
# Writes a report to /DATA/AppData/security-audit/scans/<date>.md and metrics
# for Grafana. Renovate is the repair path for image flaws: a fix shows up as
# a PR on Saturday, and the next scan confirms it. Runs as ruan on the Mac from
# homelab-scan.timer. See docs/monitoring.md.
set -uo pipefail

REPO=${REPO:-/DATA/Infrastructure/homelab}
OUT_ROOT=${OUT_ROOT:-/DATA/AppData/security-audit}
TEXTFILE_DIR=${TEXTFILE_DIR:-/DATA/Infrastructure/node-exporter/textfile_collector}
ENV_FILE=${ENV_FILE:-$HOME/.config/homelab/security-scan.env}   # PUBLIC_DOMAIN=...
CACHE=${CACHE:-$HOME/.cache/homelab-trivy}
TRIVY=aquasec/trivy:0.58.1
# shellcheck disable=SC1090
[ -r "$ENV_FILE" ] && . "$ENV_FILE"

umask 077
mkdir -p "$OUT_ROOT/scans" "$CACHE"
REPORT=$OUT_ROOT/scans/$(date +%F).md
SCRATCH=$(mktemp -d)
trap 'rm -rf "$SCRATCH"' EXIT

{
  echo "# Security scan $(date +%F)"
  echo
} > "$REPORT"

# 1. Exposure check
exposure_fail=-1
if [ -n "${PUBLIC_DOMAIN:-}" ]; then
  export PUBLIC_DOMAIN
  bash "$REPO/scripts/public-exposure-check/check.sh" > "$SCRATCH/exposure.txt" 2>&1
  exposure_fail=$(grep -c '^FAIL' "$SCRATCH/exposure.txt")
  {
    echo "## What the internet can see: $exposure_fail failed"
    echo '```'; grep -E '^(FAIL|PASS|==)' "$SCRATCH/exposure.txt"; echo '```'
  } >> "$REPORT"
else
  echo "## Exposure check skipped: PUBLIC_DOMAIN not set in $ENV_FILE" >> "$REPORT"
fi

# 2. Image scan
images=$( { docker ps --format '{{.Image}}'; ssh -o BatchMode=yes -o ConnectTimeout=15 dell "docker ps --format '{{.Image}}'"; } 2>/dev/null | sort -u)
crit_total=0; high_total=0
{
  echo; echo "## Images with a fix available"; echo
  echo "| Image | Critical | High |"; echo "|---|---|---|"
} >> "$REPORT"
for img in $images; do
  rm -f "$CACHE/out.json"
  nice docker run --rm --memory 1g -v "$CACHE:/root/.cache/" "$TRIVY" image \
    --scanners vuln --ignore-unfixed --severity HIGH,CRITICAL --quiet \
    --format json -o /root/.cache/out.json "$img" >/dev/null 2>&1 || continue
  read -r crit high < <(python3 -I - "$CACHE/out.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
v = [x for r in d.get("Results") or [] for x in r.get("Vulnerabilities") or []]
print(sum(1 for x in v if x["Severity"] == "CRITICAL"), sum(1 for x in v if x["Severity"] == "HIGH"))
PY
)
  crit_total=$((crit_total + crit)); high_total=$((high_total + high))
  [ "$((crit + high))" -gt 0 ] && echo "| \`$img\` | $crit | $high |" >> "$REPORT"
done
echo "" >> "$REPORT"; echo "Total fixable: $crit_total critical, $high_total high." >> "$REPORT"

tmp=$(mktemp "$TEXTFILE_DIR/.homelab_scan.XXXXXX")
cat > "$tmp" <<M
# TYPE homelab_scan_exposure_failures gauge
homelab_scan_exposure_failures $exposure_fail
# TYPE homelab_scan_critical_fixable gauge
homelab_scan_critical_fixable $crit_total
# TYPE homelab_scan_high_fixable gauge
homelab_scan_high_fixable $high_total
# TYPE homelab_scan_last_run_timestamp_seconds gauge
homelab_scan_last_run_timestamp_seconds $(date +%s)
M
chmod 644 "$tmp"; mv "$tmp" "$TEXTFILE_DIR/homelab_scan.prom"
find "$OUT_ROOT/scans" -name '*.md' -mtime +180 -delete
echo "Report: $REPORT"
