# SFTPGo

A web page for sharing files with people who can't use Tailscale or SMB. Runs
on the Dell, next to the drives, and is published through the VPS (see
[`docs/vps.md`](../../docs/vps.md)). Port **8097**.

Only the **web client** is used. SFTP, FTP and WebDAV are off.

## Why SFTPGo

It replaced File Browser on 2026-12-21. File Browser's repository was archived
in July 2026, and ten security advisories published after that have no fixed
version, several of them about the scoped accounts this setup relies on.
SFTPGo is maintained, fixes each advisory quickly (none open), confines file
access to the share's root at the operating-system level, and has two-factor
login, share links with a password and expiry, and OIDC if wanted later.

## How It Is Set Up

| Thing | Setting |
|---|---|
| Public address | Port 8097, through Newt and Pangolin. Pangolin's own login is **off** for it |
| Shared folder | `SHARE_DIR` in `.env`, `/DATA/Media`, mounted **read-only** at `/srv/data` |
| Admin page and REST API | Port 8098, published to the Dell's `127.0.0.1` only. Reach it with an SSH tunnel |
| Protocols | HTTP web client only |
| Container | Read-only root, all capabilities dropped, 256 MB memory limit, runs as UID 1000 |
| Network | Fixed `10.89.40.0/24`, so the admin allow-list address never changes |
| Brute force | The built-in defender bans addresses that keep failing |
| Passwords | Users need 60 bits of entropy, admins 80 |
| Real visitor address | From `X-Forwarded-For`, trusted only from the Mac (where Newt runs) |

The public port also serves the user REST API, because the file manager page
needs it. That API has the admin login too, so **the admin account has an
allow-list of the tunnel address only** (`10.89.40.1/32`, the network's
gateway, which is where requests through the localhost port appear to come
from). From the internet the admin login is refused even with the right
password. Check that after any change, see [Tests](#tests).

## First Run

```bash
sudo mkdir -p /DATA/AppData/sftpgo && sudo chown 1000:1000 /DATA/AppData/sftpgo
cd /DATA/Infrastructure/homelab/services/sftpgo
cp .env.example .env     # set SFTPGO_BASE_URL to the real public address
docker compose up -d
```

The default-admin environment variables of older versions no longer work in
v2.8. Instead the **setup page** creates the first admin, and it closes once an
admin exists. It is on the admin port, so reach it through the tunnel:

```bash
ssh -L 8098:127.0.0.1:8098 dell     # leave open, then browse to http://127.0.0.1:8098/web/admin/setup
```

Create the admin with a long unique password, then add the allow-list: edit the
admin in the admin page and put `10.89.40.1/32` in "allowed IP/Mask". Do not
leave the admin without it.

## Accounts

Create each account in the admin page (through the tunnel). For people who
should only read:

- Home directory `/srv/data` (the whole share), or a sub-folder such as
  `/srv/data/Movies` to limit them to it.
- Permissions on `/`: **list** and **download** only.
- Web client restrictions: **write disabled** and **shares disabled**, unless
  the person should make share links.
- Denied patterns on `/` with the policy **hide**: `System Volume Information`,
  `.DS_Store`, `.zimaos_storage.json`.

The drive is mounted read-only, so nobody can change anything even if a
permission is wrong, but the permissions are what keeps private folders
private. **Log in as each person and check what they see.**

Ask each person to turn on two-factor login (Profile) and change the temporary
password.

## Tests

From a machine that is not the Mac, after any change:

- `https://<public address>/web/client/login` loads with a valid certificate.
- `https://<public address>/web/admin/login` is **404**.
- `curl -u admin:<password> https://<public address>/api/v2/token` is **not**
  200 (it must be refused by the allow-list).
- Logged in as a reader: uploads, new folders and share links return 403, and
  the hidden names are not listed.
- `http://192.168.68.110:8097` times out from any LAN device except the Mac.

## Backup

`/DATA/AppData/sftpgo/` holds the accounts, share links and the database. It
is on the Dell, which Backrest backs up. The shared folder is the media drive
and is not part of this backup.

## Updates

The image is pinned in `compose.yml` and Renovate proposes bumps. Read the
release notes: 2.8.0 removed symlink creation, and upgrades are supported from
2.7.x only.
