import { timingSafeEqual } from "node:crypto";
import { Pool, neonConfig } from "@neondatabase/serverless";
neonConfig.webSocketConstructor = globalThis.WebSocket;
export function authorized(req, res, kind) {
  res.setHeader("cache-control", "no-store");
  res.setHeader("content-type", "application/json");
  res.setHeader("x-content-type-options", "nosniff");
  const secret =
    process.env[
      kind === "read" ? "PATHOS_SEARCH_READ_KEY" : "PATHOS_SEARCH_WRITE_KEY"
    ];
  if (
    !secret ||
    secret.length < 32 ||
    process.env.PATHOS_SEARCH_READ_KEY ===
      process.env.PATHOS_SEARCH_WRITE_KEY ||
    !process.env.PATHOS_DATABASE_URL
  ) {
    reply(res, 503, { code: "NOT_CONFIGURED" });
    return false;
  }
  const supplied = Buffer.from(String(req.headers.authorization || "")),
    expected = Buffer.from(`Bearer ${secret}`);
  if (
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  ) {
    reply(res, 401, { code: "UNAUTHORIZED" });
    return false;
  }
  return true;
}
export function reply(res, status, body) {
  res.statusCode = status;
  res.end(JSON.stringify(body));
}
export function pool() {
  return new Pool({
    connectionString: process.env.PATHOS_DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 8000,
  });
}
