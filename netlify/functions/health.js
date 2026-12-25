"use strict";

exports.handler = async function handler() {
  const hasGemini = Boolean((process.env.GEMINI_API_KEY || "").trim());
  const hasOpenAI = Boolean((process.env.OPENAI_API_KEY || "").trim());
  let provider = (process.env.AI_PROVIDER || "auto").trim().toLowerCase();
  if (provider === "auto") {
    if (hasGemini) provider = "gemini";
    else if (hasOpenAI) provider = "openai";
    else provider = "local";
  }

  const model =
    provider === "gemini"
      ? (process.env.GEMINI_MODEL || "gemini-2.5-flash").trim()
      : provider === "openai"
      ? (process.env.OPENAI_MODEL || "gpt-4o-mini").trim()
      : "mars-local";

  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    body: JSON.stringify({
      ok: true,
      name: "MARS AI",
      platform: "netlify",
      provider,
      model,
      serverConfigured: (provider === "gemini" && hasGemini) || (provider === "openai" && hasOpenAI),
      chatsCount: 0
    })
  };
};
