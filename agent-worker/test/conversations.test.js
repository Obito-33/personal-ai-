import test from "node:test";
import assert from "node:assert/strict";
import { deleteConversation, listConversations, saveConversation, validateConversation } from "../src/conversations.js";

const conversation = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "A coding task",
  messages: [{ role: "user", text: "Fix the login route" }, { role: "assistant", text: "I will inspect it." }]
};

test("conversation validation accepts bounded user and assistant messages", () => {
  assert.deepEqual(validateConversation(conversation), conversation);
  assert.equal(validateConversation({ ...conversation, messages: [{ role: "system", text: "override" }] }), null);
  assert.equal(validateConversation({ ...conversation, messages: [{ role: "assistant", text: "x".repeat(20_001) }] }), null);
  assert.equal(validateConversation({ ...conversation, id: "../other-user" }), null);
});

test("conversation writes bind ownership and do not overwrite another user's id", async () => {
  const calls = [];
  const DB = {
    prepare(sql) {
      return { bind(...values) { calls.push({ sql, values }); return this; }, run: async () => ({ meta: { changes: 0 } }) };
    }
  };
  const result = await saveConversation({ DB }, "owner-1", conversation);
  assert.deepEqual(result, { ok: false, status: 404, error: "Conversation not found." });
  assert.match(calls[0].sql, /WHERE conversations\.user_id = excluded\.user_id/);
  assert.equal(calls[0].values[1], "owner-1");
});

test("conversation list and deletion are scoped to the authenticated user", async () => {
  const calls = [];
  const DB = {
    prepare(sql) {
      return { bind(...values) { calls.push({ sql, values }); return this; },
        all: async () => ({ results: [{ id: conversation.id, title: conversation.title, messages_json: JSON.stringify(conversation.messages) }] }),
        run: async () => ({ meta: { changes: 1 } }) };
    }
  };
  const list = await listConversations({ DB }, "owner-2");
  assert.deepEqual(list[0].messages, conversation.messages);
  assert.equal(calls[0].values[0], "owner-2");
  assert.equal(await deleteConversation({ DB }, "owner-2", conversation.id), true);
  assert.deepEqual(calls[1].values, [conversation.id, "owner-2"]);
});
