import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("GitHub Pages coding assets stay in sync with the Worker-served frontend", () => {
  for (const name of ["coding.js", "coding.css", "coding-config.js"]) {
    const pagesAsset = readFileSync(new URL("../../" + name, import.meta.url), "utf8");
    const workerAsset = readFileSync(new URL("../public/" + name, import.meta.url), "utf8");
    assert.equal(pagesAsset, workerAsset, name + " differs between GitHub Pages and the Worker frontend");
  }
});
