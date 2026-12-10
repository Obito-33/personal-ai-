import test from "node:test";
import assert from "node:assert/strict";
import { approveAndCommitTask } from "../src/commits.js";

function pem(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  const encoded = btoa(binary).match(/.{1,64}/g).join("\n");
  return "-----BEGIN PRIVATE KEY-----\n" + encoded + "\n-----END PRIVATE KEY-----";
}

test("approved commit updates only main from its pinned SHA and verifies changed paths", async () => {
  const task = {
    task_id: "22222222-2222-4222-8222-222222222222", user_id: "174921454",
    repository: "Obito-33/personal-ai-", base_branch: "main", base_sha: "base-sha", status: "review"
  };
  const changes = [
    { path: "src/new.js", operation: "create", original_mode: null, updated_content: "export const answer = 42;" },
    { path: "src/old.js", operation: "delete", original_mode: "100644", original_sha: "old-blob", original_content: "export const oldValue = true;" }
  ];
  const approvals = [];
  const approvalSql = [];
  const events = [];
  const databaseCalls = [];
  const db = {
    prepare(sql) {
      databaseCalls.push(sql);
      return {
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() { return sql.startsWith("SELECT task_id") ? task : null; },
        async all() {
          assert.match(sql, /SELECT path, operation, original_mode, original_content, updated_content FROM task_changes/);
          return { results: changes };
        },
        async run() {
          if (sql.startsWith("UPDATE tasks SET status = 'committing'")) task.status = "committing";
          if (sql.startsWith("UPDATE tasks SET status = 'completed'")) {
            task.status = "completed";
            task.commit_sha = this.values[0];
          }
          if (sql.startsWith("INSERT INTO approvals")) { approvals.push(this.values); approvalSql.push(sql); }
          if (sql.startsWith("INSERT INTO task_events")) events.push(this.values);
          return { meta: { changes: 1 } };
        }
      };
    }
  };
  const key = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256"
  }, true, ["sign", "verify"]);
  const privateKey = pem(await crypto.subtle.exportKey("pkcs8", key.privateKey));
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method || "GET";
    calls.push({ path: url.pathname, method, body: init.body ? JSON.parse(init.body) : null });
    if (url.pathname === "/users/Obito-33/installation") return Response.json({ id: 7 });
    if (url.pathname === "/app/installations/7/access_tokens") return Response.json({ token: "installation-token" });
    if (url.pathname === "/repos/Obito-33/personal-ai-") return Response.json({ full_name: task.repository, default_branch: "main" });
    if (url.pathname.endsWith("/git/ref/heads/main")) return Response.json({ object: { sha: task.base_sha } });
    if (url.pathname.endsWith("/git/trees/main")) return Response.json({ tree: [] });
    if (url.pathname.endsWith("/git/commits/base-sha")) return Response.json({ tree: { sha: "base-tree" } });
    if (url.pathname.endsWith("/git/blobs") && method === "POST") return Response.json({ sha: "blob-new" });
    if (url.pathname.endsWith("/git/trees") && method === "POST") {
      assert.equal(JSON.parse(init.body).tree.find(file => file.path === "src/old.js")?.sha, null);
      return Response.json({ sha: "tree-new" });
    }
    if (url.pathname.endsWith("/git/commits") && method === "POST") return Response.json({ sha: "commit-new" });
    if (url.pathname.endsWith("/git/refs/heads/main") && method === "PATCH") return Response.json({ object: { sha: "commit-new" } });
    if (url.pathname.endsWith("/commits/commit-new")) return Response.json({
      sha: "commit-new", parents: [{ sha: task.base_sha }], files: [
        { filename: "src/new.js", sha: "blob-new", status: "added" },
        { filename: "src/old.js", sha: null, status: "removed" }
      ]
    });
    throw new Error("Unexpected GitHub request: " + method + " " + url.pathname);
  };

  try {
    const result = await approveAndCommitTask({ DB: db, GITHUB_APP_ID: "7", GITHUB_APP_PRIVATE_KEY: privateKey }, task.task_id, task.user_id, {
      approved: true, expectedSha: task.base_sha, commitMessage: "Add answer module"
    });
    assert.deepEqual(result, {
      ok: true, status: "completed", repository: task.repository, branch: "main",
      commitSha: "commit-new", files: ["src/new.js", "src/old.js"]
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(task.status, "completed");
  assert.equal(task.commit_sha, "commit-new");
  assert.ok(databaseCalls.findIndex(sql => sql.startsWith("UPDATE tasks SET status = 'committing'")) <
    databaseCalls.findIndex(sql => sql.startsWith("SELECT path, operation, original_mode, original_content, updated_content")),
    "the task must be locked before the exact pending changes are read");
  assert.equal(approvals.length, 1);
  assert.equal(approvals[0][3], task.repository + ":main");
  assert.match(approvalSql[0], /'commit_push'/);
  assert.equal(events.length, 2);
  assert.match(events[0][2], /Owner approved commit/);
  assert.equal(events[1][2], "commit-new");
  const update = calls.find(call => call.method === "PATCH");
  assert.equal(update.path, "/repos/Obito-33/personal-ai-/git/refs/heads/main");
  assert.equal(update.body.force, false);
  assert.equal(update.body.sha, "commit-new");
  assert.equal(calls.some(call => call.path.includes("/git/refs/heads/")), true);
});

test("commit endpoint requires explicit approval and the displayed base SHA", async () => {
  const noApproval = await approveAndCommitTask({ DB: {} }, "task", "user", {
    approved: false, expectedSha: "base-sha", commitMessage: "Do it"
  });
  assert.equal(noApproval.status, 400);
  assert.match(noApproval.error, /explicit commit approval/i);

  const task = { task_id: "task", user_id: "user", repository: "Obito-33/repo", base_branch: "main", base_sha: "base-sha", status: "review" };
  const DB = { prepare: () => ({ bind: () => ({ first: async () => task }) }) };
  const staleApproval = await approveAndCommitTask({ DB }, "task", "user", {
    approved: true, expectedSha: "stale-sha", commitMessage: "Do it"
  });
  assert.equal(staleApproval.status, 409);
  assert.match(staleApproval.error, /base commit changed/i);
});

test("commit refuses a main branch that moved after the review", async () => {
  const task = {
    task_id: "task", user_id: "user", repository: "Obito-33/repo",
    base_branch: "main", base_sha: "base-sha", status: "review"
  };
  const DB = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() { return sql.startsWith("SELECT task_id") ? task : null; },
        async all() { return { results: [{ path: "src/app.js", operation: "update", updated_content: "new" }] }; }
      };
    }
  };
  const key = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256"
  }, true, ["sign", "verify"]);
  const privateKey = pem(await crypto.subtle.exportKey("pkcs8", key.privateKey));
  const originalFetch = globalThis.fetch;
  const methods = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    methods.push(init.method || "GET");
    if (url.pathname === "/users/Obito-33/installation") return Response.json({ id: 7 });
    if (url.pathname === "/app/installations/7/access_tokens") return Response.json({ token: "installation-token" });
    if (url.pathname === "/repos/Obito-33/repo") return Response.json({ full_name: task.repository, default_branch: "main" });
    if (url.pathname.endsWith("/git/ref/heads/main")) return Response.json({ object: { sha: "newer-sha" } });
    if (url.pathname.endsWith("/git/trees/main")) return Response.json({ tree: [] });
    throw new Error("A stale task attempted a GitHub write: " + url.pathname);
  };
  let result;
  try {
    result = await approveAndCommitTask({ DB, GITHUB_APP_ID: "7", GITHUB_APP_PRIVATE_KEY: privateKey }, "task", "user", {
      approved: true, expectedSha: "base-sha", commitMessage: "Update app"
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(result.status, 409);
  assert.match(result.error, /main branch has moved/i);
  assert.deepEqual(methods, ["GET", "POST", "GET", "GET", "GET"]);
  assert.equal(task.status, "review");
});
