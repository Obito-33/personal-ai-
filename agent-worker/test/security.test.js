import test from "node:test";
import assert from "node:assert/strict";
import { constantTimeEqual, parseRepositoryPath, parseRepositoryUrl, readJson, sha256 } from "../src/security.js";
import { requireSession } from "../src/auth.js";

test("accepts a plain GitHub repository URL and normalizes .git", () => {
  assert.deepEqual(parseRepositoryUrl("https://github.com/Obito-33/personal-ai-.git"), {
    ok: true, owner: "Obito-33", repo: "personal-ai-", fullName: "Obito-33/personal-ai-"
  });
});

test("rejects nested file URLs, alternate hosts, credentials, and query strings", () => {
  for (const value of [
    "https://github.com/owner/repo/tree/main/src",
    "https://github.com.evil.example/owner/repo",
    "https://user@github.com/owner/repo",
    "https://github.com/owner/repo?redirect=evil",
    "javascript:alert(1)"
  ]) assert.equal(parseRepositoryUrl(value).ok, false, value);
});

test("repository file paths cannot escape the selected tree", () => {
  assert.equal(parseRepositoryPath("src/app.js"), "src/app.js");
  for (const path of ["../secret", "/etc/passwd", "src/../secret", "src\\secret", ""]) {
    assert.equal(parseRepositoryPath(path), null, path);
  }
});

test("constantTimeEqual compares values without an early character mismatch", () => {
  assert.equal(constantTimeEqual("Obito-33", "Obito-33"), true);
  assert.equal(constantTimeEqual("Obito-33", "Obito-34"), false);
  assert.equal(constantTimeEqual("a", "aa"), false);
});

test("readJson enforces size limit and object shape", async () => {
  const tooLarge = await readJson(new Request("https://api.test", {
    method: "POST", body: JSON.stringify({ value: "long" })
  }), 3);
  assert.equal(tooLarge.status, 413);
  const streamedTooLarge = await readJson(new Request("https://api.test", {
    method: "POST",
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"value":"this exceeds the limit"}'));
        controller.close();
      }
    }),
    duplex: "half"
  }), 8);
  assert.equal(streamedTooLarge.status, 413);
  const array = await readJson(new Request("https://api.test", {
    method: "POST", body: "[]"
  }));
  assert.equal(array.ok, false);
  assert.equal(array.status, 400);
});

test("session lookup admits only the hard-coded authorized GitHub login", async () => {
  const token = "opaque-random-session-value";
  const row = {
    session_hash: await sha256(token),
    user_id: "174921454",
    github_login: "Obito-33",
    expires_at: Math.floor(Date.now() / 1000) + 3600
  };
  const DB = { prepare: () => ({ bind: () => ({ first: async () => row }) }) };
  const request = new Request("https://agent.example/api/me", {
    headers: { Cookie: "__Host-jesustyson_session=" + token }
  });
  assert.equal((await requireSession(request, { DB, ALLOWED_GITHUB_LOGIN: "Obito-33" })).ok, true);
  assert.equal((await requireSession(request, { DB, ALLOWED_GITHUB_LOGIN: "another-user" })).ok, true);
  const otherAccountDB = { prepare: () => ({ bind: () => ({ first: async () => ({
    ...row, github_login: "another-user"
  }) }) }) };
  assert.equal((await requireSession(request, { DB: otherAccountDB })).ok, false);
});
