"use strict";

const http = require("node:http");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");

const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, "data");
const CHATS_FILE = path.join(DATA_DIR, "chats.json");
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

// Minimal zero-dependency .env loader (does not overwrite existing env vars)
function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || "0.0.0.0";
const DEFAULT_SYSTEM_PROMPT =
  "أنت MARS AI، مساعد ذكاء اصطناعي متطور، دقيق، وعملي. أجب بوضوح وتنظيم مع أمثلة عملية عندما يكون ذلك مفيداً.";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8"
};

const BLOCKED_STATIC_PREFIXES = [
  "/data/", "/.env", "/server.js", "/package.json", "/package-lock.json", "/.git",
  "/api/", "/netlify/", "/vercel.json", "/netlify.toml", "/dockerfile", "/docker-compose.yml",
  "/render.yaml", "/fly.toml", "/railway.json", "/procfile", "/heroku.yml", "/app.json"
];

function getServerAiConfig() {
  const configuredProvider = (process.env.AI_PROVIDER || "").trim().toLowerCase();
  const hasGemini = Boolean((process.env.GEMINI_API_KEY || "").trim());
  const hasOpenAI = Boolean((process.env.OPENAI_API_KEY || "").trim());

  let provider = configuredProvider || "auto";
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

  const configured =
    (provider === "gemini" && hasGemini) || (provider === "openai" && hasOpenAI);

  return { provider, model, configured };
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(Object.assign(new Error("Payload too large"), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("Invalid JSON body"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

async function ensureDataDir() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
}

async function loadChatsFromDisk() {
  try {
    const raw = await fsp.readFile(CHATS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.chats) ? parsed.chats : [];
  } catch {
    return [];
  }
}

async function saveChatsToDisk(chats) {
  await ensureDataDir();
  const tmpFile = CHATS_FILE + ".tmp";
  const payload = JSON.stringify({ updatedAt: new Date().toISOString(), chats }, null, 2);
  await fsp.writeFile(tmpFile, payload, "utf8");
  await fsp.rename(tmpFile, CHATS_FILE);
}

async function callUpstreamAI({ messages, systemPrompt, mode, lang, providerOverride, apiKeyOverride, apiModelOverride, apiEndpointOverride }) {
  const serverCfg = getServerAiConfig();
  const provider = (providerOverride || serverCfg.provider || "local").toLowerCase();

  if (provider === "local") {
    return { ok: false, fallbackToLocal: true, status: 503, error: "Server is running in local mode (no API key configured in .env)." };
  }

  const modeHint = `Active mode: ${mode || "general"}. Respond clearly in ${lang === "en" ? "English" : "Arabic"} unless the user asks otherwise.`;
  const fullSystem = `${systemPrompt || DEFAULT_SYSTEM_PROMPT}\n${modeHint}`;
  const cleanMessages = Array.isArray(messages)
    ? messages
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
        .slice(-16)
    : [];

  if (!cleanMessages.length) {
    return { ok: false, fallbackToLocal: false, status: 400, error: "messages array is required." };
  }

  if (provider === "gemini") {
    const apiKey = (apiKeyOverride || process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey) {
      return { ok: false, fallbackToLocal: true, status: 503, error: "GEMINI_API_KEY is not configured on the server." };
    }
    const model = (apiModelOverride || process.env.GEMINI_MODEL || "gemini-2.5-flash").trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const contents = cleanMessages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.fullTextForApi || m.content }]
    }));

    const upstream = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: fullSystem }] },
        contents
      })
    });

    if (!upstream.ok) {
      const errTxt = (await upstream.text().catch(() => "")).slice(0, 180);
      return { ok: false, fallbackToLocal: true, status: 502, error: `Gemini HTTP ${upstream.status}: ${errTxt}` };
    }

    const data = await upstream.json();
    const reply = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
    if (!reply) {
      return { ok: false, fallbackToLocal: true, status: 502, error: "Empty response from Gemini API." };
    }
    return { ok: true, reply, provider: "gemini", model };
  }

  if (provider === "openai") {
    const apiKey = (apiKeyOverride || process.env.OPENAI_API_KEY || "").trim();
    if (!apiKey) {
      return { ok: false, fallbackToLocal: true, status: 503, error: "OPENAI_API_KEY is not configured on the server." };
    }
    const model = (apiModelOverride || process.env.OPENAI_MODEL || "gpt-4o-mini").trim();
    const endpoint = (apiEndpointOverride || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1/chat/completions").trim();
    const formatted = [
      { role: "system", content: fullSystem },
      ...cleanMessages.map((m) => ({ role: m.role, content: m.fullTextForApi || m.content }))
    ];

    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({ model, messages: formatted })
    });

    if (!upstream.ok) {
      const errTxt = (await upstream.text().catch(() => "")).slice(0, 180);
      return { ok: false, fallbackToLocal: true, status: 502, error: `OpenAI HTTP ${upstream.status}: ${errTxt}` };
    }

    const data = await upstream.json();
    const reply = data?.choices?.[0]?.message?.content || "";
    if (!reply) {
      return { ok: false, fallbackToLocal: true, status: 502, error: "Empty response from OpenAI API." };
    }
    return { ok: true, reply, provider: "openai", model };
  }

  return { ok: false, fallbackToLocal: true, status: 400, error: `Unsupported provider: ${provider}` };
}

async function handleApi(req, res, pathname) {
  if (req.method === "GET" && pathname === "/api/health") {
    const cfg = getServerAiConfig();
    const chats = await loadChatsFromDisk();
    return sendJson(res, 200, {
      ok: true,
      name: "MARS AI",
      provider: cfg.provider,
      model: cfg.model,
      serverConfigured: cfg.configured,
      chatsCount: chats.length,
      uptimeSeconds: Math.round(process.uptime())
    });
  }

  if (req.method === "GET" && pathname === "/api/chats") {
    const chats = await loadChatsFromDisk();
    return sendJson(res, 200, { ok: true, chats });
  }

  if (req.method === "PUT" && pathname === "/api/chats") {
    const body = await readJsonBody(req);
    if (!Array.isArray(body.chats)) {
      return sendJson(res, 400, { ok: false, error: "Expected { chats: [...] }" });
    }
    // Keep only sanitized chat fields and cap history count
    const sanitized = body.chats.slice(0, 200).map((c) => ({
      id: String(c.id || ""),
      title: String(c.title || "محادثة جديدة").slice(0, 120),
      createdAt: Number(c.createdAt) || Date.now(),
      updatedAt: Number(c.updatedAt) || Date.now(),
      messages: Array.isArray(c.messages) ? c.messages.slice(-200) : []
    })).filter((c) => c.id);

    await saveChatsToDisk(sanitized);
    return sendJson(res, 200, { ok: true, count: sanitized.length });
  }

  if (req.method === "POST" && pathname === "/api/chats/reset") {
    await saveChatsToDisk([]);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && pathname === "/api/chat") {
    const body = await readJsonBody(req);
    try {
      const result = await callUpstreamAI({
        messages: body.messages,
        systemPrompt: body.systemPrompt,
        mode: body.mode,
        lang: body.lang,
        providerOverride: body.provider,
        apiKeyOverride: body.apiKey,
        apiModelOverride: body.apiModel,
        apiEndpointOverride: body.apiEndpoint
      });
      if (!result.ok) {
        return sendJson(res, result.status || 502, {
          ok: false,
          fallbackToLocal: result.fallbackToLocal !== false,
          error: result.error
        });
      }
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 502, {
        ok: false,
        fallbackToLocal: true,
        error: err.message || "Upstream AI request failed."
      });
    }
  }

  return sendJson(res, 404, { ok: false, error: "API route not found" });
}

async function serveStatic(req, res, pathname) {
  const decoded = decodeURIComponent(pathname);
  if (decoded.includes("\0")) {
    res.writeHead(400);
    return res.end("Bad Request");
  }

  const lower = decoded.toLowerCase();
  if (BLOCKED_STATIC_PREFIXES.some((p) => lower === p || lower.startsWith(p))) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Forbidden");
  }

  const relPath = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  const fullPath = path.resolve(ROOT_DIR, relPath);
  if (fullPath !== ROOT_DIR && !fullPath.startsWith(ROOT_DIR + path.sep)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  let stat;
  try {
    stat = await fsp.stat(fullPath);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Not Found");
  }

  const targetFile = stat.isDirectory() ? path.join(fullPath, "index.html") : fullPath;
  let data;
  try {
    data = await fsp.readFile(targetFile);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Not Found");
  }

  const ext = path.extname(targetFile).toLowerCase();
  const headers = {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "X-Content-Type-Options": "nosniff"
  };

  if (path.basename(targetFile) === "sw.js") {
    headers["Cache-Control"] = "no-cache";
    headers["Service-Worker-Allowed"] = "/";
  } else if (ext === ".html" || ext === ".webmanifest") {
    headers["Cache-Control"] = "no-cache";
  } else {
    headers["Cache-Control"] = "public, max-age=86400";
  }

  res.writeHead(200, headers);
  res.end(req.method === "HEAD" ? undefined : data);
}

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = parsedUrl.pathname;

    if (pathname.startsWith("/api/")) {
      return await handleApi(req, res, pathname);
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Method Not Allowed");
    }

    return await serveStatic(req, res, pathname);
  } catch (err) {
    const status = err.status || 500;
    return sendJson(res, status, { ok: false, error: err.message || "Internal server error" });
  }
});

server.listen(PORT, HOST, () => {
  const cfg = getServerAiConfig();
  console.log(`MARS AI Server running at http://localhost:${PORT}`);
  console.log(`AI Provider: ${cfg.provider} (${cfg.configured ? `configured · ${cfg.model}` : "local fallback ready"})`);
});
