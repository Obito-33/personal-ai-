export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400"
    };

    const json = (data, status = 200) =>
      Response.json(data, { status, headers: cors });

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method !== "POST") {
      return json({ error: "Use POST method" }, 405);
    }

    if (!env.GEMINI_API_KEY) {
      return json({ error: "Gemini API key is missing" }, 500);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Request body must be valid JSON" }, 400);
    }

    const message = String(body.message || "").trim();

    if (!message || message.length > 4000) {
      return json({ error: "Invalid message" }, 400);
    }

    const language = body.language === "ta-IN" ? "Tamil" : "English";

    try {
      const result = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/interactions",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": env.GEMINI_API_KEY,
            "Api-Revision": "2026-05-20"
          },
          body: JSON.stringify({
            model: "gemini-3.1-flash-lite",
            system_instruction:
              "You are JESUSTYSON AI, a helpful personal AI assistant. Reply in " +
              language +
              " unless the user requests another language.",
            input: message,
            store: false
          })
        }
      );

      const raw = await result.text();
      let data;

      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        return json(
          { error: `Gemini returned a non-JSON response: ${raw.slice(0, 500)}` },
          502
        );
      }

      if (!result.ok) {
        const message =
          data.error?.message ||
          data.error ||
          data.message ||
          `Gemini API returned HTTP ${result.status}`;

        return json({ error: String(message) }, result.status);
      }

      const reply = (data.steps || [])
        .filter(step => step.type === "model_output")
        .flatMap(step => Array.isArray(step.content) ? step.content : [])
        .map(part => part.text || "")
        .filter(Boolean)
        .join("\n")
        .trim();

      if (!reply) {
        return json({ error: "Gemini returned no reply text" }, 502);
      }

      return json({ reply });
    } catch (error) {
      return json(
        { error: error.message || "Worker request failed" },
        500
      );
    }
  }
};
