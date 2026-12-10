import test from "node:test";
import assert from "node:assert/strict";
import { processQueuedTask } from "../src/tasks.js";

function pem(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  const encoded = btoa(binary).match(/.{1,64}/g).join("\n");
  return "-----BEGIN PRIVATE KEY-----\n" + encoded + "\n-----END PRIVATE KEY-----";
}

test("rename proposal creates a destination and marks the source for deletion", async () => {
  const task = {
    task_id: "33333333-3333-4333-8333-333333333333",
    user_id: "174921454",
    repository: "Obito-33/personal-ai-",
    base_branch: "main",
    base_sha: "base-sha",
    prompt: "Rename src/old.js to src/new.js",
    status: "queued",
    phase: "implement",
    plan: "Move the existing module."
  };
  const changes = new Map();
  const events = [];
  const db = {
    prepare(sql) {
      return {
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.startsWith("SELECT * FROM tasks")) return task;
          if (sql.startsWith("SELECT status FROM tasks")) return { status: task.status };
          if (sql.startsWith("SELECT operation, original_sha")) return changes.get(this.values[1]) || null;
          if (sql.startsWith("SELECT COUNT(*)")) {
            const rows = [...changes.entries()].filter(([path]) => path !== this.values[1]);
            return { files: rows.length, bytes: rows.reduce((sum, [, row]) => sum + Number(row.updated_bytes || 0), 0) };
          }
          return null;
        },
        async all() {
          if (sql.startsWith("SELECT path, operation")) return { results: [...changes.values()] };
          return { results: [] };
        },
        async run() {
          if (sql.startsWith("DELETE FROM task_changes")) changes.clear();
          if (sql.includes("VALUES (?, ?, 'delete'")) {
            const [task_id, path, original_sha, original_mode, original_content, created_at, updated_at] = this.values;
            changes.set(path, { task_id, path, operation: "delete", original_sha, original_mode, original_content, updated_content: null, updated_bytes: 0, created_at, updated_at });
          } else if (sql.startsWith("INSERT INTO task_changes")) {
            const [task_id, path, operation, original_sha, original_mode, original_content, updated_content, updated_bytes, created_at, updated_at] = this.values;
            changes.set(path, { task_id, path, operation, original_sha, original_mode, original_content, updated_content, updated_bytes, created_at, updated_at });
          }
          if (sql.startsWith("UPDATE tasks SET status = ?")) task.status = this.values[0];
          if (sql.startsWith("INSERT INTO task_events")) events.push(this.values);
          return { meta: { changes: 1 } };
        }
      };
    }
  };

  const key = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256"
  }, true, ["sign", "verify"]);
  const privateKey = pem(await crypto.subtle.exportKey("pkcs8", key.privateKey));
  const originalFetch = globalThis.fetch;
  const urls = [];
  const oldContent = "export const oldValue = true;\n";
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    urls.push(url.pathname);
    if (url.pathname === "/users/Obito-33/installation") return Response.json({ id: 7 });
    if (url.pathname === "/app/installations/7/access_tokens") return Response.json({ token: "installation-token" });
    if (url.pathname === "/repos/Obito-33/personal-ai-") {
      return Response.json({ full_name: task.repository, private: false, default_branch: "main" });
    }
    if (url.pathname.endsWith("/git/ref/heads/main")) return Response.json({ object: { sha: task.base_sha } });
    if (url.pathname.endsWith("/git/trees/main")) {
      return Response.json({ tree: [{ type: "blob", path: "src/old.js", size: oldContent.length, mode: "100644" }] });
    }
    if (url.pathname.endsWith("/contents/src/old.js")) {
      return Response.json({
        type: "file", path: "src/old.js", size: oldContent.length,
        sha: "old-blob", encoding: "base64", content: btoa(oldContent)
      });
    }
    if (url.pathname.endsWith("/contents/src/new.js")) return Response.json({ message: "Not Found" }, { status: 404 });
    throw new Error("Unexpected GitHub request: " + url.pathname);
  };

  let modelRound = 0;
  const env = {
    DB: db,
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    GITHUB_APP_ID: "7",
    GITHUB_APP_PRIVATE_KEY: privateKey,
    AI: { run: async () => {
      modelRound++;
      if (modelRound === 1) return { choices: [{ message: {
        content: "",
        tool_calls: [{ id: "rename-1", function: { name: "rename_repository_file", arguments: JSON.stringify({
          from_path: "src/old.js", to_path: "src/new.js"
        }) } }]
      } }] };
      return { choices: [{ message: { content: "Renamed the module.", tool_calls: [] } }] };
    } }
  };

  try {
    await processQueuedTask({ taskId: task.task_id, action: "implement" }, env);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(task.status, "review");
  assert.equal(modelRound, 2);
  assert.equal(changes.size, 2);
  assert.equal(changes.get("src/new.js").operation, "create");
  assert.equal(changes.get("src/new.js").updated_content, oldContent);
  assert.equal(changes.get("src/old.js").operation, "delete");
  assert.equal(changes.get("src/old.js").original_sha, "old-blob");
  assert.ok(urls.some(path => path.endsWith("/contents/src/old.js")));
  assert.ok(events.some(event => event[2] === "review"));
});
