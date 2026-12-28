import { createHmac, timingSafeEqual } from "node:crypto";
export const insightsCookie = "aftercare_search_insights";
export function constantEqual(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function createInsightsSession(secret: string, now = Date.now()) {
  const expires = String(Math.floor(now / 1000) + 8 * 3600);
  return `${expires}.${createHmac("sha256", secret).update(`insights:${expires}`).digest("base64url")}`;
}
export function validInsightsSession(
  value: string | undefined,
  secret: string | undefined,
  now = Date.now(),
) {
  if (!value || !secret || secret.length < 32) return false;
  const [expires, sig, extra] = value.split(".");
  const timestamp = Number(expires);
  return (
    !extra &&
    Number.isInteger(timestamp) &&
    timestamp > now / 1000 &&
    timestamp <= now / 1000 + 8 * 3600 &&
    constantEqual(
      sig || "",
      createHmac("sha256", secret)
        .update(`insights:${expires}`)
        .digest("base64url"),
    )
  );
}
