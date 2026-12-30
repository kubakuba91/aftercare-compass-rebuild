// Per warm instance. The Vercel edge supplies the client address.
const windows = new Map<string, { until: number; count: number }>();
export function submissionLimit(request: Request, scope: "contact" | "leads" | "insights", now = Date.now()) {
  const ip = process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for") : null;
  const key = scope + ":" + (ip || "local");
  let entry = windows.get(key);
  if (!entry || entry.until <= now) {
    if (windows.size >= 10000) {
      for (const [id, value] of windows) if (value.until <= now) windows.delete(id);
      if (windows.size >= 10000) return limited(60);
    }
    entry = { until: now + 60000, count: 0 };
    windows.set(key, entry);
  }
  if (++entry.count > (scope === "insights" ? 5 : 10))
    return limited(Math.ceil((entry.until - now) / 1000));
}

function limited(seconds: number) {
  return Response.json({ error: "Too many requests. Please try again shortly." }, {
    status: 429, headers: { "Retry-After": String(seconds), "Cache-Control": "no-store" }
  });
}
