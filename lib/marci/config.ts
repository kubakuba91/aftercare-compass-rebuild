/** Hosted review behavior is opt-in and cannot activate on production. */
export function isMarciReviewPreview(env: Record<string, string | undefined> = process.env) {
  return env.VERCEL_ENV === "preview" && env.MARCI_REVIEW_MODE === "true";
}

/** Vercel supplies OIDC through request context, not always process.env. */
export function hasMarciModelConfiguration(env: Record<string, string | undefined> = process.env) {
  return Boolean(env.MARCI_SEARCH_MODEL && (env.AI_GATEWAY_API_KEY || env.VERCEL_OIDC_TOKEN || env.VERCEL === "1"));
}
