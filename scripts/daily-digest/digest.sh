#!/bin/bash
# One calm message every morning: "all quiet", or a short list of what needs a
# look. Reads Prometheus, so it covers both machines, and posts to ntfy with
# the same topic Grafana's alerts use. The point is the absence of worry: if
# the message says all quiet, nothing has been quietly failing; if it doesn't
# arrive, the Mac or the internet is down, and healthchecks.io has said so.
# Runs as ruan from homelab-digest.timer on the Mac. See docs/monitoring.md.
#
#   digest.sh          send the digest
#   DRY_RUN=1 digest.sh  print it instead
set -uo pipefail

PROM=${PROM:-http://localhost:9090}
ENV_FILE=${ENV_FILE:-/DATA/Infrastructure/homelab/services/grafana/.env}
NTFY_URL=${NTFY_URL:-https://ntfy.sh}
DRY_RUN=${DRY_RUN:-0}

report=$(PROM=$PROM python3 -I - <<'PY'
import json, os, time, urllib.parse, urllib.request

PROM = os.environ["PROM"]

def q(expr):
    url = PROM + "/api/v1/query?" + urllib.parse.urlencode({"query": expr})
    try:
        with urllib.request.urlopen(url, timeout=10) as r:
            return [(m["metric"], float(m["value"][1])) for m in json.load(r)["data"]["result"]]
    except Exception:
        return None

NODES = {"192.168.68.110": "Dell", "192.168.68.114": "Mac"}
def node(m):
    return NODES.get(m.get("instance", "").split(":")[0], m.get("instance", "?"))

problems, facts = [], []

up = q('up{job="node-exporter"}')
if up is None:
    problems.append("Prometheus did not answer")
else:
    for m, v in up:
        if v != 1:
            problems.append(f"{node(m)} is not reporting")
    if len(up) < 2:
        problems.append("a node is missing from Prometheus")

def check(expr, bad, text, per_node=True):
    res = q(expr)
    if res is None:
        return
    for m, v in res:
        if bad(v):
            problems.append(text.format(n=node(m), v=v))

hours = lambda s: s / 3600
check("time() - homelab_backup_last_success_timestamp_seconds", lambda v: v > 93600,
      "Mac backup last succeeded {v:.0f}s ago")
check("time() - homelab_backrest_last_success_timestamp_seconds", lambda v: v > 93600,
      "Dell offsite backup is overdue")
check("time() - homelab_vps_pull_backup_last_success_timestamp_seconds", lambda v: v > 93600,
      "VPS snapshot pull is overdue")
check("homelab_vps_restart_required", lambda v: v > 0, "the VPS needs a restart (updates installed)")
check("homelab_vps_failed_units + homelab_vps_containers_not_running", lambda v: v > 0, "the VPS has a unit or container down")
check("homelab_vps_disk_used_percent", lambda v: v > 80, "the VPS disk is {v:.0f}% full")
check("homelab_backup_failed + homelab_deploy_failed", lambda v: v > 0, "{n}: a backup or deploy failed")
check("homelab_audit_new_login_sources", lambda v: v > 0, "{v:.0f} login(s) from a new address on the public services")
check("homelab_audit_suspicious_success", lambda v: v > 0, "{v:.0f} probe(s) of admin or secret paths got a 2xx")
check("homelab_audit_unexpected_ssh", lambda v: v > 0, "SSH login from an unfamiliar address")
check("homelab_scan_critical_fixable", lambda v: v > 0, "{v:.0f} critical image flaw(s) with a fix")
check("homelab_scan_exposure_failures", lambda v: v > 0, "the weekly exposure check failed")
check("time() - homelab_audit_last_run_timestamp_seconds", lambda v: v > 129600, "the access audit did not run")
check("changes(homelab_autoheal_restarts_total[24h])", lambda v: v > 0, "{n}: a container was auto-restarted")
check("homelab_restore_test_failed", lambda v: v > 0, "the monthly backup restore test failed")
check("homelab_restart_required", lambda v: v > 0, "{n} needs a restart (updates installed)")
check("homelab_apt_upgradable_packages", lambda v: v > 0, "{n} has {v:.0f} updates waiting")
check("homelab_systemd_failed_units", lambda v: v > 0, "{n} has a failed systemd unit")
check("homelab_containers_not_running", lambda v: v > 0, "{n} has a container down or unhealthy")
check("homelab_disk_errors_last_hour", lambda v: v > 0, "{n} logged disk errors")
check("(homelab_tailscale_key_expiry_timestamp_seconds - time()) / 86400", lambda v: v < 30,
      "{n}'s Tailscale key expires in {v:.0f} days")
check('100 - node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"} * 100',
      lambda v: v > 80, "{n}'s system disk is {v:.0f}% full")
check("node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes * 100", lambda v: v < 15,
      "{n} has only {v:.0f}% memory free")
check("node_power_supply_online{power_supply=~'AC|ADP1'}", lambda v: v < 1, "{n} is on battery")

# A few reassuring numbers for the "all quiet" message.
for m, v in q("time() - node_boot_time_seconds") or []:
    facts.append(f"{node(m)} up {v / 86400:.0f}d")
for m, v in q("time() - homelab_backup_last_success_timestamp_seconds") or []:
    facts.append(f"Mac backup {v / 3600:.0f}h ago")
for m, v in q("time() - homelab_backrest_last_success_timestamp_seconds") or []:
    facts.append(f"Dell offsite backup {v / 3600:.0f}h ago")
for m, v in q("time() - homelab_vps_pull_backup_last_success_timestamp_seconds") or []:
    facts.append(f"VPS snapshot {v / 3600:.0f}h ago")

for m, v in q("homelab_audit_requests_24h") or []:
    blocked = (q("homelab_audit_blocked_4xx_24h") or [({}, 0)])[0][1]
    logins = (q("homelab_audit_logins_24h") or [({}, 0)])[0][1]
    facts.append(f"public: {v:.0f} requests, {blocked:.0f} refused, {logins:.0f} logins, all known")

print(json.dumps({"problems": problems, "facts": facts}))
PY
)

if [ -z "$report" ]; then
  report='{"problems":["the digest itself could not run"],"facts":[]}'
fi

title=$(python3 -I -c '
import json, sys
n = len(json.load(sys.stdin)["problems"])
print("Homelab: all quiet" if n == 0 else "Homelab: %d to look at" % n)' <<<"$report")
body=$(python3 -I -c '
import json, sys
d = json.load(sys.stdin)
print("\n".join("- " + p for p in d["problems"]) if d["problems"] else "; ".join(d["facts"]))' <<<"$report")
priority=2
[[ "$title" == *"to look at" ]] && priority=3

if [ "$DRY_RUN" = 1 ]; then
  printf '%s\n%s\n' "$title" "$body"
  exit 0
fi

TOPIC=$(sed -n 's/^NTFY_TOPIC=//p' "$ENV_FILE" 2>/dev/null | head -n1)
[ -n "$TOPIC" ] || { echo "No NTFY_TOPIC in $ENV_FILE" >&2; exit 1; }

curl -fsS -m 15 --retry 3 -o /dev/null \
  -H "Title: $title" -H "Priority: $priority" -H "Tags: house" \
  -d "$body" "$NTFY_URL/$TOPIC"
echo "Sent: $title"
