import { trackingReviewAllowed } from "@/lib/search-tracking/observation";
import { cookies } from "next/headers";
import Link from "next/link";
import {
  validInsightsSession,
  reviewers,
  insightsCookie,
} from "@/lib/search-tracking/access";
import { getSearchInsights } from "@/lib/search-tracking/client";
import { InsightsDashboard } from "@/components/search-insights/insights-dashboard";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Search insights · Aftercare",
  robots: { index: false, follow: false },
};
export default async function SearchInsights({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  if (!trackingReviewAllowed())
    return (
      <main className="shell py-16">
        <h1>Page unavailable</h1>
      </main>
    );
  const query = await searchParams;
  const days = query.days === "1" ? 1 : 7;
  const session = (await cookies()).get(insightsCookie)?.value;
  if (!reviewers().some(([, code]) => validInsightsSession(session, code)))
    return (
      <main className="min-h-screen bg-[#f4f3ef] px-5 py-20">
        <div className="mx-auto max-w-md rounded-3xl border bg-white p-8 shadow-sm">
          <p className="text-sm font-semibold text-primary">
            AFTERCARE · PRIVATE REVIEW
          </p>
          <h1 className="mt-4 text-3xl font-semibold">Search insights</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Use your personal access code to review search activity. This dashboard
            is separate from the client’s search link.
          </p>
          <form
            action="/api/search-tracking/access"
            method="post"
            className="mt-6 grid gap-3"
          >
            <label htmlFor="code" className="text-sm font-medium">
              Personal access code
            </label>
            <input
              id="code"
              name="code"
              type="password"
              autoComplete="current-password"
              required
              maxLength={200}
              className="min-h-12 rounded-xl border px-3"
            />
            <button className="ac-button ac-button--primary">
              Open dashboard
            </button>
            {query.access === "denied" ? (
              <p role="alert" className="text-sm text-red-700">
                That access code wasn’t accepted.
              </p>
            ) : null}
          </form>
        </div>
      </main>
    );
  let data;
  try {
    data = await getSearchInsights(days);
  } catch {
    return (
      <main className="shell py-16">
        <h1 className="text-3xl font-semibold">Search insights</h1>
        <p role="alert" className="mt-4">
          The PathOS tracking connection is unavailable. No activity totals are
          shown until the connection is restored.
        </p>
        <Link
          href="/review/search-insights"
          className="mt-4 inline-block underline"
        >
          Try again
        </Link>
      </main>
    );
  }
  return <InsightsDashboard data={data} days={days} />;
}
