import type { Journey, SearchCriteria } from "./contract";
export function describeCriteria(c: SearchCriteria) {
  return [
    [c.city, c.state].filter(Boolean).join(", ") || "Any location",
    c.type === "continued_care" ? "Continued care" : "Sober living",
    ...c.population,
    ...c.amenity,
    ...c.levelOfCare,
    ...c.insurance,
    ...c.mat,
    c.insuranceAny ? "Insurance accepted" : "",
    c.matAny ? "MAT accepted" : "",
    c.maxPrice !== null ? `Up to $${c.maxPrice}/week` : "",
    c.availability ? "Reported available" : "",
    c.namedProgram ? "Named program search" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
export function searchReport(journeys: Journey[], now = Date.now()) {
  const counts = {
    journeys: journeys.length,
    results: 0,
    withListings: 0,
    profile: 0,
    contact: 0,
    refined: 0,
    attempts: 0,
    zeroResults: 0,
    failures: 0,
    active: 0,
  };
  const dropoffs: Record<string, number> = {
    "Before results": 0,
    "No matching listings": 0,
    "After results": 0,
    "After profile click": 0,
  };
  const demand = new Map<
    string,
    { label: string; attempts: number; zero: number; contacts: number }
  >();
  const rows = journeys.map((journey) => {
    const attempts = new Map<string, Journey["events"]>();
    for (const event of journey.events) {
      const list = attempts.get(event.attemptId) || [];
      list.push(event);
      attempts.set(event.attemptId, list);
    }
    const rendered = journey.events.filter(
      (e) => e.action === "results_viewed" && e.observation.error === "none",
    );
    const hasListings = rendered.some(
      (e) => (e.observation.resultCount || 0) > 0,
    );
    const profile = journey.events.some((e) => e.action === "profile_opened");
    const contacts = journey.events.filter(
      (e) => e.action === "call_clicked" || e.action === "contact_clicked",
    );
    const refined = journey.events.some((e) => e.action === "search_refined");
    if (rendered.length) counts.results++;
    if (hasListings) counts.withListings++;
    if (profile) counts.profile++;
    if (contacts.length) counts.contact++;
    if (refined) counts.refined++;
    counts.attempts += attempts.size;
    for (const events of attempts.values()) {
      const views = events.filter((e) => e.action === "results_viewed");
      const result = views.at(-1);
      if (!result) continue;
      if (result.observation.error !== "none") {
        counts.failures++;
        continue;
      }
      const zero =
        !views.some((e) => (e.observation.resultCount || 0) > 0) &&
        result.observation.resultCount === 0 &&
        !result.observation.moreResults;
      if (zero) counts.zeroResults++;
      const label = describeCriteria(result.observation.criteria);
      const group = demand.get(label) || {
        label,
        attempts: 0,
        zero: 0,
        contacts: 0,
      };
      group.attempts++;
      if (zero) group.zero++;
      if (
        events.some(
          (e) => e.action === "call_clicked" || e.action === "contact_clicked",
        )
      )
        group.contacts++;
      demand.set(label, group);
    }
    const lastAttempt = [...attempts.values()].at(-1) || [];
    const latest = lastAttempt
      .filter((e) => e.action === "results_viewed")
      .at(-1);
    const lastHasListings = lastAttempt.some(
      (e) =>
        e.action === "results_viewed" &&
        e.observation.error === "none" &&
        (e.observation.resultCount || 0) > 0,
    );
    const active = now - Date.parse(journey.updatedAt) < 30 * 60 * 1000;
    let stage = contacts.length
      ? "Contact clicked"
      : !latest || latest.observation.error !== "none"
        ? "Before results"
        : lastAttempt.some((e) => e.action === "profile_opened")
          ? "After profile click"
          : !lastHasListings && !latest.observation.moreResults
            ? "No matching listings"
            : "After results";
    if (active && !contacts.length) {
      counts.active++;
      stage = "In progress";
    } else if (!contacts.length) dropoffs[stage]++;
    return {
      id: journey.journeyId,
      momentId: journey.momentId,
      updatedAt: journey.updatedAt,
      stage,
      attempts: attempts.size,
      summary: latest
        ? describeCriteria(latest.observation.criteria)
        : "Search submitted; results not observed",
      resultCount: latest?.observation.resultCount ?? null,
      moreResults: latest?.observation.moreResults || false,
      error: latest?.observation.error || "none",
      contacts: contacts.map((e) =>
        e.action === "call_clicked" ? "Call link" : "Contact link",
      ),
      events: journey.events,
    };
  });
  return {
    counts,
    dropoffs,
    demand: [...demand.values()].sort((a, b) => b.attempts - a.attempts),
    rows,
  };
}
