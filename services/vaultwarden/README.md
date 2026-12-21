# Vaultwarden

**Runs on:** the Mac. A password manager that works with the Bitwarden apps and
browser extensions, at `https://vault.home`. Not reachable from the internet,
and there is no admin page (no `ADMIN_TOKEN`).

## First Setup

1. `mkdir -m 700 /DATA/AppData/vaultwarden`, then
   `docker compose up -d` here. Later changes deploy by themselves.
2. The web vault only works over trusted HTTPS: add `vault.home` to the mkcert
   certificate (see [`../caddy/README.md`](../caddy/README.md#adding-another-service)).
   Each device needs the mkcert root certificate installed and trusted.
3. Sign-ups are off. To create accounts, run
   `SIGNUPS_ALLOWED=true docker compose up -d`, create them at
   `https://vault.home`, then run `docker compose up -d` to close sign-ups.

## Accounts

- Each person has their own account. Nobody else can read it.
- Claude gets its own account and sees only what is shared with it, through an
  organisation collection ("Homelab"). Remove the account to remove access.
  Claude runs commands on this machine, so treat anything shared as readable by
  it.

## Importing Passwords

Do this on a computer, in the web vault: **Tools**, **Import data**.

- **Firefox:** `about:logins`, menu, export. Import as "Firefox (csv)".
- **Apple Passwords (macOS):** File, Export All Passwords. Import as
  "Safari (csv)".

The exported files hold every password in plain text: import them straight
away, delete them and empty the bin. Never attach one to a chat or put it in
this repository. Passkeys don't come across in a CSV export.

## Backup

`/DATA/AppData/vaultwarden` is in the Mac's nightly restic backup, and the
container is stopped briefly so the database copy is consistent. Keep an
offline copy of your master password and of the restic repository password: if
they exist only in this vault, a dead Mac can't be restored.

A device that has synced keeps a read-only copy of the vault, so passwords can
still be read while the Mac is down or away from home.

The Uptime Kuma monitor for it is still to be added.
