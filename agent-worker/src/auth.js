import {
  DEFAULT_OWNER, SESSION_COOKIE, SESSION_SECONDS, constantTimeEqual, consumeRateLimit,
  getCookie, json, randomToken, sha256
} from "./security.js";
import { recordAudit } from "./audit.js";

const STATE_SECONDS = 600;

function cookie(value, maxAge) {
  return SESSION_COOKIE + "=" + value + "; Path=/; Max-Age=" + maxAge +
    "; HttpOnly; Secure; SameSite=None";
}

async function githubUser(accessToken) {
  const response = await fetch("https://api.github.com/user", {
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + accessToken,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "JESUSTYSON-AI-CODER"
    }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || "GitHub could not verify the signed-in account.");
  return body;
}

export async function startGithubLogin(request, env) {
  const clientId = String(env.GITHUB_OAUTH_CLIENT_ID || "").trim();
  if (!clientId || !String(env.GITHUB_OAUTH_CLIENT_SECRET || "").trim()) {
    return json({ error: "GitHub sign-in is not configured yet." }, 503);
  }
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!await consumeRateLimit(env.DB, "oauth:" + await sha256(ip), 10, 3600)) {
    return json({ error: "Sign-in limit reached. Try again later." }, 429);
  }
  const state = randomToken(32);
  const stateHash = await sha256(state);
  const expiresAt = Math.floor(Date.now() / 1000) + STATE_SECONDS;
  await env.DB.prepare("INSERT INTO oauth_states (state_hash, expires_at) VALUES (?, ?)")
    .bind(stateHash, expiresAt).run();
  const callback = new URL("/auth/callback", request.url).toString();
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", callback);
  url.searchParams.set("scope", "read:user");
  url.searchParams.set("state", state);
  return new Response(null, {
    status: 302,
    headers: {
      "Location": url.toString(),
      "Cache-Control": "no-store",
      "Set-Cookie": "jesustyson_oauth_state=" + state +
        "; Path=/auth/callback; Max-Age=" + STATE_SECONDS +
        "; HttpOnly; Secure; SameSite=Lax"
    }
  });
}

export async function startGoogleLogin(request, env) {
  const clientId = String(env.GOOGLE_OAUTH_CLIENT_ID || "").trim();
  if (!clientId || !String(env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim() ||
      !String(env.AUTHORIZED_GOOGLE_EMAIL || "").trim()) {
    return json({ error: "Google sign-in is not configured. Set the OAuth client credentials and authorized Google email." }, 503);
  }
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!await consumeRateLimit(env.DB, "google-oauth:" + await sha256(ip), 10, 3600)) {
    return json({ error: "Sign-in limit reached. Try again later." }, 429);
  }
  const state = randomToken(32);
  const stateHash = await sha256(state);
  const expiresAt = Math.floor(Date.now() / 1000) + STATE_SECONDS;
  await env.DB.prepare("INSERT INTO oauth_states (state_hash, expires_at) VALUES (?, ?)")
    .bind(stateHash, expiresAt).run();
  const callback = new URL("/auth/google/callback", request.url).toString();
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", callback);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  return new Response(null, {
    status: 302,
    headers: {
      "Location": url.toString(),
      "Cache-Control": "no-store",
      "Set-Cookie": "jesustyson_google_state=" + state +
        "; Path=/auth/google/callback; Max-Age=" + STATE_SECONDS +
        "; HttpOnly; Secure; SameSite=Lax"
    }
  });
}

export async function finishGoogleLogin(request, env) {
  const incoming = new URL(request.url);
  const state = incoming.searchParams.get("state");
  const cookieState = getCookie(request, "jesustyson_google_state");
  const code = incoming.searchParams.get("code");
  const frontendBase = env.FRONTEND_URL.endsWith("/") ? env.FRONTEND_URL : env.FRONTEND_URL + "/";
  const fail = () => new Response(null, {
    status: 302,
    headers: {
      "Location": new URL("coding.html?auth=failed", frontendBase).toString(),
      "Set-Cookie": "jesustyson_google_state=; Path=/auth/google/callback; Max-Age=0; HttpOnly; Secure; SameSite=Lax",
      "Cache-Control": "no-store"
    }
  });
  if (!state || !cookieState || !constantTimeEqual(state, cookieState) || !code) return fail();
  const stateHash = await sha256(state);
  const stateRow = await env.DB.prepare(
    "SELECT expires_at FROM oauth_states WHERE state_hash = ?"
  ).bind(stateHash).first();
  await env.DB.prepare("DELETE FROM oauth_states WHERE state_hash = ?").bind(stateHash).run();
  if (!stateRow || Number(stateRow.expires_at) < Math.floor(Date.now() / 1000)) return fail();

  const callbackUrl = new URL("/auth/google/callback", incoming.origin).toString();
  let token;
  let identity;
  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: String(env.GOOGLE_OAUTH_CLIENT_ID || "").trim(),
        client_secret: String(env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim(),
        code,
        grant_type: "authorization_code",
        redirect_uri: callbackUrl
      })
    });
    token = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || typeof token.access_token !== "string") return fail();
    const identityResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: "Bearer " + token.access_token }
    });
    identity = await identityResponse.json().catch(() => ({}));
    if (!identityResponse.ok) return fail();
  } catch {
    return fail();
  }
  if (identity.email_verified !== true || typeof identity.sub !== "string") return fail();
  const allowedEmail = String(env.AUTHORIZED_GOOGLE_EMAIL || "").trim().toLowerCase();
  const email = String(identity.email || "").trim().toLowerCase();
  if (!allowedEmail || !constantTimeEqual(email, allowedEmail)) {
    await recordAudit(env.DB, "google:" + identity.sub, "auth.denied", email || null);
    return fail();
  }

  const session = randomToken(32);
  const sessionHash = await sha256(session);
  const now = Math.floor(Date.now() / 1000);
  const userId = "google:" + identity.sub;
  await env.DB.prepare(
    "INSERT INTO sessions (session_hash, user_id, github_login, expires_at, created_at) VALUES (?, ?, ?, ?, ?)"
  ).bind(sessionHash, userId, DEFAULT_OWNER, now + SESSION_SECONDS, now).run();
  await recordAudit(env.DB, userId, "auth.login", "google");
  const headers = new Headers({
    "Location": new URL("coding.html?auth=connected", frontendBase).toString(),
    "Cache-Control": "no-store"
  });
  headers.append("Set-Cookie", cookie(session, SESSION_SECONDS));
  headers.append("Set-Cookie", "jesustyson_google_state=; Path=/auth/google/callback; Max-Age=0; HttpOnly; Secure; SameSite=Lax");
  return new Response(null, { status: 302, headers });
}

export async function finishGithubLogin(request, env) {
  const incoming = new URL(request.url);
  const callbackUrl = new URL("/auth/callback", incoming.origin).toString();
  const frontendBase = env.FRONTEND_URL.endsWith("/") ? env.FRONTEND_URL : env.FRONTEND_URL + "/";
  const state = incoming.searchParams.get("state");
  const cookieState = getCookie(request, "jesustyson_oauth_state");
  const code = incoming.searchParams.get("code");
  const fail = () => new Response(null, {
    status: 302,
    headers: {
      "Location": new URL("coding.html?auth=failed", frontendBase).toString(),
      "Set-Cookie": "jesustyson_oauth_state=; Path=/auth/callback; Max-Age=0; HttpOnly; Secure; SameSite=Lax",
      "Cache-Control": "no-store"
    }
  });
  if (!state || !cookieState || !constantTimeEqual(state, cookieState) || !code) return fail();
  const stateHash = await sha256(state);
  const stateRow = await env.DB.prepare(
    "SELECT expires_at FROM oauth_states WHERE state_hash = ?"
  ).bind(stateHash).first();
  await env.DB.prepare("DELETE FROM oauth_states WHERE state_hash = ?").bind(stateHash).run();
  if (!stateRow || Number(stateRow.expires_at) < Math.floor(Date.now() / 1000)) return fail();

  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Accept": "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: String(env.GITHUB_OAUTH_CLIENT_ID || "").trim(),
      client_secret: String(env.GITHUB_OAUTH_CLIENT_SECRET || "").trim(),
      code,
      redirect_uri: callbackUrl
    })
  });
  const token = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || !token.access_token) return fail();
  let user;
  try { user = await githubUser(token.access_token); } catch { return fail(); }
  const allowedLogin = DEFAULT_OWNER;
  if (!constantTimeEqual(String(user.login || "").toLowerCase(), allowedLogin.toLowerCase())) {
    await recordAudit(env.DB, user.id, "auth.denied", user.login || null);
    return fail();
  }

  const session = randomToken(32);
  const sessionHash = await sha256(session);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    "INSERT INTO sessions (session_hash, user_id, github_login, expires_at, created_at) VALUES (?, ?, ?, ?, ?)"
  ).bind(sessionHash, String(user.id), user.login, now + SESSION_SECONDS, now).run();
  await recordAudit(env.DB, user.id, "auth.login");
  const headers = new Headers({
    "Location": new URL("coding.html?auth=connected", frontendBase).toString(),
    "Cache-Control": "no-store"
  });
  headers.append("Set-Cookie", cookie(session, SESSION_SECONDS));
  headers.append("Set-Cookie",
    "jesustyson_oauth_state=; Path=/auth/callback; Max-Age=0; HttpOnly; Secure; SameSite=Lax");
  return new Response(null, { status: 302, headers });
}

export async function requireSession(request, env) {
  const session = getCookie(request, SESSION_COOKIE);
  if (!session) return { ok: false };
  const sessionHash = await sha256(session);
  const row = await env.DB.prepare(
    "SELECT session_hash, user_id, github_login, expires_at FROM sessions WHERE session_hash = ?"
  ).bind(sessionHash).first();
  if (!row || Number(row.expires_at) < Math.floor(Date.now() / 1000)) {
    if (row) await env.DB.prepare("DELETE FROM sessions WHERE session_hash = ?").bind(sessionHash).run();
    return { ok: false };
  }
  const allowedLogin = DEFAULT_OWNER;
  if (!constantTimeEqual(String(row.github_login).toLowerCase(), allowedLogin.toLowerCase())) return { ok: false };
  return { ok: true, sessionHash, userId: String(row.user_id), login: row.github_login };
}

export async function logout(session, env) {
  if (session?.sessionHash) {
    await recordAudit(env.DB, session.userId, "auth.logout");
    await env.DB.prepare("DELETE FROM sessions WHERE session_hash = ?")
      .bind(session.sessionHash).run();
  }
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store"
  });
  headers.append("Set-Cookie", cookie("", 0));
  return new Response(JSON.stringify({ signedIn: false }), { status: 200, headers });
}
