# Jellyfin versions

**Runs on:** the Dell (primary node). Added 2026-12-20.

Radarr and Sonarr keep a 4K copy of every movie and episode, and
[`radarr-1080p`](../radarr-1080p/README.md) / [`sonarr-1080p`](../sonarr-1080p/README.md)
keep a 1080p copy in separate folders. Jellyfin shows them as two separate
items until they are *merged*. This service merges each pair, so a title has
one entry with a 4K and a 1080p version to choose from in Moonfin.

## How it works

- Radarr and Sonarr (all four) have a **Webhook** under Settings → Connect,
  called on import and on upgrade. It posts to `http://192.168.68.110:8099/trigger`.
- The service waits 90 seconds, so Jellyfin has time to pick up the new file,
  then merges every pair it finds.
- It also sweeps every 30 minutes, to catch anything a webhook missed.
- A pair is one item from the 4K library and one from the 1080p library with the
  same TMDb ID (movies) or the same series, season and episode number (TV). Anything
  else is left alone.

Needs **Jellyfin 12 or later** for episodes. Version 10.11 can only merge movies.

## Port: 8099

See [`docs/networking.md`](../../docs/networking.md#port-map) for the full port map.
The endpoint only starts a merge sweep, so it takes no login.

## Deploy

```bash
cd /DATA/Infrastructure/homelab/services/jellyfin-versions
cp .env.example .env   # then set JELLYFIN_API_KEY
docker compose up -d
```

Create the API key in Jellyfin under Dashboard → API Keys, named
`jellyfin-versions`.
