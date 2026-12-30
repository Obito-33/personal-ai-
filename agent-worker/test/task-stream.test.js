import test from "node:test";
import assert from "node:assert/strict";
import { parseTaskEventCursor } from "../src/task-stream.js";

test("task event cursor defaults to the beginning", () => {
  assert.equal(parseTaskEventCursor(""), 0);
  assert.equal(parseTaskEventCursor(null), 0);
});

test("task event cursor accepts a monotonic SQLite row ID", () => {
  assert.equal(parseTaskEventCursor("1767000000"), 1767000000);
});

test("task event cursor rejects malformed, oversized, or unsafe values", () => {
  for (const value of [
    "01", "-1", "1.5", "abc", "123~abc", "999999999999999999999"
  ]) assert.equal(parseTaskEventCursor(value), null);
});
