import test from "node:test";
import assert from "node:assert/strict";
import { addMemory, deleteMemory, completeReminder, deleteReminder, listMemories, listReminders } from "../src/personal.js";

function fakeDb({ changes = 1, rows = [], total = 0 } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          calls.push({ sql, values });
          return {
            async run() { return { meta: { changes } }; },
            async first() { return { total }; },
            async all() { return { results: rows }; }
          };
        }
      };
    }
  };
}

test("memory creation rejects empty and oversized content", async () => {
  const db = fakeDb();
  assert.equal((await addMemory({ DB: db }, "owner-1", { content: " " })).status, 400);
  assert.equal((await addMemory({ DB: db }, "owner-1", { content: "x".repeat(2001) })).status, 400);
  assert.equal(db.calls.length, 0);
});

test("memory creation stores a bounded value for the authenticated owner", async () => {
  const db = fakeDb();
  const result = await addMemory({ DB: db }, "owner-1", { content: "  Tamil preference  " });
  assert.equal(result.ok, true);
  assert.equal(result.memory.content, "Tamil preference");
  assert.equal(db.calls[0].values[0], "owner-1");
  assert.match(db.calls[1].sql, /INSERT INTO personal_memories/);
  assert.equal(db.calls[1].values[1], "owner-1");
});

test("memory and reminder list queries are scoped to the authenticated owner", async () => {
  const db = fakeDb({ rows: [{ memory_id: "m1" }] });
  await listMemories({ DB: db }, "owner-1");
  await listReminders({ DB: db }, "owner-1");
  assert.equal(db.calls[0].values[0], "owner-1");
  assert.equal(db.calls[1].values[0], "owner-1");
});

test("memory and reminder mutations are scoped to the authenticated owner", async () => {
  const db = fakeDb();
  assert.equal(await deleteMemory({ DB: db }, "owner-1", "memory-uuid"), true);
  assert.equal(await completeReminder({ DB: db }, "owner-1", "reminder-uuid"), true);
  assert.equal(await deleteReminder({ DB: db }, "owner-1", "reminder-uuid"), true);
  for (const call of db.calls) assert.equal(call.values[1], "owner-1");
  assert.match(db.calls[0].sql, /memory_id = \? AND user_id = \?/);
  assert.match(db.calls[1].sql, /reminder_id = \? AND user_id = \?/);
  assert.match(db.calls[2].sql, /reminder_id = \? AND user_id = \?/);
});
