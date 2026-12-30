export const DEFAULT_OWNER = "Obito-33";
export const SESSION_COOKIE = "__Host-jesustyson_session";
export const SESSION_SECONDS = 60 * 60 * 24 * 7;

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...extraHeaders
    }
  });
}

export function isAllowedOrigin(request, env) {
  let allowed;
  try { allowed = new URL(env.FRONTEND_URL).origin; } catch { return false; }
  const origin = request.headers.get("Origin");
  if (origin && origin !== allowed) return false;
  if (request.method !== "GET" && origin !== allowed) return false;
  return true;
}

export function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  let allowed;
  try { allowed = new URL(env.FRONTEND_URL).origin; } catch { return {}; }
  if (!origin || origin !== allowed) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Last-Event-ID",
    "Vary": "Origin"
  };
}

export function getCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const item of header.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() === name) {
      return item.slice(separator + 1).trim();
    }
  }
  return null;
}

export function randomToken(byteLength = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  let binary = "";
  for (const value of bytes) binary += String.fromCharCode(value);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  let binary = "";
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  let mismatch = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) {
    mismatch |= (left.charCodeAt(i % (left.length || 1)) || 0) ^
      (right.charCodeAt(i % (right.length || 1)) || 0);
  }
  return mismatch === 0;
}

export function parseRepositoryUrl(value) {
  if (typeof value !== "string" || value.length > 500) {
    return { ok: false, error: "Enter a GitHub repository URL." };
  }
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return { ok: false, error: "Enter a valid GitHub repository URL." };
  }
  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "github.com" ||
      url.username || url.password || url.search || url.hash) {
    return { ok: false, error: "Use a plain https://github.com/owner/repository URL." };
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length !== 2) {
    return { ok: false, error: "The URL must point to a repository, not a file or folder." };
  }
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, "");
  const validPart = /^[A-Za-z0-9_.-]{1,100}$/;
  if (!validPart.test(owner) || !validPart.test(repo) || owner === "." || owner === ".." ||
      repo === "." || repo === "..") {
    return { ok: false, error: "The repository URL contains an invalid owner or name." };
  }
  return { ok: true, owner, repo, fullName: owner + "/" + repo };
}

export function parseRepositoryPath(value) {
  if (typeof value !== "string" || value.length < 1 || value.length > 500 ||
      value.startsWith("/") || value.includes("\\") || value.includes("\0")) return null;
  const parts = value.split("/");
  if (parts.some(part => !part || part === "." || part === "..")) return null;
  return value;
}

export async function readJson(request, maxBytes = 10_000) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > maxBytes) return { ok: false, status: 413, error: "Request body is too large." };
  let raw = "";
  if (request.body) {
    const reader = request.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel();
          return { ok: false, status: 413, error: "Request body is too large." };
        }
        chunks.push(value);
      }
    } catch {
      return { ok: false, status: 400, error: "Request body could not be read." };
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try { raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { return { ok: false, status: 400, error: "Request body must be valid UTF-8 JSON." }; }
  }
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("object required");
    return { ok: true, value };
  } catch {
    return { ok: false, status: 400, error: "Request body must be a JSON object." };
  }
}

export async function consumeRateLimit(db, key, limit = 60, windowSeconds = 3600) {
  const now = Math.floor(Date.now() / 1000);
  const windowStart = Math.floor(now / windowSeconds) * windowSeconds;
  await db.prepare(
    "INSERT INTO rate_limits (bucket_key, window_start, count) VALUES (?, ?, 1) " +
    "ON CONFLICT(bucket_key, window_start) DO UPDATE SET count = count + 1"
  ).bind(key, windowStart).run();
  const row = await db.prepare(
    "SELECT count FROM rate_limits WHERE bucket_key = ? AND window_start = ?"
  ).bind(key, windowStart).first();
  return Number(row?.count || 0) <= limit;
}
