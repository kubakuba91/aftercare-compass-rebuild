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

export function reviewers(): [string, string][] {
  try {
    const config = JSON.parse(process.env.PATHOS_INSIGHTS_REVIEWERS || "{}");
    if (!config || typeof config !== "object" || Array.isArray(config)) return [];
    const accounts = Object.entries<string>(config);
    const codes = new Set<string>();
    for (const [id, code] of accounts) {
      if (!/^[\w-]{1,64}$/.test(id) || typeof code !== "string" ||
          code.trim().length < 32 || codes.has(code)) return [];
      codes.add(code);
    }
    return accounts;
  } catch {
    return [];
  }
}
