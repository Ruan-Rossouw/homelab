# Music Assistant

**Runs on:** the Mac (second node), web UI on `http://192.168.68.114:8095` and `https://music.home` (Caddy; the `*.home` DNS rewrite already covers the name, but the shared certificate must list `music.home`, see the Caddy README). Monitored in Uptime Kuma.

Music Assistant plays music from a library (Jellyfin, files, radio) to several
speakers at once, in sync. Here it exists for one reason: the wall panel's
Speakers sheet could only control players that were already playing. With
Music Assistant, the HomePod and the Apple TV can be grouped, so pressing play
on one no longer does nothing.

It does **not** carry Apple Music. Music sent from an iPhone or from the
Music app still picks its speakers in the iPhone's own AirPlay picker.

## Why host networking

Speakers are found with mDNS multicast, which doesn't cross a Docker bridge.
AirPlay also has the speaker connect back to the server on ports picked at
runtime, so publishing a fixed list isn't enough. Host mode is the same
exception Home Assistant uses on this machine. Ports it opens on the Mac:

| Port | Use |
|---|---|
| 8095 | Web UI and API |
| 8097 | Audio stream to the speakers (LAN only) |

8097 is also SFTPGo's port, but that runs on the Dell, so there is no clash.

## Container user

The image runs as root and has no PUID/PGID option, like Home Assistant here. It
has no extra capabilities and `no-new-privileges` is on.

## Data

`/DATA/AppData/music-assistant` on the Mac (settings, library database,
artwork cache). The nightly restic backup picks it up with the rest of
`/DATA/AppData`. The container isn't stopped for the backup; if a restore ever
shows a damaged database, rescan the library.

## First run (by hand)

1. Open `http://192.168.68.114:8095` and create the admin user.
2. **Settings, Providers:** the AirPlay provider finds the HomePod and Apple TV
   by itself. Add Jellyfin (`http://192.168.68.110:8096`) once it is running
   again on the Dell.
3. **Settings, Players:** check both speakers appear and play a test track on
   each.
4. Group them: open a player, "Group with", pick the other. Or tick several
   in the queue's speaker list.
5. In Home Assistant: **Settings, Devices & services, Add integration, Music
   Assistant**, server `http://192.168.68.114:8095`. The players show up as
   `media_player` entities.

The wall-panel card change that uses those entities comes after this works.

## Upgrades

The image tag is pinned; Renovate raises a pull request for new versions.
Read the release notes first: Music Assistant has changed settings between
minor versions.
