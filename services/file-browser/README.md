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
no default on purpose: the exact folder isn't chosen yet. Pick a subfolder of
`/DATA/Media`, never the drive itself. Anything above that folder is
invisible, and nothing can be changed or deleted through the page. Both USB
drives are read-only on the Dell anyway (see
[`docs/storage.md`](../../docs/storage.md)), but the `:ro` here doesn't depend
on that.

Letting people **upload** would need a second, writable folder on the internal
drive. That is deliberately not set up. Add it when someone actually needs it,
and keep it a different folder from the read-only share.

### Choosing the Folder to Share

**Proposal: a new, dedicated folder on the Dell's internal drive, `/DATA/Share`,
and nothing from the media drive.** Reasons:

- `/DATA/Media` holds private family photos (its top-level folders include
  "Master file with all photo's", "photos-and-videos" and "M&R"). Pointing a
  public page at any of them, even read-only behind a login, is one wrong click
  from sharing the wrong album. A folder that only ever holds what you meant to
  share can't leak anything else.
- The Media drive is read-only and protected on the Dell, so a folder there
  can't be created or tidied up without breaking that rule. The internal drive
  has 850 GB free.
- You copy in only what the friend needs. When they're done, empty the folder.

```bash
sudo mkdir -p /DATA/Share && sudo chown 1000:1000 /DATA/Share
# then in .env:  SHARE_DIR=/DATA/Share
```

The catch: files have to be copied there, and the copies take disk space. If you
would rather share something already on the media drive, choose **one specific
subfolder** (never "Master file with all photo's" as a whole) and say which. For
the first test (step 9 in [`docs/vps.md`](../../docs/vps.md)) use
`/DATA/Share` with one dummy file regardless. **The final choice is Ruan's.**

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
