"use strict";

exports.handler = async function handler(event) {
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  if (event.httpMethod === "GET") return { statusCode: 200, headers, body: JSON.stringify({ ok: true, chats: [], stateless: true }) };
  if (event.httpMethod === "PUT") return { statusCode: 200, headers, body: JSON.stringify({ ok: true, stateless: true }) };
  return { statusCode: 405, headers, body: JSON.stringify({ ok: false, error: "Method Not Allowed" }) };
};
