import test from "node:test";
import assert from "node:assert/strict";
import { assertAIConfigured, complete, DEFAULT_MODEL, normalizeModelMessage } from "../src/ai.js";

test("normalizes an assistant tool call without executing it", () => {
  const normalized = normalizeModelMessage({
    choices: [{ message: { content: "", tool_calls: [{ id: "call-1", function: { name: "read_repository_file" } }] } }]
  });
  assert.equal(normalized.content, "");
  assert.equal(normalized.toolCalls[0].id, "call-1");
});

test("Workers AI defaults to the reviewed model and disables unnecessary reasoning", async () => {
  let selectedModel = "";
  const env = {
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
  assert.equal(result.content, "Plan");
});

test("metered provider and non-allowlisted models require explicit opt-in", () => {
  assert.throws(() => assertAIConfigured({}), /AI binding/);
  assert.throws(() => assertAIConfigured({
    AI: {}, MODEL_NAME: "paid-model"
  }), /free-model allowlist/);
  assert.throws(() => assertAIConfigured({
    AI_PROVIDER: "openai-compatible", MODEL_API_BASE_URL: "https://provider.example/v1",
    MODEL_API_KEY: "secret-is-test-only", MODEL_NAME: "model"
  }), /metered model providers are disabled/i);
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
