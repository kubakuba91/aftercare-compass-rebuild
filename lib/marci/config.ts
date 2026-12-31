/** Hosted review behavior is opt-in and cannot activate on production. */
export function isMarciReviewPreview(env: Record<string, string | undefined> = process.env) {
  return env.VERCEL_ENV === "preview" && env.MARCI_REVIEW_MODE === "true";
}

export function usesDirectOpenAI(env: Record<string, string | undefined> = process.env) {
  return env.VERCEL_ENV === "production" || isMarciReviewPreview(env) || env.MARCI_SEARCH_PROVIDER === "openai";
}

/** Vercel supplies OIDC through request context, not always process.env. */
export function hasMarciModelConfiguration(env: Record<string, string | undefined> = process.env) {
  if (usesDirectOpenAI(env)) {
    return Boolean(env.OPENAI_API_KEY?.trim() && /^(openai\/)?[a-z0-9._-]+$/i.test(env.MARCI_SEARCH_MODEL || ""));
  }
  return Boolean(env.MARCI_SEARCH_MODEL && (env.AI_GATEWAY_API_KEY || env.VERCEL_OIDC_TOKEN || env.VERCEL === "1"));
}
