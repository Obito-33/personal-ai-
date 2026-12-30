import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(process.cwd(), "..");
const readRoot = path => readFile(resolve(root, path), "utf8");

test("published chat and coding assets stay identical to Worker-served copies", async () => {
  const pairs = [
    ["chat-ui.js", "agent-worker/public/chat-ui.js"],
    ["coding.js", "agent-worker/public/coding.js"],
    ["coding-config.js", "agent-worker/public/coding-config.js"],
    ["chat-ui.css", "agent-worker/public/chat-ui.css"],
    ["coding.css", "agent-worker/public/coding.css"],
    ["index.html", "agent-worker/public/index.html"],
    ["coding.html", "agent-worker/public/coding.html"]
  ];
  for (const [published, workerCopy] of pairs) {
    assert.equal(await readRoot(published), await readRoot(workerCopy), published + " must match the Worker copy");
  }
});

test("PWA manifest is valid and its declared icon exists", async () => {
  const manifest = JSON.parse(await readRoot("manifest.webmanifest"));
  assert.equal(manifest.name, "JESUSTYSON GOLD AI");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.display, "standalone");
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
  for (const icon of manifest.icons) await access(resolve(root, icon.src));
});

test("service worker precaches only existing same-origin shell assets", async () => {
  const source = await readRoot("sw.js");
  const match = source.match(/const SHELL = (\[[^;]+\]);/);
  assert.ok(match, "service worker shell list must exist");
  const shell = JSON.parse(match[1]);
  assert.ok(shell.includes("./index.html"));
  assert.ok(shell.includes("./chat-ui.js"));
  assert.ok(shell.includes("./manifest.webmanifest"));
  for (const asset of shell) {
    const localPath = asset === "./" ? "index.html" : asset.replace(/^\.\//, "");
    await access(resolve(root, localPath));
  }
  assert.match(source, /url\.pathname\.includes\("\/api\/"\)/);
  assert.match(source, /url\.pathname\.includes\("\/auth\/"\)/);
});

test("published HTML references the manifest and all required application scripts/styles", async () => {
  const html = await readRoot("index.html");
  for (const path of ["manifest.webmanifest", "coding.css", "chat-ui.css", "coding-config.js", "coding.js", "chat-ui.js"]) {
    assert.ok(html.includes(path), "index.html must reference " + path);
  }
});


test("coding workspace has a real installed-repository picker and clean HTML head", async () => {
  const html = await readRoot("coding.html");
  assert.match(html, /id="repository-picker"/);
  assert.match(html, /for="repository-picker"/);
  assert.doesNotMatch(html, /\\\\n/);
});
