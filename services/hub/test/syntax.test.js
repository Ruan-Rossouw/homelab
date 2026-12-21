import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import vm from "node:vm";

// A typo in a page script would otherwise only show up as a blank page.
for (const f of readdirSync(new URL("../web/", import.meta.url)).filter((n) => n.endsWith(".js"))) {
  test(`web/${f} parses`, () => {
    assert.doesNotThrow(() => new vm.Script(readFileSync(new URL(`../web/${f}`, import.meta.url), "utf8"), { filename: f }));
  });
}
