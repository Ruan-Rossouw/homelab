// Renders the app icons and iOS splash images from one SVG design with
// Playwright's Chromium. Run it in the Playwright image (see README, "Icons").
//   node tools/make-icons.mjs            (from services/hub, writes web/icons, web/splash, web/icon.svg)
// Needs `playwright` or `@playwright/test` resolvable (npm ci, or NODE_PATH).
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("@playwright/test")); }

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "web");
const NAVY = "#0b1f3a", TEAL = "#1b5a73";

// The glyph is drawn on a 1024 grid, centred, inside the middle ~55%, so it
// also fits the maskable safe zone (centre 80% circle) without rescaling.
const glyph = `
  <path d="M236 524 512 276 788 524 M300 472 V756 H724 V472" fill="none" stroke="#fff" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"/>
  <path transform="translate(0 -30)" d="M548 456 438 612H506L474 746 590 570H520Z" fill="#fff" stroke="#fff" stroke-width="12" stroke-linejoin="round"/>`;
const defs = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${NAVY}"/><stop offset="1" stop-color="${TEAL}"/></linearGradient></defs>`;
// iOS icons: full square, opaque, no rounding (iOS masks it).
const squareSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${defs}<rect width="1024" height="1024" fill="url(#g)"/>${glyph}</svg>`;
// Standalone favicon: rounded corners are fine.
const roundedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${defs}<rect width="1024" height="1024" rx="224" fill="url(#g)"/>${glyph}</svg>`;

const ICONS = { "apple-touch-icon": 180, "apple-touch-icon-152": 152, "apple-touch-icon-167": 167, "apple-touch-icon-120": 120, "icon-192": 192, "icon-512": 512, "icon-maskable-512": 512, "favicon-32": 32 };

// Physical pixels. Phones portrait only; iPads both orientations.
const PHONES = ["640x1136", "750x1334", "828x1792", "1125x2436", "1170x2532", "1179x2556", "1206x2622", "1242x2208", "1242x2688", "1284x2778", "1290x2796", "1320x2868"];
const IPADS = [[1488, 2266], [1536, 2048], [1620, 2160], [1640, 2360], [1668, 2224], [1668, 2388], [2048, 2732]];
const SPLASH = [...PHONES, ...IPADS.flatMap(([w, h]) => [`${w}x${h}`, `${h}x${w}`])];
// Extra sizes the front end lists in web/splash-sizes.json are picked up too.
const listed = join(root, "splash-sizes.json");
if (existsSync(listed)) {
  const j = JSON.parse(readFileSync(listed, "utf8"));
  for (const e of Array.isArray(j) ? j : j.sizes || []) {
    const m = String(typeof e === "string" ? e : e.file || e.size || "").match(/(\d+)x(\d+)/);
    if (m && !SPLASH.includes(`${m[1]}x${m[2]}`)) SPLASH.push(`${m[1]}x${m[2]}`);
  }
}

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
const shot = async (w, h, html, file) => {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<style>html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden}</style>${html}`);
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: w, height: h }, omitBackground: false });
};
const img = (svg, w, h = w) => `<img style="display:block;width:${w}px;height:${h}px" src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}">`;

mkdirSync(join(root, "icons"), { recursive: true });
mkdirSync(join(root, "splash"), { recursive: true });
writeFileSync(join(root, "icon.svg"), roundedSvg + "\n");

for (const [name, n] of Object.entries(ICONS)) {
  await shot(n, n, name === "favicon-32" ? img(roundedSvg, n) : img(squareSvg, n), join(root, "icons", `${name}.png`));
}

// Splash: flat background (a gradient makes the PNGs huge), the icon (rounded like on the home screen) at ~120 pt (= 120 * scale px, 3x for phones, 2x for iPads).
for (const size of SPLASH) {
  const [w, h] = size.split("x").map(Number);
  const dpr = PHONES.includes(size) ? (w <= 828 ? 2 : 3) : 2;
  const d = 120 * dpr;
  const html = `<div style="width:${w}px;height:${h}px;background:#0d2744;display:flex;align-items:center;justify-content:center">${img(roundedSvg, d)}</div>`;
  await shot(w, h, html, join(root, "splash", `${size}.png`));
}
await browser.close();

const total = [...readdirSync(join(root, "icons")).map((f) => join(root, "icons", f)), ...readdirSync(join(root, "splash")).map((f) => join(root, "splash", f))].reduce((a, f) => a + statSync(f).size, 0);
console.log(`icons + splash written, ${(total / 1024).toFixed(0)} KB total`);
