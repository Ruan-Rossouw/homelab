#!/bin/bash
# Weekly security scan, no human needed:
#  1. what the internet can see (scripts/public-exposure-check/check.sh)
#  2. known flaws in every image running on the Mac and the Dell (Trivy, only
#     flaws that already have a fixed version, so every finding is actionable)
# Writes a report to /DATA/AppData/security-audit/scans/<date>.md and metrics
# for Grafana. Renovate is the repair path for image flaws: a fix shows up as
# a PR on Saturday, and the next scan confirms it. Runs as ruan on the Mac from
# homelab-scan.timer. See docs/monitoring.md.
#
# A scan that could not look must never report a result. With no network it
# waits, then gives up. Anything it could not check keeps its previous metric,
# and the script exits 1, which the failed-unit alert picks up.
set -uo pipefail

REPO=${REPO:-/DATA/Infrastructure/homelab}
OUT_ROOT=${OUT_ROOT:-/DATA/AppData/security-audit}
TEXTFILE_DIR=${TEXTFILE_DIR:-/DATA/Infrastructure/node-exporter/textfile_collector}
ENV_FILE=${ENV_FILE:-$HOME/.config/homelab/security-scan.env}   # PUBLIC_DOMAIN=...
CACHE=${CACHE:-$HOME/.cache/homelab-trivy}
TRIVY=aquasec/trivy:0.58.1
NET_WAIT=${NET_WAIT:-3600}   # seconds to wait for the internet before giving up
NET_STEP=${NET_STEP:-300}
PROM=$TEXTFILE_DIR/homelab_scan.prom

online() {
  curl -s -m 10 -o /dev/null https://1.1.1.1 ||
    curl -s -m 10 -o /dev/null https://registry-1.docker.io/v2/
}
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

waited=0
until online; do
  if [ "$waited" -ge "$NET_WAIT" ]; then
    echo "## Not run: no internet after waiting ${waited}s" >> "$REPORT"
    echo "No internet, nothing was scanned. Report: $REPORT" >&2
    exit 1
  fi
  sleep "$NET_STEP"
  waited=$((waited + NET_STEP))
done

incomplete=()

# 1. Exposure check
exposure_fail=-1
exposure_ok=1
if [ -n "${PUBLIC_DOMAIN:-}" ]; then
  export PUBLIC_DOMAIN
  bash "$REPO/scripts/public-exposure-check/check.sh" > "$SCRATCH/exposure.txt" 2>&1
  exposure_fail=$(grep -c '^FAIL' "$SCRATCH/exposure.txt")
  {
    echo "## What the internet can see: $exposure_fail failed"
    echo '```'; grep -E '^(FAIL|PASS|==)' "$SCRATCH/exposure.txt"; echo '```'
  } >> "$REPORT"
  if ! grep -qE '^(PASS|FAIL)' "$SCRATCH/exposure.txt"; then
    exposure_ok=0; incomplete+=("the exposure check did not run")
  elif [ "$exposure_fail" -gt 0 ] && ! online; then
    exposure_ok=0; incomplete+=("the network dropped during the exposure check")
  fi
else
  echo "## Exposure check skipped: PUBLIC_DOMAIN not set in $ENV_FILE" >> "$REPORT"
fi

# 2. Image scan
mac_images=$(docker ps --format '{{.Image}}') || incomplete+=("could not list the Mac's images")
dell_images=$(ssh -o BatchMode=yes -o ConnectTimeout=15 dell "docker ps --format '{{.Image}}'") ||
  incomplete+=("could not list the Dell's images")
images=$(printf '%s\n' "$mac_images" "$dell_images" | sed '/^$/d' | sort -u)
[ -n "$images" ] || incomplete+=("no images to scan")
crit_total=0; high_total=0; unscanned=0
{
  echo; echo "## Images with a fix available"; echo
  echo "| Image | Critical | High |"; echo "|---|---|---|"
} >> "$REPORT"
for img in $images; do
  rm -f "$CACHE/out.json"
  counts=""
  if nice docker run --rm --memory 1g -v "$CACHE:/root/.cache/" "$TRIVY" image \
    --scanners vuln --ignore-unfixed --severity HIGH,CRITICAL --quiet \
    --format json -o /root/.cache/out.json "$img" >/dev/null 2>&1; then
    counts=$(python3 -I - "$CACHE/out.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
v = [x for r in d.get("Results") or [] for x in r.get("Vulnerabilities") or []]
print(sum(1 for x in v if x["Severity"] == "CRITICAL"), sum(1 for x in v if x["Severity"] == "HIGH"))
PY
)
  fi
  if [ -z "$counts" ]; then
    unscanned=$((unscanned + 1))
    echo "| \`$img\` | not scanned | not scanned |" >> "$REPORT"
    continue
  fi
  read -r crit high <<<"$counts"
  crit_total=$((crit_total + crit)); high_total=$((high_total + high))
  [ "$((crit + high))" -gt 0 ] && echo "| \`$img\` | $crit | $high |" >> "$REPORT"
done
[ "$unscanned" -gt 0 ] && incomplete+=("$unscanned image(s) could not be scanned")
echo "" >> "$REPORT"; echo "Total fixable: $crit_total critical, $high_total high." >> "$REPORT"

images_ok=1
for reason in "${incomplete[@]}"; do
  [[ $reason == *image* ]] && images_ok=0
done
if [ "${#incomplete[@]}" -gt 0 ]; then
  { echo; echo "## INCOMPLETE"; echo; printf -- '- %s\n' "${incomplete[@]}"; } >> "$REPORT"
fi

# The value from the last scan that could measure it.
previous() { grep "^$1 " "$PROM" 2>/dev/null | awk '{print $2}'; }
metric() { # name, value
  [ -n "$2" ] && printf '# TYPE %s gauge\n%s %s\n' "$1" "$1" "$2"
}
now=$(date +%s)
if [ "$exposure_ok" = 0 ]; then exposure_fail=$(previous homelab_scan_exposure_failures); fi
if [ "$images_ok" = 0 ]; then
  crit_total=$(previous homelab_scan_critical_fixable)
  high_total=$(previous homelab_scan_high_fixable)
fi
# "Last run" means the last complete run, so a scan that keeps failing goes stale.
[ "${#incomplete[@]}" -gt 0 ] && now=$(previous homelab_scan_last_run_timestamp_seconds)

tmp=$(mktemp "$TEXTFILE_DIR/.homelab_scan.XXXXXX")
{
  metric homelab_scan_exposure_failures "$exposure_fail"
  metric homelab_scan_critical_fixable "$crit_total"
  metric homelab_scan_high_fixable "$high_total"
  metric homelab_scan_last_run_timestamp_seconds "$now"
} > "$tmp"
chmod 644 "$tmp"; mv "$tmp" "$PROM"
find "$OUT_ROOT/scans" -name '*.md' -mtime +180 -delete
echo "Report: $REPORT"
if [ "${#incomplete[@]}" -gt 0 ]; then
  printf 'Incomplete scan: %s\n' "${incomplete[@]}" >&2
  exit 1
fi
