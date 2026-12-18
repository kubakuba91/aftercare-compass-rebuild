import { careyAccessStatus } from "./auth";
import { createCareyHandlers, type CareyDependencies } from "./handlers";

/** Separate, expiring access to the existing public listing allowlist. */
export function createReviewHandlers(deps: CareyDependencies, env: Record<string, string | undefined> = process.env) {
  const key = env.AFTERCARE_REVIEW_SEARCH_API_KEY || "";
  // Deliberately omit Carey trial configuration on this separate endpoint only.
  const handlers = createCareyHandlers(deps, key, {});
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" };
  async function run(request: Request, action: () => Promise<Response>) {
    const configured = key.length >= 32 && key !== env.CAREY_SEARCH_API_KEY;
    const status = configured ? careyAccessStatus(request.headers.get("authorization"), key) : 503;
    if (status !== 200) return Response.json({ error: { code: status === 401 ? "unauthorized" : "not_configured", message: "Review listing access is unavailable or unauthorized." } }, { status, headers });
    const expiresAt = Date.parse(env.AFTERCARE_REVIEW_SEARCH_EXPIRES_AT || "");
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return Response.json({ error: { code: "review_expired", message: "Review listing access has expired or is not configured." } }, { status: 403, headers });
    return action();
  }
  return {
    search: (request: Request) => run(request, () => handlers.search(request)),
    filters: (request: Request) => run(request, () => handlers.filters(request)),
    detail: (request: Request, slug: string) => run(request, () => handlers.detail(request, slug))
  };
}
