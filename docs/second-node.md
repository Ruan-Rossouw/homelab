# Second Node

This document answers: **what's set up by hand on the second node, and how
do we rebuild it?** For the Dell's equivalents, see [`zimaos.md`](zimaos.md).

## Role

A 2013 MacBook Pro running Ubuntu Server at `192.168.68.114` (a DHCP
reservation on the Deco). It runs small, steady services only: a second
AdGuard Home, Uptime Kuma, node-exporter, and cAdvisor. Uptime Kuma lives
here so that a Dell outage is detected from outside the Dell.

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

## Auto-Deploy

A timer checks `main` every five minutes and redeploys what changed, like the
Dell's poller (see "Auto-Deploy on Merge to Main" in
[`zimaos.md`](zimaos.md)). The script and units live in
`scripts/second-node-deploy/`. It differs from the Dell's version in four
ways:

- **Only the services listed in the script deploy here.** The Dell's script
  deploys any service that changed, which would start the media stack on this
  node. Add a service to `SERVICES` when it moves here.
- **AdGuard changes wait 24 hours after merging,** so the Dell runs a new
  version first and a bad release can't break DNS on both nodes at once.
- **A change under a service's `config/` recreates its container,** since
  `docker compose up -d` alone wouldn't load it.
- **It does nothing while the checkout is on another branch.**

A failed service is retried on every run. Failures set `homelab_deploy_failed`
to `1`, which triggers the existing Grafana alert.

Install:

```bash
cd /DATA/Infrastructure/homelab/scripts/second-node-deploy
sudo cp homelab-deploy.service homelab-deploy.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now homelab-deploy.timer
```

The first run only records the current versions and deploys nothing. Check it
with `journalctl -u homelab-deploy.service -n 20`, and pause it with
`sudo systemctl stop homelab-deploy.timer`.

Changes to the script take effect on merge. Changes to the two unit files
need the install steps again.
