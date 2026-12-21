# Monitoring and Alerting

This document answers: **how would I find out that something is wrong, and
what covers what?** The goal is to worry less: a quiet phone should mean
everything is fine, and a morning message should say so.

As of 2026-12-21.

## The Short Version

| You hear about it from | When | Covers |
|---|---|---|
| **The morning digest** (ntfy, 07:40) | Every day | "All quiet", or a list of what needs a look. If it doesn't arrive, the Mac or the internet is down |
| **Grafana alerts** (ntfy) | Within minutes | About 30 rules: disks, CPU, memory, temperature, restarts, backups, deploys, containers, Tailscale key, power |
| **healthchecks.io** (email, ntfy) | If the Mac goes silent for 10 minutes | The Mac itself, the house's power and internet, and the Mac's key services |
| **Uptime Kuma** (ntfy) | Within a minute | Every web service, from outside the containers, including the three public sites |
| **CrowdSec** (on the VPS) | Continuous, no message | Bans scanners and brute-forcers on the public sites |

Two independent paths matter most. If the Mac is down, Grafana is down with
it, so **healthchecks.io is the only thing that can tell you**. The Dell being
down is covered by Grafana on the Mac.

## What Watches What

### Metrics (Prometheus on the Mac, every 15 s)

node-exporter and cAdvisor on both machines. node-exporter also reads small
files from `/DATA/Infrastructure/node-exporter/textfile_collector/`, written
by timers:

| File | Written by | Machine |
|---|---|---|
| `homelab_backup.prom` | `scripts/second-node-backup/backup.sh` (02:00) | Mac |
| `homelab_restore_test.prom` | `scripts/second-node-backup/restore-test.sh` (monthly) | Mac |
| `homelab_deploy.prom` | `scripts/second-node-deploy/deploy.sh` (5 min) | both |
| `homelab_vps_pull_backup.prom`, `homelab_vps_health.prom` | `scripts/vps-pull-backup/pull.sh` (nightly): the snapshot, then the VPS's disk, updates, restart-needed, failed units and containers | Mac |
| `homelab_host.prom` | `scripts/host-health/host-health.sh` (10 min) | both |
| `smart.prom`, `backlight.prom` | host timers | Dell |

`homelab_host.prom` holds: restart needed, updates waiting, failed systemd
units, containers down or unhealthy, kernel disk errors in the last hour, how
long the Tailscale key has left, and (Dell only) when Backrest last made a
snapshot and how many errors it logged this week.

### Alerts (Grafana, provisioned as code)

All in `services/grafana/config/provisioning/alerting/rules.yaml`, all sent to
ntfy. Added on 2026-12-21:

| Alert | Fires when |
|---|---|
| Restart Needed | Updates need a restart and 3 days have passed |
| Updates Not Installing | Packages have been waiting for 3 days |
| Systemd Unit Failed | Any unit is in the failed state for 10 minutes |
| Container Down or Unhealthy | A container is stopped, restarting or unhealthy for 15 minutes |
| Disk Errors in Kernel Log | A link reset, freeze or I/O error (how the Dell's disk trouble started) |
| Tailscale Key Expires Soon | Less than 14 days left (the Dell's expires 2027-01-19) |
| Machine Restarted | A node's boot time changed in the last 10 minutes |
| Memory Nearly Exhausted | Under 8% available for 15 minutes |
| CPU Temperature High | Above 90 C for 10 minutes |
| Host Health Check Stopped | The metrics file is older than an hour |
| Dell Offsite Backup Overdue | No Backrest snapshot for 26 hours |
| Backup Restore Test Failed / Overdue | The monthly restore test failed, or none passed in 40 days |

Earlier alerts: CPU, load, disk capacity (system, Backup, Media), swap,
container restart loop, battery, SMART, deploy failed, node unreachable, Mac
backup failed and overdue, VPS snapshot pull overdue, backlight.

### Containers that are stopped on purpose

`HEALTH_IGNORE_CONTAINERS` (a space-separated list of container names) in the
host-health service keeps them from alerting. On the Dell the old fallback
containers (file-browser, caddy, grafana, prometheus, uptime-kuma,
home-assistant) are listed until they are deleted. Edit with
`sudo systemctl edit homelab-host-health.service`.

## Installing on the Mac

One command, once (it is safe to run again):

```bash
sudo bash /DATA/Infrastructure/homelab/scripts/install-monitoring-mac.sh
```

It installs the host-health, digest and restore-test timers and turns off the
power key (below). The Dell's host-health timer is installed with
`HEALTH_IGNORE_CONTAINERS` and `BACKREST_OPLOG` set in
`/etc/systemd/system/homelab-host-health.service.d/dell.conf`.

## Backups

| What | Where | Checked how |
|---|---|---|
| The Mac's `/DATA/AppData` | Backblaze B2, 02:00 nightly, restic | Grafana: failed and overdue. Weekly `restic check`. **Monthly restore test** (new, below) |
| The Dell's `/DATA/AppData` | Backblaze B2, 01:00 nightly, Backrest | Grafana: **overdue** (new: reads Backrest's history, so a silent stop is caught) |
| The VPS | Snapshot pulled to the Mac nightly, then included in the Mac's backup | Grafana: overdue |
| This repo | GitHub, plus a clone on both machines | n/a |
| Media | See `backup.md` for what the Dell's plan covers | SMART alerts |

### Restore test

`scripts/second-node-backup/restore-test.sh`, monthly (1st, 04:30). It reads
5% of the repository's data, restores Home Assistant's `.storage` and Uptime
Kuma's database from the newest snapshot into a scratch folder, checks that the
JSON parses and the SQLite file passes `integrity_check`, deletes the scratch
folder, and reports to Prometheus. Install on the Mac:

```bash
cd /DATA/Infrastructure/homelab/scripts/second-node-backup
sudo cp homelab-restore-test.service homelab-restore-test.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now homelab-restore-test.timer
sudo systemctl start homelab-restore-test.service   # run it once now
journalctl -u homelab-restore-test -n 20
```

A backup nobody has restored is a hope. This turns the hope into a number.

## Updates

| What | How | Cadence |
|---|---|---|
| Container images | Renovate opens PRs (`renovate.json`); the `renovate-review` skill merges clean patch and minor bumps; auto-deploy rolls them out | Saturday, before 06:00 |
| Ubuntu packages | `unattended-upgrades` on both machines (security updates) | Daily |
| Restarts after kernel updates | Not automatic. **Restart Needed** alerts after 3 days | You choose the moment |
| Image vulnerabilities | Weekly Trivy workflow (`.github/workflows/image-scan.yml`) | Weekly |
| The VPS | `unattended-upgrades` there; **VPS Restart Needed** alerts after a kernel update | Daily |

## Security Checks

| Check | How | Cadence |
|---|---|---|
| What the internet can reach | `scripts/public-exposure-check/check.sh` | After any change to Traefik, CrowdSec or firewalls |
| Dell outbound traffic from public containers | Log-only chain `HL-EGRESS-AUDIT`; `journalctl -k` and search for HL-EGRESS-AUDIT | Review, then decide on enforcement |
| Scanners and brute force on the public sites | CrowdSec bans (see `security.md`) | Continuous |
| Tailscale key expiry | Grafana alert | 14 days ahead |

## Known Gaps

- **The Mac is the single place alerts come from.** If it is off, only
  healthchecks.io speaks. The Dell's own services can't alert by themselves.
- **No power-cut protection.** Both machines rely on laptop batteries; the Dell
  shuts down cleanly at 20%. A UPS is still on the list.
- **The Mac's power key shuts it down** at a short press. Set
  `HandlePowerKey=ignore` (see the 2026-12-21 note below).
- **ntfy topic is a public name.** Anyone who learns it can read or send
  alerts. Replacing it is deferred.
- **No log search.** Logs are in `journalctl` and `docker logs` on each machine.
- **The VPS is checked once a night**, not every minute, apart from Uptime Kuma
  watching the public sites. An outage of the public sites is caught within a
  minute; a full disk or a stopped CrowdSec by the next morning.

## 2026-12-21: The Mac Powered Off

`journalctl` shows: lid opened at 12:15:15, **"Power key pressed short"** at
12:15:32, then a clean power-off. Nothing crashed and the power didn't fail:
someone pressed the laptop's power key. Fix, once:

```bash
sudo mkdir -p /etc/systemd/logind.conf.d
printf '[Login]\nHandlePowerKey=ignore\nHandlePowerKeyLongPress=ignore\n' | sudo tee /etc/systemd/logind.conf.d/power-key.conf
sudo systemctl kill -s HUP systemd-logind
```

That makes a short or long press do nothing. The hardware's forced power-off
(holding the key about 5 seconds) still works. The new "Machine Restarted"
alert and the morning digest would have shown the event within minutes.
