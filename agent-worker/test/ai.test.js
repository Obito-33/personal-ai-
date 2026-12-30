import test from "node:test";
import assert from "node:assert/strict";
import { assertAIConfigured, complete, completeStreaming, DEFAULT_MODEL, normalizeModelMessage } from "../src/ai.js";

test("normalizes an assistant tool call without executing it", () => {
  const normalized = normalizeModelMessage({
    choices: [{ message: { content: "", tool_calls: [{ id: "call-1", function: { name: "read_repository_file" } }] } }]
  });
  assert.equal(normalized.content, "");
  assert.equal(normalized.toolCalls[0].id, "call-1");
});

test("Workers AI defaults to the reviewed model and disables unnecessary reasoning", async () => {
  let selectedModel = "";
  let budgetReservation = 0;
  const env = {
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    DB: { prepare: () => ({ bind: (...values) => ({ run: async () => {
      budgetReservation = values[2];
      return { meta: { changes: 1 } };
    } }) }) },
    AI: { run: async (model, options) => {
      selectedModel = model;
      assert.equal(options.store, false);
      assert.equal(options.chat_template_kwargs.enable_thinking, false);
      assert.equal(options.max_completion_tokens, 2400);
      return { choices: [{ message: { content: "Plan", tool_calls: [] } }] };
    } }
  };
  assert.equal(assertAIConfigured(env), "workers-ai");
  const result = await complete(env, [{ role: "user", content: "Inspect" }]);
  assert.equal(selectedModel, DEFAULT_MODEL);
  assert.ok(budgetReservation > 0);
  assert.ok(budgetReservation < 7_000);
  assert.equal(result.content, "Plan");
});

test("Workers AI fails closed without D1 daily-budget protection", async () => {
  let modelCalled = false;
  await assert.rejects(complete({
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    AI: { run: async () => { modelCalled = true; return {}; } }
  }, [{ role: "user", content: "Inspect" }]), /D1 is required to track the daily free AI limit/i);
  assert.equal(modelCalled, false);
});

test("Workers AI blocks requests that cannot fit inside the no-charge daily budget", async () => {
  let modelCalled = false;
  await assert.rejects(complete({
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    DB: { prepare: () => ({ bind: () => ({ run: async () => ({ meta: { changes: 1 } }) }) }) },
    AI: { run: async () => { modelCalled = true; return {}; } }
  }, [{ role: "user", content: "x".repeat(1_000_000) }]), /exceeds the daily free AI budget/i);
  assert.equal(modelCalled, false);
});

test("Workers AI blocks inference when the atomic daily budget reservation is exhausted", async () => {
  let modelCalled = false;
  await assert.rejects(complete({
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    DB: { prepare: () => ({ bind: () => ({ run: async () => ({ meta: { changes: 0 } }) }) }) },
    AI: { run: async () => { modelCalled = true; return {}; } }
  }, [{ role: "user", content: "Inspect" }]), /daily free AI budget is reserved or exhausted/i);
  assert.equal(modelCalled, false);
});

test("metered provider and non-allowlisted models require explicit opt-in", () => {
  assert.throws(() => assertAIConfigured({}), /AI binding/);
  assert.throws(() => assertAIConfigured({
    AI: {}, WORKERS_AI_FREE_PLAN_CONFIRMED: "true", MODEL_NAME: "paid-model"
  }), /free-model allowlist/);
  assert.throws(() => assertAIConfigured({
    AI_PROVIDER: "openai-compatible", MODEL_API_BASE_URL: "https://provider.example/v1",
    MODEL_API_KEY: "secret-is-test-only", MODEL_NAME: "model"
  }), /metered model providers are disabled/i);
});

test("Workers AI refuses to run until the account owner confirms the Free plan", async () => {
  let modelCalled = false;
  await assert.rejects(complete({
    DB: { prepare: () => ({ bind: () => ({ run: async () => ({ meta: { changes: 1 } }) }) }) },
    AI: { run: async () => { modelCalled = true; return {}; } }
  }, [{ role: "user", content: "Inspect" }]), /confirms this Worker uses the Cloudflare Workers Free plan/i);
  assert.equal(modelCalled, false);
});

test("normalizes text-block content returned by chat models", () => {
  const normalized = normalizeModelMessage({
    choices: [{ finish_reason: "stop", message: {
      content: [{ type: "text", text: "Repository overview" }, { type: "text", text: "Potential issues" }]
    } }]
  });
  assert.equal(normalized.content, "Repository overview\nPotential issues");
  assert.equal(normalized.finishReason, "stop");
});

test("normalizes legacy response text when the choices array is absent", () => {
  const normalized = normalizeModelMessage({ response: "Repository analysis" });
  assert.equal(normalized.content, "Repository analysis");
});

test("multimodal image payloads are budgeted without counting base64 as text tokens", async () => {
  let reservation = 0;
  const env = {
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    DB: { prepare: () => ({ bind: (...values) => ({ run: async () => { reservation = values[2]; return { meta: { changes: 1 } }; } }) }) },
    AI: { run: async (_model, options) => {
      assert.equal(options.messages[1].content[1].type, "image_url");
      return { choices: [{ message: { content: "Screen analyzed." } }] };
    } }
  };
  const result = await complete(env, [
    { role: "system", content: "Analyze this image." },
    { role: "user", content: [{ type: "text", text: "Describe the screenshot." }, { type: "image_url", image_url: { url: "data:image/jpeg;base64," + "A".repeat(400_000) } }] }
  ], [], DEFAULT_MODEL, 500);
  assert.equal(result.content, "Screen analyzed.");
  assert.ok(reservation > 0 && reservation < 7_000);
});


test("Workers AI streamed chat emits deltas and assembles final text", async () => {
  const frames = [
    'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":" GOLD"}}]}\n\n',
    'data: [DONE]\n\n'
  ];
  const stream = new ReadableStream({ start(controller) {
    frames.forEach(frame => controller.enqueue(new TextEncoder().encode(frame)));
    controller.close();
  } });
  let reserved = false;
  const emitted = [];
  const env = {
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    DB: { prepare: () => ({ bind: () => ({ run: async () => { reserved = true; return { meta: { changes: 1 } }; } }) }) },
    AI: { run: async (_model, options) => { assert.equal(options.stream, true); return stream; } }
  };
  const result = await completeStreaming(env, [{ role: "user", content: "Say hello" }], [], null, 2400, chunk => emitted.push(chunk));
  assert.equal(reserved, true);
  assert.equal(result.content, "Hello GOLD");
  assert.deepEqual(emitted, ["Hello", " GOLD"]);
});

test("Workers AI streaming assembles tool-call fragments", async () => {
  const frames = [
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-1","type":"function","function":{"name":"web_","arguments":"{\\"query\\":"}}]}}]}\n\n',
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"search","arguments":"\\"latest\\"}"}}]}}]}\n\n',
    'data: [DONE]\n\n'
  ];
  const stream = new ReadableStream({ start(controller) {
    frames.forEach(frame => controller.enqueue(new TextEncoder().encode(frame)));
    controller.close();
  } });
  const env = {
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    DB: { prepare: () => ({ bind: () => ({ run: async () => ({ meta: { changes: 1 } }) }) }) },
    AI: { run: async () => stream }
  };
  const result = await completeStreaming(env, [{ role: "user", content: "Search" }], [{ type: "function", function: { name: "web_search" } }]);
  assert.equal(result.content, "");
  assert.equal(result.toolCalls[0].id, "call-1");
  assert.equal(result.toolCalls[0].function.name, "web_search");
  assert.equal(result.toolCalls[0].function.arguments, '{"query":"latest"}');
});


test("aborting a streamed Workers AI response cancels the provider reader", async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    cancel() { cancelled = true; }
  });
  const env = {
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    DB: { prepare: () => ({ bind: () => ({ run: async () => ({ meta: { changes: 1 } }) }) }) },
    AI: { run: async () => stream }
  };
  const abort = new AbortController();
  const pending = completeStreaming(env, [{ role: "user", content: "Wait" }], [], null, 2400, null, abort.signal);
  await new Promise(resolve => setImmediate(resolve));
  abort.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(cancelled, true);
});


test("an already-aborted stream does not acquire or leak a reader lock", async () => {
  const stream = new ReadableStream({ cancel() {} });
  const env = {
    WORKERS_AI_FREE_PLAN_CONFIRMED: "true",
    DB: { prepare: () => ({ bind: () => ({ run: async () => ({ meta: { changes: 1 } }) }) }) },
    AI: { run: async () => stream }
  };
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(
    completeStreaming(env, [{ role: "user", content: "Do not start" }], [], null, 2400, null, abort.signal),
    { name: "AbortError" }
  );
  assert.equal(stream.locked, false);
});
