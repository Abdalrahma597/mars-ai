"use strict";

const DEFAULT_SYSTEM_PROMPT =
  "أنت MARS AI، مساعد ذكاء اصطناعي متطور، دقيق، وعملي. أجب بوضوح وتنظيم مع أمثلة عملية عندما يكون ذلك مفيداً.";

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method Not Allowed" });
  }

  const body = typeof req.body === "string" ? safeJson(req.body) : (req.body || {});
  const hasGemini = Boolean((process.env.GEMINI_API_KEY || "").trim());
  const hasOpenAI = Boolean((process.env.OPENAI_API_KEY || "").trim());
  let provider = (body.provider || process.env.AI_PROVIDER || "auto").trim().toLowerCase();
  if (provider === "auto") {
    if (hasGemini) provider = "gemini";
    else if (hasOpenAI) provider = "openai";
    else provider = "local";
  }

  if (provider === "local") {
    return res.status(503).json({
      ok: false,
      fallbackToLocal: true,
      error: "No API key configured on Vercel environment variables."
    });
  }

  const modeHint = `Active mode: ${body.mode || "general"}. Respond clearly in ${body.lang === "en" ? "English" : "Arabic"} unless the user asks otherwise.`;
  const fullSystem = `${body.systemPrompt || DEFAULT_SYSTEM_PROMPT}\n${modeHint}`;
  const messages = Array.isArray(body.messages)
    ? body.messages.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string").slice(-16)
    : [];

  if (!messages.length) {
    return res.status(400).json({ ok: false, fallbackToLocal: false, error: "messages array is required." });
  }

  try {
    if (provider === "gemini") {
      const apiKey = (body.apiKey || process.env.GEMINI_API_KEY || "").trim();
      if (!apiKey) return res.status(503).json({ ok: false, fallbackToLocal: true, error: "GEMINI_API_KEY missing." });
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
      if (!upstream.ok) {
        return res.status(502).json({ ok: false, fallbackToLocal: true, error: `Gemini HTTP ${upstream.status}` });
      }
      const data = await upstream.json();
      const reply = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
      if (!reply) return res.status(502).json({ ok: false, fallbackToLocal: true, error: "Empty Gemini response." });
      return res.status(200).json({ ok: true, reply, provider: "gemini", model });
    }

    if (provider === "openai") {
      const apiKey = (body.apiKey || process.env.OPENAI_API_KEY || "").trim();
      if (!apiKey) return res.status(503).json({ ok: false, fallbackToLocal: true, error: "OPENAI_API_KEY missing." });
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
      if (!upstream.ok) {
        return res.status(502).json({ ok: false, fallbackToLocal: true, error: `OpenAI HTTP ${upstream.status}` });
      }
      const data = await upstream.json();
      const reply = data?.choices?.[0]?.message?.content || "";
      if (!reply) return res.status(502).json({ ok: false, fallbackToLocal: true, error: "Empty OpenAI response." });
      return res.status(200).json({ ok: true, reply, provider: "openai", model });
    }

    return res.status(400).json({ ok: false, fallbackToLocal: true, error: `Unsupported provider: ${provider}` });
  } catch (err) {
    return res.status(502).json({ ok: false, fallbackToLocal: true, error: err.message || "Upstream request failed." });
  }
};

function safeJson(str) {
  try { return JSON.parse(str); } catch { return {}; }
}
