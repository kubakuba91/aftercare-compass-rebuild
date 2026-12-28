import { authorized, reply, pool } from "../src/http.js";
export default async function handler(req, res) {
  if (!authorized(req, res, "read")) return;
  if (req.method !== "GET")
    return reply(res, 405, { code: "METHOD_NOT_ALLOWED" });
  const url = new URL(req.url, "https://tracking.invalid");
  const days = url.searchParams.get("days") === "1" ? 1 : 7;
  if ([...url.searchParams.keys()].some((k) => k !== "days"))
    return reply(res, 400, { code: "INVALID_REQUEST" });
  const client = pool();
  try {
    await client.query(
      "DELETE FROM search_moments WHERE created_at < now() - interval '7 days'",
    );
    const { rows } = await client.query(
      "SELECT report FROM search_moments WHERE created_at >= now() - interval '7 days' AND updated_at >= now() - $1::int * interval '1 day' ORDER BY updated_at DESC LIMIT 201",
      [days],
    );
    reply(res, 200, {
      journeys: rows.slice(0, 200).map((row) => row.report),
      truncated: rows.length > 200,
      since: new Date(Date.now() - days * 86400000).toISOString(),
      retentionDays: 7,
    });
  } catch {
    reply(res, 503, { code: "STORE_UNAVAILABLE" });
  } finally {
    await client.end();
  }
}
