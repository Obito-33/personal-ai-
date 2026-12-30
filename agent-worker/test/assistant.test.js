import test from "node:test";
import assert from "node:assert/strict";
import { validateChatMessages } from "../src/assistant.js";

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
});
