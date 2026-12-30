function decodeHtml(value) {
  return String(value || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}
function stripTags(value) { return decodeHtml(String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()); }
async function reserveDaily(env, userId, type, limit) {
  const now = Math.floor(Date.now() / 1000), day = Math.floor(now / 86400) * 86400, key = type + ":" + userId;
  const result = await env.DB.prepare("INSERT INTO rate_limits (bucket_key, window_start, count) VALUES (?, ?, 1) ON CONFLICT(bucket_key, window_start) DO UPDATE SET count = count + 1 WHERE count < ?").bind(key, day, limit).run();
  return Number(result.meta?.changes || 0) === 1;
}
export async function searchWeb(env, userId, query) {
  const clean = typeof query === "string" ? query.trim().slice(0, 300) : "";
  if (clean.length < 2) return { ok: false, status: 400, error: "Enter a search query of at least 2 characters." };
  if (!await reserveDaily(env, userId, "gold-search", 20)) return { ok: false, status: 429, error: "Daily web-search limit reached (20)." };
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch("https://html.duckduckgo.com/html/?q=" + encodeURIComponent(clean), { signal: controller.signal, headers: { "User-Agent": "JESUSTYSON-GOLD-AI/1.0", "Accept": "text/html" } });
    if (!response.ok) throw new Error("Search provider returned HTTP " + response.status + ".");
    const html = (await response.text()).slice(0, 1_000_000), results = [];
    const pattern = /<div class="result[^"]*"[^>]*>([\s\S]*?)<\/div>\s*(?=<div class="result|<\/div>)/gi;
    for (const block of html.matchAll(pattern)) {
      const titleMatch = block[1].match(/<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!titleMatch) continue;
      let href = decodeHtml(titleMatch[1]);
      try {
        const parsed = new URL(href, "https://duckduckgo.com");
        if (parsed.hostname.endsWith("duckduckgo.com") && parsed.searchParams.has("uddg")) href = parsed.searchParams.get("uddg");
        const target = new URL(href);
        if (!["https:", "http:"].includes(target.protocol) || target.username || target.password) continue;
        href = target.href;
      } catch { continue; }
      const snippetMatch = block[1].match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>|class="result__snippet"[^>]*>([\s\S]*?)<\//i);
      results.push({ title: stripTags(titleMatch[2]).slice(0, 180), url: href, snippet: stripTags(snippetMatch?.[1] || snippetMatch?.[2] || "").slice(0, 400) });
      if (results.length >= 5) break;
    }
    return { ok: true, query: clean, results };
  } catch (error) { return { ok: false, status: 502, error: error.name === "AbortError" ? "Web search timed out." : error.message || "Web search failed." }; }
  finally { clearTimeout(timeout); }
}
export async function generateImage(env, userId, prompt) {
  const clean = typeof prompt === "string" ? prompt.trim().slice(0, 1800) : "";
  if (!clean) return { ok: false, status: 400, error: "Describe the image you want GOLD to create." };
  if (!env.AI) return { ok: false, status: 503, error: "Cloudflare Workers AI is not configured." };
  if (!await reserveDaily(env, userId, "gold-image", 3)) return { ok: false, status: 429, error: "Daily image-generation limit reached (3)." };
  try {
    const result = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", { prompt: clean, steps: 4 });
    if (typeof result?.image !== "string" || result.image.length < 100) throw new Error("Image provider returned an invalid image.");
    return { ok: true, dataURI: "data:image/jpeg;base64," + result.image };
  } catch (error) { return { ok: false, status: 502, error: error.message || "Image generation failed. Check Workers AI availability and free quota." }; }
}
