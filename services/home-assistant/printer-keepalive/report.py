"""The page the printer keep-alive prints: a one-page home report.

It has two jobs. The report (power, tariff, house, server, printer) is the
useful part. The four ink bars down the left edge are the keep-alive part:
a printhead nozzle prints a horizontal stripe, so a slim vertical bar of each
ink running the whole height of the page makes every nozzle of that colour
fire, for a small fraction of the ink a full-width colour block would use.
Everything else is black text on white.

Pillow is already in the Home Assistant container. Nothing here needs the
network except the optional server numbers, read from Prometheus.
"""
import json
import math
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 2480, 3508  # A4 at 300 dpi
CYAN, MAGENTA, YELLOW, BLACK = (0, 174, 239), (236, 0, 140), (255, 242, 0), (0, 0, 0)
GREY, LIGHT = (110, 110, 110), (190, 190, 190)

BAR_X, BAR_W, BAR_GAP, BAR_TOP, BAR_BOTTOM = 160, 34, 12, 150, H - 150
LEFT, RIGHT = 420, W - 150  # the content column, clear of the bars
PROMETHEUS = "http://192.168.68.114:9090"
# The report covers the Dell only; Prometheus holds figures for both machines.
NODE = 'instance="192.168.68.110:9100"'
CONTAINERS = 'instance="192.168.68.110:8080"'

_FONT_DIRS = (
    "/usr/local/lib/python3*/site-packages/aioslimproto/font",
    "/usr/share/fonts/**",
)


def _find_font(bold):
    name = "DejaVu-Sans-Bold.ttf" if bold else "DejaVu-Sans.ttf"
    for pattern in _FONT_DIRS:
        for root in sorted(Path("/").glob(pattern.lstrip("/"))):
            for candidate in (root / name, root / name.replace("-", "")):
                if candidate.is_file():
                    return str(candidate)
    return None


def font(size, bold=False):
    path = _find_font(bold)
    if path:
        return ImageFont.truetype(path, size)
    f = ImageFont.load_default(size=size)  # always present; no bold variant
    return f


def ink_bars(draw):
    """The keep-alive part: one slim full-height bar of each ink."""
    for i, colour in enumerate((CYAN, MAGENTA, YELLOW, BLACK)):
        x = BAR_X + i * (BAR_W + BAR_GAP)
        draw.rectangle([x, BAR_TOP, x + BAR_W, BAR_BOTTOM], fill=colour)


def purge_page():
    """Just the bars and a caption: the fallback if the report cannot be drawn."""
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    ink_bars(d)
    d.text((LEFT, 170), "Printer keep-alive", font=font(120, True), fill=BLACK)
    d.text((LEFT, 330), "Every ink nozzle fires on this page so none dries out.",
           font=font(56), fill=GREY)
    return img


# ---- fetching the server numbers ------------------------------------------

def _prom(expr):
    url = f"{PROMETHEUS}/api/v1/query?" + urllib.parse.urlencode({"query": expr})
    try:
        with urllib.request.urlopen(url, timeout=4) as r:
            result = json.load(r)["data"]["result"]
        return float(result[0]["value"][1]) if result else None
    except Exception:
        return None


def server_stats():
    """Whatever Prometheus can tell us; a missing number is simply None."""
    return {
        "uptime_s": _prom(f"time() - node_boot_time_seconds{{{NODE}}}"),
        "cpu_pct": _prom(f'100 - avg(rate(node_cpu_seconds_total{{mode="idle",{NODE}}}[5m])) * 100'),
        "mem_used_pct": _prom(f"100 - 100 * node_memory_MemAvailable_bytes{{{NODE}}} / node_memory_MemTotal_bytes{{{NODE}}}"),
        "disk_used_pct": _prom(f'100 - 100 * node_filesystem_avail_bytes{{mountpoint="/",{NODE}}}'
                               f' / node_filesystem_size_bytes{{mountpoint="/",{NODE}}}'),
        "disk_size_gb": _prom(f'node_filesystem_size_bytes{{mountpoint="/",{NODE}}} / 1e9'),
        "temp_c": _prom(f"max(node_hwmon_temp_celsius{{{NODE}}})"),
        "containers": _prom(f'count(container_last_seen{{name!="",{CONTAINERS}}})'),
    }


# ---- drawing helpers --------------------------------------------------------

def _num(v, digits=0, unit=""):
    if v is None:
        return "–"
    return f"{v:.{digits}f}{unit}"


def _card(d, box, title):
    x0, y0, x1, y1 = box
    d.rounded_rectangle(box, radius=40, outline=LIGHT, width=5)
    d.text((x0 + 56, y0 + 44), title.upper(), font=font(44, True), fill=GREY)


def _bar(d, x, y, w, frac, colour, h=44):
    frac = 0 if frac is None else max(0.0, min(1.0, frac))
    d.rounded_rectangle([x, y, x + w, y + h], radius=h // 2, outline=BLACK, width=4)
    if frac > 0:
        d.rounded_rectangle([x + 6, y + 6, x + 6 + (w - 12) * frac, y + h - 6], radius=h // 2 - 6, fill=colour)


def _duration(seconds):
    if seconds is None:
        return "–"
    s = int(seconds)
    days, rem = divmod(s, 86400)
    hours = rem // 3600
    return f"{days} d {hours} h" if days else f"{hours} h {(rem % 3600) // 60} min"


def _line(d, x, y, label, value, size=52, width=None):
    d.text((x, y), label, font=font(size), fill=GREY)
    d.text((x + (width or 0), y), value, font=font(size, True), fill=BLACK, anchor="ra" if width else "la")


def _ago(then, now):
    if then is None:
        return "never"
    days = (now.date() - then.date()).days  # calendar days, not elapsed time
    return "today" if days <= 0 else "yesterday" if days == 1 else f"{days} days ago"


def _parse(ts):
    """A timestamp as a naive local datetime (Home Assistant sends some with an offset, some without)."""
    try:
        return datetime.fromisoformat(ts).replace(tzinfo=None)
    except Exception:
        return None


WEATHER = {
    "clear-night": "Clear", "cloudy": "Cloudy", "exceptional": "Exceptional", "fog": "Foggy",
    "hail": "Hail", "lightning": "Thunder", "lightning-rainy": "Thunderstorm",
    "partlycloudy": "Partly cloudy", "pouring": "Heavy rain", "rainy": "Rain", "snowy": "Snow",
    "snowy-rainy": "Sleet", "sunny": "Sunny", "windy": "Windy", "windy-variant": "Windy",
}


# ---- the page ---------------------------------------------------------------

def render(data, server):
    """data: what Home Assistant knows (see packages/printer_keepalive.yaml);
    server: server_stats(). Both may be sparse: every field is optional."""
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    ink_bars(d)
    now = _parse(data.get("when")) or datetime.now()
    last = _parse(data.get("last_print"))

    d.text((LEFT, 150), "Home report", font=font(150, True), fill=BLACK)
    d.text((RIGHT, 190), now.strftime("%A %-d %B %Y"), font=font(60), fill=BLACK, anchor="ra")
    d.text((RIGHT, 275), now.strftime("%H:%M"), font=font(60), fill=GREY, anchor="ra")

    col_w = (RIGHT - LEFT - 70) // 2
    c1, c2 = LEFT, LEFT + col_w + 70
    pad = 56

    # POWER
    top, bottom = 470, 1330
    _card(d, (c1, top, c1 + col_w, bottom), "Power")
    soc = data.get("battery_pct")
    colour = MAGENTA if soc is not None and soc < 25 else YELLOW if soc is not None and soc < 50 else CYAN
    d.text((c1 + pad, top + 120), _num(soc, 0, "%"), font=font(140, True), fill=BLACK)
    flow = data.get("battery_w")  # + discharging, - charging
    state = "Idle" if flow is None or abs(flow) < 30 else (
        f"Charging {abs(flow):.0f} W" if flow < 0 else f"Discharging {flow:.0f} W")
    d.text((c1 + pad, top + 290), state, font=font(52), fill=GREY)
    _bar(d, c1 + pad, top + 370, col_w - 2 * pad, None if soc is None else soc / 100, colour)
    y = top + 470
    grid_on = data.get("grid_on")
    _line(d, c1 + pad, y, "Grid", "–" if grid_on is None else ("on" if grid_on else "POWER CUT"), width=col_w - 2 * pad)
    _line(d, c1 + pad, y + 80, "Solar today", _num(data.get("solar_kwh"), 1, " kWh"), width=col_w - 2 * pad)
    _line(d, c1 + pad, y + 160, "Grid today", _num(data.get("grid_kwh"), 1, " kWh"), width=col_w - 2 * pad)
    cost = data.get("grid_cost")
    _line(d, c1 + pad, y + 240, "Cost today", "–" if cost is None else f"R{cost:.2f}", width=col_w - 2 * pad)

    # TARIFF
    _card(d, (c2, top, c2 + col_w, bottom), "Tariff block")
    block = data.get("block")
    d.text((c2 + pad, top + 120), "–" if block is None else f"Block {block}", font=font(140, True), fill=BLACK)
    rate = data.get("rate")
    d.text((c2 + pad, top + 290), "" if rate is None else f"R{rate:.2f} per kWh", font=font(52), fill=GREY)
    prog = data.get("progress_pct")
    pcol = MAGENTA if prog is not None and prog >= 90 else YELLOW if prog is not None and prog >= 70 else CYAN
    _bar(d, c2 + pad, top + 370, col_w - 2 * pad, None if prog is None else prog / 100, pcol)
    left = data.get("left_kwh")
    nxt = data.get("next_rate")
    if left is not None and nxt is not None:
        d.text((c2 + pad, y), f"{left:.0f} kWh until block {block + 1}", font=font(52, True), fill=BLACK)
        d.text((c2 + pad, y + 70), f"then R{nxt:.2f} per kWh", font=font(52), fill=GREY)
    elif block is not None:
        d.text((c2 + pad, y), "Top block", font=font(52, True), fill=BLACK)
    _line(d, c2 + pad, y + 240, "Used this month", _num(data.get("month_kwh"), 0, " kWh"), width=col_w - 2 * pad)

    # HOUSE
    top2, bottom2 = 1400, 2140
    _card(d, (c1, top2, c1 + col_w, bottom2), "House")
    temp = data.get("temp")
    d.text((c1 + pad, top2 + 110), _num(temp, 0, "°C"), font=font(130, True), fill=BLACK)
    d.text((c1 + pad, top2 + 270), WEATHER.get(data.get("weather"), str(data.get("weather") or "")), font=font(52), fill=GREY)
    people = data.get("people_home") or []
    _line(d, c1 + pad, top2 + 380, "At home", ", ".join(people) if people else "nobody", width=col_w - 2 * pad)
    gw = data.get("geyser_w")
    gstate = data.get("geyser")
    gtext = "–" if gstate is None else (f"heating {gw / 1000:.1f} kW" if gw and gw > 100 else str(gstate))
    _line(d, c1 + pad, top2 + 460, "Geyser", gtext, width=col_w - 2 * pad)
    _line(d, c1 + pad, top2 + 540, "Using now", _num(data.get("home_w"), 0, " W"), width=col_w - 2 * pad)

    # SERVER
    _card(d, (c2, top2, c2 + col_w, bottom2), "Server")
    rows = [
        ("Uptime", _duration(server.get("uptime_s"))),
        ("CPU", _num(server.get("cpu_pct"), 0, "%")),
        ("Memory used", _num(server.get("mem_used_pct"), 0, "%")),
        ("Storage used", _num(server.get("disk_used_pct"), 0, "%")
         + ("" if server.get("disk_size_gb") is None else f" of {server['disk_size_gb'] / 1000:.1f} TB")),
        ("Temperature", _num(server.get("temp_c"), 0, "°C")),
        ("Containers", _num(server.get("containers"), 0, " running")),
    ]
    for i, (label, value) in enumerate(rows):
        _line(d, c2 + pad, top2 + 130 + i * 98, label, value, width=col_w - 2 * pad)

    # PRINTER
    top3, bottom3 = 2210, 2780
    _card(d, (LEFT, top3, RIGHT, bottom3), "Printer")
    pw = RIGHT - LEFT - 2 * pad
    _line(d, LEFT + pad, top3 + 130, "Last print", "never" if last is None else f"{last:%-d %b %Y}  ({_ago(last, now)})", width=pw)
    _line(d, LEFT + pad, top3 + 220, "Keep-alive", "prints if idle for 10 days", width=pw)
    d.text((LEFT + pad, top3 + 350), "The coloured bars down the left edge are the point of this page: each ink",
           font=font(48), fill=GREY)
    d.text((LEFT + pad, top3 + 415), "runs the full height of the sheet so every nozzle fires and none dries out.",
           font=font(48), fill=GREY)

    d.text((LEFT, H - 250), f"Printed by Home Assistant · {now:%-d %b %Y %H:%M}", font=font(44), fill=LIGHT)
    return img


def to_jpeg(img, path_or_buf, quality=90):
    img.save(path_or_buf, "JPEG", quality=quality, dpi=(300, 300))
