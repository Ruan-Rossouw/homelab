# Sonarr 1080p

**Runs on:** the Dell (primary node). Added 2026-12-20.

A second copy of [Sonarr](../sonarr/README.md) that keeps a **1080p** version of
every series, next to the 4K version the main Sonarr keeps. The Apple TV can
play 1080p H.264/HEVC files directly. The 4K files (many of them AV1 or HDR)
make the Dell transcode, and it can't do that fast enough.

## How the two copies fit together

- The main Sonarr (port 8989) is still the one Seerr talks to, and it is the 4K copy. Its
  library is `/DATA/AppData/media-library/tv`.
- This copy has its own library, `/DATA/AppData/media-library/tv-1080p`, its own
  config and its own Decypharr category (`sonarr-1080p`), so the two never touch each
  other's files.
- An **import list** (Settings → Lists) copies every series from the main Sonarr into this one
  automatically. Nothing needs adding by hand.
- Its quality profile is **1080p only** and rejects AV1 releases, through a custom format
  with a large negative score.
- Jellyfin does not read this folder directly. [`combined-library`](../combined-library/README.md)
  links it with the 4K copy, so each episode shows once with a 1080p and a 4K version.

## Port: 8990

See [`docs/networking.md`](../../docs/networking.md#port-map) for the full port map.

## Volumes

Same as the main Sonarr, apart from the config folder
(`/DATA/AppData/sonarr-1080p/config`) and the library folder (`tv-1080p`).
Downloads and the Decypharr mount are shared, because both copies use the same
debrid account.

## Deploy

```bash
mkdir -p /DATA/AppData/sonarr-1080p/config /DATA/AppData/media-library/tv-1080p
chown -R 1000:1000 /DATA/AppData/sonarr-1080p /DATA/AppData/media-library/tv-1080p
cd /DATA/Infrastructure/homelab/services/sonarr-1080p
docker compose up -d
```

Settings (indexers through Prowlarr, the Decypharr download client with category
`sonarr-1080p`, the profile and the import list) are stored in the app's own database,
not in Git. If the database is lost, set them up again as described above.
