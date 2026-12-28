import type { InsightsResponse, TrackingEvent } from "./contract";

async function request(path: string, key: string | undefined, body?: unknown) {
  const base = new URL(
    process.env.PATHOS_SEARCH_URL || "https://invalid.invalid",
  );
  if (
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== "/" ||
    !key
  )
    throw new Error("PathOS tracking not configured");
  const response = await fetch(new URL(path, base), {
    method: body ? "POST" : "GET",
    headers: {
      ...(process.env.PATHOS_SEARCH_PROTECTION_BYPASS
        ? {
            "x-vercel-protection-bypass":
              process.env.PATHOS_SEARCH_PROTECTION_BYPASS,
          }
        : {}),
      authorization: `Bearer ${key}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("PathOS tracking unavailable");
  return response.json();
}
export async function recordSearchEvents(
  journeyId: string,
  events: TrackingEvent[],
) {
  return request("/api/events", process.env.PATHOS_SEARCH_WRITE_KEY, {
    journeyId,
    events,
  });
}
export async function getSearchInsights(
  days: number,
): Promise<InsightsResponse> {
  return request(
    `/api/insights?days=${days}`,
    process.env.PATHOS_SEARCH_READ_KEY,
  );
}
