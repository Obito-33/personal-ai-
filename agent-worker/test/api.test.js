import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

test("health route responds without credentials", async () => {
  const response = await worker.fetch(new Request("https://agent.example/health"), {
    FRONTEND_URL: "https://agent.example"
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true, service: "jesustyson-coding-agent-api"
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

test("protected writes reject requests with no origin header", async () => {
  const response = await worker.fetch(new Request("https://agent.example/api/repositories/inspect", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}"
  }), { FRONTEND_URL: "https://agent.example" });
  assert.equal(response.status, 403);
});

test("commit approval endpoint remains protected by the authenticated account", async () => {
  const response = await worker.fetch(new Request("https://agent.example/api/tasks/11111111-1111-4111-8111-111111111111/approve-commit", {
    method: "POST",
    headers: { Origin: "https://agent.example", "Content-Type": "application/json" },
    body: JSON.stringify({ approved: true, expectedSha: "base-sha", commitMessage: "Add a feature" })
  }), { FRONTEND_URL: "https://agent.example" });
  assert.equal(response.status, 401);
});

test("sign-in reports missing configuration instead of pretending to connect", async () => {
  const response = await worker.fetch(new Request("https://agent.example/auth/github"), {
    FRONTEND_URL: "https://agent.example"
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /not configured/i);
});
