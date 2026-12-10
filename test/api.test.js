import test from "node:test";
import assert from "node:assert/strict";
import worker from "../agent-worker/src/index.js";

test("health route responds without credentials", async () => {
  const response = await worker.fetch(new Request("https://agent.example/health"), {
    FRONTEND_URL: "https://agent.example"
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    service: "jesustyson-coding-agent-api",
    provider: "workers-ai",
    model: "@cf/google/gemma-4-26b-a4b-it",
    aiReady: false
  });
});

test("protected routes reject missing sessions", async () => {
  const response = await worker.fetch(new Request("https://agent.example/api/repositories", {
    headers: { Origin: "https://agent.example" }
  }), { FRONTEND_URL: "https://agent.example" });
  assert.equal(response.status, 401);
});

test("protected routes reject another origin before reading a session", async () => {
  const response = await worker.fetch(new Request("https://agent.example/api/repositories", {
    headers: { Origin: "https://evil.example", Cookie: "__Host-jesustyson_session=forged" }
  }), { FRONTEND_URL: "https://agent.example" });
  assert.equal(response.status, 403);
});

test("sign-in reports missing configuration instead of pretending to connect", async () => {
  const response = await worker.fetch(new Request("https://agent.example/auth/github"), {
    FRONTEND_URL: "https://agent.example"
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /not configured/i);
});


test("API accepts preflight from the GitHub Pages origin", async () => {
  const response = await worker.fetch(new Request("https://agent.example/api/me", {
    method: "OPTIONS",
    headers: {
      Origin: "https://obito-33.github.io",
      "Access-Control-Request-Method": "GET"
    }
  }), { FRONTEND_URL: "https://obito-33.github.io/personal-ai-" });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://obito-33.github.io");
  assert.equal(response.headers.get("Access-Control-Allow-Credentials"), "true");
});
