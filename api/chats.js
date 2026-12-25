"use strict";

// Serverless hosts (Vercel) are stateless, so chats remain persisted in browser localStorage.
module.exports = function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") return res.status(200).json({ ok: true, chats: [], stateless: true });
  if (req.method === "PUT") return res.status(200).json({ ok: true, stateless: true });
  return res.status(405).json({ ok: false, error: "Method Not Allowed" });
};
