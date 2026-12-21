"""Build one combined library for Jellyfin out of the 4K and 1080p libraries.

Radarr/Sonarr (4K) and radarr-1080p/sonarr-1080p keep their files in separate
folders. This service reads those folders and writes a third folder of symlinks
where every title has one folder holding all its versions, named the way
Jellyfin groups versions:

    movies/Dune (2021)/Dune (2021) - 2160p.mkv
    movies/Dune (2021)/Dune (2021) - 1080p.mp4
    tv/1883/Season 01/1883 - S01E01 - 2160p.mkv
    tv/1883/Season 01/1883 - S01E01 - 1080p.mkv

Jellyfin (12 or later) then shows each movie and episode once, with a version
picker. Nothing is copied: each link points at the same place as the original
link (a path inside the Decypharr mount), so no extra space is used.

Radarr and Sonarr call POST /trigger when they import a file. A sweep also runs
every SWEEP_MINUTES as a safety net."""
import json
import os
import re
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SRC = os.environ.get("SOURCE_ROOT", "/src")
OUT = os.environ.get("OUTPUT_ROOT", "/combined")
URL = os.environ.get("JELLYFIN_URL", "").rstrip("/")
TOKEN = os.environ.get("JELLYFIN_API_KEY", "")
SETTLE = int(os.environ.get("SETTLE_SECONDS", "20"))
SWEEP = int(os.environ.get("SWEEP_MINUTES", "30")) * 60
# Never delete more than this share of the existing links in one sweep. A
# missing mount would otherwise empty the library.
MAX_DROP = float(os.environ.get("MAX_DROP", "0.3"))

VIDEO = (".mkv", ".mp4", ".m4v", ".avi", ".ts", ".mov")
EP = re.compile(r"[Ss](\d{1,2})[Ee](\d{1,3})(?:[-_ ]?[Ee](\d{1,3}))?")
SKIP = re.compile(r"sample|trailer|featurette|behind[ .]the[ .]scenes", re.I)

wake = threading.Event()


def log(*a):
    print(time.strftime("%F %T"), *a, flush=True)


def label(name, fallback):
    """The resolution a file is, from its name; else the folder it came from."""
    n = name.lower()
    if re.search(r"2160p|\b4k\b|\buhd\b", n):
        return "2160p"
    m = re.search(r"\b(1080|720|576|480)p\b", n)
    return m.group(0) if m else fallback


def sources(folder):
    """Video links directly under folder (and one level down for seasons)."""
    for dirpath, dirs, files in os.walk(folder):
        dirs[:] = [d for d in dirs if not SKIP.search(d)]
        for f in files:
            if f.lower().endswith(VIDEO) and not SKIP.search(f):
                yield os.path.join(dirpath, f)


def target(path):
    """What a link should point at: the target of the source link."""
    return os.readlink(path) if os.path.islink(path) else None


def build():
    cand = []  # (native, relative link name, link target)
    for kind, dirs in (("movies", (("movies", "2160p"), ("movies-1080p", "1080p"))),
                       ("tv", (("tv", "2160p"), ("tv-1080p", "1080p")))):
        for sub, fallback in dirs:
            root = os.path.join(SRC, sub)
            if not os.path.isdir(root):
                raise RuntimeError("source folder missing: " + root)
            for title in sorted(os.listdir(root)):
                folder = os.path.join(root, title)
                if not os.path.isdir(folder):
                    continue
                for f in sources(folder):
                    tgt = target(f)
                    if not tgt:
                        continue
                    base = os.path.basename(f)
                    ext = os.path.splitext(base)[1].lower()
                    lab = label(base, fallback)
                    if kind == "movies":
                        name = "movies/%s/%s - %s%s" % (title, title, lab, ext)
                    else:
                        m = EP.search(base)
                        if not m:
                            continue
                        s, e1, e2 = int(m.group(1)), m.group(2), m.group(3)
                        code = "S%02dE%02d" % (s, int(e1)) + ("-E%02d" % int(e2) if e2 else "")
                        name = "tv/%s/Season %02d/%s - %s - %s%s" % (title, s, title, code, lab, ext)
                    cand.append((lab == fallback, name, tgt))
    # One file per title and resolution. The app that owns the resolution wins,
    # so a 1080p file left in the 4K app never hides the 1080p app's own copy.
    want, seen = {}, set()
    for _, name, tgt in sorted(cand, key=lambda c: not c[0]):
        stem = os.path.splitext(name)[0]
        if stem not in seen:
            seen.add(stem)
            want[name] = tgt
    return want


def existing():
    have = {}
    for dirpath, _, files in os.walk(OUT):
        for f in files:
            p = os.path.join(dirpath, f)
            if os.path.islink(p):
                have[os.path.relpath(p, OUT)] = os.readlink(p)
    return have


def put(rel, tgt):
    dst = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    tmp = dst + ".tmp"
    if os.path.lexists(tmp):
        os.unlink(tmp)
    os.symlink(tgt, tmp)
    os.replace(tmp, dst)


def prune_dirs():
    for dirpath, _, _ in os.walk(OUT, topdown=False):
        if dirpath not in (OUT, os.path.join(OUT, "movies"), os.path.join(OUT, "tv")):
            try:
                os.rmdir(dirpath)  # only succeeds when empty
            except OSError:
                pass


def refresh_jellyfin():
    if not (URL and TOKEN):
        return
    req = urllib.request.Request(
        URL + "/Library/Refresh", method="POST",
        headers={"Authorization": 'MediaBrowser Token="%s"' % TOKEN})
    try:
        urllib.request.urlopen(req, timeout=60).read()
    except Exception as e:
        log("jellyfin refresh failed", e)


def sweep():
    want, have = build(), existing()
    add_or_fix = [r for r, t in want.items() if have.get(r) != t]
    stale = [r for r in have if r not in want]
    if have and len(stale) > MAX_DROP * len(have):
        log("refusing to remove %d of %d links; check the source mounts" % (len(stale), len(have)))
        stale = []
    for r in add_or_fix:
        put(r, want[r])
    for r in stale:
        os.unlink(os.path.join(OUT, r))
    prune_dirs()
    log("sweep done: %d links, %d added/changed, %d removed" % (len(want), len(add_or_fix), len(stale)))
    if add_or_fix or stale:
        refresh_jellyfin()


def worker():
    last = 0
    while True:
        woken = wake.wait(timeout=max(1, SWEEP - (time.time() - last)))
        if woken:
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
    if os.environ.get("ONCE"):
        sweep()
    else:
        threading.Thread(target=worker, daemon=True).start()
        log("listening on :8099")
        ThreadingHTTPServer(("", 8099), Hook).serve_forever()
