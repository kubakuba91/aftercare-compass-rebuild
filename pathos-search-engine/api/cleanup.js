import { timingSafeEqual } from "node:crypto";
import { pool, reply } from "../src/http.js";
export default async function handler(req, res) {
  res.setHeader("cache-control", "no-store");
  res.setHeader("content-type", "application/json");
  const secret = process.env.CRON_SECRET;
  if (!secret || !process.env.PATHOS_DATABASE_URL)
    return reply(res, 503, { code: "NOT_CONFIGURED" });
  const supplied = Buffer.from(String(req.headers.authorization || "")),
    expected = Buffer.from(`Bearer ${secret}`);
  if (
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  )
    return reply(res, 401, { code: "UNAUTHORIZED" });
  if (req.method !== "GET")
    return reply(res, 405, { code: "METHOD_NOT_ALLOWED" });
  const client = pool();
  try {
    const result = await client.query(
      "DELETE FROM search_moments WHERE created_at < now() - interval '7 days'",
    );
    reply(res, 200, { retentionDays: 7, removed: result.rowCount });
  } catch {
    return reply(res, 503, { code: "STORE_UNAVAILABLE" });
  } finally {
    await client.end();
  }
}
