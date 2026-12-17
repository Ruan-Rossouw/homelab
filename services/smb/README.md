# SMB (Samba)

**Status: the old setup is gone and its replacement is undecided.** File
sharing used ZimaOS's built-in Samba, which was switched on in the ZimaOS
dashboard. That toggle went away when the Dell (primary node) moved to Ubuntu
Server around 2026-12-15. Whether any share is running on the Dell now hasn't
been confirmed.

SMB stays planned for the Dell, since that's where the media drive is. Two
things need settling first:

- **Native Samba or a container.** The old choice of native Samba was tied to
  ZimaOS and was always meant to be revisited if the platform changed; see
  [`docs/architecture.md`](../../docs/architecture.md).
- **The media drive is mounted read-only** for now (see
  [`docs/storage.md`](../../docs/storage.md#the-usb-drives-are-read-only)), so
  a share could offer reading but not writing.

There is no `compose.yml`, `.env.example`, or `config/` here yet.

## What to Share

These limits came from the old setup and still apply to a new one.

**`/DATA/Media` only.** Nothing else under `/DATA` should be exposed:

- `/DATA/AppData` — live service state (Portainer/AdGuard/etc.); concurrent
  external writes over a network share could corrupt it.
- `/DATA/Infrastructure` — the Git repo and developer environment. This must
  never be network-shared, because it can hold keys.
- `/DATA/Backup` — the restic repository; only Backrest should write to it.

Access was a single authenticated SMB user on the `Media` share, read-write,
with no guest or anonymous access.

## Historical: the ZimaOS Runbook

**These steps no longer work.** They are kept as a record of how the share was
set up until December 2026. They were written before walking through the ZimaOS
screens, and the menu names were never confirmed.

1. Open the ZimaOS dashboard (`http://192.168.68.110`) → Files app.
2. Locate `/DATA/Media`.
3. Enable the Samba/network-share toggle for that folder specifically —
   not for `/DATA` as a whole.
4. Create a dedicated SMB user (a separate credential from your ZimaOS
   login, not the same account) with read-write permission on this share.
5. Confirm no guest/anonymous access is enabled anywhere in the Samba
   settings.

Devices connected with `smb://192.168.68.110/Media` from Finder on a Mac, or
`\\192.168.68.110\Media` from Windows Explorer.
