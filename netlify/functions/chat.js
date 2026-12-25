"use strict";

const DEFAULT_SYSTEM_PROMPT =
  "أنت MARS AI، مساعد ذكاء اصطناعي متطور، دقيق، وعملي. أجب بوضوح وتنظيم مع أمثلة عملية عندما يكون ذلك مفيداً.";

function json(statusCode, payload) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    body: JSON.stringify(payload)
  };
}

exports.handler = async function handler(event) {
  if (event.httpMethod !== "POST") {
    return json(405, { ok: false, error: "Method Not Allowed" });
  }

  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch { return json(400, { ok: false, error: "Invalid JSON" }); }

  const hasGemini = Boolean((process.env.GEMINI_API_KEY || "").trim());
  const hasOpenAI = Boolean((process.env.OPENAI_API_KEY || "").trim());
  let provider = (body.provider || process.env.AI_PROVIDER || "auto").trim().toLowerCase();
  if (provider === "auto") {
    if (hasGemini) provider = "gemini";
    else if (hasOpenAI) provider = "openai";
    else provider = "local";
  }

  if (provider === "local") {
    return json(503, { ok: false, fallbackToLocal: true, error: "No API key configured on Netlify." });
  }

  const modeHint = `Active mode: ${body.mode || "general"}. Respond clearly in ${body.lang === "en" ? "English" : "Arabic"} unless the user asks otherwise.`;
  const fullSystem = `${body.systemPrompt || DEFAULT_SYSTEM_PROMPT}\n${modeHint}`;
  const messages = Array.isArray(body.messages)
    ? body.messages.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string").slice(-16)
    : [];

  if (!messages.length) return json(400, { ok: false, fallbackToLocal: false, error: "messages array is required." });

  try {
    if (provider === "gemini") {
      const apiKey = (body.apiKey || process.env.GEMINI_API_KEY || "").trim();
      if (!apiKey) return json(503, { ok: false, fallbackToLocal: true, error: "GEMINI_API_KEY missing." });
      const model = (body.apiModel || process.env.GEMINI_MODEL || "gemini-2.5-flash").trim();
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const upstream = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: fullSystem }] },
          contents: messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }))
        })
      });
      if (!upstream.ok) return json(502, { ok: false, fallbackToLocal: true, error: `Gemini HTTP ${upstream.status}` });
      const data = await upstream.json();
      const reply = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
      if (!reply) return json(502, { ok: false, fallbackToLocal: true, error: "Empty Gemini response." });
      return json(200, { ok: true, reply, provider: "gemini", model });
    }

    if (provider === "openai") {
      const apiKey = (body.apiKey || process.env.OPENAI_API_KEY || "").trim();
      if (!apiKey) return json(503, { ok: false, fallbackToLocal: true, error: "OPENAI_API_KEY missing." });
      const model = (body.apiModel || process.env.OPENAI_MODEL || "gpt-4o-mini").trim();
      const endpoint = (body.apiEndpoint || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1/chat/completions").trim();
      const upstream = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          messages: [{ role: "system", content: fullSystem }, ...messages.map((m) => ({ role: m.role, content: m.content }))]
        })
      });
      if (!upstream.ok) return json(502, { ok: false, fallbackToLocal: true, error: `OpenAI HTTP ${upstream.status}` });
      const data = await upstream.json();
      const reply = data?.choices?.[0]?.message?.content || "";
      if (!reply) return json(502, { ok: false, fallbackToLocal: true, error: "Empty OpenAI response." });
      return json(200, { ok: true, reply, provider: "openai", model });
    }

    return json(400, { ok: false, fallbackToLocal: true, error: `Unsupported provider: ${provider}` });
  } catch (err) {
    return json(502, { ok: false, fallbackToLocal: true, error: err.message || "Upstream request failed." });
  }
};
