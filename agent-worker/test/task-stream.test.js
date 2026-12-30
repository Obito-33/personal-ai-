import test from "node:test";
import assert from "node:assert/strict";
import { parseTaskEventCursor } from "../src/task-stream.js";

test("task event cursor defaults to the beginning", () => {
  assert.deepEqual(parseTaskEventCursor(""), { createdAt: 0, eventId: "" });
  assert.deepEqual(parseTaskEventCursor(null), { createdAt: 0, eventId: "" });
});

test("task event cursor accepts a timestamp and URL-safe event ID", () => {
  assert.deepEqual(parseTaskEventCursor("1767000000~Abc_123-x"), {
    createdAt: 1767000000,
    eventId: "Abc_123-x"
  });
});

test("task event cursor rejects malformed, oversized, or unsafe values", () => {
  for (const value of [
    "1767000000", "01~abc", "-1~abc", "1767000000~bad.id",
    "1767000000~" + "a".repeat(65), "999999999999999999999~abc"
  ]) assert.equal(parseTaskEventCursor(value), null);
});
