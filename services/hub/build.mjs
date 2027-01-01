// Builds web/ into dist/: static files are copied, the app is bundled from
// web/src (entry main.js), and the tablet bundle is built from the existing
// wall-panel card.
import { build } from "esbuild";
import { cpSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });
cpSync("web", "dist", { recursive: true, filter: (p) => p !== join("web", "src") });
await build({
  entryPoints: ["web/src/main.js"], bundle: true, format: "iife", target: ["safari14.1", "chrome90", "firefox90"],
  minify: true, charset: "utf8", outfile: "dist/app.js", legalComments: "none",
});
await build({
  entryPoints: ["tablet-entry.js"], bundle: true, format: "iife", target: "chrome80",
  minify: true, outfile: "dist/tablet.js", legalComments: "none",
});
console.log("built dist/");
