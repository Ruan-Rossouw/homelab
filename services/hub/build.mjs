// Builds web/ into dist/: static files are copied, the tablet bundle is built
// from the existing wall-panel card.
import { build } from "esbuild";
import { cpSync, rmSync, mkdirSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });
cpSync("web", "dist", { recursive: true });
await build({
  entryPoints: ["tablet-entry.js"], bundle: true, format: "iife", target: "chrome80",
  minify: true, outfile: "dist/tablet.js", legalComments: "none",
});
console.log("built dist/");
