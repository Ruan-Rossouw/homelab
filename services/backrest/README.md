# Backrest

A web UI and scheduler for restic — **the production backup mechanism**
(since 2026-07-26). It replaced the original `scripts/backup.sh` + systemd
timer design once tested and trusted; that mechanism is retired, its
reasoning preserved in git history and `docs/zimaos.md`. See
[`docs/backup.md`](../../docs/backup.md) for the full picture of what's backed
up and how.

**Current state (2026-12-18):** runs on the Dell (primary node) and backs up
to Backblaze B2 every night at 01:00. The local backup to `/DATA/Backup` is
off, because that drive is mounted read-only. It covers the Dell only; the Mac
(second node) has its own backup without Backrest (see
[`docs/backup.md`](../../docs/backup.md#the-mac-second-node)).

## What This Is, Mechanically

Backrest is a Go binary wrapping restic: it stores its own "plans" (a
source path + a repository + a schedule + a retention policy) and runs them
via its own internal scheduler, not systemd or `cron`. Because it's a
long-running container (`restart: unless-stopped`, same pattern as every
other service here), its schedule lives inside its own process, not on the
host. That mattered on ZimaOS, where `cron` jobs didn't survive a reboot
(`docs/zimaos.md`).

## Volumes, and Why Each One's There

- `/data`, `/config`, `/cache`, `/tmp` — Backrest's own operational state
  (plan definitions, job history, UI config), backed by
  `/DATA/AppData/backrest/`, same convention as every other service.
- `/data/media` and `/data/appdata` — the **same container-internal paths**
  the original `scripts/backup.sh` design used for `/DATA/Media` and
  `/DATA/AppData`. Deliberately matched, not arbitrary: restic records the
  path a file was backed up from as part of the snapshot tree, so the Plan
  here continues the same snapshot lineage rather than starting a second,
  disconnected backup history for the same data. Mounted read-only — this
  container should never be able to modify backup sources.
- `/repos/backup` — `/DATA/Backup`. The Compose file mounts it read-write,
  because Backrest needs to write new snapshots and run `forget`/`prune`.
  The drive itself has been mounted read-only on the host since the move to
  Ubuntu, so those writes can't work for now; see
  [`docs/storage.md`](../../docs/storage.md#the-usb-drives-are-read-only).

## Deploy

```bash
mkdir -p /DATA/AppData/backrest/{data,config,cache,tmp}
cd /DATA/Infrastructure/homelab/services/backrest
docker compose pull
docker inspect "$(docker compose config --images)" --format '{{.Config.User}}'
docker compose up -d
```

Check the UID from `docker inspect` before assuming anything, per the
standing rule in `docs/storage.md`. Backrest doesn't document a UID/GID
environment variable, which usually means it runs as root by default — if
so, no `chown` is needed: root inside the container reads `/DATA/AppData`
without friction, the same way the existing restic backups already do,
regardless of what a non-root SSH user can read directly on the host. If
`docker inspect` shows a non-root user, `chown` the four
`/DATA/AppData/backrest/*` directories to match before first start.

## Container User: Root — No Upstream Non-Root Support, and a Good Reason of Our Own

Beyond the image simply defaulting to root (see the UID-check step
above): Backrest's own GitHub has open, unresolved issues about running
non-root at all (permission-denied errors on `user: 1000:1000`, restored
files losing their original ownership) -- there's no supported path here,
unlike Jellyfin's case.

Independent of that, root is also the practically correct choice for
*this* deployment specifically: Backrest's whole job is reading across
every other service's `/DATA/AppData`, and those are owned by a genuine
mix of UIDs -- root for AdGuard/Portainer/Caddy, `1000` for the `*arr`
apps and Prefetcharr, `999` for Decypharr's actual runtime UID (see
`services/decypharr/README.md`). A single non-root backup user would need
group membership or ACLs across all of them just to read what it already
reads today for free. Worth revisiting only if Backrest's own non-root
support matures upstream, not something to route around here.

## First Run

Backrest accepts connections only from the Dell itself at the moment. From
another computer, open an SSH tunnel first and leave it running:

```bash
ssh -L 9898:localhost:9898 <user>@192.168.68.110
```

Then browse to `http://localhost:9898` and create an admin account — first
visit only, no separate setup wizard.

## Connecting to the Existing Repositories

Both repositories are already set up in Backrest, and their settings are part
of `/DATA/AppData/backrest/config`. Reconnect by hand only if that folder is
lost and can't be restored:

- **Backblaze B2** (`B2-offsite-repo`): bucket `ruan-homelab-restic`. Needs a
  Backblaze application key and the repository's folder in the bucket; see
  [`docs/disaster-recovery.md`](../../docs/disaster-recovery.md#what-you-need-before-you-start).
- **Local:** `/repos/backup/repo` (path inside this container).

The restic password is the one generated during the original setup. It's saved
outside Git, in the password manager.

## The Plans

| Plan | Repository | Schedule | State |
|---|---|---|---|
| `homelab-offsite-nightly` | Backblaze B2 | Nightly at 01:00 | Running |
| `homelab-nightly` | `/DATA/Backup` | Nightly at midnight | Off since the move to Ubuntu |

Both were set up to back up `/data/media` and `/data/appdata`, excluding
`/data/appdata/decypharr/mnt/**` (see the 2026-07-30 incident in
[`docs/backup.md`](../../docs/backup.md)). Retention is 7 daily / 4 weekly / 6
monthly, matching `docs/backup.md`. These are the only scheduled backups in
this homelab; there is no systemd timer or `cron` job running alongside them.
