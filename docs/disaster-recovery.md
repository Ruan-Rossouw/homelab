# Disaster Recovery

This document answers: **if a server dies today, what do I do?** For what's
backed up and why, see [`backup.md`](backup.md). For the disks and folders
being recreated, see [`storage.md`](storage.md).

**Status: untested.** Neither procedure has been run from start to finish.
Restoring a single folder from Backblaze was tested on 2026-07-28. A restore
of all of `AppData` was tested on 2026-07-25, but from the local USB drive
and on ZimaOS. Anything else that is unproven is marked below.

## Which Machine Is Gone?

| | What stops | What keeps working | Where its data is |
|---|---|---|---|
| **The Dell (primary node)**, `192.168.68.110` | The Dell's own `.home` names (Portainer, Backrest, media), remote access through Tailscale, the nightly backup | Internet and DNS (through the Mac), Home Assistant, Grafana and the other names on the Mac, Uptime Kuma and its alerts | Backblaze B2, up to the last 01:00 run |
| **The Mac (second node)**, `192.168.68.114` | Every `.home` name (Caddy), Home Assistant, Prometheus, Grafana and all alerts, Uptime Kuma, the second DNS server | Everything on the Dell, including DNS | The Mac's own Backblaze B2 bucket, up to the last 02:00 run |

The VPS, once built, is a third case: nothing at home stops, but everything
shared outside the house goes offline. See [Losing the VPS](#losing-the-vps).

Go to [Losing the Dell](#losing-the-dell) or
[Losing the Mac](#losing-the-mac). If both are gone (fire, theft, flood),
recover the Dell first, then the Mac.

## What You Need Before You Start

From the password manager:

- **The restic repository password.** Restic encrypts the whole repository
  with it. Without it, neither Backblaze nor the local drive can be read, and
  nothing below can recover any data.
- **The age private key**, to decrypt the secrets in this repo (see
  [`secrets.md`](secrets.md)).

From Backblaze:

- **The login for the Backblaze account.** The docs don't record where it's
  kept.
- **An application key** for the bucket `ruan-homelab-restic`. If you don't
  have one, create a new one in the Backblaze console. It shows the key only
  once.
- **The repository's folder inside the bucket.** Browse the bucket in the
  console and find the folder that holds `config`, `data`, `index`, `keys`
  and `snapshots`. Delete nothing there: it may be the only current copy.

## Losing the Dell

This covers a dead internal disk, a dead machine, or a broken OS. The steps
are the same whether or not the USB drives survived, except step 5.

If the old internal disk is still readable, keep it and don't wipe it. It may
hold changes made since the last 01:00 backup.

### 1. Install Ubuntu and Set Up the Host

1. Install Ubuntu Server 26.04 LTS. Give the machine `192.168.68.110`; new
   hardware needs the DHCP reservation on the Deco updated.
2. Install Docker and recreate the host settings in
   [`primary-node.md`](primary-node.md). Keep to the order in this document.
   **Don't install auto-deploy or start any service yet.**
3. Free port 53 for AdGuard, or it won't start. The Mac's steps are in
   [`second-node.md`](second-node.md#port-53-and-dns); they haven't been
   confirmed on the Dell.

### 2. Clone the Repo

```bash
sudo mkdir -p /DATA/Infrastructure /DATA/AppData
sudo chown "$USER": /DATA/Infrastructure
git clone https://github.com/Ruan-Rossouw/homelab.git /DATA/Infrastructure/homelab
```

### 3. Connect to the Backblaze Repository

Put the credentials in a temporary file. Use no quotes and no spaces around
`=`:

```bash
touch ~/restic-restore.env
chmod 600 ~/restic-restore.env
nano ~/restic-restore.env
```

```text
RESTIC_REPOSITORY=b2:ruan-homelab-restic:<folder in the bucket>
RESTIC_PASSWORD=<restic password from the password manager>
B2_ACCOUNT_ID=<Backblaze keyID>
B2_ACCOUNT_KEY=<Backblaze applicationKey>
```

If the repository sits at the top of the bucket, use
`b2:ruan-homelab-restic:/`.

List the snapshots. This only reads:

```bash
docker run --rm --env-file ~/restic-restore.env \
  restic/restic:0.17.3 --no-lock snapshots
```

Check that the newest one has the date you expect, and note its ID. The
`Paths` column should show `/data/appdata`, and shows `/data/media` if the
media library is in the backup.

### 4. Restore AppData From Backblaze

**Use Backblaze, not the 1 TB USB drive.** The local repository stopped being
updated at the move to Ubuntu (about 2026-12-15), so anything newer exists
only in Backblaze.

Nothing may be running from `/DATA/AppData` during this step. Restored files
overwrite existing ones and keep their original owners.

```bash
docker run --rm --env-file ~/restic-restore.env \
  -v /DATA/AppData:/data/appdata \
  restic/restic:0.17.3 --no-lock restore <snapshot ID> \
  --target / --include /data/appdata --verify
```

`--verify` re-reads the restored files and compares them with the backup.
The command must finish without errors before you continue.

**If Backblaze can't be reached** and the 1 TB USB drive survived, its old
copy is the fallback. Mount the drive (step 5), then run the two commands
above with these changes:

- add `-v /DATA/Backup:/backup:ro`
- replace `--env-file ~/restic-restore.env` with
  `-e RESTIC_REPOSITORY=/backup/repo -e RESTIC_PASSWORD='<restic password>'`

### 5. Bring Back the Media Library

**If the USB drives survived**, connect them and check that the UUIDs match:

```bash
lsblk -o NAME,LABEL,UUID,FSTYPE
```

Add these lines to `/etc/fstab`. They are read-only on purpose; see
[`storage.md`](storage.md#the-usb-drives-are-read-only):

```text
UUID=904861014860E784  /DATA/Media   ntfs3  ro,nofail  0  0
UUID=6A64-686E         /DATA/Backup  exfat  ro,nofail  0  0
```

```bash
sudo mkdir -p /DATA/Media /DATA/Backup
sudo systemctl daemon-reload
sudo mount -a
findmnt /DATA/Media
findmnt /DATA/Backup
```

**If the 2 TB drive is lost**, its content can come only from a backup. Step 3
showed whether `/data/media` is in the Backblaze snapshot. If it is, mount a
replacement drive at `/DATA/Media`, writable, and run the step 4 command with
`-v /DATA/Media:/data/media` and `--include /data/media` instead. Expect a
long download (about 240 GB in July) and check Backblaze's download charges
first. If it isn't, the local repository on the 1 TB drive holds an older copy.

This step can wait. Nothing in step 6 needs the media library except Backrest.

### 6. Start the Services

1. Start the services in this order: AdGuard, Tailscale, node-exporter,
   cAdvisor, Portainer. For each one:

   ```bash
   cd /DATA/Infrastructure/homelab/services/<name>
   docker compose up -d
   docker compose logs --tail 20
   ```

2. Check the `README.md` of any service that doesn't start. A permission
   error usually means wrong ownership; see
   [`storage.md`](storage.md#appdata-permissions-non-root-containers-need-an-explicit-chown).

**Leave Uptime Kuma, Home Assistant, Prometheus, Grafana and Caddy off on
the Dell.** Their restored data is an old copy; the live ones are on the Mac. Leave off anything else that wasn't running before
the failure: its data is restored too, but it doesn't need to start.

### 7. Check the Result

- A device on the network can open a website and a `.home` name.
- `https://portainer.home` and `https://backrest.home` open again, through
  Caddy on the Mac.
- Uptime Kuma on the Mac shows the Dell's services as up.

### 8. Turn Backups Back On

Start Backrest last, once the restored data looks right, so that it doesn't
back up a half-finished restore. `/DATA/Media` must be mounted first if it's
part of the plan.

```bash
cd /DATA/Infrastructure/homelab/services/backrest
docker compose up -d
```

Its plans, schedule and repository password are in the restored `AppData`. If
you created a new Backblaze key, enter it in Backrest's repository settings.
Run the offsite plan by hand and check that a new snapshot appears.

### 9. Finish Up

- Delete the credentials file: `rm ~/restic-restore.env`.
- Install auto-deploy if the Dell had it: see
  [`second-node.md`](second-node.md#auto-deploy).
- SMB isn't recoverable from this repo. See
  [`services/smb/README.md`](../services/smb/README.md).

## Losing the Mac

Nothing urgent stops: the Dell still answers DNS. Until the Mac is back,
nothing outside the Dell will notice if the Dell goes down.

Its data is in its own Backblaze bucket, up to the last 02:00 run. If the old
SSD can still be read, it may hold newer changes: copy `/DATA/AppData` off it
first, and keep it.

### 1. Set Up the Mac Again

Install Ubuntu Server 26.04 LTS and follow
[`second-node.md`](second-node.md) up to, but not including, "Auto-Deploy".
Install Docker too. Give the machine `192.168.68.114`, updating the DHCP
reservation on the Deco if the hardware changed: the Deco hands that address
out as the second DNS server, and the Dell's firewall has an exception for it.

### 2. Clone the Repo on the Mac

Use the same commands as [step 2 for the Dell](#2-clone-the-repo).

### 3. Bring Back the Data (Untested)

Recreate `/etc/homelab-backup/restic.env` from the password manager, as in
[`second-node.md`](second-node.md#backup). Don't run `restic init`: the
repository already exists.

List the snapshots. This only reads:

```bash
cd /DATA/Infrastructure/homelab
sudo bash scripts/second-node-backup/backup.sh restic snapshots
```

Restore the newest one. Nothing may be running from `/DATA/AppData` yet:

```bash
sudo mkdir -p /DATA/AppData
sudo docker run --rm --env-file /etc/homelab-backup/restic.env \
  -v /DATA/AppData:/data/appdata \
  restic/restic:0.20.0 restore latest --host home-lab-mac \
  --target / --include /data/appdata --verify
```

`--verify` re-reads the restored files and compares them with the backup. If
the machine has a new hostname, `--host` must still name the old one, which
is the one in the snapshot list.

**If Backblaze can't be reached,** the Dell has older copies: Uptime Kuma's
data frozen when the service moved on 2026-12-17, and the Dell's own AdGuard
configuration (`/DATA/AppData/adguard/conf`). Copy them from the Dell with
`tar` over SSH.

### 4. Start the Services

Caddy's certificate and key are in `/DATA/AppData/caddy/certs`, which is in
the backup.

Grafana needs its `.env` first. It isn't in the backup, so decrypt it with the
age key from the password manager (see
[`secrets.md`](secrets.md#if-a-service-with-secrets-moves-to-the-mac)).

For each of `adguard`, `node-exporter`, `cadvisor`, `prometheus`, `grafana`,
`uptime-kuma`, `home-assistant` and `caddy`:

```bash
cd /DATA/Infrastructure/homelab/services/<name>
docker compose up -d
docker compose logs --tail 20
```

### 5. Check the Result

- DNS works through the Mac: `dig @192.168.68.114 example.com` from another
  device.
- Uptime Kuma opens at `http://192.168.68.114:3001`, its monitors are up, and
  a test notification arrives.
- Home Assistant opens at `http://192.168.68.114:8123` with its history,
  devices and automations. Its database is copied while in use, so it may
  come back damaged. If it does, restore from a backup in its own `backups`
  folder, which is in the same snapshot.
- Grafana opens at `http://192.168.68.114:3002` with its dashboards, and
  Prometheus shows both machines' node-exporter and cAdvisor as up.

Then install auto-deploy: see [`second-node.md`](second-node.md#auto-deploy).

## Losing the VPS

**Planned; the VPS isn't built yet.** Nothing at home stops: DNS, Home
Assistant, monitoring and the Tailscale route in all keep working. What goes
away is every link, share and published page for people outside the house.

The steps, and what is and isn't backed up, are in
[`vps.md`](vps.md#rebuild-order). In short: make a new VPS, apply its setup,
clone this repo, paste `.env` back from the password manager, restore
Pangolin's database if there is a backup (there isn't one yet; without it the
site and resources are made again and the Mac's Newt gets a new ID and secret),
and update the DNS records if the address changed.
