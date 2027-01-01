# Monitoring and Alerting

This document answers: **how would I find out that something is wrong, and
what covers what?** The goal is to worry less: a quiet phone should mean
everything is fine, and a morning message should say so.

As of 2026-12-21.

## The Short Version

| You hear about it from | When | Covers |
|---|---|---|
| **The morning digest** (ntfy, 07:40) | Every day | "All quiet", or a list of what needs a look. If it doesn't arrive, the Mac or the internet is down |
| **Grafana alerts** (ntfy) | Within minutes | About 40 rules: disks, CPU, memory, temperature, restarts, backups, deploys, containers, Tailscale key, power |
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

## What Is Still Manual, and What Replaced It

Reviewed 2026-12-21. Each row is something that used to depend on remembering.

| Chore | Now | Still needs a person |
|---|---|---|
| Noticing a broken backup | Alerts, plus a monthly restore test | Fixing it |
| Noticing the Tailscale key is about to expire | Alert 14 days ahead, line in the morning digest | Renewing it. **Better: switch off key expiry for the two servers** (Tailscale admin console, Machines, Disable key expiry). They are machines, not people, and this removes the chore for good |
| Restarting after a kernel update | Alert after 3 days | Choosing the moment. A candidate for automation on the VPS only |
| Checking who logged in to the public services | Daily access audit and baseline of known sources | Deciding about a new source |
| Rerunning the exposure check and the image scans | Weekly scan, with alerts | Merging Renovate's fix |
| Restarting a stuck container | Auto-restart for unhealthy allow-listed containers | Finding out why |
| Merging safe image updates | `renovate-review` skill, on request | Invoking it. Candidate: let Renovate automerge patch updates once CI passes |
| Re-decrypting secrets after a change | Unchanged | `scripts/secrets-decrypt.sh` by hand; auto-deploy doesn't notice a changed `secrets.enc.env` |
| Dell outbound firewall chain | Runtime-only, lost at a restart | Make it persistent when enforcing (see `security.md`) |

## Who Used the Public Services (Access Audit)

`scripts/access-audit/`, daily at 06:45 on the Mac. It reads the last 24 hours
of Traefik's access log and CrowdSec's alerts from the VPS, SFTPGo's login
events from the Dell, and SSH logins on the VPS, the Dell and the Mac. Output
goes to `/DATA/AppData/security-audit/<date>/` (backed up to Backblaze with the
rest of AppData, kept 90 days):

- `summary.md`: requests per app, refusals, CrowdSec alerts by scenario, logins, flags.
- `logins.csv`, `top-sources.csv`, `suspicious-success.csv`, `ssh-accepted.csv`: extracts you can open in a spreadsheet.
- `known-logins.json`: the baseline. A login is "new" the first time an address logs in to an app; it is reported once and then becomes known.

Three things raise an alert: a **new login source**, a **2xx answer to a probe
for an admin, setup or secret path** on Jellyfin or SFTPGo, and an **SSH login
from an unfamiliar public address**. The audit shows that someone got an
answer; a person decides if it was a friend. Reading
`/System/Configuration/encoding` on Jellyfin is not counted: its apps do that
after every sign-in, and it is refused without one. Headers with cookies or tokens are
redacted by Traefik and never copied.

## Security Scans

`scripts/security-scan/`, Sundays at 03:40 on the Mac: the exposure check
(`public-exposure-check`, including a full port scan of the VPS) and Trivy over
every image running on the Mac and the Dell, listing only flaws that have a
fix. The report goes to `/DATA/AppData/security-audit/scans/`. The weekly
GitHub workflow still scans the public images from outside. Needs
`PUBLIC_DOMAIN=` in `~/.config/homelab/security-scan.env` (not in Git).

A scan that cannot look does not report a result. With no internet it waits up
to an hour, then gives up. If the exposure check or any image cannot be checked,
the report says INCOMPLETE, the affected numbers keep their previous values and
`homelab-scan.service` fails, which raises the failed-unit alert. After fixing
the cause, run `bash scripts/security-scan/scan.sh`; the unit stays marked
failed until its next successful run or `sudo systemctl reset-failed
homelab-scan`.

## Automatic Repair

Only what is safe to repeat, and always visible:

- **Unhealthy containers** (`scripts/auto-remediate/`, every 5 minutes, both
  machines): an allow-listed container that is unhealthy for two checks in a
  row is restarted, at most 3 times an hour, never during a backup or deploy.
  Decypharr, Jellyfin and Backrest are not on the list. Every restart raises
  **Container Auto-Restarted**, so a quiet fix is never invisible.
- **Lost boot race:** if `docker-guard` is down because the network was not up
  when Docker started it ("cannot assign requested address"), it is started.
  A container stopped by hand is left alone.
- **Bans:** CrowdSec bans scanners and brute-forcers by itself, and the Newt
  allowlist keeps it from banning the house.
- **Drift:** auto-deploy re-applies what is in Git within five minutes.
- **Image flaws:** Renovate opens the fixing PR; the next weekly scan confirms.

**Deliberately not automatic:** disabling accounts, changing firewalls, deleting
data, restarting machines, merging major updates. Those need a person.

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
- **After a long power cut** it is not confirmed that either laptop starts
  again by itself when the power returns.
- **ntfy topic is a public name.** Anyone who learns it can read or send
  alerts. Replacing it is deferred.
- **No log search.** Logs are in `journalctl` and `docker logs` on each machine.
- **The VPS is checked once a night**, not every minute, apart from Uptime Kuma
  watching the public sites. An outage of the public sites is caught within a
  minute; a full disk or a stopped CrowdSec by the next morning.

## Network Watchdog

On 24 December 2026 the Mac's USB Ethernet adapter stopped sending
(`r8152 ... Tx status -71`). The Mac kept running with the lid closed, off the
network, until 31 December. Every backup in between failed, and because the
power key was ignored it looked dead.

| Where | What | When |
|---|---|---|
| Mac, `scripts/net-watchdog/` | Resets the USB adapter | 3 minutes without the router and the Dell, then every 5 |
| Mac | Restarts itself | 10 minutes, on mains only, at most once an hour and 3 times a day |
| Dell, `scripts/peer-watch/` | ntfy "Mac is unreachable", and "Mac is back" | After about 10 minutes |

Install: `sudo bash scripts/install-monitoring-mac.sh` on the Mac and
`sudo bash scripts/install-peer-watch-dell.sh` on the Dell. Test the watchdog
without touching anything: `bash scripts/net-watchdog/test.sh`. Its actions are
in `journalctl -u homelab-net-watchdog`. Before unplugging the Mac's network on
purpose, stop `homelab-net-watchdog.timer`.

## 2026-12-21: The Mac Powered Off

`journalctl` shows: lid opened at 12:15:15, **"Power key pressed short"** at
12:15:32, then a clean power-off. Nothing crashed and the power didn't fail:
someone pressed the laptop's power key. Fix, once:

```bash
sudo mkdir -p /etc/systemd/logind.conf.d
printf '[Login]\nHandlePowerKey=ignore\nHandlePowerKeyLongPress=poweroff\n' | sudo tee /etc/systemd/logind.conf.d/power-key.conf
sudo systemctl kill -s HUP systemd-logind
```

That makes a short press do nothing and a long press a clean stop. The
hardware's forced power-off (holding the key longer) still works. The new "Machine Restarted"
alert and the morning digest would have shown the event within minutes.
