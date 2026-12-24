import { test, expect } from "@playwright/test";
import { PUBLIC } from "./helpers.js";

// Install bits: manifest, icons and splash screens, from both listeners.
test.beforeEach(({}, testInfo) => { test.skip(testInfo.project.name !== "desktop-chrome", "device does not matter here"); });

const pngSize = (buf) => ({ w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), sig: buf.subarray(0, 8).toString("hex") });
const SIG = "89504e470d0a1a0a";

for (const [name, base] of [["lan", "http://127.0.0.1:8180"], ["public", PUBLIC]]) {
  test.describe(`${name} listener`, () => {
    test("manifest is valid and every icon and screenshot it names is a PNG", async ({ request }) => {
      const r = await request.get(base + "/manifest.webmanifest");
      expect(r.status()).toBe(200);
      const m = JSON.parse(await r.text());
      expect(m.name).toBeTruthy();
      expect(m.display).toBe("standalone");
      expect(m.start_url).toBeTruthy();
      expect(m.icons.length).toBeGreaterThan(1);
      const files = [...(m.icons || []), ...(m.screenshots || [])];
      for (const f of files) {
        const res = await request.get(base + new URL(f.src, base + "/").pathname);
        expect(res.status(), f.src).toBe(200);
        const type = res.headers()["content-type"];
        if (f.type === "image/svg+xml" || /\.svg$/.test(f.src)) { expect(type, f.src).toContain("image/svg+xml"); continue; }
        expect(type, f.src).toContain("image/png");
        const s = pngSize(await res.body());
        expect(s.sig, f.src).toBe(SIG);
        const [w, h] = (f.sizes || "").split("x").map(Number);
        if (w) expect([s.w, s.h], f.src).toEqual([w, h]);
      }
    });

    test("apple-touch-icon is a 180x180 PNG", async ({ request }) => {
      const html = await (await request.get(base + "/")).text();
      const href = html.match(/<link rel="apple-touch-icon" href="([^"]+)"/)?.[1];
      expect(href).toBeTruthy();
      const res = await request.get(base + href);
      expect(res.status()).toBe(200);
      expect(res.headers()["content-type"]).toContain("image/png");
      const s = pngSize(await res.body());
      expect([s.sig, s.w, s.h]).toEqual([SIG, 180, 180]);
    });

    test("every splash screen exists with the size in its name, and is linked sanely", async ({ request }) => {
      const sizes = JSON.parse(await (await request.get(base + "/splash-sizes.json")).text());
      const html = await (await request.get(base + "/")).text();
      const links = [...html.matchAll(/<link rel="apple-touch-startup-image" href="([^"]+)" media="([^"]+)">/g)].map((x) => ({ href: x[1], media: x[2] }));
      expect(links.length).toBe(sizes.sizes.length);
      for (const s of sizes.sizes) {
        const m = s.file.match(/^(\d+)x(\d+)\.png$/);
        expect([s.width, s.height]).toEqual([Number(m[1]), Number(m[2])]);
        const res = await request.get(base + sizes.path + s.file);
        expect(res.status(), s.file).toBe(200);
        expect(res.headers()["content-type"], s.file).toContain("image/png");
        const p = pngSize(await res.body());
        expect([p.sig, p.w, p.h], s.file).toEqual([SIG, s.width, s.height]);
        const l = links.find((x) => x.href === sizes.path + s.file);
        expect(l, `${s.file} is linked in index.html`).toBeTruthy();
        const q = l.media.match(/^\(device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\) and \(orientation: (portrait|landscape)\)$/);
        expect(q, `media query of ${s.file}: ${l.media}`).toBeTruthy();
        const [cw, ch, ratio] = [Number(q[1]), Number(q[2]), Number(q[3])];
        expect([cw * ratio, ch * ratio], `${s.file} matches its media query`).toEqual([s.width, s.height]);
        expect(q[4]).toBe(s.width > s.height ? "landscape" : "portrait");
      }
    });
  });
}
