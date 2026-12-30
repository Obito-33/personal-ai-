import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("coding workspace contains every element used by its client script", async () => {
  const html = await readFile(new URL("../../coding.html", import.meta.url), "utf8");
  const script = await readFile(new URL("../../coding.js", import.meta.url), "utf8");
  const ids = [...script.matchAll(/getElementById\("([^"]+)"\)/g)].map(match => match[1]);
  for (const id of new Set(ids)) assert.match(html, new RegExp('id="' + id + '"'), id);
});

test("GitHub Pages root and coding page use the same complete workspace", async () => {
  const root = await readFile(new URL("../../index.html", import.meta.url));
  const coding = await readFile(new URL("../../coding.html", import.meta.url));
  const html = coding.toString("utf8");
  const script = await readFile(new URL("../public/chat-ui.js", import.meta.url), "utf8");
  const ids = [...script.matchAll(/\$\("([A-Za-z][A-Za-z0-9_-]+)"\)/g)].map(match => match[1]);
  for (const id of new Set(ids)) assert.match(html, new RegExp('id="' + id + '"'), id);
  assert.deepEqual(root, coding);
});

test("deployed Worker assets match the reviewed coding workspace files", async () => {
  for (const name of ["coding.html", "coding.css", "coding.js", "coding-config.js"]) {
    const source = await readFile(new URL("../../" + name, import.meta.url));
    const deployed = await readFile(new URL("../public/" + name, import.meta.url));
    assert.deepEqual(deployed, source, name);
  }
});

test("workspace exposes only explicit pending-edit review controls", async () => {
  const html = await readFile(new URL("../../coding.html", import.meta.url), "utf8");
  const script = await readFile(new URL("../../coding.js", import.meta.url), "utf8");
  assert.match(html, /Pending file changes/);
  assert.match(html, /Approve and push to main/);
  assert.match(script, /Prepare file changes/);
  assert.match(script, /approve-commit/);
  assert.match(script, /change\.original_content/);
  assert.match(script, /change\.updated_content/);
});

test("MUSE Phase 1 provides general chat while keeping repository coding optional", async () => {
  const html = await readFile(new URL("../../index.html", import.meta.url), "utf8");
  const chat = await readFile(new URL("../../chat-ui.js", import.meta.url), "utf8");
  assert.match(html, /JESUSTYSON MUSE AI/);
  assert.match(html, /GitHub repository \(optional/);
  assert.match(chat, /apiRequest\("\/api\/chat"/);
  assert.match(chat, /const repo = \$\("chatRepo"\)\.value\.trim\(\)/);
});
