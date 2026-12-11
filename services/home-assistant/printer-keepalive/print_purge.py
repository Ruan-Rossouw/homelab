#!/usr/bin/env python3
"""Send the keep-alive page to an IPP printer. Runs inside the stock Home
Assistant container with nothing installed (the sending part is stdlib only;
drawing the report uses Pillow, which Home Assistant already ships).

    print_purge.py <printer-host> [--validate] [--report <base64-json>]
    print_purge.py --preview out.jpg [--report <base64-json>]

--report   draw the home report from this data (see report.py) instead of the
           plain page. If drawing fails the plain page is printed, so the
           keep-alive itself never depends on the report working.
--validate sends an IPP Validate-Job instead of Print-Job: the printer
           checks it would accept the job, but nothing is printed or fed.
--preview  writes the page to a JPEG file and exits; no printer is contacted.

Exit codes: 0 accepted, 1 printer rejected the job, 2 could not reach it.
"""
import base64
import http.client
import io
import json
import ssl
import struct
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
PAGE = HERE / "purge-page.jpg"  # last-resort page if Pillow itself is unavailable
PRINT_JOB, VALIDATE_JOB = 0x0002, 0x0004


def attr(tag, name, value):
    n, v = name.encode(), value.encode()
    return struct.pack(">BH", tag, len(n)) + n + struct.pack(">H", len(v)) + v


def build_request(host, operation):
    body = struct.pack(">BBHI", 2, 0, operation, 1)  # IPP 2.0, request-id 1
    body += b"\x01"  # operation-attributes-tag
    body += attr(0x47, "attributes-charset", "utf-8")
    body += attr(0x48, "attributes-natural-language", "en")
    body += attr(0x45, "printer-uri", f"ipps://{host}:631/ipp/print")
    body += attr(0x42, "requesting-user-name", "homeassistant")
    body += attr(0x42, "job-name", "keepalive-purge")
    body += attr(0x49, "document-format", "image/jpeg")
    body += b"\x02"  # job-attributes-tag
    body += attr(0x44, "print-scaling", "fill")
    body += b"\x03"  # end-of-attributes-tag
    return body


def option(name):
    """The value after --name, or None."""
    if name in sys.argv:
        i = sys.argv.index(name)
        return sys.argv[i + 1] if i + 1 < len(sys.argv) else None
    return None


def page_bytes():
    """The JPEG to print, and a note when it is not the full report."""
    note = ""
    try:
        import report
        if option("--report"):
            try:
                data = json.loads(base64.b64decode(option("--report")))
                img = report.render(data, report.server_stats())
            except Exception as err:  # keep-alive first: fall back to the plain page
                note = f"report failed ({type(err).__name__}: {err}); printing the plain page. "
                img = report.purge_page()
        else:
            img = report.purge_page()
        buf = io.BytesIO()
        report.to_jpeg(img, buf)
        return buf.getvalue(), note
    except Exception as err:
        return PAGE.read_bytes(), note + f"drawing unavailable ({type(err).__name__}); printing the stored page. "


def main():
    values = {option("--report"), option("--preview")} - {None}
    args = [a for a in sys.argv[1:] if not a.startswith("--") and a not in values]
    preview = option("--preview")
    if preview:
        page, note = page_bytes()
        Path(preview).write_bytes(page)
        print(f"{note}wrote {preview} ({len(page)} bytes)")
        return 0
    if len(args) != 1:
        sys.exit(__doc__)
    host = args[0]
    validate = "--validate" in sys.argv
    request = build_request(host, VALIDATE_JOB if validate else PRINT_JOB)
    note = ""
    if not validate:
        page, note = page_bytes()
        request += page

    try:
        # The printer refuses plain HTTP (426 Upgrade Required) and presents a
        # self-signed certificate, so TLS is required but cannot be verified.
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        conn = http.client.HTTPSConnection(host, 631, timeout=30, context=ctx)
        conn.request("POST", "/ipp/print", request, {"Content-Type": "application/ipp"})
        reply = conn.getresponse().read()
    except OSError as err:
        print(f"unreachable: {err}")
        return 2

    status = struct.unpack(">H", reply[2:4])[0] if len(reply) >= 4 else 0xFFFF
    ok = status < 0x0100  # 0x0000-0x00ff are the IPP success codes
    print(f"{note}{'accepted' if ok else 'rejected'}: ipp-status 0x{status:04x}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
