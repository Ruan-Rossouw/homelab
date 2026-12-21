# Primary Node

This document answers: **what's set up by hand on the Dell, and how do we
rebuild it?** For the Mac's equivalents, see [`second-node.md`](second-node.md).

## Role

The Dell (primary node) is a Dell Inspiron 3580 laptop, hostname
`dell-homelab-server`, at `192.168.68.110`. It has 8 logical cores and 7.6 GB
of usable RAM, and runs Ubuntu Server 26.04.1 LTS. It moved there from ZimaOS
on about 2026-12-15. The old setup is kept as a historical record in
[`zimaos.md`](zimaos.md).

It runs AdGuard Home (primary DNS), Portainer, Tailscale, Backrest,
node-exporter, and cAdvisor.

Not running since the migration:

- **The media services:** Jellyfin, Seerr, Sonarr, Radarr, Prowlarr,
  Decypharr, Byparr, Trailarr, and Prefetcharr. They come back later,
  and not before the internal disk has gone a week without a fault (see
  [Internal Disk](#internal-disk)).
- **Uptime Kuma:** it moved to the Mac (second node). The Dell's copy is
  stopped, with its data kept as a fallback.

- **Prometheus and Grafana:** they moved to the Mac on 2026-12-18. The Dell's
  copies are stopped, with their data kept as a fallback. Prometheus on the
  Mac still collects the Dell's figures.
- **Home Assistant:** it moved to the Mac on 2026-12-18. The Dell's copy is
  stopped, with its data kept as a fallback.
- **Caddy:** it moved to the Mac on 2026-12-18, so the `.home` names keep
  working when the Dell is down. The Dell's copy is stopped.

The Dell keeps media, SMB, and Backrest. SFTPGo, for sharing files with
people outside the house, runs here and is published through the VPS
(see [`vps.md`](vps.md)).

Each service deploys from `services/<name>/compose.yml`. The settings below
live outside Git and must be recreated on a rebuild.

## Disks

| Disk | Filesystem | Where |
|---|---|---|
| Internal 1 TB SATA hard disk | ext4 | `/` |
| 1 TB USB drive | exFAT | `/DATA/Backup`, read-only |
| 2 TB USB drive | NTFS (`ntfs3`) | `/DATA/Media`, read-only |

`/DATA` is an ordinary folder on the root partition. On ZimaOS it was a mount
of its own, so anything that looks for a `/DATA` mount point needs changing.

Both USB drives have been mounted read-only in `/etc/fstab` since the
migration, on purpose. Local backups to `/DATA/Backup` are off as a result.
The nightly Backblaze B2 backup doesn't depend on that drive; see
[`backup.md`](backup.md).

Mount the USB drives by UUID, never by `/dev/sdX` name.
[`storage.md`](storage.md) covers what each drive is for.

## Internal Disk

The internal disk stalled once on 2026-12-16: its SATA link reset, then
recovered by itself. Its SMART counters are clean. SATA link power saving was
turned off on 2026-12-17 with a udev rule in `/etc/udev/rules.d/`, which sets
the link to `max_performance`.

Check the setting with:

```bash
cat /sys/class/scsi_host/host*/link_power_management_policy
```

## Screen Off

`backlight-off.service` turns the built-in screen off at boot. Nothing in the
unit depends on ZimaOS: it is in
[`zimaos.md`](zimaos.md#backlight-off-at-boot), with the command to turn the
screen back on.

## Backlight and Disk Health Metrics

Backlight state and SMART data reach Prometheus as `.prom` files in
node-exporter's textfile folder,
`/DATA/Infrastructure/node-exporter/textfile_collector`. Grafana alerts read
both.

The backlight metric is still called `zimaos_backlight_on`. Renaming it would
break its alert unless both change together.

## Firewall

Prometheus, cAdvisor, and node-exporter accept connections from the Dell
itself and from the Mac (`192.168.68.114`), and not from other machines.
Backrest accepts connections only from the Dell.

### Docker guard (port 2375)

The Docker guard (`services/docker-guard`) lets the Hub on the Mac list and
restart the Dell's containers. Its port is limited to the Mac the same way as
the monitoring ports: in `/usr/local/sbin/homelab-restrict-ports`, `2375` is
added to all four port lists (`HOST_PORTS`, `CONTAINER_PORTS`,
`MONITOR_HOST_PORTS`, `MONITOR_CONTAINER_PORTS`), then
`sudo systemctl restart homelab-restrict-ports`. From any other device, and
from the tailnet, the port times out; the guard also needs its token.

Don't reuse the script in [`zimaos.md`](zimaos.md) on a rebuild. It predates
the exception for the Mac and would cut it off.

## Restart After Power Loss

AC Recovery in the BIOS turns the machine on when power returns. It is a
firmware setting, so reinstalling the operating system doesn't change it.

## Auto-Deploy

Not installed on the Dell yet (2026-12-17): after a merge, deploy by hand.
The shared script and the install steps for both machines are in
[`second-node.md`](second-node.md#auto-deploy). The user and folder
permissions it needs are in
[`zimaos.md`](zimaos.md#auto-deploy-on-merge-to-main).

## Rebuild Order

1. Install Ubuntu Server and Docker.
2. Mount the USB drives, then recreate the settings above.
3. Clone this repository to `/DATA/Infrastructure/homelab`.
4. Restore `/DATA/AppData` from backup, following
   [`disaster-recovery.md`](disaster-recovery.md).
5. Start each service, following its own README.
6. Install the auto-deploy timer.

## Still to Confirm After the Migration

Whether these were set up again on Ubuntu, and how, hasn't been checked. The
links describe the ZimaOS version, not the current state.

- [Docker waits for the USB drives](zimaos.md#docker-waits-for-external-mounts-before-starting)
- [Shutdown on low battery](zimaos.md#battery-based-graceful-shutdown-no-external-ups)
- [Firewall rules](zimaos.md#restrict-internal-only-services-to-loopback--docker-traffic):
  which tool applies them now, and where they are stored
- The scripts and timers behind the
  [backlight](zimaos.md#backlight-left-on-alert-textfile-collector) and
  [SMART](zimaos.md#smart-disk-health-capture-textfile-collector) metrics
- [Docker `live-restore`](zimaos.md#docker-daemon-live-restore-enabled)
- [Host timezone](zimaos.md#host-timezone)
- [Developer environment](zimaos.md#developer-bootstrap), including the
  `sops` wrapper and the age key
- Port 53: how Ubuntu's own DNS listener was turned off for AdGuard. ZimaOS
  has no section on this; the Mac's steps are in
  [`second-node.md`](second-node.md#port-53-and-dns)
- SMB: ZimaOS's built-in file sharing is gone, and what replaces it isn't
  recorded yet
