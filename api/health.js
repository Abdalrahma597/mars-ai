"use strict";

module.exports = function handler(req, res) {
  const hasGemini = Boolean((process.env.GEMINI_API_KEY || "").trim());
  const hasOpenAI = Boolean((process.env.OPENAI_API_KEY || "").trim());
  const configuredProvider = (process.env.AI_PROVIDER || "auto").trim().toLowerCase();

  let provider = configuredProvider;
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

  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({
    ok: true,
    name: "MARS AI",
    platform: "vercel",
    provider,
    model,
    serverConfigured: (provider === "gemini" && hasGemini) || (provider === "openai" && hasOpenAI),
    chatsCount: 0
  });
};
