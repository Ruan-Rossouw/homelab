# Combined library

**Runs on:** the Dell (primary node). Replaced `jellyfin-versions` on 2026-12-21.

Radarr and Sonarr keep a 4K copy of every movie and episode, and
[`radarr-1080p`](../radarr-1080p/README.md) / [`sonarr-1080p`](../sonarr-1080p/README.md)
keep a 1080p copy in separate folders. This service builds a third folder,
`/DATA/AppData/media-library/combined`, where each title has **one folder
holding every version**, so Jellyfin shows a single entry with a 4K and a 1080p
choice in Moonfin.

```text
combined/movies/Dune (2021)/Dune (2021) - 2160p.mkv
combined/movies/Dune (2021)/Dune (2021) - 1080p.mp4
combined/tv/1883/Season 01/1883 - S01E01 - 2160p.mkv
combined/tv/1883/Season 01/1883 - S01E01 - 1080p.mkv
```

Jellyfin groups files like these by itself (the "2160p" after the dash is the version
name), for movies and, from version 12, for episodes. Jellyfin 12.4 only groups
episodes when it can read the season and episode number from the path, so keep
the `Show - S01E01 - label` pattern.

## How it works

- Every file in the four Radarr/Sonarr folders is a symlink into the Decypharr
  mount. The service reads each link and writes a new link with the same target
  under the combined folder. Nothing is copied.
- The version name comes from the resolution in the original file name, so a
  1080p file still sitting in the 4K app is labelled 1080p. A title keeps one
  file per resolution, preferring the app that owns that resolution.
- Radarr and Sonarr (all four) have a **Webhook** under Settings → Connect,
  called on import and on upgrade. It posts to `http://192.168.68.110:8099/trigger`.
  The service waits 20 seconds, rebuilds the links, then asks Jellyfin to rescan.
- It also sweeps every 30 minutes, to catch anything a webhook missed.
- Links that no longer have a source are removed. If one sweep would remove more
  than 30% of the links (for example a source mount went missing) it removes
  nothing and logs a warning.

Jellyfin has one **Movies** library on `/combined/movies` and one **Shows**
library on `/combined/tv`.

## Port: 8099

See [`docs/networking.md`](../../docs/networking.md#port-map) for the full port map.
The endpoint only starts a rebuild, so it takes no login.

## Deploy

```bash
cd /DATA/Infrastructure/homelab/services/combined-library
cp .env.example .env   # then set JELLYFIN_API_KEY
docker compose up -d
```

Create the API key in Jellyfin under Dashboard → API Keys, named
`combined-library`.
