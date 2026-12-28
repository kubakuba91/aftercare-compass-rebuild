import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { parseSearchLocation } from "../search-location";
import {
  queryValue,
  queryValues,
  type AftercareFilters,
  type SearchQuery,
} from "../marci/aftercare-client";
import { observationSchema, type SearchObservation } from "./contract";

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export function trackingReviewAllowed() {
  return (
    process.env.MARCI_REVIEW_MODE === "true" &&
    (process.env.NODE_ENV !== "production" ||
      process.env.VERCEL_ENV === "preview")
  );
}
export function trackingConfigured() {
  if (
    !trackingReviewAllowed() ||
    (process.env.PATHOS_SEARCH_WRITE_KEY?.length || 0) < 32 ||
    (process.env.PATHOS_SEARCH_SIGNING_KEY?.length || 0) < 32
  )
    return false;
  try {
    const url = new URL(process.env.PATHOS_SEARCH_URL || "");
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname === "/"
    );
  } catch {
    return false;
  }
}
export function makeObservation(
  query: SearchQuery,
  filters: AftercareFilters | undefined,
  rows: { slug: string; location?: { city: string | null } }[] | undefined,
  moreResults: boolean,
  error: string | undefined,
): SearchObservation {
  const location = parseSearchLocation(
    queryValue(query, "searchLocation") || queryValue(query, "q"),
  );
  const allowed = (key: keyof AftercareFilters) =>
    queryValues(query, key)
      .filter((value) => filters?.[key].includes(value))
      .slice(0, 10);
  const price = queryValue(query, "maxPrice");
  const criteria = {
    type:
      queryValue(query, "type") === "continued_care"
        ? ("continued_care" as const)
        : ("sober_living" as const),
    state: location?.state.code || "",
    city: location?.city
      ? rows?.find(
          (row) =>
            row.location?.city?.toLowerCase() === location.city?.toLowerCase(),
        )?.location?.city || ""
      : "",
    population: allowed("population"),
    mat: allowed("mat"),
    matAny: queryValue(query, "matAny") === "yes",
    insurance: allowed("insurance"),
    insuranceAny: queryValue(query, "insuranceAny") === "yes",
    amenity: allowed("amenity"),
    levelOfCare: allowed("levelOfCare"),
    maxPrice:
      /^\d+$/.test(price) && Number(price) <= 100000 ? Number(price) : null,
    availability: queryValue(query, "availability") === "available",
    namedProgram: Boolean(queryValue(query, "searchKeywords")),
  };
  // No raw query, provider name, narrative, IP, user ID, phone or URL is stored.
  const fingerprint = hash(JSON.stringify(criteria));
  return observationSchema.parse({
    version: 1,
    fingerprint,
    page: hash(
      JSON.stringify([
        queryValue(query, "cursor"),
        error || "none",
        rows?.map((row) => row.slug),
      ]),
    ),
    criteria,
    resultCount: rows ? rows.length : null,
    moreResults,
    error: !error
      ? "none"
      : error === "interpretation_unavailable"
        ? "interpretation"
        : error === "unsupported"
          ? "clarification"
          : "listings",
    listings: rows?.map((row) => row.slug) || [],
    expires: Math.floor(Date.now() / 1000) + 3600,
  });
}
export function signObservation(
  value: SearchObservation,
  secret = process.env.PATHOS_SEARCH_SIGNING_KEY || "",
) {
  if (secret.length < 32) throw new Error("Tracking signing key unavailable");
  const body = Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}
export function verifyObservation(
  token: string,
  secret = process.env.PATHOS_SEARCH_SIGNING_KEY || "",
  now = Date.now(),
) {
  if (secret.length < 32) throw new Error("Tracking unavailable");
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra) throw new Error("Invalid observation");
  const expected = createHmac("sha256", secret).update(body).digest();
  const supplied = Buffer.from(signature, "base64url");
  if (
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  )
    throw new Error("Invalid observation");
  const value = observationSchema.parse(
    JSON.parse(Buffer.from(body, "base64url").toString()),
  );
  if (value.expires * 1000 < now || value.expires * 1000 > now + 3700000)
    throw new Error("Expired observation");
  return value;
}
