import { createHash, timingSafeEqual } from "node:crypto";

export function careyAccessStatus(authorization: string | null, key = process.env.CAREY_SEARCH_API_KEY): 200 | 401 | 503 {
  if (!key || key.length < 32) return 503;
  const match = authorization?.match(/^Bearer ([^\s]+)$/i);
  if (!match || match[1].length > 512) return 401;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(match[1]), digest(key)) ? 200 : 401;
}
