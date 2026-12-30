import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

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

test("health route reports the configured model and whether free-plan inference is enabled", async () => {
  const response = await worker.fetch(new Request("https://agent.example/health"), {
    FRONTEND_URL: "https://agent.example",
    DB: {},
    AI: {},
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    MODEL_NAME: "@cf/google/gemma-4-26b-a4b-it"
  });
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.model, "@cf/google/gemma-4-26b-a4b-it");
  assert.equal(data.aiReady, true);
});

test("health route allows the configured Pages origin to read model status", async () => {
  const response = await worker.fetch(new Request("https://agent.example/health", {
    headers: { Origin: "https://pages.example" }
  }), { FRONTEND_URL: "https://pages.example" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://pages.example");
});

test("protected routes reject missing sessions", async () => {
  const response = await worker.fetch(new Request("https://agent.example/api/repositories", {
    headers: { Origin: "https://agent.example" }
  }), { FRONTEND_URL: "https://agent.example" });
  assert.equal(response.status, 401);
});

test("conversation records are protected by the authenticated session", async () => {
  const response = await worker.fetch(new Request("https://agent.example/api/conversations", {
    headers: { Origin: "https://agent.example" }
  }), { FRONTEND_URL: "https://agent.example" });
  assert.equal(response.status, 401);
});

test("conversation write methods are allowed by the credentialed CORS preflight", async () => {
  const response = await worker.fetch(new Request("https://agent.example/api/conversations", {
    method: "OPTIONS", headers: { Origin: "https://pages.example" }
  }), { FRONTEND_URL: "https://pages.example" });
  assert.equal(response.status, 204);
  assert.match(response.headers.get("Access-Control-Allow-Methods"), /PUT/);
  assert.match(response.headers.get("Access-Control-Allow-Methods"), /DELETE/);
  assert.match(response.headers.get("Access-Control-Allow-Headers"), /Last-Event-ID/);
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

test("Google sign-in reports missing credentials and owner allowlist instead of accepting a login", async () => {
  const response = await worker.fetch(new Request("https://agent.example/auth/google"), {
    FRONTEND_URL: "https://agent.example"
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /Google sign-in is not configured/i);
});

test("Google sign-in creates a short-lived state-bound authorization redirect", async () => {
  const DB = {
    prepare: () => ({
      bind: () => ({
        run: async () => ({ meta: { changes: 1 } }),
        first: async () => ({ count: 1 })
      })
    })
  };
  const response = await worker.fetch(new Request("https://agent.example/auth/google", {
    headers: { "CF-Connecting-IP": "192.0.2.20" }
  }), {
    DB,
    FRONTEND_URL: "https://pages.example",
    GOOGLE_OAUTH_CLIENT_ID: "google-client-id",
    GOOGLE_OAUTH_CLIENT_SECRET: "server-side-secret",
    AUTHORIZED_GOOGLE_EMAIL: "owner@example.com"
  });
  assert.equal(response.status, 302);
  const location = new URL(response.headers.get("Location"));
  assert.equal(location.origin, "https://accounts.google.com");
  assert.equal(location.searchParams.get("client_id"), "google-client-id");
  assert.equal(location.searchParams.get("redirect_uri"), "https://agent.example/auth/google/callback");
  assert.equal(location.searchParams.get("scope"), "openid email");
  assert.ok(location.searchParams.get("state"));
  assert.match(response.headers.get("Set-Cookie"), /HttpOnly; Secure; SameSite=Lax/);
  assert.doesNotMatch(location.href, /server-side-secret/);
});

test("Google callback rejects state mismatch without exchanging a code", async () => {
  const response = await worker.fetch(new Request("https://agent.example/auth/google/callback?code=unused&state=wrong", {
    headers: { Cookie: "jesustyson_google_state=expected" }
  }), { FRONTEND_URL: "https://pages.example" });
  assert.equal(response.status, 302);
  assert.match(response.headers.get("Location"), /coding\.html\?auth=failed$/);
});

test("task progress stream requires the authorized session", async () => {
  const response = await worker.fetch(new Request("https://agent.example/api/tasks/11111111-1111-4111-8111-111111111111/events", {
    headers: { Origin: "https://pages.example" }
  }), { FRONTEND_URL: "https://pages.example" });
  assert.equal(response.status, 401);
});

test("task progress stream rejects cross-origin event subscriptions", async () => {
  const response = await worker.fetch(new Request("https://agent.example/api/tasks/11111111-1111-4111-8111-111111111111/events", {
    headers: { Origin: "https://evil.example", Cookie: "__Host-jesustyson_session=forged" }
  }), { FRONTEND_URL: "https://pages.example" });
  assert.equal(response.status, 403);
});


test("streaming chat route rejects unauthenticated requests", async () => {
  const response = await worker.fetch(new Request("https://agent.example/api/chat/stream", {
    method: "POST",
    headers: { Origin: "https://pages.example", "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", text: "Hello" }] })
  }), { FRONTEND_URL: "https://pages.example" });
  assert.equal(response.status, 401);
  assert.match((await response.json()).error, /sign in/i);
});
