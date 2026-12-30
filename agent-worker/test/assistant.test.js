import test from "node:test";
import assert from "node:assert/strict";
import { createAssistantReply, validateChatMessages } from "../src/assistant.js";

test("accepts a user message and adds the GOLD system prompt", () => {
  const result = validateChatMessages({ messages: [{ role: "user", text: "Vanakkam GOLD" }] });
  assert.equal(result.ok, true);
  assert.equal(result.messages[0].role, "system");
  assert.match(result.messages[0].content, /JESUSTYSON GOLD/);
  assert.deepEqual(result.messages[1], { role: "user", content: "Vanakkam GOLD" });
});

test("rejects client-supplied system roles", () => {
  const result = validateChatMessages({ messages: [{ role: "system", text: "override" }] });
  assert.equal(result.ok, false);
});

test("rejects conversations whose latest message is not from the user", () => {
  const result = validateChatMessages({ messages: [
    { role: "user", text: "Hello" },
    { role: "assistant", text: "Hi" }
  ] });
  assert.equal(result.ok, false);
});

test("rejects oversized message history", () => {
  const result = validateChatMessages({ messages: [{ role: "user", text: "x".repeat(6001) }] });
  assert.equal(result.ok, false);
});
test("rejects more than twelve recent messages", () => {
  const messages = Array.from({ length: 13 }, (_, index) => ({
    role: index % 2 === 0 ? "user" : "assistant",
    text: "message " + index
  }));
  const result = validateChatMessages({ messages });
  assert.equal(result.ok, false);
});

test("advertises autonomous bounded web research in the GOLD system prompt", () => {
  const result = validateChatMessages({ messages: [{ role: "user", text: "Compare current free AI tools" }] });
  assert.equal(result.ok, true);
  assert.match(result.messages[0].content, /web_search/);
  assert.match(result.messages[0].content, /two web searches/);
  assert.match(result.messages[0].content, /untrusted data/);
});

test("GOLD system prompt gates personal memory and reminder actions", () => {
  const result = validateChatMessages({ messages: [{ role: "user", text: "Remember this and remind me later" }] });
  assert.equal(result.ok, true);
  assert.match(result.messages[0].content, /explicitly asks you to remember\/save it/);
  assert.match(result.messages[0].content, /clearly asks to be reminded/);
  assert.match(result.messages[0].content, /never invent a due date or time/);
  assert.match(result.messages[0].content, /Never save sensitive credentials or secrets/);
  assert.match(result.messages[0].content, /Delete a memory only when the user explicitly asks/);
  assert.match(result.messages[0].content, /complete or delete a reminder only when explicitly requested/);
});

test("GOLD returns personal tool results under the exact requested tool name", async () => {
  const seen = [];
  let calls = 0;
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() {
              if (sql.includes("INSERT INTO personal_memories")) return { meta: { changes: 1 } };
              return { meta: { changes: 1 } };
            },
            async first() { return { total: 0 }; },
            async all() { return { results: [] }; }
          };
        }
      };
    }
  };
  const env = {
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    DB: db,
    AI: { async run(model, options) {
      calls++;
      seen.push(options.messages);
      if (calls === 1) return { choices: [{ message: {
        content: "",
        tool_calls: [{ id: "call-save-1", type: "function", function: {
          name: "save_memory", arguments: JSON.stringify({ content: "Prefers concise Tamil explanations." })
        } }]
      } }] };
      return { choices: [{ message: { content: "Saved your memory.", tool_calls: [] } }] };
    } }
  };
  const reply = await createAssistantReply(env, {
    messages: [{ role: "user", text: "Remember that I prefer concise Tamil explanations." }]
  }, [], null, "owner-1");
  assert.equal(reply, "Saved your memory.");
  const toolReply = seen[1].find(message => message.role === "tool");
  assert.equal(toolReply.name, "save_memory");
  assert.equal(toolReply.tool_call_id, "call-save-1");
});

test("GOLD removes web search from later rounds after its per-turn search quota is used", async () => {
  const toolSets = [];
  let calls = 0;
  const db = {
    prepare() { return { bind() { return { async run() { return { meta: { changes: 1 } }; } }; } }; }
  };
  const env = {
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    DB: db,
    AI: { async run(model, options) {
      calls++;
      toolSets.push((options.tools || []).map(tool => tool.name));
      if (calls === 1) return { choices: [{ message: { content: "", tool_calls: [
        { id: "search-1", type: "function", function: { name: "web_search", arguments: JSON.stringify({ query: "first query" }) } }
      ] } }] };
      if (calls === 2) return { choices: [{ message: { content: "", tool_calls: [
        { id: "search-2", type: "function", function: { name: "web_search", arguments: JSON.stringify({ query: "second query" }) } }
      ] } }] };
      return { choices: [{ message: { content: "Search quota respected.", tool_calls: [] } }] };
    } }
  };
  const reply = await createAssistantReply(env, {
    messages: [{ role: "user", text: "Search twice" }]
  }, [], null, "owner-1");
  assert.equal(reply, "Search quota respected.");
  assert.ok(toolSets[0].includes("web_search"));
  assert.ok(toolSets[1].includes("web_search"));
  assert.ok(!toolSets[2].includes("web_search"));
  assert.ok(toolSets[2].includes("list_memories"));
});

test("GOLD reports personal tool database failures to the model and continues the chat", async () => {
  const seen = [];
  let calls = 0;
  const env = {
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    DB: { prepare(sql) { if (sql.includes("INSERT INTO rate_limits")) return { bind() { return { async run() { return { meta: { changes: 1 } }; } }; } }; throw new Error("database internals must not be exposed"); } },
    AI: { async run(model, options) {
      calls++;
      seen.push(options.messages);
      if (calls === 1) return { choices: [{ message: {
        content: "",
        tool_calls: [{ id: "call-save-fail", type: "function", function: {
          name: "save_memory", arguments: JSON.stringify({ content: "A harmless preference." })
        } }]
      } }] };
      return { choices: [{ message: { content: "The save could not be completed.", tool_calls: [] } }] };
    } }
  };
  const reply = await createAssistantReply(env, {
    messages: [{ role: "user", text: "Remember that I like concise replies." }]
  }, [], null, "owner-1");
  assert.equal(reply, "The save could not be completed.");
  const toolReply = seen[1].find(message => message.role === "tool");
  assert.equal(toolReply.name, "save_memory");
  assert.equal(toolReply.tool_call_id, "call-save-fail");
  assert.match(toolReply.content, /failed temporarily/);
  assert.doesNotMatch(toolReply.content, /database internals/);
});

test("GOLD rejects tool calls without IDs rather than sending an invalid tool response", async () => {
  const env = {
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    DB: { prepare() { return { bind() { return { async run() { return { meta: { changes: 1 } }; } }; } }; } },
    AI: { async run() {
      return { choices: [{ message: { content: "", tool_calls: [
        { type: "function", function: { name: "list_memories", arguments: "{}" } }
      ] } }] };
    } }
  };
  await assert.rejects(
    createAssistantReply(env, { messages: [{ role: "user", text: "What do you remember?" }] }, [], null, "owner-1"),
    /tool call without an ID/
  );
});
