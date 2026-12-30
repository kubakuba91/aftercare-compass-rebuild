import { isInsuranceCoverage, insuranceOptionsForSelection } from "./vocabulary";
import { isMarciReviewPreview } from "./config";
import { z } from "zod";
import { parseSearchLocation } from "../search-location";
import { populationLabels } from "../population-labels";
import { matOptions } from "../sober-living-onboarding";

// Server-side only: imported by the server-rendered connected search, never a
// client component. Public listing requests contain structured filters only.
export type SearchQuery = Record<string, string | string[] | undefined>;
const strings = z.array(z.string());
export const aftercareFiltersSchema = z.object({
  population: strings, insurance: strings, mat: strings, amenity: strings, levelOfCare: strings
});
export type AftercareFilters = z.infer<typeof aftercareFiltersSchema>;
export const aftercareListingSchema = z.object({
  slug: z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/), name: z.string(),
  type: z.enum(["sober_living", "continued_care"]),
  profileUrl: z.string().url().refine(value => {
    const url = new URL(value);
    return url.protocol === "https:" && ["www.aftercarecompass.com", "aftercarecompass.com"].includes(url.hostname) && url.pathname.startsWith("/profiles/") && !url.username && !url.password;
  }),
  location: z.object({ city: z.string().nullable(), state: z.string().nullable() }),
  mapLocation: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), approximate: z.literal(true) }).nullable().optional(),
  description: z.string(), population: strings, specialtyPopulations: strings,
  levelsOfCare: strings, amenities: strings, insuranceAccepted: strings, matAccepted: strings,
  pricePerWeek: z.number().int().nonnegative().nullable(), currency: z.literal("USD"),
  delivery: z.object({ virtualOnly: z.boolean(), statesServed: strings }),
  availability: z.object({
    status: z.enum(["reported_available", "contact_program"]),
    bedsAvailable: z.number().nullable(), acceptingNewPatients: z.boolean().nullable(),
    reportedAt: z.string().nullable(), requiresConfirmation: z.literal(true)
  }),
  verified: z.boolean(), contact: z.object({ phone: z.string().nullable(), website: z.string().nullable() })
});
export type AftercareListing = z.infer<typeof aftercareListingSchema>;
const listingResponseSchema = z.object({
  version: z.literal("1"), retrievedAt: z.string().datetime(), data: z.array(aftercareListingSchema),
  trial: z.object({ state: z.string(), limit: z.number() }).optional(),
  pagination: z.object({ nextCursor: z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/).nullable(), limit: z.number().int().positive().max(25) })
});
export class AftercareConnectionError extends Error {
  constructor(public readonly code: "not_configured" | "unauthorized" | "rate_limited" | "scope" | "interpretation_unavailable" | "unsupported" | "unavailable" | "invalid_response", public readonly retryAfter?: number) {
    super(code);
  }
}

export function isConnectedAftercareSearchEnabled(env: Record<string, string | undefined> = process.env) {
  return (env.NODE_ENV === "development" || isMarciReviewPreview(env)) && env.MARCI_LISTINGS_SOURCE === "aftercare_api";
}

export function createAftercareClient({ env = process.env, fetchImpl = fetch }: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch } = {}) {
  async function get(path: string, params: URLSearchParams) {
    const reviewConnection = env.AFTERCARE_BASE_URL?.replace(/\/$/, "").endsWith("/api/integrations/review");
    const key = reviewConnection ? env.AFTERCARE_REVIEW_API_KEY : env.AFTERCARE_CAREY_API_KEY;
    if (!key || key.length < 32) throw new AftercareConnectionError("not_configured");
    const base = env.AFTERCARE_BASE_URL || "https://www.aftercarecompass.com/api/integrations/carey";
    let url: URL;
    try {
      url = new URL(base);
      if (url.protocol !== "https:" || !["www.aftercarecompass.com", "aftercarecompass.com"].includes(url.hostname) || !["/api/integrations/carey", "/api/integrations/review"].includes(url.pathname.replace(/\/$/, "")) || url.username || url.password || url.search || url.hash) throw new Error();
    } catch { throw new AftercareConnectionError("not_configured"); }
    url.pathname = url.pathname.replace(/\/$/, "") + path;
    url.search = params.toString();
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "GET", headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000)
      });
    } catch { throw new AftercareConnectionError("unavailable"); }
    if (response.status === 401) throw new AftercareConnectionError("unauthorized");
    if (response.status === 429) {
      const raw = response.headers.get("retry-after");
      const seconds = raw && /^\d+$/.test(raw) ? Number(raw) : raw ? Math.ceil((Date.parse(raw) - Date.now()) / 1000) : undefined;
      throw new AftercareConnectionError("rate_limited", seconds && Number.isFinite(seconds) ? Math.max(1, seconds) : undefined);
    }
    if (response.status === 400 || response.status === 403) throw new AftercareConnectionError("scope");
    if (!response.ok) throw new AftercareConnectionError("unavailable");
    try { return await response.json(); } catch { throw new AftercareConnectionError("invalid_response"); }
  }
  return {
    async filters(type: "sober_living" | "continued_care" = "sober_living") {
      const value = z.object({ version: z.literal("1"), filters: aftercareFiltersSchema }).safeParse(await get("/filters", new URLSearchParams({ type })));
      if (!value.success) throw new AftercareConnectionError("invalid_response");
      return value.data.filters;
    },
    async search(params: URLSearchParams) {
      const value = listingResponseSchema.safeParse(await get("/listings", params));
      if (!value.success) throw new AftercareConnectionError("invalid_response");
      return value.data;
    }
  };
}

export const queryValues = (query: SearchQuery, key: string) => {
  const raw = query[key];
  return (Array.isArray(raw) ? raw : raw ? [raw] : []).filter(Boolean);
};
export const queryValue = (query: SearchQuery, key: string) => queryValues(query, key)[0] || "";

export function aftercareRequestParams(query: SearchQuery, filters: AftercareFilters) {
  const type = queryValue(query, "type") || "sober_living";
  if (!["sober_living", "continued_care"].includes(type)) throw new AftercareConnectionError("unsupported");
  if (queryValue(query, "marciNotice") === "unavailable") throw new AftercareConnectionError("interpretation_unavailable");
  if (queryValue(query, "marciNotice") === "clarify") throw new AftercareConnectionError("unsupported");
  // These have no faithful equivalent in the current read-only connector.
  if (["specialty", "minPrice", "radius", "duration", "clinicalFocus", "verified", "delivery", "virtualState"].some(key => queryValues(query, key).length)) throw new AftercareConnectionError("unsupported");
  const params = new URLSearchParams({ type, limit: "25" });
  const q = queryValue(query, "q").trim();
  const structuredLocation = queryValue(query, "searchLocation");
  const location = parseSearchLocation(structuredLocation || q);
  if (location) {
    params.set("state", location.state.code);
    if (location.city) params.set("city", location.city);
    if (structuredLocation && queryValue(query, "searchKeywords")) params.set("q", queryValue(query, "searchKeywords"));
  } else if (structuredLocation) {
    params.set("city", structuredLocation);
    if (queryValue(query, "searchKeywords")) params.set("q", queryValue(query, "searchKeywords"));
  } else if (q) params.set("q", q);
  for (const key of ["population", "insurance", "mat", "amenity", "levelOfCare"] as const) {
    const selected = key === "population" ? populationLabels(queryValues(query, key)) : queryValues(query, key);
    const allowed = key === "population" ? populationLabels(filters[key]) : filters[key];
    const resolved = key === "insurance" ? selected.map(value => insuranceOptionsForSelection(value, allowed)) : selected.map(value => allowed.includes(value) ? [value] : []);
    if (resolved.some(values => !values.length)) throw new AftercareConnectionError("unsupported");
    [...new Set(resolved.flat())].forEach(value => params.append(key, value));
  }
  if (queryValue(query, "insuranceAny") === "yes" && !params.has("insurance")) {
    const coverage = filters.insurance.filter(isInsuranceCoverage);
    if (!coverage.length) throw new AftercareConnectionError("unsupported");
    coverage.forEach(value => params.append("insurance", value));
  }
  if (queryValue(query, "matAny") === "yes" && !params.has("mat")) {
    const medications = filters.mat.filter(value => (matOptions as readonly string[]).includes(value));
    if (!medications.length) throw new AftercareConnectionError("unsupported");
    medications.forEach(value => params.append("mat", value));
  }
  const maxPrice = queryValue(query, "maxPrice");
  if (maxPrice) {
    if (!/^\d+$/.test(maxPrice) || Number(maxPrice) > 100000) throw new AftercareConnectionError("unsupported");
    params.set("maxPricePerWeek", maxPrice);
  }
  if (queryValue(query, "availability") === "available") params.set("available", "true");
  const cursor = queryValue(query, "cursor");
  if (cursor) {
    if (!/^[a-zA-Z0-9_-]{1,200}$/.test(cursor)) throw new AftercareConnectionError("unsupported");
    params.set("cursor", cursor);
  }
  return params;
}

export function listingMatchesRequest(listing: AftercareListing, params: URLSearchParams) {
  if (listing.type !== params.get("type")) return false;
  if (params.has("state") && parseSearchLocation(listing.location.state || "")?.state.code !== params.get("state")) return false;
  if (params.has("city") && !listing.location.city?.toLowerCase().includes(params.get("city")!.toLowerCase())) return false;
  for (const [key, values] of [
    ["population", populationLabels(listing.population)], ["mat", listing.matAccepted],
    ["amenity", listing.amenities], ["insurance", listing.insuranceAccepted], ["levelOfCare", listing.levelsOfCare]
  ] as const) if (params.has(key) && !params.getAll(key).some(value => values.includes(value))) return false;
  if (params.has("maxPricePerWeek") && (listing.pricePerWeek === null || listing.pricePerWeek > Number(params.get("maxPricePerWeek")))) return false;
  if (params.get("available") === "true" && listing.availability.status !== "reported_available") return false;
  return true;
}

/** The upstream accepts at most ten values per filter. Merge complete OR groups
 * using their consumed cursors so plans are never truncated or skipped. */
export async function searchWithInsuranceGroups(params: URLSearchParams, client: Pick<ReturnType<typeof createAftercareClient>, "search">) {
  const options = params.getAll("insurance");
  if (options.length <= 10) return client.search(params);
  const groups: URLSearchParams[] = [];
  for (let index = 0; index < options.length; index += 10) {
    const group = new URLSearchParams(params);
    group.delete("insurance");
    options.slice(index, index + 10).forEach(value => group.append("insurance", value));
    groups.push(group);
  }
  const responses = await Promise.all(groups.map(group => client.search(group)));
  responses.forEach((response, index) => {
    if (response.data.some(listing => !listingMatchesRequest(listing, groups[index]))) throw new AftercareConnectionError("invalid_response");
  });
  const limit = Math.min(Number(params.get("limit") || 25), ...responses.map(response => response.pagination.limit));
  const continuations = responses.flatMap(response => response.pagination.nextCursor ? [response.pagination.nextCursor] : []).sort();
  const frontier = continuations[0];
  const all = [...new Map(responses.flatMap(response => response.data).map(listing => [listing.slug, listing])).values()]
    .filter(listing => !frontier || listing.slug <= frontier)
    .sort((a, b) => a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
  const data = all.slice(0, limit);
  const nextCursor = all.length > limit || data.length === limit && frontier ? data.at(-1)!.slug : frontier || null;
  return { ...responses[0], data, pagination: { limit, nextCursor } };
}

export async function loadConnectedAftercareSearch(query: SearchQuery, client = createAftercareClient()) {
  let filters: AftercareFilters | undefined;
  try {
    // Discover the live vocabulary before constructing any listing request.
    const type = queryValue(query, "type") || "sober_living";
    if (type !== "sober_living" && type !== "continued_care") throw new AftercareConnectionError("unsupported");
    filters = await client.filters(type);
    const params = aftercareRequestParams(query, filters);
    const response = await searchWithInsuranceGroups(params, client);
    // A restricted upstream must never appear to be the complete directory.
    if (response.trial && (params.get("type") !== "sober_living" || params.get("state") !== response.trial.state)) throw new AftercareConnectionError("scope");
    if (response.data.some(listing => !listingMatchesRequest(listing, params))) throw new AftercareConnectionError("invalid_response");
    return { filters, response, params, error: undefined };
  } catch (cause) {
    return { filters, response: undefined, params: undefined, error: cause instanceof AftercareConnectionError ? cause : new AftercareConnectionError("unavailable") };
  }
}

export function connectionErrorMessage(error: AftercareConnectionError) {
  switch (error.code) {
    case "not_configured": return "The read-only listing connection needs its existing connector key in the local server configuration. No listings have been queried.";
    case "unauthorized": return "Aftercare did not accept the connector credential. Check the existing key locally; this is a connection error, not zero matches.";
    case "rate_limited": return `Aftercare is temporarily limiting requests. ${error.retryAfter ? `Wait at least ${error.retryAfter} seconds before retrying.` : "Wait before retrying."} This does not mean there are no matching homes.`;
    case "scope": return "The listing connection does not yet allow this program type or location. Your search filters have been preserved.";
    case "interpretation_unavailable": return "We couldn’t interpret your search right now. Please try again, or choose your filters to continue.";
    case "unsupported": return "We couldn’t use every detail in your search. Try a city and state with a few key needs, like “Philadelphia, PA, men’s sober living.” You can also use filters to choose medications accepted, insurance, amenities, or your weekly budget.";
    case "invalid_response": return "The listing service returned information that could not be verified against your search. No unverified matches are shown.";
    default: return "The Aftercare listing service is temporarily unavailable. Your filters are preserved; this is a connection error, not zero matches.";
  }
}
