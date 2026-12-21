# Radarr 1080p

**Runs on:** the Dell (primary node). Added 2026-12-20.

A second copy of [Radarr](../radarr/README.md) that keeps a **1080p** version of
every movie, next to the 4K version the main Radarr keeps. The Apple TV can
play 1080p H.264/HEVC files directly. The 4K files (many of them AV1 or HDR)
make the Dell transcode, and it can't do that fast enough.

## How the two copies fit together

- The main Radarr (port 7878) is still the one Seerr talks to, and it is the 4K copy. Its
  library is `/DATA/AppData/media-library/movies`.
- This copy has its own library, `/DATA/AppData/media-library/movies-1080p`, its own
  config and its own Decypharr category (`radarr-1080p`), so the two never touch each
  other's files.
- An **import list** (Settings → Lists) copies every movie from the main Radarr into this one
  automatically. Nothing needs adding by hand.
- Its quality profile is **1080p only** and rejects AV1 releases, through a custom format
  with a large negative score.
- Jellyfin does not read this folder directly. [`combined-library`](../combined-library/README.md)
  links it with the 4K copy, so each movie shows once with a 1080p and a 4K version.

## Port: 7879

See [`docs/networking.md`](../../docs/networking.md#port-map) for the full port map.

## Volumes

Same as the main Radarr, apart from the config folder
(`/DATA/AppData/radarr-1080p/config`) and the library folder (`movies-1080p`).
Downloads and the Decypharr mount are shared, because both copies use the same
debrid account.

## Deploy

```bash
mkdir -p /DATA/AppData/radarr-1080p/config /DATA/AppData/media-library/movies-1080p
chown -R 1000:1000 /DATA/AppData/radarr-1080p /DATA/AppData/media-library/movies-1080p
cd /DATA/Infrastructure/homelab/services/radarr-1080p
docker compose up -d
```

Settings (indexers through Prowlarr, the Decypharr download client with category
`radarr-1080p`, the profile and the import list) are stored in the app's own database,
not in Git. If the database is lost, set them up again as described above.
