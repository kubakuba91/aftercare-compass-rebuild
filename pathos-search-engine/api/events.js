import { authorized, reply, pool } from "../src/http.js";
import { ingestSchema } from "../src/runtime.ts";
import { persistEvents } from "../src/storage.ts";
export default async function handler(req, res) {
  if (!authorized(req, res, "write")) return;
  if (req.method !== "POST")
    return reply(res, 405, { code: "METHOD_NOT_ALLOWED" });
  let input;
  try {
    const raw =
      typeof req.body === "string" ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(raw) > 64000)
      return reply(res, 413, { code: "REQUEST_TOO_LARGE" });
    input = ingestSchema.parse(JSON.parse(raw));
  } catch {
    return reply(res, 400, { code: "INVALID_REQUEST" });
  }
  const client = pool();
  try {
    reply(
      res,
      200,
      await persistEvents(client, process.env.PATHOS_SEARCH_WRITE_KEY, input),
    );
  } catch {
    reply(res, 503, { code: "STORE_UNAVAILABLE" });
  } finally {
    await client.end();
  }
}
