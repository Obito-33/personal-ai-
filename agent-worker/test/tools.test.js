import test from "node:test";
import assert from "node:assert/strict";
import { searchWeb, generateImage } from "../src/tools.js";

function fakeDb(allowed = true) {
  return { prepare() { return { bind() { return { async run() { return { meta: { changes: allowed ? 1 : 0 } }; } }; } }; } };
}

test("web search returns only valid HTTP(S) result links and strips markup", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    '<div class="result results_links"><a rel="nofollow" class="result__a" href="https://example.com/page"><b>Example</b> result</a><div class="result__snippet">Safe <b>snippet</b></div></div>' +
    '<div class="result results_links"><a class="result__a" href="javascript:alert(1)">bad</a></div>',
    { status: 200, headers: { "Content-Type": "text/html" } }
  );
  try {
    const result = await searchWeb({ DB: fakeDb() }, "owner-1", "example query");
    assert.equal(result.ok, true);
    assert.equal(result.results.length, 1);
    assert.equal(result.results[0].title, "Example result");
    assert.equal(result.results[0].url, "https://example.com/page");
    assert.equal(result.results[0].snippet, "Safe snippet");
  } finally { globalThis.fetch = original; }
});

test("web search enforces the per-user daily cap", async () => {
  const result = await searchWeb({ DB: fakeDb(false) }, "owner-1", "example");
  assert.equal(result.ok, false);
  assert.equal(result.status, 429);
});

test("image generation validates prompts and returns a data URI", async () => {
  const missing = await generateImage({ DB: fakeDb(), AI: { run: async () => ({ image: "a".repeat(120) }) } }, "owner-1", "");
  assert.equal(missing.status, 400);
  const result = await generateImage({ DB: fakeDb(), AI: { run: async (model, options) => {
    assert.equal(model, "@cf/black-forest-labs/flux-1-schnell");
    assert.equal(options.steps, 4);
    return { image: "a".repeat(120) };
  } } }, "owner-1", "A sunset over the sea");
  assert.equal(result.ok, true);
  assert.match(result.dataURI, /^data:image\/jpeg;base64,/);
});
