"""Merge each movie and episode that exists in both the 4K and 1080p libraries
into one Jellyfin item with two versions.

Radarr and Sonarr call POST /trigger (a webhook) whenever they import a file.
A sweep also runs every SWEEP_MINUTES as a safety net."""
import json
import os
import threading
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

URL = os.environ["JELLYFIN_URL"].rstrip("/")
TOKEN = os.environ["JELLYFIN_API_KEY"]
SETTLE = int(os.environ.get("SETTLE_SECONDS", "90"))
SWEEP = int(os.environ.get("SWEEP_MINUTES", "30")) * 60
# Folder names (inside Jellyfin) of the 1080p libraries; the 4K ones are the
# same names without the suffix.
LOW = ("/movies-1080p/", "/tv-1080p/")

wake = threading.Event()


def log(*a):
    print(time.strftime("%F %T"), *a, flush=True)


def jf(method, path, params=None):
    q = "?" + urllib.parse.urlencode(params) if params else ""
    req = urllib.request.Request(
        URL + path + q,
        method=method,
        headers={"Authorization": 'MediaBrowser Token="%s"' % TOKEN},
    )
    with urllib.request.urlopen(req, timeout=120) as f:
        body = f.read()
        return json.loads(body) if body else None


def is_low(item):
    return any(p in item["Path"] for p in LOW)


def sweep():
    users = jf("GET", "/Users")
    uid = next(u["Id"] for u in users if u["Policy"]["IsAdministrator"])
    groups = defaultdict(list)
    for kind in ("Movie", "Episode"):
        items = jf("GET", "/Items", {
            "userId": uid, "includeItemTypes": kind, "recursive": "true",
            "fields": "Path,ProviderIds", "enableTotalRecordCount": "false"})["Items"]
        for it in items:
            if "Path" not in it:
                continue
            if kind == "Movie":
                tmdb = it.get("ProviderIds", {}).get("Tmdb")
                if not tmdb:
                    continue
                key = ("movie", tmdb)
            else:
                if it.get("SeriesName") is None or it.get("IndexNumber") is None:
                    continue
                key = ("episode", it["SeriesName"], it.get("ProductionYear"),
                       it.get("ParentIndexNumber"), it["IndexNumber"])
            groups[key].append(it)
    merged = 0
    for key, items in groups.items():
        # Only a clean pair: one 4K item and one 1080p item. Items that are
        # already merged show up once, so they never appear here.
        lows = [i for i in items if is_low(i)]
        highs = [i for i in items if not is_low(i)]
        if len(lows) == 1 and len(highs) == 1:
            ids = ",".join(i["Id"] for i in highs + lows)
            try:
                jf("POST", "/Videos/MergeVersions", {"ids": ids})
                merged += 1
                log("merged", key)
            except Exception as e:  # keep going on one bad pair
                log("merge failed", key, e)
    log("sweep done: %d pairs merged" % merged)


def worker():
    last = 0
    while True:
        woken = wake.wait(timeout=max(1, SWEEP - (time.time() - last)))
        if woken:
            # let a burst of imports finish, and Jellyfin finish scanning
            while wake.is_set():
                wake.clear()
                time.sleep(SETTLE)
        try:
            sweep()
        except Exception as e:
            log("sweep failed", e)
        last = time.time()


class Hook(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path.split("?")[0] == "/trigger":
            wake.set()
            self.send_response(202)
        else:
            self.send_response(404)
        self.end_headers()

    do_GET = do_POST

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    threading.Thread(target=worker, daemon=True).start()
    log("listening on :8099")
    ThreadingHTTPServer(("", 8099), Hook).serve_forever()
