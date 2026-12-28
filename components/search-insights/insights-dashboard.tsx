import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Search,
  SlidersHorizontal,
  Phone,
  MapPin,
} from "lucide-react";
import { searchReport } from "@/lib/search-tracking/report";
import type { InsightsResponse } from "@/lib/search-tracking/contract";
const time = (value: string) =>
  new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/New_York",
  }).format(new Date(value));
export function InsightsDashboard({
  data,
  days,
}: {
  data: InsightsResponse;
  days: number;
}) {
  const report = searchReport(data.journeys);
  const c = report.counts;
  const funnel = [
    { label: "Search journeys", value: c.journeys },
    { label: "Results seen", value: c.results },
    { label: "Listings available", value: c.withListings },
    { label: "Contact clicked", value: c.contact },
  ];
  return (
    <main className="min-h-screen bg-[#f4f3ef] text-[#17212b]">
      <div className="mx-auto max-w-7xl px-5 py-10 lg:px-10">
        <header className="flex flex-wrap items-start justify-between gap-5">
          <div>
            <p className="text-xs font-semibold tracking-widest text-primary">
              AFTERCARE · PATHOS
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              What people need. What happens next.
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
              Follow observed search journeys from their first search to a
              contact click. Understand unmet needs and where people stop.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/search"
              className="focus-ring flex items-center gap-1 rounded-lg border bg-white px-3 py-2 text-sm"
            >
              Open search <ArrowUpRight size={15} />
            </Link>
            <form action="/api/search-tracking/access" method="post">
              <input type="hidden" name="logout" value="1" />
              <button className="text-sm underline">Sign out</button>
            </form>
          </div>
        </header>
        <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
          <nav
            aria-label="Report period"
            className="inline-flex rounded-xl border bg-white p-1"
          >
            {[1, 7].map((n) => (
              <Link
                key={n}
                aria-current={days === n ? "page" : undefined}
                href={`?days=${n}`}
                className={`rounded-lg px-4 py-2 text-sm font-medium ${days === n ? "bg-primary text-white" : "text-muted-foreground"}`}
              >
                {n === 1 ? "Last 24 hours" : "Last 7 days"}
              </Link>
            ))}
          </nav>
          <p className="text-xs text-muted-foreground">
            Updated on page load · Times in Eastern Time ·{" "}
            <Link href={`?days=${days}`} className="underline">
              Refresh
            </Link>
          </p>
        </div>
        {data.truncated ? (
          <p role="status" className="mt-4 rounded-xl bg-amber-50 p-4 text-sm">
            Showing the latest {data.journeys.length} journeys. Totals cover
            this sample, not all activity in the period.
          </p>
        ) : null}
        <section
          aria-label="Search overview"
          className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {[
            {
              label: "Search attempts",
              value: c.attempts,
              detail: `Across ${c.journeys} journeys`,
              Icon: Search,
            },
            {
              label: "Journeys refined",
              value: c.refined,
              detail: "Changed wording or filters",
              Icon: SlidersHorizontal,
            },
            {
              label: "Zero-result attempts",
              value: c.zeroResults,
              detail: "No further result pages",
              Icon: MapPin,
            },
            {
              label: "Contact-click rate",
              value: c.journeys
                ? `${Math.round((c.contact / c.journeys) * 100)}%`
                : "—",
              detail: `${c.contact} journeys with a call or contact click`,
              Icon: Phone,
            },
          ].map(({ label, value, detail, Icon }) => (
            <div
              key={label}
              className="rounded-2xl border border-black/5 bg-white p-5"
            >
              <div className="flex justify-between gap-2">
                <p className="text-sm text-muted-foreground">{label}</p>
                <Icon size={18} className="text-primary" aria-hidden="true" />
              </div>
              <p className="mt-3 text-3xl font-semibold">{value}</p>
              <p className="mt-2 text-xs text-muted-foreground">{detail}</p>
            </div>
          ))}
        </section>
        <div className="mt-5 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <section className="rounded-2xl border border-black/5 bg-white p-6">
            <h2 className="text-lg font-semibold">From search to contact</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Unique journeys reaching each stage. Profile clicks are optional;
              people can contact directly from results.
            </p>
            <div className="mt-5 grid gap-4">
              {funnel.map((stage, i) => (
                <div key={stage.label}>
                  <div className="mb-1.5 flex justify-between text-sm">
                    <span>{stage.label}</span>
                    <strong>
                      {stage.value}
                      <span className="ml-2 font-normal text-muted-foreground">
                        {c.journeys
                          ? `${Math.round((stage.value / c.journeys) * 100)}%`
                          : "—"}
                      </span>
                    </strong>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-[#f0f0f5]">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{
                        width: `${c.journeys ? (stage.value / c.journeys) * 100 : 0}%`,
                        opacity: 1 - i * 0.15,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-5 text-xs text-muted-foreground">
              {c.profile} journeys included a profile click · {c.failures}{" "}
              attempts showed a search error
            </p>
          </section>
          <section className="rounded-2xl border border-black/5 bg-white p-6">
            <h2 className="text-lg font-semibold">Where journeys stop</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              No contact click and no observed activity for 30 minutes. This is
              an observed drop-off, not a known reason for leaving.
            </p>
            <div className="mt-5 grid gap-3">
              {Object.entries(report.dropoffs).map(([label, count]) => (
                <div
                  key={label}
                  className="flex justify-between border-b border-black/5 pb-2 text-sm"
                >
                  <span>{label}</span>
                  <strong>{count}</strong>
                </div>
              ))}
            </div>
            <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
              <Activity size={14} />
              {c.active} journeys still in progress
            </p>
          </section>
        </div>
        <section className="mt-5 overflow-hidden rounded-2xl border border-black/5 bg-white">
          <div className="p-6">
            <h2 className="text-lg font-semibold">
              What people are searching for
            </h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Interpreted filters, grouped by need. Raw search wording and
              personal narratives aren’t retained.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f8f8fa] text-xs text-muted-foreground">
                <tr>
                  <th className="px-6 py-3">Search needs</th>
                  <th className="px-4 py-3">Attempts</th>
                  <th className="px-4 py-3">Zero results</th>
                  <th className="px-4 py-3">Contact</th>
                </tr>
              </thead>
              <tbody>
                {report.demand.slice(0, 30).map((row) => (
                  <tr key={row.label} className="border-t border-black/5">
                    <td className="max-w-xl px-6 py-4">{row.label}</td>
                    <td className="px-4 py-4">{row.attempts}</td>
                    <td className="px-4 py-4">{row.zero}</td>
                    <td className="px-4 py-4">{row.contacts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!report.demand.length ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">
              No search results have been observed in this period yet.
            </p>
          ) : null}
        </section>
        <section className="mt-5 rounded-2xl border border-black/5 bg-white p-6">
          <h2 className="text-lg font-semibold">Recent journeys</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Open a journey to review its PathOS event timeline.
          </p>
          <div className="mt-5 divide-y">
            {report.rows.slice(0, 100).map((row) => (
              <details key={row.id} className="py-4">
                <summary className="cursor-pointer">
                  <div className="mt-1 inline-grid w-[95%] gap-2 sm:grid-cols-[1fr_auto]">
                    <span className="text-sm font-medium">{row.summary}</span>
                    <span className="text-xs text-muted-foreground">
                      {row.stage}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {time(row.updatedAt)} · {row.attempts}{" "}
                      {row.attempts === 1 ? "attempt" : "attempts"} ·{" "}
                      {row.resultCount === null
                        ? "Results not observed"
                        : `${row.resultCount} on latest page${row.moreResults ? " · more pages available" : ""}`}
                    </span>
                  </div>
                </summary>
                <p className="mt-3 break-all text-xs text-muted-foreground">
                  PathOS Moment: {row.momentId}
                </p>
                <ol className="mt-3 grid gap-2 border-l-2 border-primary/20 pl-4">
                  {row.events.map((event) => (
                    <li key={event.eventId} className="text-xs leading-5">
                      <span className="font-medium">
                        {event.action.replaceAll("_", " ")}
                      </span>{" "}
                      · {time(event.recordedAt)}
                      {event.action === "results_viewed"
                        ? ` · ${event.observation.error !== "none" ? event.observation.error + " issue" : `${event.observation.resultCount} listings on page`}`
                        : ""}
                      {event.listing ? ` · ${event.listing}` : ""}
                    </li>
                  ))}
                </ol>
              </details>
            ))}
          </div>
          {!report.rows.length ? (
            <p className="mt-4 text-sm text-muted-foreground">
              No tracked journeys yet. Activity will appear here after someone
              uses the connected search.
            </p>
          ) : null}
        </section>
        <footer className="mt-6 max-w-4xl text-xs leading-5 text-muted-foreground">
          Observed browser activity only; blocked tracking and failed deliveries
          can leave gaps. Call and contact clicks do not establish a completed
          call, inquiry, provider acceptance or placement. Anonymous tab
          journeys expire after 30 minutes of inactivity. Records are retained
          for {data.retentionDays} days; no raw query, IP address, name, account
          identifier or contact details are collected.
        </footer>
      </div>
    </main>
  );
}
