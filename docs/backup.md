# Backup

This document answers: **what is backed up, how, and how often?** For what to
do if a server is lost, see [`disaster-recovery.md`](disaster-recovery.md).
For where the data physically lives, see [`storage.md`](storage.md).

## Current State

As of 2026-12-18.

| Data | Backblaze B2 (offsite) | Local USB drive |
|---|---|---|
| The Dell's `/DATA/AppData` | Nightly at 01:00; the 2026-12-17 run succeeded | Old copy only, not updated since about 2026-12-15 |
| The Dell's `/DATA/Media` | In the plan as of July 2026; not rechecked since the move to Ubuntu | Old copy only, not updated since about 2026-12-15 |
| The Mac's `/DATA/AppData` (Home Assistant, Uptime Kuma, the second AdGuard) | Nightly at 02:00, to its own bucket, since 2026-12-18 | None |

- **Local backups are off.** `/DATA/Backup` has been mounted read-only since
  the Dell (primary node) moved from ZimaOS to Ubuntu. See
  [`storage.md`](storage.md#the-usb-drives-are-read-only).
- **The Mac (second node) has its own backup**, separate from the Dell's.
  See [The Mac (Second Node)](#the-mac-second-node).

### 3-2-1 Status

The 3-2-1 rule asks for three copies, on two kinds of media, with one offsite.
**It isn't met at the moment:**

- **The Dell's AppData** has two current copies: the live one and Backblaze.
  The offsite part holds; the third copy is out of date.
- **The Mac's data** has two copies: the live one and Backblaze.

It was met for the Dell from 2026-07-28 until the move to Ubuntu, apart from
about 10 days in September when the local backup silently stopped (see the
2026-09-16 incident below).

## Tool: restic

Backups are taken with [restic](https://restic.net/), chosen over a simpler
tool like `rsync` for one specific reason: it works identically against a
local path and a cloud target (Backblaze B2, or any S3-compatible store),
without switching tools or re-architecting anything — just a different
`RESTIC_REPOSITORY` value. It also handles encryption and deduplication
natively, neither of which `rsync` gives you for free.

Restic runs in a container, not as a native binary. That began as a
constraint: ZimaOS had no package manager and a read-only root filesystem, so
a native install wasn't possible (see [`zimaos.md`](zimaos.md)). Ubuntu
removes the constraint, but the container still matches how every other
service in this repo is deployed.

## What's Backed Up

From the Dell (for the Mac, see [The Mac (Second Node)](#the-mac-second-node)):

- **`/DATA/AppData`** — persistent state for every service on the Dell,
  including the ones that are currently stopped.
- **`/DATA/Media`** — the primary media library (2 TB NTFS drive). Both plans
  had this path when they were last documented (2026-07-30). Check the offsite
  plan in Backrest before relying on it.

**Deliberately not backed up:**

- **`/DATA/Backup`** — the restic repository's own destination; backing up
  a repository into itself is meaningless.
- **`/DATA/Infrastructure/homelab`** (this repo) — already multi-copy via
  Git (GitHub and a clone on each machine), per the reasoning `roadmap.md`
  used to originally defer this document in Phase 1.
- **`/DATA/Infrastructure/developer`** — the developer environment set up
  under ZimaOS, recreatable from `bootstrap.sh` and `zimaos.md`, not runtime
  state.
- **`/DATA/AppData/decypharr/mnt`** (`/data/appdata/decypharr/mnt/**` in
  both Plans' excludes) — added 2026-07-30, see that day's incident below
  for why this one caused a real incident, not just a theoretical
  cleanliness concern.

## How It Runs

Restic runs via **Backrest** (`services/backrest/`), a web UI and scheduler
wrapping restic — see
[`services/backrest/README.md`](../services/backrest/README.md) for the
container, its mounts and how to open the UI. It runs on the Dell and has two
plans, which back up the same container-internal paths (`/data/media` and
`/data/appdata`):

| Plan | Repository | State |
|---|---|---|
| `homelab-offsite-nightly` | `B2-offsite-repo`: Backblaze B2, bucket `ruan-homelab-restic`, EU Central | Running |
| `homelab-nightly` | `/DATA/Backup/repo` on the 1 TB USB drive | Off since the move to Ubuntu |

**Historical note:** the original mechanism was `scripts/backup.sh` plus a
systemd timer, retired 2026-07-26 once Backrest was tested and trusted to
take over. See git history (`scripts/backup.sh`, `scripts/systemd/`) if that
design is ever needed for reference — the reasoning for why it existed
(Docker instead of a native restic install, why systemd instead of `cron`)
is preserved there and in `zimaos.md`, since it's still relevant background
even though this repo no longer runs it that way.

The repository password lives in two places, deliberately: Backrest's own
config (`/DATA/AppData/backrest/config/config.json`) and **a copy saved
outside Git** (password manager). Only the second one helps if the Dell is
lost: the first is in the backup too, but the backup can't be opened without
the password.

**The password is not, and cannot be, recovered from Git.** Restic encrypts
the entire repository with it. Losing every copy of it makes every snapshot
permanently unreadable, on Backblaze and on `/DATA/Backup`, even though the
files themselves are intact. See `disaster-recovery.md` for why this matters
at restore time.

## Schedule

The offsite plan runs nightly at 01:00. The local plan ran nightly at midnight
until it was turned off.

The schedule belongs to Backrest's own scheduler, configured on each plan in
its web UI — not systemd, not `cron`. Since Backrest is a long-running
container (`restart: unless-stopped`, same as every other service here), its
schedule persists across reboots.

## Retention Policy

7 daily / 4 weekly / 6 monthly, configured as the Plan's retention policy in
Backrest (functionally the same as `restic forget --keep-daily 7
--keep-weekly 4 --keep-monthly 6 --prune`, which is what Backrest runs under
the hood). Sized in July 2026 for ~240 GB of data against the ~932 GB local
backup drive, with headroom for restic's deduplication (unchanged files
across snapshots cost close to nothing after the first backup, so this is
far cheaper than 17 full copies). Revisit if data volume grows substantially,
for example if Immich is ever deployed.

## The Mac (Second Node)

The Mac doesn't run Backrest. A script and a nightly systemd timer run restic
in a container, the way the Dell did before Backrest:
`scripts/second-node-backup/`. Nothing runs between backups, and the whole
setup is in Git. Setup steps are in
[`second-node.md`](second-node.md#backup).

| | |
|---|---|
| What | The Mac's `/DATA/AppData` (stored as `/data/appdata`) |
| Where | Its own Backblaze B2 bucket, separate from the Dell's |
| When | Nightly at 02:00, after the Dell's 01:00 run |
| Retention | 7 daily / 4 weekly / 6 monthly, the same as the Dell |
| Check | `restic check` every Sunday, after the backup |

- **Its own bucket, key and password.** The application key can reach only
  the Mac's bucket, so a mistake or compromise on the Mac can't delete the
  Dell's backups. The repository password is different from the Dell's, and
  both are in the password manager, with the key.
- **Consistent databases.** Uptime Kuma is stopped for the few seconds the
  backup takes and started again straight after, even if the backup fails.
  Home Assistant isn't stopped: its database may be caught mid-write, but its
  own nightly backups in the same folder are consistent.
- **Alerts.** The script writes `homelab_backup_failed` and
  `homelab_backup_last_success_timestamp_seconds` to node-exporter's textfile
  folder. Grafana alerts when a run fails, or when no run has succeeded for
  26 hours.

Look at the repository from the Mac, without changing anything:

```bash
cd /DATA/Infrastructure/homelab
sudo bash scripts/second-node-backup/backup.sh restic snapshots
```

## Verified Working (2026-07-28, B2 offsite)

The B2 leg (`B2-offsite-repo` / `homelab-offsite-nightly` Plan) uploaded
successfully starting 2026-07-27, but per this document's own standard — a
backup, unverified, is a hope, not a backup — it wasn't written up here until actually
checked, not just assumed to carry over from the local repo's proof.

**Deliberately scoped down from the local repo's full verification, for
cost reasons — an explicit trade-off, not a shortcut nobody thought
about:**

- `restic check` (**without** `--read-data`) against the B2 repository —
  verifies repository structure, index consistency, and that every
  referenced pack file still exists in the bucket, without downloading
  the full ~240 GB dataset. Passed clean: `no errors were found`. (It
  also flagged 36 unreferenced files as non-critical, fixable with
  `restic prune` — leftover from the initial test upload before any
  prune had run; not an integrity problem.)
- A **single-directory restore** (`/data/appdata/uptime-kuma`, not the
  full `/data/appdata` the local repo's verification used) to a scratch
  directory on `/DATA` — restored 10 files/4.538 MiB cleanly, including
  the live `kuma.db` SQLite file at a sane size and matching timestamps.
  Confirms the encrypt/store/retrieve path works end-to-end against B2
  specifically, not just that the local repo's proof "should" transfer.
- **What this does *not* prove**, on purpose: a `--read-data` check
  (downloads and re-hashes every pack file) and a full-dataset restore,
  the way the local repo was verified on 2026-07-25 below. Both would
  incur meaningful B2 download cost for marginal extra confidence beyond
  what a clean metadata check + one real restored file already
  establishes. Revisit if B2's free egress tier ever stops covering
  normal operation, or before this offsite copy would be trusted as the
  *only* remaining copy (e.g. mid-disaster-recovery). **That second condition
  now applies:** since about 2026-12-15 this is the only backup being
  updated.

## Verified Working (2026-07-26, Backrest cutover)

Confirmed against the production Plan, not just assumed to carry over
unchanged from the original mechanism:

- Repository reconnected in Backrest (same encrypted repo, same password)
  and its existing snapshot history indexed successfully.
- `homelab-nightly` Plan created against `/data/media` and `/data/appdata`,
  scheduled daily at midnight, retention `7 daily / 4 weekly / 6 monthly`
  — matching the policy above exactly, not a drifted approximation.
- A manual **Backup Now** run was triggered rather than waiting for the
  midnight schedule, to confirm the mechanism works today rather than
  finding out tomorrow. (If this run had turned up problems, they'd be
  noted here — it was still finishing at the time of writing, but restic's
  own operations underneath are identical to what's already proven below;
  Backrest is an orchestration layer over the same `restic backup`/`forget`
  calls, not a different backup mechanism.)

## Verified Working (2026-07-25, original mechanism)

A backup, unverified, is a hope, not a backup — so this was actually tested,
not just configured. This verification was performed against the original
`scripts/backup.sh` + systemd timer mechanism, since retired — the
repository and its snapshot history carried over unchanged into Backrest
above.

- First backup: 47,406 files, 239.969 GiB processed, 158.391 GiB stored
  (post-compression) in 6h32m. Expected to be the slowest run this backup
  will ever do, since it had no deduplication baseline.
- `restic check` — repository integrity check — passed clean: "no errors
  were found."
- Full restore of `/DATA/AppData` to a scratch directory, via:

  ```bash
  docker run --rm --env-file scripts/backup.env \
    -v /DATA/Backup:/backup -v /DATA/restore-test:/restore \
    restic/restic:0.17.3 restore latest --target /restore --include /data/appdata
  ```

- Byte-for-byte checksum match (`sha256sum`) between two live `/DATA/Media`
  files and the same files pulled back out of the repository via
  `restic dump latest <path>` — proves the encrypt/store/retrieve path is
  correct, not just that `restic backup` exits `0`.

## Incident: Nightly Backup Overloaded the Server (2026-07-30)

**Symptom**: server sustained ~100% CPU / load average ~24 (on 8 threads)
for 6+ hours overnight, Grafana unresponsive. Diagnosis (`top` showing
load wildly disproportionate to per-core `%CPU`, `ps -eo pid,stat,...`
showing multiple processes stuck in `D` state) pointed to disk/network
I/O contention, not raw CPU compute — confirmed by `docker stats`
showing Decypharr at 261GB network I/O and Backrest at 355GB block I/O
overnight, both wildly out of proportion to every other container.

**Root cause**: both Backrest Plans (`homelab-nightly` and
`homelab-offsite-nightly`) backed up `/data/appdata` wholesale, which
includes `decypharr/mnt` — Decypharr's **FUSE-mounted DFS view into
Real-Debrid's cloud storage**, not real local files. Backing it up meant
restic tried to read (and therefore effectively download) potentially
the entire remote-hosted media library over the network just to include
it in a snapshot, all night, hitting repeated `input/output error` and
`connection timed out` failures along the way (visible directly in
Backrest's own logs) rather than completing or failing fast.

**This affected the local plan first and foremost** — the errors were
observed in `homelab-nightly` (the local `/DATA/Backup` repo), not just
the offsite one. Both plans share identical `paths`, so both were
equally exposed; the fix was applied to both.

**No data-integrity impact.** Restic/Backrest cleanly scrub incomplete
operations on restart (confirmed in its own startup logs) — the existing
snapshot history on both repos is unaffected, this was purely an
overload/availability problem, not a corruption risk.

**Fix**: `/data/appdata/decypharr/mnt/**` added as an exclude pattern on
both Plans in Backrest's UI. Immediate relief was `docker restart
backrest` to kill the stuck run. Conceptually, this path never needed
backing up in the first place — if the server were rebuilt, Decypharr
just remounts the same Real-Debrid content fresh; there's nothing unique
there to lose, unlike its actual config/database under
`decypharr/config` and `decypharr/downloads`, which remain covered by
the normal `/data/appdata` backup.

**Worth generalizing**: any future service that mounts a FUSE/virtual/
remote-backed filesystem under `/DATA/AppData` needs the same exclude
treatment added to both Backrest Plans *before* its first scheduled
backup run, not discovered the way this one was.

## Incident: Backup Drive Mount Lost on Reconnect (2026-09-16)

**Symptom**: Grafana's "Backup Drive Capacity High" alert fired, reporting
`/DATA/Backup` above 90% full. The actual repo, once found, was at 19%
used (174G of 932G) — not a capacity problem at all.

**Root cause**: the `ExtHD-1TB` drive (`UUID=6A64-686E`) physically
disconnected and reconnected (exact trigger unconfirmed — cable/USB port
flake is the leading suspect; `dmesg`'s ring buffer had already rotated
past the event by the time this was investigated). On reconnect, ZimaOS's
CasaOS storage manager auto-claimed the drive and mounted it at its own
path (`/DATA/.media/ExtHD-1TB`) instead of `/etc/fstab`'s `/DATA/Backup`.
`sudo mount -a` did not correct this; an explicit
`mount -v UUID=6A64-686E /DATA/Backup` was required to win the mountpoint
back. Meanwhile, Docker's default behavior for a missing bind-mount
source — silently creating an empty directory instead of failing — meant
Backrest's container had been bind-mounting an empty folder on the
internal drive the whole time, not erroring loudly.

This is the same class of risk as `storage.md`'s dual-mount note
(ZimaOS's storage service managing drives independently of `/etc/fstab`),
previously seen 2026-07-31 as a stale *container* bind mount fixable with
a `docker restart`. This time the drive was genuinely absent from the
kernel first, so the fix needed a host-level remount before the container
restart would help.

**Why the alert was misleading**: the rule's query
(`node_filesystem_avail_bytes{mountpoint="/DATA/Backup"}`) has no series
to evaluate once that mountpoint stops existing, so the rule fired on
`NoData` rather than the real `>90%` threshold — but Grafana sends the
same static `summary` annotation text either way, so the notification
read "above 90% full" regardless of which condition actually fired. Fixed
by rewording both this rule and the equivalent `/DATA/Media` rule (same
external-drive dual-mount exposure) to name the NoData case explicitly
and point at `df -h` as the first diagnostic step, rather than sending
the reader straight into capacity theories.

**Impact**: `homelab-nightly` (local) had no successful run from roughly
2026-09-06 (last modified timestamp on the repo's `index`/`snapshots`
directories) through 2026-09-16 — about 10 days of missed local backups.
`homelab-offsite-nightly` (B2), which targets a completely independent
repository, ran successfully the entire time — the 3-2-1 policy's offsite
leg was never actually at risk, only the local leg.

**Fix**: manual remount (`mount -v UUID=6A64-686E /DATA/Backup`),
`docker restart backrest` to refresh its bind mount onto the real drive,
confirmed the repo (`config`/`data`/`keys`/`snapshots`) was intact and
untouched, then a manual **Backup Now** run on `homelab-nightly` to close
the gap immediately rather than waiting for the next scheduled run.

**Not yet done, deliberately**: no automated detection or self-healing
for "the drive is present but mounted in the wrong place" — considered
(a systemd timer checking `/DATA/Backup`'s actual device against the
expected UUID and re-mounting/restarting Backrest if it drifts, same
pattern as the existing `smart-textfile.timer`) but deferred to keep this
fix scoped to alert-wording clarity. Revisit if this recurs.

## Known Limitations

- **The VPS isn't backed up.** It isn't built yet either. Pangolin's database
  would be the thing to protect; see [`vps.md`](vps.md#backup).
- **The offsite copy is the only current backup, and it's only partially
  verified.** See "Verified Working (2026-07-28, B2 offsite)" above for what
  was and wasn't checked, and why. It's structurally sound and one real
  directory has been restored from it, but it hasn't had a full `--read-data`
  check or a full restore. No restore has been tested since the move to
  Ubuntu.
- **The Mac's backup hasn't been restored on a new machine.** Restoring it to
  a test folder worked on 2026-12-18; a full rebuild hasn't been tried.
- **File-level backup, not application-consistent.** `AppData` includes live
  databases (Home Assistant's and Grafana's SQLite, Portainer's BoltDB,
  Tailscale's state) that restic copies as plain files while they're in use. A
  backup could catch one of these mid-write. This mattered little while the
  data could be rebuilt from Git. It matters more now: Home Assistant's
  history can't be. The same would go for Immich (Postgres).
- **No automated periodic restore-test.** Backrest's UI makes running a
  manual restore easier than the original CLI-only flow, but nothing
  re-verifies a restore on its own schedule.
