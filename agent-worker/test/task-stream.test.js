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

test("task event stream replays ordered events and closes on a terminal task", async () => {
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            async first() { return { status: "planned" }; },
            async all() {
              return { results: [{
                sequence: 7,
                event_type: "planned",
                detail: "Plan ready",
                created_at: 1767000000
              }] };
            }
          };
        }
      };
    }
  };
  const { streamTaskEvents } = await import("../src/task-stream.js");
  const response = await streamTaskEvents(
    new Request("https://agent.example/api/tasks/11111111-1111-4111-8111-111111111111/events"),
    { DB: db },
    "11111111-1111-4111-8111-111111111111",
    "owner-1"
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /text\/event-stream/);
  const body = await response.text();
  assert.match(body, /event: ready/);
  assert.match(body, /id: 7/);
  assert.match(body, /event: task_event/);
  assert.match(body, /Plan ready/);
  assert.match(body, /event: task_state/);
  assert.match(body, /"status":"planned"/);
});

test("task event stream does not disclose tasks owned by another account", async () => {
  const db = { prepare: () => ({ bind: () => ({ first: async () => null }) }) };
  const { streamTaskEvents } = await import("../src/task-stream.js");
  const response = await streamTaskEvents(
    new Request("https://agent.example/api/tasks/11111111-1111-4111-8111-111111111111/events"),
    { DB: db },
    "11111111-1111-4111-8111-111111111111",
    "another-user"
  );
  assert.equal(response.status, 404);
});
