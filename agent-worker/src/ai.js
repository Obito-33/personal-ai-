export const DEFAULT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const FREE_MODELS = new Set([
  DEFAULT_MODEL,
]);
const FREE_MODEL_NEURONS_PER_MILLION = Object.freeze({
  "@cf/google/gemma-4-26b-a4b-it": { input: 9_091, output: 27_273 },
});
const FREE_DAILY_NEURON_LIMIT = 7_000;

function configError(message, status = 503) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function normalizeModelMessage(result) {
  const choice = result?.choices?.[0];
  const message = choice?.message;
  const rawContent = message?.content;
  const content = typeof rawContent === "string"
    ? rawContent
    : Array.isArray(rawContent)
      ? rawContent.map(part => typeof part === "string" ? part :
          (typeof part?.text === "string" ? part.text : "")).join("\n")
      : typeof result?.response === "string"
        ? result.response
        : "";
  const toolCalls = Array.isArray(message?.tool_calls)
    ? message.tool_calls
    : Array.isArray(choice?.tool_calls)
      ? choice.tool_calls
      : [];
  if (!message && !content && !toolCalls.length) {
    throw new Error("The model returned an unreadable response (no assistant message or response text).");
  }
  return { content, toolCalls, finishReason: choice?.finish_reason || null };
}

async function reserveFreeModelBudget(env, model, messages, tools, maxOutputTokens) {
  const rates = FREE_MODEL_NEURONS_PER_MILLION[model];
  if (!rates) throw configError("This model has no reviewed free-usage budget. AI inference is blocked.");
  if (!env.DB) throw configError("D1 is required to track the daily free AI limit. Inference is blocked.");
  const imageCount = messages.reduce((count, message) => count + (Array.isArray(message.content)
    ? message.content.filter(part => part?.type === "image_url").length : 0), 0);
  const budgetMessages = messages.map(message => ({
    ...message,
    content: Array.isArray(message.content) ? message.content.map(part =>
      part?.type === "image_url" ? { type: "image_url", image_url: { url: "[image]" } } : part
    ) : message.content
  }));
  const inputBytes = new TextEncoder().encode(JSON.stringify({ messages: budgetMessages, tools })).byteLength + imageCount * 4_096;
  // Count every UTF-8 input byte as a token and reserve the full output ceiling.
  // This deliberately overestimates typical tokenizer usage.
  const estimatedNeurons = Math.ceil(inputBytes * rates.input / 1_000_000) +
    Math.ceil(maxOutputTokens * rates.output / 1_000_000);
  if (estimatedNeurons > FREE_DAILY_NEURON_LIMIT) {
    throw configError("This request exceeds the daily free AI budget. Shorten the repository context and retry tomorrow.", 429);
  }
  const now = Math.floor(Date.now() / 1000);
  const dayStart = Math.floor(now / 86_400) * 86_400;
  const bucket = "ai-free-neurons:" + model;
  let reserved;
  try {
    reserved = await env.DB.prepare(
      "INSERT INTO rate_limits (bucket_key, window_start, count) VALUES (?, ?, ?) " +
      "ON CONFLICT(bucket_key, window_start) DO UPDATE SET count = count + excluded.count " +
      "WHERE count + excluded.count <= ?"
    ).bind(bucket, dayStart, estimatedNeurons, FREE_DAILY_NEURON_LIMIT).run();
  } catch {
    throw configError("D1 could not reserve the daily free AI budget. Inference is blocked to avoid untracked usage.");
  }
  if (!reserved.meta?.changes) {
    throw configError("The daily free AI budget is reserved or exhausted. Try again after 00:00 UTC.", 429);
  }
}

export function assertAIConfigured(env) {
  const provider = env.AI_PROVIDER || "workers-ai";
  if (provider === "workers-ai" && !env.AI) {
    throw configError("Workers AI is not enabled. Configure the AI binding in Wrangler.");
  }
  if (provider === "workers-ai") {
    if (env.WORKERS_AI_FREE_PLAN_CONFIRMED !== "true") {
      throw configError("Workers AI is disabled until the account owner confirms this Worker uses the Cloudflare Workers Free plan. This prevents unapproved paid-plan usage.");
    }
    const model = env.MODEL_NAME || DEFAULT_MODEL;
    if (!FREE_MODELS.has(model) && env.ALLOW_METERED_AI !== "true") {
      throw configError("This model is not on the built-in free-model allowlist. Explicitly enable metered AI only after reviewing its current price.");
    }
    if (FREE_MODELS.has(model) && env.ALLOW_METERED_AI !== "true" && !FREE_MODEL_NEURONS_PER_MILLION[model]) {
      throw configError("This model has no reviewed free-usage budget. AI inference is blocked.");
    }
  }
  if (provider === "openai-compatible") {
    if (!env.MODEL_API_BASE_URL || !env.MODEL_API_KEY || !env.MODEL_NAME) {
      throw configError("The selected model provider is missing its server-side endpoint, API key, or model name.");
    }
    if (env.ALLOW_METERED_AI !== "true") {
      throw configError("Metered model providers are disabled. Set ALLOW_METERED_AI=true only after reviewing provider charges.", 402);
    }
  }
  if (provider !== "workers-ai" && provider !== "openai-compatible") {
    throw configError("Unsupported AI_PROVIDER. Use workers-ai or openai-compatible.");
  }
  return provider;
}

export async function complete(env, messages, tools = [], requestedModel = null, maxOutputTokens = 2400) {
  const provider = assertAIConfigured(env);
  const options = {
    messages,
    max_completion_tokens: maxOutputTokens,
    temperature: 0.2,
    store: false,
    ...(provider === "workers-ai" ? { chat_template_kwargs: { enable_thinking: false } } : {}),
    ...(tools.length ? { tools, tool_choice: "auto", parallel_tool_calls: false } : {})
  };
  if (provider === "workers-ai") {
    const model = requestedModel || env.MODEL_NAME || DEFAULT_MODEL;
    if (FREE_MODELS.has(model) && env.ALLOW_METERED_AI !== "true") {
      await reserveFreeModelBudget(env, model, messages, tools, options.max_completion_tokens);
    }
    const result = await env.AI.run(model, options);
    return normalizeModelMessage(result);
  }

  let endpoint;
  try { endpoint = new URL(env.MODEL_API_BASE_URL); } catch {
    throw configError("MODEL_API_BASE_URL must be a valid HTTPS URL.");
  }
  if (endpoint.protocol !== "https:") throw configError("MODEL_API_BASE_URL must use HTTPS.");
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, "") + "/chat/completions";
  endpoint.search = "";
  endpoint.hash = "";
  const controller = new AbortController();
  let timedOut = false;
  const abortFromCaller = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 30_000);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + env.MODEL_API_KEY
      },
      body: JSON.stringify({ model: env.MODEL_NAME, ...options })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result?.error?.message || ("Model provider returned HTTP " + response.status + "."));
    return normalizeModelMessage(result);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (timedOut && error?.name === "AbortError") throw new Error("The model request timed out after 30 seconds.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}


async function consumeChatEventStream(stream, onChunk = null, signal = null) {
  if (!stream?.getReader) throw new Error("The model provider did not return a readable stream.");
  if (signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  const calls = new Map();
  const cancelOnAbort = () => { reader.cancel().catch(() => {}); };
  signal?.addEventListener("abort", cancelOnAbort, { once: true });
  const emit = (delta) => {
    if (typeof delta === "string" && delta) {
      content += delta;
      if (onChunk) onChunk(delta);
    }
  };
  const consumeLine = (line) => {
    if (!line.startsWith("data:")) return;
    const raw = line.slice(5).trim();
    if (!raw || raw === "[DONE]") return;
    let payload;
    try { payload = JSON.parse(raw); } catch { return; }
    if (typeof payload.response === "string") emit(payload.response);
    const choice = payload.choices?.[0];
    const delta = choice?.delta || choice?.message || {};
    if (typeof delta.content === "string") emit(delta.content);
    if (Array.isArray(delta.tool_calls)) {
      for (const part of delta.tool_calls) {
        const index = Number.isInteger(part.index) ? part.index : calls.size;
        const current = calls.get(index) || { id: "", type: "function", function: { name: "", arguments: "" } };
        if (part.id) current.id = part.id;
        if (part.type) current.type = part.type;
        if (part.function?.name) current.function.name += part.function.name;
        if (part.function?.arguments) current.function.arguments += part.function.arguments;
        calls.set(index, current);
      }
    }
    if (Array.isArray(choice?.message?.tool_calls)) {
      choice.message.tool_calls.forEach((call, index) => calls.set(index, call));
    }
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).replace(/\r$/, "");
        buffer = buffer.slice(newline + 1);
        consumeLine(line);
      }
      if (done) break;
    }
    if (buffer.trim()) consumeLine(buffer.trim());
  } finally {
    signal?.removeEventListener("abort", cancelOnAbort);
    reader.releaseLock();
  }
  if (signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
  return { content, toolCalls: [...calls.values()], finishReason: null };
}

export async function completeStreaming(env, messages, tools = [], requestedModel = null, maxOutputTokens = 2400, onChunk = null, signal = null) {
  const provider = assertAIConfigured(env);
  const options = {
    messages, max_completion_tokens: maxOutputTokens, temperature: 0.2,
    store: false, stream: true,
    ...(provider === "workers-ai" ? { chat_template_kwargs: { enable_thinking: false } } : {}),
    ...(tools.length ? { tools, tool_choice: "auto", parallel_tool_calls: false } : {})
  };
  if (provider === "workers-ai") {
    const model = requestedModel || env.MODEL_NAME || DEFAULT_MODEL;
    if (FREE_MODELS.has(model) && env.ALLOW_METERED_AI !== "true") {
      await reserveFreeModelBudget(env, model, messages, tools, maxOutputTokens);
    }
    const stream = await env.AI.run(model, options);
    if (stream && typeof stream.getReader === "function") return consumeChatEventStream(stream, onChunk, signal);
    return normalizeModelMessage(stream);
  }
  let endpoint;
  try { endpoint = new URL(env.MODEL_API_BASE_URL); } catch { throw configError("MODEL_API_BASE_URL must be a valid HTTPS URL."); }
  if (endpoint.protocol !== "https:") throw configError("MODEL_API_BASE_URL must use HTTPS.");
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, "") + "/chat/completions";
  endpoint.search = ""; endpoint.hash = "";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(endpoint, {
      method: "POST", signal: controller.signal,
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + env.MODEL_API_KEY },
      body: JSON.stringify({ model: env.MODEL_NAME, ...options })
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => ({}));
      throw new Error(failure?.error?.message || ("Model provider returned HTTP " + response.status + "."));
    }
    if ((response.headers.get("content-type") || "").includes("text/event-stream")) {
      return consumeChatEventStream(response.body, onChunk, signal);
    }
    return normalizeModelMessage(await response.json());
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("The model request timed out after 30 seconds.");
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}
