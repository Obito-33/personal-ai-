import test from "node:test";
import assert from "node:assert/strict";
import { cancelTask, processQueuedTask, retryTask, updateTaskChange } from "../src/tasks.js";

function pem(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  const encoded = btoa(binary).match(/.{1,64}/g).join("\n");
  return "-----BEGIN PRIVATE KEY-----\n" + encoded + "\n-----END PRIVATE KEY-----";
}

test("queued implementation stores proposed file changes without GitHub writes", async () => {
  const task = {
    task_id: "11111111-1111-4111-8111-111111111111",
    user_id: "174921454",
    repository: "Obito-33/personal-ai-",
    base_branch: "main",
    base_sha: "base-sha",
    prompt: "Add a small feature",
    status: "queued",
    phase: "implement",
    plan: "Create a small source file."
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
            const files = [...changes.entries()].filter(([path]) => path !== this.values[1]);
            return { files: files.length, bytes: files.reduce((sum, [, row]) => sum + row.updated_bytes, 0) };
          }
          return null;
        },
        async all() {
          if (sql.startsWith("SELECT path, operation")) return { results: [...changes.values()] };
          return { results: [] };
        },
        async run() {
          if (sql.startsWith("DELETE FROM task_changes")) changes.clear();
          if (sql.startsWith("INSERT INTO task_changes")) {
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
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    urls.push(url.pathname);
    if (url.pathname === "/users/Obito-33/installation") {
      return Response.json({ id: 7 });
    }
    if (url.pathname === "/app/installations/7/access_tokens") {
      return Response.json({ token: "installation-token" });
    }
    if (url.pathname === "/repos/Obito-33/personal-ai-") {
      return Response.json({ full_name: task.repository, private: false, default_branch: "main" });
    }
    if (url.pathname.endsWith("/git/ref/heads/main")) {
      return Response.json({ object: { sha: task.base_sha } });
    }
    if (url.pathname.endsWith("/git/trees/main")) {
      return Response.json({ tree: [{ type: "blob", path: "README.md", size: 10 }] });
    }
    if (url.pathname.endsWith("/contents/src/new.js")) {
      return Response.json({ message: "Not Found" }, { status: 404 });
    }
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
        tool_calls: [{ id: "write-1", function: { name: "write_repository_file", arguments: JSON.stringify({
          path: "src/new.js", content: "export const answer = 42;\n"
        }) } }]
      } }] };
      return { choices: [{ message: { content: "Added a new source file.", tool_calls: [] } }] };
    } }
  };

  try {
    await processQueuedTask({ taskId: task.task_id, action: "implement" }, env);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(task.status, "review");
  assert.equal(modelRound, 2);
  assert.equal(changes.size, 1);
  const proposed = changes.get("src/new.js");
  assert.equal(proposed.operation, "create");
  assert.equal(proposed.original_mode, null);
  assert.equal(proposed.updated_content, "export const answer = 42;\n");
  assert.equal(proposed.updated_bytes, new TextEncoder().encode(proposed.updated_content).byteLength);
  assert.ok(events.some(event => event[2] === "review"));
  assert.equal(urls.some(path => path.includes("/git/data/") || path.includes("/git/refs")), false);
}
);


test("owner can revise a pending file while task is in review", async () => {
  const calls = [];
  const task = { task_id: "44444444-4444-4444-8444-444444444444", status: "review" };
  const DB = {
    prepare(sql) {
      return {
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.startsWith("SELECT task_id, status FROM tasks")) return task;
          if (sql.startsWith("SELECT operation FROM task_changes")) return { operation: "update" };
          if (sql.includes("SUM(updated_bytes)")) return { bytes: 100 };
          return null;
        },
        async run() { calls.push({ sql, values: this.values }); return { meta: { changes: 1 } }; }
      };
    }
  };
  const content = "export const revised = true;\n";
  const result = await updateTaskChange({ DB }, task.task_id, "owner-1", "src/app.js", content);
  assert.equal(result.ok, true);
  assert.equal(result.path, "src/app.js");
  const update = calls.find(call => call.sql.startsWith("UPDATE task_changes"));
  assert.equal(update.values[0], content);
  assert.equal(update.values[3], task.task_id);
  assert.ok(calls.some(call => call.sql.startsWith("INSERT INTO task_events")));
});

test("owner cannot revise deleted files or tasks outside review", async () => {
  const task = { task_id: "55555555-5555-4555-8555-555555555555", status: "review" };
  let operation = "delete";
  const DB = {
    prepare(sql) {
      return {
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.startsWith("SELECT task_id, status FROM tasks")) return task;
          if (sql.startsWith("SELECT operation FROM task_changes")) return { operation };
          return { bytes: 0 };
        },
        async run() { return { meta: { changes: 1 } }; }
      };
    }
  };
  const deleted = await updateTaskChange({ DB }, task.task_id, "owner-1", "src/app.js", "restore");
  assert.equal(deleted.status, 409);
  task.status = "completed";
  operation = "update";
  const completed = await updateTaskChange({ DB }, task.task_id, "owner-1", "src/app.js", "edit");
  assert.equal(completed.status, 409);
});


test("retry does not enqueue a task when its failed status was concurrently changed", async () => {
  let queued = 0;
  const DB = {
    prepare(sql) {
      return {
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.startsWith("SELECT task_id, status, phase")) return { task_id: "retry-id", status: "failed", phase: "plan" };
          return null;
        },
        async run() {
          if (sql.startsWith("UPDATE tasks SET status = 'queued'")) return { meta: { changes: 0 } };
          throw new Error("Unexpected database write: " + sql);
        }
      };
    }
  };
  const result = await retryTask({ DB, AI: { run() {} }, WORKERS_AI_FREE_PLAN_CONFIRMED: "true", TASK_QUEUE: { send: async () => { queued++; } } }, "retry-id", "owner");
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.equal(queued, 0);
});

test("cancel reports a conflict when the task changes before its atomic update", async () => {
  let events = 0;
  const DB = {
    prepare(sql) {
      return {
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.startsWith("SELECT task_id, status FROM tasks")) return { task_id: "cancel-id", status: "editing" };
          return null;
        },
        async run() {
          if (sql.startsWith("UPDATE tasks SET status = 'cancelled'")) return { meta: { changes: 0 } };
          if (sql.startsWith("INSERT INTO task_events")) events++;
          return { meta: { changes: 1 } };
        }
      };
    }
  };
  const result = await cancelTask({ DB }, "cancel-id", "owner");
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.equal(events, 0);
});


test("pending file edit is rejected if commit locks the task after the initial read", async () => {
  const calls = [];
  const task = { task_id: "66666666-6666-4666-8666-666666666666", status: "review" };
  const DB = {
    prepare(sql) {
      return {
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.startsWith("SELECT task_id, status FROM tasks")) return task;
          if (sql.startsWith("SELECT operation FROM task_changes")) return { operation: "update" };
          if (sql.includes("SUM(updated_bytes)")) return { bytes: 0 };
          return null;
        },
        async run() {
          calls.push(sql);
          if (sql.startsWith("UPDATE task_changes")) return { meta: { changes: 0 } };
          return { meta: { changes: 1 } };
        }
      };
    }
  };
  const result = await updateTaskChange({ DB }, task.task_id, "owner", "src/app.js", "late edit");
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.equal(calls.some(sql => sql.startsWith("INSERT INTO task_events")), false);
});
