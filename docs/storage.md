# Storage

This document answers: **where does data live, and why there?** For how that
data gets protected, see [`backup.md`](backup.md) and
[`disaster-recovery.md`](disaster-recovery.md). For host setup, see
[`primary-node.md`](primary-node.md) (the Dell) and
[`second-node.md`](second-node.md) (the Mac).

## Physical Storage

Four drives across two machines. Each is a single point of failure: there is
no RAID on either one. The Dell has one internal drive bay and its other two
drives are USB-attached, so this is a constraint being worked around, not a
choice.

**The Dell (primary node):**

- **Internal drive** — 1 TB SATA hard disk (WD Blue Mobile, spinning), with
  one ext4 root partition mounted at `/`. It holds Ubuntu and, under `/DATA`,
  `AppData/` and `Infrastructure/`. Deliberately not used for media or
  backups.
- **2 TB external USB drive** — NTFS, label `ExtHD-2TB`,
  `UUID=904861014860E784`, mounted read-only at `/DATA/Media`. The primary
  media library: the drive's own original content plus a photo/video
  collection migrated from a separate 1 TB drive that has since been
  repurposed below.
- **1 TB external USB drive** — exFAT, label `ExtHD-1TB`, `UUID=6A64-686E`,
  mounted read-only at `/DATA/Backup`. Reformatted from HFS+ (its original
  filesystem from prior use on a Mac) to exFAT so Linux can mount it natively
  — the reformat itself went through a Mac, since macOS reads/writes both
  filesystems natively but Linux's HFS+ support proved unreliable. It holds
  the local restic repository, which is not being updated at the moment (see
  [`backup.md`](backup.md)).

**The Mac (second node):**

- **Internal SSD** — 228 GB, ext4, mounted at `/`. It holds Ubuntu and the
  Mac's own `/DATA`. Nothing on it is backed up yet.

RAID would only protect against a drive failing. It does nothing for
accidental deletion, corruption, or ransomware, which is why `backup.md`
matters.

### `/DATA` Is an Ordinary Folder

On both machines `/DATA` is a plain folder on the root disk. Under ZimaOS it
was a separate partition of about 904 GB on the Dell's internal drive, with
the operating system elsewhere. Two things follow from the change:

- **A full `/DATA` fills the operating system's disk too.** Watch free space
  on `/`. There is no separate `/DATA` filesystem to watch.
- **Reinstalling the OS can erase `/DATA`.** Make sure a backup exists first.

### The USB Drives Are Read-Only

Since the move to Ubuntu (about 2026-12-15), both USB drives are deliberately
mounted read-only in the Dell's `/etc/fstab`. While that lasts:

- Existing media and old local snapshots can be read.
- Nothing can be added, changed or deleted on either drive, so there are no
  new downloads or photos on `/DATA/Media`.
- **Local backups are off,** because restic can't write to `/DATA/Backup`.

Both drives are listed in `/etc/fstab` by `UUID` (not device name —
`/dev/sdX` assignment isn't guaranteed stable across reboots on a box with
multiple USB drives). Use the `nofail` option, since a USB drive being
unplugged should never block the server from booting. This is server-local
state, not something `git clone` restores — see
[`disaster-recovery.md`](disaster-recovery.md#5-bring-back-the-media-library)
for entries to recreate it.

### Disk Health

**The Dell's internal disk stalled once, on 2026-12-16.** It stopped
responding, the SATA link was reset, and it recovered by itself.

- **Cause:** not established.
- **Change made:** SATA link power saving was turned off on 2026-12-17 with a
  udev rule, in case it was the trigger. That isn't proven to be the fix.
- **SMART counters:** clean.
- **Extended self-test:** started on 2026-12-17; the result wasn't known when
  this was written.
- **Until it's settled:** the media services stay off the Dell until the disk
  has gone a week without a fault.

**Monitoring, added 2026-08-22.** With no RAID, a capacity alert alone
("drive is full") was never enough; something has to watch for "drive is
dying". SMART data from the Dell's drives reaches node-exporter's textfile
collector and backs two Grafana alerts: overall SMART health FAILED
(`smart_health_failed`), and a Reallocated/Pending sector count going nonzero
(`smart_reallocated_pending_sectors`), the classic early warning before an
outright failure. The original design is in [`zimaos.md`](zimaos.md), "SMART
Disk Health Capture". Capacity alerts cover `/`, `/DATA/Media` and
`/DATA/Backup`.

Two gaps:

- A stall like the one above doesn't trigger either alert, because the SMART
  counters stayed clean.
- No SMART monitoring is documented for the Mac's SSD.

## `/DATA` Layout

On the Dell:

```text
/DATA                        # ordinary folder on the internal drive
├── AppData/<service>        # persistent application data, one dir per service
├── Backup/                  # local restic repository — separate 1TB exFAT USB drive, read-only
├── Media/                   # media library — separate 2TB NTFS USB drive, read-only
└── Infrastructure/
    └── homelab/             # this git repo
```

`Media/` and `Backup/` are mount points for distinct physical disks, not
directories on the internal drive — losing the internal drive doesn't take
either of them down, and vice versa. Under ZimaOS, `Infrastructure/` also held
the developer environment (`docker-config/` and `developer/`, see
[`zimaos.md`](zimaos.md)); whether those folders still exist on Ubuntu hasn't
been confirmed.

The Mac has `AppData/` and `Infrastructure/homelab/` only.

## Persistent Data Convention

Application state lives at `/DATA/AppData/<service-name>/`, bind-mounted into
that service's containers — never inside the Git repo. This is the storage
side of the "repo defines infrastructure, it doesn't hold state" principle in
`architecture.md`: `/DATA/AppData` can be large, binary, and constantly
changing; the repo stays small, textual, and diffable.

The repo itself lives on each machine at `/DATA/Infrastructure/homelab/`, kept
separate from application state (`AppData/`) so that wiping or rebuilding one
doesn't touch the other.

## AppData Permissions: Non-Root Containers Need an Explicit `chown`

Answered, not assumed — verified when Prometheus (Phase 3) first hit this.
Under ZimaOS, `/DATA` itself was `root:root` (`zimaos.md`), but a
freshly-`mkdir`'d `AppData/<service>` subdirectory is owned by whichever user
ran the command (still true on Ubuntu), not by whatever UID the container
happens to run as. Every service through Phase 2 (Portainer, AdGuard,
Tailscale) and
Uptime Kuma in Phase 3 sidestepped this by running as root inside the
container, which can always write regardless of host-side ownership.
Prometheus was the first to run as a non-root UID by default (`nobody`,
`65534`) — its container hit `permission denied` on startup and sat in a
silent restart loop (looked "up" in `docker ps`, actually crash-looping)
until `services/prometheus/README.md`'s deploy steps added an explicit
`chown -R 65534:65534` before first start.

**Standing rule going forward:** before deploying any service, `docker pull`
the image first (`docker inspect` only works on images already present
locally — Grafana's deploy hit exactly this ordering mistake), check what
UID it runs as (`docker inspect <image> --format '{{.Config.User}}'`), and
`chown` the `AppData` directory to match *before* first start if it's
non-root — don't wait for a crash loop to reveal it.

**That check alone isn't always sufficient** — Decypharr (Phase 4) exposed
a gap: `docker inspect`'s `Config.User` reflects the image's *declared*
default, but some entrypoint scripts drop privileges to a different UID
internally at runtime regardless (Decypharr's does, starting as root and
switching to `1000:1000`), which `docker inspect` on the image can't see.
This didn't crash-loop the way Prometheus did — it surfaced instead as a
permission error partway through Decypharr's own setup wizard, when it
tried to create a directory under a mount the declared-root check had
said was fine. If a service behaves like it's ignoring an already-correct
`chown`, check the *actual running* UID after first start
(`docker exec <container> id`, or check which UID owns files the
container has already created) rather than trusting the pre-start image
inspection alone.

## Open Questions

- **3-2-1 is not met at the moment.** It was from 2026-07-28, with a local copy
  on `/DATA/Backup` and an offsite copy in Backblaze B2. Local backups have
  been off since the move to Ubuntu. The Mac has an offsite copy only. See
  [`backup.md`](backup.md#3-2-1-status).
- **When the USB drives become writable again** isn't decided here. Local
  backups, new media and a writable SMB share all depend on it.
