import { DEFAULT_OWNER } from "./security.js";

const API = "https://api.github.com";

function base64Url(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function pemBytes(pem) {
  const body = pem.replace(/-----BEGIN (?:RSA )?PRIVATE KEY-----/g, "")
    .replace(/-----END (?:RSA )?PRIVATE KEY-----/g, "").replace(/\s/g, "");
  const binary = atob(body);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function derLength(length) {
  if (length < 128) return [length];
  const bytes = [];
  while (length > 0) {
    bytes.unshift(length & 0xff);
    length >>>= 8;
  }
  return [0x80 | bytes.length, ...bytes];
}

function pkcs1ToPkcs8(pkcs1) {
  const algorithm = [
    0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86,
    0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00
  ];
  const octet = [0x04, ...derLength(pkcs1.byteLength), ...pkcs1];
  const content = [0x02, 0x01, 0x00, ...algorithm, ...octet];
  return Uint8Array.from([0x30, ...derLength(content.length), ...content]);
}

export async function createAppJwt(env) {
  if (!env.GITHUB_APP_ID || !env.GITHUB_APP_PRIVATE_KEY) {
    throw new Error("GitHub App setup is incomplete. Configure GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY.");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payload = base64Url(new TextEncoder().encode(JSON.stringify({
    iat: now - 30,
    exp: now + 8 * 60,
    iss: String(env.GITHUB_APP_ID)
  })));
  const message = header + "." + payload;
  const privatePem = env.GITHUB_APP_PRIVATE_KEY;
  const keyFormat = privatePem.includes("BEGIN RSA PRIVATE KEY") ? "pkcs1" : "pkcs8";
  const encodedKey = pemBytes(privatePem);
  const keyBytes = keyFormat === "pkcs1" ? pkcs1ToPkcs8(encodedKey) : encodedKey;
  const key = await crypto.subtle.importKey(
    "pkcs8", keyBytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(message)
  );
  return message + "." + base64Url(signature);
}

export async function githubFetch(path, token, init = {}) {
  const response = await fetch(API + path, {
    ...init,
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "JESUSTYSON-AI-CODER",
      ...(init.headers || {})
    }
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : {}; } catch {}
  if (!response.ok) {
    const message = data?.message || ("GitHub returned HTTP " + response.status + ".");
    const error = new Error(message);
    error.status = response.status;
    error.rateLimitRemaining = response.headers.get("X-RateLimit-Remaining");
    error.rateLimitReset = response.headers.get("X-RateLimit-Reset");
    throw error;
  }
  return data;
}

export async function getInstallationToken(env) {
  const appJwt = await createAppJwt(env);
  const installation = await githubFetch(
    "/users/" + encodeURIComponent(DEFAULT_OWNER) + "/installation",
    appJwt
  );
  if (!installation?.id) {
    throw new Error("Install the JESUSTYSON AI GitHub App on the authorized account and selected repositories.");
  }
  const result = await githubFetch(
    "/app/installations/" + encodeURIComponent(String(installation.id)) + "/access_tokens",
    appJwt,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }
  );
  if (!result?.token) throw new Error("GitHub did not issue an installation token.");
  return result.token;
}

export async function listInstalledRepositories(env, token) {
  const data = await githubFetch("/installation/repositories?per_page=100", token);
  return (data.repositories || []).map(repo => ({
    fullName: repo.full_name,
    name: repo.name,
    owner: repo.owner?.login,
    private: Boolean(repo.private),
    defaultBranch: repo.default_branch,
    updatedAt: repo.updated_at,
    permissions: repo.permissions || {}
  }));
}

export async function inspectRepository(env, token, fullName) {
  const parts = fullName.split("/");
  const endpoint = "/repos/" + encodeURIComponent(parts[0]) + "/" + encodeURIComponent(parts[1]);
  const repo = await githubFetch(endpoint, token);
  const branch = repo.default_branch;
  if (!branch) throw new Error("GitHub did not report a default branch for this repository.");
  const reference = await githubFetch(
    endpoint + "/git/ref/heads/" + encodeURIComponent(branch), token
  );
  const tree = await githubFetch(
    endpoint + "/git/trees/" + encodeURIComponent(branch) + "?recursive=1", token
  );
  const allFiles = (tree.tree || []).filter(item => item.type === "blob");
  const files = allFiles.slice(0, 2_000).map(item => ({ path: item.path, size: item.size || 0, mode: item.mode || "100644" }));
  return {
    repository: {
      fullName: repo.full_name,
      private: Boolean(repo.private),
      defaultBranch: branch,
      headSha: reference.object?.sha || null
    },
    files,
    fileCountReturned: files.length,
    treeTruncated: Boolean(tree.truncated) || allFiles.length > files.length
  };
}

export async function readRepositoryText(token, fullName, ref, filePath) {
  const parts = fullName.split("/");
  const encodedPath = filePath.split("/").map(encodeURIComponent).join("/");
  const endpoint = "/repos/" + encodeURIComponent(parts[0]) + "/" +
    encodeURIComponent(parts[1]) + "/contents/" + encodedPath + "?ref=" + encodeURIComponent(ref);
  const file = await githubFetch(endpoint, token);
  if (file.type !== "file" || file.size > 50_000 || typeof file.content !== "string") {
    return { ok: false, error: "This path is not a small text file the agent can inspect." };
  }
  if (file.encoding !== "base64") {
    return { ok: false, error: "GitHub returned an unsupported file encoding." };
  }
  try {
    const binary = atob(file.content.replace(/\s/g, ""));
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { ok: true, path: file.path, content, sha: file.sha };
  } catch {
    return { ok: false, error: "The file is binary or is not valid UTF-8 text." };
  }
}
