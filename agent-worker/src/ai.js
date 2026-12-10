export const DEFAULT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const FREE_MODELS = new Set([
  DEFAULT_MODEL,
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/nvidia/nemotron-3-120b-a12b"
]);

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

export function assertAIConfigured(env) {
  const provider = env.AI_PROVIDER || "workers-ai";
  if (provider === "workers-ai" && !env.AI) {
    throw configError("Workers AI is not enabled. Configure the AI binding in Wrangler.");
  }
  if (provider === "workers-ai") {
    const model = env.MODEL_NAME || DEFAULT_MODEL;
    if (!FREE_MODELS.has(model) && env.ALLOW_METERED_AI !== "true") {
      throw configError("This model is not on the built-in free-model allowlist. Explicitly enable metered AI only after reviewing its current price.");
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

export async function complete(env, messages, tools = []) {
  const provider = assertAIConfigured(env);
  const options = {
    messages,
    max_completion_tokens: 2400,
    temperature: 0.2,
    store: false,
    ...(provider === "workers-ai" ? { chat_template_kwargs: { enable_thinking: false } } : {}),
    ...(tools.length ? { tools, tool_choice: "auto", parallel_tool_calls: false } : {})
  };
  if (provider === "workers-ai") {
    const result = await env.AI.run(env.MODEL_NAME || DEFAULT_MODEL, options);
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
  const timeout = setTimeout(() => controller.abort(), 30_000);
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
    if (error?.name === "AbortError") throw new Error("The model request timed out after 30 seconds.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
