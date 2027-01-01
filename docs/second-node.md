# Second Node

This document answers: **what's set up by hand on the second node, and how
do we rebuild it?** For the Dell's equivalents, see
[`primary-node.md`](primary-node.md).

## Role

The Mac (second node) is a 2013 MacBook Pro running Ubuntu Server at
`192.168.68.114` (a DHCP reservation on the Deco). It runs small, steady
services only: a second AdGuard Home, Caddy, Uptime Kuma, Home Assistant,
Prometheus, Grafana, node-exporter, and cAdvisor. Uptime Kuma lives here so
that a Dell outage is detected from outside the Dell. Home Assistant and the
monitoring live here so that media or disk trouble there doesn't take them
down. Caddy runs here too, so the `.home` names don't depend on the Dell.
The Hub (`services/hub`, the house web app: power glance, wall tablet and
admin) runs here for the same reason: the "are we on the grid?" answer must
survive a Dell outage. Its `.env` (Home Assistant token, admin token) is set
up by hand and is not in Git; see its README.

**Planned:** Newt, the home end of the tunnel to the VPS (see
[`vps.md`](vps.md)), will run here too, since this machine stays up when the
Dell is down.

**An outside heartbeat reports the Mac going down.** Uptime Kuma and Grafana
both run here, so they can't. See [Heartbeat](#heartbeat).

Each service deploys from `services/<name>/compose.yml`, the same files the
Dell uses. The settings below live outside Git and must be recreated on a
rebuild.

## Port 53 and DNS

Ubuntu's `systemd-resolved` listens on port 53 by default, which stops
AdGuard starting. Turn that listener off, and point the host at public DNS
so that Uptime Kuma can still send alerts when the Dell is down:

```bash
sudo mkdir -p /etc/systemd/resolved.conf.d
printf '[Resolve]\nDNSStubListener=no\n' | sudo tee /etc/systemd/resolved.conf.d/adguard.conf
sudo rm /etc/resolv.conf
printf 'nameserver 1.1.1.1\nnameserver 9.9.9.9\n' | sudo tee /etc/resolv.conf
sudo systemctl restart systemd-resolved
```

The trade-off: the host itself can't resolve `.home` names.

## Lid

`/etc/systemd/logind.conf.d/lid.conf` keeps the machine running with the lid
closed:

```ini
[Login]
HandleLidSwitch=ignore
HandleLidSwitchExternalPower=ignore
HandleLidSwitchDocked=ignore
```

## Screen Off

The Dell's `backlight-off.service` doesn't work here, because this hardware
has no `intel_backlight` device. Instead, `screen-off.service` powers the
display off through the text console: at boot, and again after one idle
minute. Any key on the built-in keyboard wakes it.

```bash
sudo tee /etc/systemd/system/screen-off.service >/dev/null <<'UNIT'
[Unit]
Description=Power off the built-in screen (headless server); any key wakes it
After=getty@tty1.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/bin/sh -c 'setterm --term linux --powersave powerdown --powerdown 0 --blank 1 >/dev/tty1 </dev/tty1'
ExecStart=/bin/sh -c 'setterm --term linux --blank force >/dev/tty1 </dev/tty1'

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now screen-off.service
```

Check it with `cat /sys/class/drm/card*-eDP-1/dpms`, which should say `Off`.

## Fan

`mbpfan` controls the fan, using its default settings. The fan stays at its
minimum of about 1,300 RPM until the CPU passes 66°C. A short load test on
2026-12-17 took the CPU to 85°C and the fan to about 5,200 RPM, and both
settled within 30 seconds.

Keep the machine on a hard, flat surface. On soft bedding the case gets hot
while the CPU can stay too cool to trigger the fan.

## Restart After Power Loss

`restart-after-power-loss.service` sets a chipset register at every boot so
that the machine turns itself on when power returns. The address is specific
to this hardware. It has not been tested with a real power cut.

```ini
[Unit]
Description=Power on automatically after power loss (Apple Intel)

[Service]
Type=oneshot
ExecStart=/usr/bin/setpci -s 00:1f.0 0xa4.b=0

[Install]
WantedBy=multi-user.target
```

## Pushing to GitHub

The checkout pulls over HTTPS and pushes over SSH with a deploy key that only
works for this repository. The private key stays on the machine. On a
rebuild, create a new key and replace the old one under the repository's
**Settings → Deploy keys**, with write access enabled:

```bash
ssh-keygen -t ed25519 -N '' -C home-lab-mac-deploy -f ~/.ssh/homelab_deploy
cd /DATA/Infrastructure/homelab
git config core.sshCommand "ssh -i ~/.ssh/homelab_deploy -o IdentitiesOnly=yes"
git remote set-url --push origin git@github.com:Ruan-Rossouw/homelab.git
```

## Backup

A nightly timer backs up `/DATA/AppData` to the Mac's own Backblaze B2 bucket.
How it works and why: [`backup.md`](backup.md#the-mac-second-node).

**In Backblaze:**

1. Create a private bucket. Set its lifecycle to **Keep only the last version
   of the file**, so files that restic deletes don't stay billed.
2. Create an application key with access to that bucket only, read and write.
3. Save the key ID, the application key and a new repository password in the
   password manager. Without the repository password, the backup can't be
   read.

**On the Mac**, put them in a file only root can read. No quotes, and no
spaces around `=`:

```bash
sudo install -d -m 700 /etc/homelab-backup
sudo install -m 600 /dev/null /etc/homelab-backup/restic.env
sudo nano /etc/homelab-backup/restic.env
```

```text
RESTIC_REPOSITORY=b2:<bucket name>:/
RESTIC_PASSWORD=<repository password>
B2_ACCOUNT_ID=<keyID>
B2_ACCOUNT_KEY=<applicationKey>
```

Create the repository (once, on a new bucket only), run a first backup, then
install the timer:

```bash
cd /DATA/Infrastructure/homelab/scripts/second-node-backup
sudo bash backup.sh restic init
sudo bash backup.sh
sudo cp homelab-backup.service homelab-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now homelab-backup.timer
```

Check it later with `systemctl list-timers homelab-backup.timer` and
`journalctl -u homelab-backup.service`.

## Heartbeat

Every 5 minutes, `homelab-heartbeat.timer` checks that Prometheus, Grafana,
Uptime Kuma, Home Assistant and AdGuard's DNS answer on this machine, then
pings a check on [healthchecks.io](https://healthchecks.io):
`scripts/second-node-heartbeat/`.

- **Pings stop** when the Mac is off or frozen, or the house has lost power or
  internet. healthchecks.io alerts once its grace time has passed.
- **A failed service** is reported straight away, naming what failed, after one
  retry 30 seconds later.
- **During the nightly backup or an auto-deploy,** a failure isn't reported,
  because those stop containers on purpose for a moment. The next run, 5
  minutes later, checks again.

**On healthchecks.io:** create a check with period 5 minutes and grace time 10
minutes. Alerts go to the account's email; add the ntfy integration to get
them on the phone too.

**On the Mac:** the ping URL goes in a file only root can read, since anyone
with it can send pings. Then install the timer:

```bash
sudo install -d -m 700 /etc/homelab-heartbeat
sudo install -m 600 /dev/null /etc/homelab-heartbeat/heartbeat.env
sudo nano /etc/homelab-heartbeat/heartbeat.env   # HEARTBEAT_URL=https://hc-ping.com/<uuid>
cd /DATA/Infrastructure/homelab/scripts/second-node-heartbeat
sudo cp homelab-heartbeat.service homelab-heartbeat.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now homelab-heartbeat.timer
```

Check it with `journalctl -u homelab-heartbeat.service`.

## Auto-Deploy

A timer checks `main` every five minutes and redeploys what changed. Both
machines share one script, `scripts/second-node-deploy/deploy.sh`. As of
2026-12-17 it is installed on the Mac, but not yet on the Dell. The
reasons for this approach are in [`zimaos.md`](zimaos.md), "Auto-Deploy on
Merge to Main".

`HOMELAB_NODE` in each machine's systemd unit picks its service list, and the
script stops with an error if it isn't set:

| `HOMELAB_NODE` | Unit file | Services |
|---|---|---|
| `mac` | `homelab-deploy.service` | node-exporter, cadvisor, prometheus, grafana, uptime-kuma, home-assistant, music-assistant, hub, vaultwarden, caddy, adguard |
| `dell` | `homelab-deploy.dell.service` | node-exporter, cadvisor, portainer, backrest, tailscale, the media services (decypharr, byparr, prowlarr, sonarr, radarr, sonarr-1080p, radarr-1080p, jellyfin, combined-library, seerr, trailarr, prefetcharr), sftpgo, adguard |

The one exception: a machine named `home-lab-mac` counts as `mac` without the
setting, because its unit was installed before the setting existed. Once that
unit is reinstalled, remove the fallback from the script.

How it behaves:

- **Only listed services deploy.** Edit the lists in the script when a service
  moves.
- **AdGuard changes wait 24 hours on the second node.** The Dell updates
  straight away, so a bad release can't break DNS on both at once. Until the
  Dell's timer is installed, update the Dell by hand within those 24 hours, or
  the Mac gets the new version first.
- **The media services deploy in dependency order**, Decypharr first. Their
  `.env` files stay on the Dell by hand (they aren't decrypted by the deploy).
  If Decypharr is ever recreated, check that Jellyfin, Sonarr and Radarr can
  still see `/mnt`: the FUSE mount is made inside Decypharr's container, and the
  others only share it. Restart them if not. This is untested on the Dell.
- **A service stopped by hand stays stopped.** The log says why it was
  skipped, and the change deploys on the next run after you start it.
- **A change under a service's `config/` recreates its container,** since
  `docker compose up -d` alone wouldn't load it.
- **Caddy and Prometheus have their config checked first.** If the check
  fails, the running container is left alone.
- **Home Assistant also watches `custom-cards/`, `packages/`,
  `printer-keepalive/` and its `deploy-hook.sh`.** If only those changed, the
  hook copies the files and the container isn't touched. A changed package
  still needs a reload in Home Assistant.
- **A Home Assistant package can be turned off on the server.** Rename it to
  `<name>.yaml.off` in the live `packages` folder, and the hook won't copy it
  back. Remove the `.off` file to turn it on again.
- **It does nothing while the checkout is on another branch.**

- **A deploy that leaves a container unhealthy is rolled back** to the last
  good version, run from a worktree under `homelab-deploy/rollback/`. That
  commit is not tried again; the next change is. It is not done when the image
  of a service that keeps data changed, because the newer version may already
  have migrated it.

A failed pull or config check is retried on every run. Failures, including
rolled-back ones, set `homelab_deploy_failed` to `1`, which triggers the
existing Grafana alert.

See what it would do, without changing anything:

```bash
cd /DATA/Infrastructure/homelab
DRY_RUN=1 HOMELAB_NODE=dell bash scripts/second-node-deploy/deploy.sh
```

Install on the second node:

```bash
cd /DATA/Infrastructure/homelab/scripts/second-node-deploy
sudo cp homelab-deploy.service homelab-deploy.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now homelab-deploy.timer
```

Install on the Dell:

```bash
cd /DATA/Infrastructure/homelab/scripts/second-node-deploy
sudo cp homelab-deploy.dell.service /etc/systemd/system/homelab-deploy.service
sudo cp homelab-deploy.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now homelab-deploy.timer
```

The first run only records the current versions and deploys nothing. Check it
with `journalctl -u homelab-deploy.service -n 20`, and pause it with
`sudo systemctl stop homelab-deploy.timer`.

Changes to the script take effect on merge. Changes to the unit files need the
install steps again.
