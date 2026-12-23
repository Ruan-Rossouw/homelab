#!/usr/bin/env python3
"""Turns one day of raw access evidence into a report, CSV extracts and metrics.

Input folder (written by audit.sh): vps_traefik.jsonl, vps_crowdsec.json,
vps_ssh.txt, dell_sftpgo.txt, dell_ssh.txt, mac_ssh.txt.
Usage: analyze.py <raw dir> <out dir> <baseline.json> <metrics file>

What it flags:
  new login source      a successful login from an address never seen for that service
  suspicious success    a 2xx answer to a probe for admin, setup or secret files on a public app
  unexpected ssh        an accepted SSH login from outside the house and the tailnet
"""
import collections
import csv
import ipaddress
import json
import os
import re
import sys
import time

raw, out, baseline_path, metrics_path = sys.argv[1:5]

# Public apps by Traefik service name. Anything else is the Pangolin dashboard
# (a single-page app that answers 200 to unknown paths) or Traefik itself.
APPS = {"Jellyfin": "jellyfin", "File-sharing": "sftpgo", "files-test": "sftpgo"}
def app_of(service):
    for k, v in APPS.items():
        if k in service:
            return v
    if service.startswith(("next-service", "api-service")):
        return "pangolin"
    return "other"

SENSITIVE = re.compile(
    r"(^|/)(\.env|\.git|\.aws|\.ssh|wp-|phpmyadmin|actuator|boaform|cgi-bin|etc/passwd"
    r"|web/admin|api/v2/admin|Startup|System/Configuration)", re.I)
# Jellyfin apps read this page after every sign-in, and it answers 401 without
# one. Only the read is expected; a write to it is still flagged.
ROUTINE = {("jellyfin", "GET", "/system/configuration/encoding")}
LOGIN = {("jellyfin", "/Users/AuthenticateByName"), ("pangolin", "/api/v1/auth/login")}

def read(name):
    p = os.path.join(raw, name)
    return open(p, errors="replace").read() if os.path.exists(p) else ""

def home_net(ip):
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return a.is_private or a in ipaddress.ip_network("100.64.0.0/10")

# ---- Traefik access log on the VPS ----
rows = []
for line in read("vps_traefik.jsonl").splitlines():
    try:
        rows.append(json.loads(line))
    except ValueError:
        pass

per_app = collections.defaultdict(collections.Counter)
per_ip = collections.Counter()
ip_status = collections.defaultdict(collections.Counter)
logins = []      # service, ip, user, time, source
suspicious = []
for d in rows:
    app = app_of(d.get("ServiceName") or "")
    st = int(d.get("DownstreamStatus", 0))
    ip = d.get("ClientHost", "")
    path = (d.get("RequestPath") or "").split("?")[0]
    per_app[app][f"{st // 100}xx"] += 1
    per_ip[ip] += 1
    ip_status[ip][st] += 1
    if d.get("RequestMethod") == "POST" and (app, path) in LOGIN and st == 200:
        logins.append((app, ip, "", d.get("time", ""), "traefik"))
    routine = (app, d.get("RequestMethod"), path.lower()) in ROUTINE
    if app in ("jellyfin", "sftpgo") and 200 <= st < 400 and SENSITIVE.search(path) and not routine:
        suspicious.append((app, ip, st, path[:100], d.get("time", "")))

# ---- SFTPGo's own login events (they carry the username) ----
for line in read("dell_sftpgo.txt").splitlines():
    try:
        d = json.loads(line)
    except ValueError:
        continue
    if d.get("sender") == "login":
        logins.append(("sftpgo", d.get("ip", ""), d.get("username", ""), d.get("time", ""), "sftpgo"))

# ---- SSH ----
ssh_ok, ssh_fail, ssh_unexpected, ssh_candidates = [], collections.Counter(), [], []
for host, name in (("vps", "vps_ssh.txt"), ("dell", "dell_ssh.txt"), ("mac", "mac_ssh.txt")):
    for line in read(name).splitlines():
        m = re.search(r"(Accepted|Failed) (\S+) for (invalid user )?(\S+) from (\S+)", line)
        if not m:
            continue
        verdict, method, _, user, ip = m.groups()
        if verdict == "Accepted":
            ssh_ok.append((host, user, ip, method))
            if not home_net(ip):
                ssh_candidates.append((host, user, ip, method))
        else:
            ssh_fail[(host, ip)] += 1

# ---- CrowdSec ----
scenarios = collections.Counter()
banned_ips = set()
try:
    alerts = json.loads(read("vps_crowdsec.json") or "[]") or []
except ValueError:
    alerts = []
for a in alerts:
    scenarios[a.get("scenario", "?")] += 1
    src = (a.get("source") or {}).get("ip") or (a.get("source") or {}).get("value")
    if src:
        banned_ips.add(src)

# ---- Baseline of known login sources ----
try:
    known = json.load(open(baseline_path))
except (OSError, ValueError):
    known = {}
now = time.strftime("%Y-%m-%d")
new_sources = []
for app, ip, user, when, _ in logins:
    key = f"{app}|{ip}"
    if key not in known:
        new_sources.append((app, ip, user, when))
        known[key] = {"first_seen": now, "user": user}
for host, user, ip, method in ssh_candidates:
    key = f"ssh|{host}|{ip}"
    if key not in known:
        ssh_unexpected.append((host, user, ip, method))
        known[key] = {"first_seen": now, "user": user}
with open(baseline_path, "w") as f:
    json.dump(known, f, indent=1, sort_keys=True)
os.chmod(baseline_path, 0o600)

# ---- Extracts ----
os.makedirs(out, mode=0o700, exist_ok=True)
def write_csv(name, header, data):
    with open(os.path.join(out, name), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(data)
write_csv("logins.csv", ["app", "ip", "user", "time", "source", "new_source"],
          [(a, i, u, t, s, int(any(n[0] == a and n[1] == i for n in new_sources))) for a, i, u, t, s in logins])
write_csv("top-sources.csv", ["ip", "requests", "statuses", "banned_by_crowdsec"],
          [(ip, n, " ".join(f"{k}:{v}" for k, v in sorted(ip_status[ip].items())), int(ip in banned_ips))
           for ip, n in per_ip.most_common(50)])
write_csv("suspicious-success.csv", ["app", "ip", "status", "path", "time"], suspicious)
write_csv("ssh-accepted.csv", ["host", "user", "ip", "method"], ssh_ok)

blocked = sum(c.get("4xx", 0) for c in per_app.values())
lines = [f"# Access audit {now}", "",
         f"Requests on the public services: {len(rows)} from {len(per_ip)} addresses.", ""]
lines += ["| App | 2xx | 3xx | 4xx | 5xx |", "|---|---|---|---|---|"]
for app, c in sorted(per_app.items()):
    lines.append(f"| {app} | {c['2xx']} | {c['3xx']} | {c['4xx']} | {c['5xx']} |")
lines += ["", f"CrowdSec raised {len(alerts)} alerts: " +
          (", ".join(f"{k} x{v}" for k, v in scenarios.most_common(6)) or "none"), ""]
lines += [f"Successful logins: {len(logins)}; from a **new source**: {len(new_sources)}"]
lines += [f"- NEW {a} login from {i} ({u or 'user not logged'}) at {t}" for a, i, u, t in new_sources]
lines += ["", f"2xx answers to probes for admin or secret paths on public apps: {len(suspicious)}"]
lines += [f"- {a} {i} {s} {p}" for a, i, s, p, _ in suspicious[:20]]
lines += ["", f"SSH accepted: {len(ssh_ok)}, from a new address outside house and tailnet: {len(ssh_unexpected)}; failed attempts: {sum(ssh_fail.values())}"]
lines += [f"- UNEXPECTED {h} {u} from {i} ({m})" for h, u, i, m in ssh_unexpected]
open(os.path.join(out, "summary.md"), "w").write("\n".join(lines) + "\n")

# ---- Metrics for Prometheus ----
metrics = {
    "homelab_audit_requests_24h": len(rows),
    "homelab_audit_blocked_4xx_24h": blocked,
    "homelab_audit_crowdsec_alerts_24h": len(alerts),
    "homelab_audit_logins_24h": len(logins),
    "homelab_audit_new_login_sources": len(new_sources),
    "homelab_audit_suspicious_success": len(suspicious),
    "homelab_audit_unexpected_ssh": len(ssh_unexpected),
    "homelab_audit_last_run_timestamp_seconds": int(time.time()),
}
tmp = metrics_path + ".tmp"
with open(tmp, "w") as f:
    for k, v in metrics.items():
        f.write(f"# TYPE {k} gauge\n{k} {v}\n")
os.chmod(tmp, 0o644)
os.replace(tmp, metrics_path)
print(open(os.path.join(out, "summary.md")).read())
