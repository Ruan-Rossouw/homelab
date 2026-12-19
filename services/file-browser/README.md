# File Browser

**Runs on:** the Dell (primary node), next to the drives.

A small web page for handing files to someone who can't be expected to install
Tailscale or map a network drive. You send a link, or a link plus a username
and password, and they open it in any browser. Published to the internet
through [Pangolin](../pangolin/README.md); on the home network it is also
reachable on port 8097.

[File Browser](https://github.com/filebrowser/filebrowser) is a single Go
program with its own users, permissions, and share links. This is the
original project, `filebrowser/filebrowser`.

## What It Sees

One folder, mounted **read-only**. `SHARE_DIR` in `.env` names it, and it has
no default on purpose. It is `/DATA/Media` (see "Choosing the Folder to Share"
below), and each account is limited to a subfolder. Anything above the shared
folder is invisible, and nothing can be changed or deleted through the page. Both USB
drives are read-only on the Dell anyway (see
[`docs/storage.md`](../../docs/storage.md)), but the `:ro` here doesn't depend
on that.

Letting people **upload** would need a second, writable folder on the internal
drive. That is deliberately not set up. Add it when someone actually needs it,
and keep it a different folder from the read-only share.

### Choosing the Folder to Share

**Decided 2026-12-19: `SHARE_DIR=/DATA/Media`, read-only, with each person's
account limited to the folders they may see.** The container sees the whole
media drive, so the safety is in how the accounts are set up. The rules:

- **Nobody but you gets the admin account.** Its login page is on the internet.
  Use a long password from the password manager, and never use it to share.
- **Every other account has a scope**, a folder it is locked into (see below).
  It can't browse above it. Never leave a user's scope empty or `/`: that is the
  whole drive, including "Master file with all photo's", "M&R" and
  "photos-and-videos".
- **Turn off every write permission** for every account (create, rename, edit,
  delete). The mount is read-only anyway, but the accounts shouldn't ask.
- **After creating an account, log in as it** and check, in a private window,
  that you see only its folder and can't move up.
- Prefer **share links** (password and expiry) over giving someone an account
  when they need one file or one folder for a short while.

Creating an account, in File Browser as `admin`, under Settings, User
Management (labels vary a little between versions):

1. **New**: username, a generated password (send it by a different route than
   the link).
2. **Scope**: the folder, relative to the share, for example `/Movies`. Only
   that folder and below.
3. **Permissions**: keep only what it needs, normally just download. Leave every
   change permission off.
4. Save, then test as above.

The folders there today: "Master file with all photo's", "M&R", "Movies",
"Music", "photos-and-videos", "TV Shows" (and Windows' "System Volume
Information", which nobody should see). Write down in the password manager who
has which scope, so it can be checked later.

```bash
# .env on the Dell:
SHARE_DIR=/DATA/Media
```

The first test (step 9 in [`docs/vps.md`](../../docs/vps.md)) still uses a dummy
folder with one file, `/DATA/Share`, before the media folder is attached.

## Container User

Runs as UID/GID 1000, the image's default, not root. It must be able to read
`SHARE_DIR`. On the NTFS drive that depends on how `/DATA/Media` is mounted, so
check after the first start (see Deploy), not before.

## Deploy

```bash
sudo mkdir -p /DATA/AppData/file-browser/{config,database}
sudo chown -R 1000:1000 /DATA/AppData/file-browser
cd /DATA/Infrastructure/homelab/services/file-browser
cp .env.example .env     # set SHARE_DIR to the exact folder
docker compose up -d
docker compose logs file-browser | grep -i password
```

The first start creates an `admin` user with a **random password, printed once
in the log**. Log in at `http://192.168.68.110:8097` and change it straight
away: it is the password to everything this service holds.

Then check it can read the folder: browse into it and open a file. If the
folder looks empty or shows permission errors, the mount's permissions don't
allow UID 1000, which has to be fixed on the mount, not in this service.

File Browser isn't on the Dell's auto-deploy list, and the Dell's timer isn't
installed yet. Deploy it by hand, as above.

## Setting It Up Once

In the web page, as `admin`:

1. **Settings, Profile settings**: set a strong, unique password.
2. **Settings, Global settings, Authentication**: leave sign-up off.
3. **Settings, User management, default permissions**: make new users
   download-only. Untick Modify, Rename, Delete, Create, Execute and Admin.
   Leave Share on only if they should be able to pass files on.
4. **Command execution stays off.** It is the dangerous feature, and nothing
   here needs it.

## Two Ways to Share

- **A link, no account.** Select a file or folder, choose Share, and set a
  **password** and an **expiry**. Send the link and the password by different
  routes. Best for one-off requests.
- **An account for someone who comes back.** Settings, User management, New
  User. Set a **scope** (a subfolder), a strong password, and download-only
  permissions. Send the address, username and password.

Never share a link without an expiry. Delete accounts and links when they stop
being needed: Settings, User management, and the Share management page.

## Publishing It

In Pangolin's dashboard, add a resource pointing at `192.168.68.110:8097`
through the Newt site. Use File Browser's own login, not Pangolin's on top.
Two logins would defeat the point for a non-technical person. See
[`docs/vps.md`](../../docs/vps.md#publishing-a-resource) for the order to do
this in, and the checks before the first real link goes out.

## Network

Port 8097 is published on the Dell like every other service, so any device on
the home network can reach it, and the Mac does through Newt. It always asks
for a login. Restricting it to the Mac in the Dell's firewall would be a
sensible extra; it isn't done. See
[`docs/networking.md`](../../docs/networking.md#port-map).

## Backup

`/DATA/AppData/file-browser/` holds the users, share links and settings (a
small BoltDB file). It is under `AppData`, so the Dell's nightly backup covers
it. The shared files themselves are on the media drive, covered by whatever
covers that drive.
