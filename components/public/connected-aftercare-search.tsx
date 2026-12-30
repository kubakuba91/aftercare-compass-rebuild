import { ConfirmSearchState } from "./confirm-search-state";
import { SearchTracker } from "@/components/search-insights/search-tracker";
import { makeObservation, signObservation, trackingConfigured } from "@/lib/search-tracking/observation";
import { ConnectedResultsMap } from "./connected-results-map";
import Link from "next/link";
import { Check, House, MapPin, Phone, Mail, Pill, CreditCard } from "lucide-react";
import {
  loadConnectedAftercareSearch, connectionErrorMessage, queryValue, queryValues,
  type SearchQuery
} from "@/lib/marci/aftercare-client";
import { parseSearchLocation } from "@/lib/search-location";
import { searchMatchReasons } from "@/lib/marci/search";
import { searchSummary } from "@/lib/search-summary";
import { removeSearchFilterHref } from "@/lib/search-filter-chips";
import { populationOptions, matOptions } from "@/lib/sober-living-onboarding";
import { defaultSearchFilterSetting } from "@/lib/search-filter-settings";
import { normalizePhoneNumber } from "@/lib/phone";
import { PublicSearchHeader } from "./public-search-header";
import { EditableSearchChip } from "./editable-search-chip";
import { Card } from "@/components/ui/card";
import { Tag } from "@/components/ui/tag";
import { AdaptiveProfileImage } from "./adaptive-profile-image";
import { profilePlaceholderAlt, profilePlaceholderImage } from "@/lib/public-profile-placeholder";

function searchHref(query: SearchQuery, cursor: string | null) {
  const params = new URLSearchParams();
  for (const [key, raw] of Object.entries(query)) {
    if (["page", "selected", "cursor"].includes(key)) continue;
    for (const value of Array.isArray(raw) ? raw : raw ? [raw] : []) params.append(key, value);
  }
  if (cursor) params.set("cursor", cursor);
  return `/search?${params}`;
}

export async function ConnectedAftercareSearch({ query }: { query: SearchQuery }) {
  const { filters, response, error, params } = await loadConnectedAftercareSearch(query);
  const selected = queryValue(query, "selected");
  const q = queryValue(query, "q");
  const structuredLocation = queryValue(query, "searchLocation");
  const structuredKeywords = queryValue(query, "searchKeywords");
  const location = parseSearchLocation(structuredLocation || q);
  const population = queryValues(query, "population");
  const mat = queryValues(query, "mat");
  const insuranceAny = queryValue(query, "insuranceAny") === "yes";
  const insuranceSelected = insuranceAny || queryValues(query, "insurance").length > 0;
  const matAny = queryValue(query, "matAny") === "yes";
  const maxPriceText = queryValue(query, "maxPrice");
  const maxPrice = /^\d+$/.test(maxPriceText) ? Number(maxPriceText) : undefined;
  const chips: Array<{ filterKey: string; value: string; label: string; options?: string[] }> = [];
  if (structuredLocation && structuredKeywords) {
    chips.push({ filterKey: "searchLocation", value: structuredLocation, label: `Location: ${structuredLocation}` });
    chips.push({ filterKey: "searchKeywords", value: structuredKeywords, label: `Program name: ${structuredKeywords}` });
  } else if (q) chips.push({ filterKey: "q", value: q, label: `${location ? "Location" : "Search"}: ${q}` });
  chips.push({ filterKey: "type", value: queryValue(query, "type") || "sober_living", label: `Program: ${queryValue(query, "type") === "continued_care" ? "Continued care" : "Sober living"}`, options: ["sober_living", "continued_care"] });
  for (const [key, label, options] of [
    ["population", "Population", filters?.population || [...populationOptions]],
    ["mat", "MAT", filters?.mat || [...matOptions]],
    ["levelOfCare", "Level of care", filters?.levelOfCare],
    ["amenity", "Amenity", filters?.amenity], ["insurance", "Insurance", filters?.insurance]
  ] as const) for (const value of queryValues(query, key)) chips.push({ filterKey: key, value, label: `${label}: ${value}`, options });
  if (insuranceAny) chips.push({ filterKey: "insuranceAny", value: "yes", label: "Insurance accepted" });
  if (matAny) chips.push({ filterKey: "matAny", value: "yes", label: queryValue(query, "type") === "continued_care" ? "MAT Offered" : "MAT Accepted", options: filters?.mat || [...matOptions] });
  if (maxPriceText) chips.push({ filterKey: "maxPrice", value: maxPriceText, label: `Max: $${maxPriceText}/week` });
  if (queryValue(query, "availability") === "available") chips.push({ filterKey: "availability", value: "available", label: "Reported available", options: ["available"] });
  // Preserve and expose unsupported filters so people can remove them instead
  // of silently broadening the request to fit the connector.
  for (const key of ["specialty", "minPrice", "radius", "duration", "clinicalFocus", "verified", "delivery", "virtualState"]) {
    for (const value of queryValues(query, key)) chips.push({ filterKey: key, value, label: `${key}: ${value}` });
  }

  let tracking: { token: string; observation: ReturnType<typeof makeObservation> } | null = null;
  try { if (trackingConfigured()) { const observation = makeObservation(query, filters || undefined, response?.data, Boolean(response?.pagination.nextCursor), error?.code); tracking = { token: signObservation(observation), observation }; } } catch { /* Tracking must never prevent searching. */ }
  return <>
    {tracking ? <SearchTracker token={tracking.token} observation={tracking.observation} /> : null}
    <PublicSearchHeader
      searchText={queryValue(query, "marciNotice") ? undefined : searchSummary(query)}
      activeFilters={chips.some(chip => chip.filterKey !== "type") ? <nav aria-label="Active search filters">
        {chips.filter(chip => chip.filterKey !== "type").map(chip => <EditableSearchChip key={`${chip.filterKey}-${chip.value}`} {...chip} query={query} href={removeSearchFilterHref(query, chip.filterKey, chip.filterKey === "q" ? undefined : chip.value)} />)}
        <Link className="focus-ring rounded px-2 py-1 text-sm font-medium text-primary underline" href={`/search?type=${queryValue(query, "type") || "sober_living"}`}>Clear all</Link>
      </nav> : null}
      readOnlyConnector
      manualSearch={queryValue(query, "manual") === "1"}
      insuranceAny={insuranceAny}
      parsedQuery={queryValue(query, "marciNotice") ? undefined : queryValue(query, "parsedQ")}
      parserVersion={queryValue(query, "parseVersion")}
      searchLocation={structuredLocation} searchKeywords={structuredKeywords}
      marci={queryValue(query, "marci") === "1"}
      defaultLocation={q} defaultType={queryValue(query, "type") || "sober_living"}
      showFilters={queryValue(query, "filters") === "1"}
      clearHref="/search?type=sober_living"
      population={population} populationOptions={filters?.population || [...populationOptions]}
      mat={mat} matAny={matAny} matOptions={filters?.mat || [...matOptions]}
      amenities={queryValues(query, "amenity")} amenityOptions={filters?.amenity || []}
      insurance={queryValues(query, "insurance")} insuranceOptions={filters?.insurance || []}
      levelsOfCare={queryValues(query, "levelOfCare")} levelOfCareOptions={filters?.levelOfCare || []}
      maxPrice={maxPrice} defaultAvailability={queryValue(query, "availability")}
      searchFilterSettings={[defaultSearchFilterSetting("population"), defaultSearchFilterSetting("price")]}
    />
    <main className="bg-[#f4f3ef]">
      <div className="shell py-8">
        {queryValue(query, "marciNotice") === "state" && queryValue(query, "confirmCity") ? <ConfirmSearchState city={queryValue(query, "confirmCity")} query={query} /> : error ? <div role="alert"><Card className="border-amber-200 bg-amber-50">
          <h1 className="text-xl font-semibold">{error.code === "interpretation_unavailable" ? "Search is temporarily unavailable" : error.code === "unsupported" ? "Let’s adjust your search" : error.code === "scope" ? "Search within the connected area" : "Listing connection needs attention"}</h1>
          <p className="mt-2 text-sm leading-6">{connectionErrorMessage(error)}</p>
          {error.code === "interpretation_unavailable" ? <Link className="mt-3 inline-block font-medium underline" href={removeSearchFilterHref({ ...query, manual: "1", q: undefined, parsedQ: undefined, searchLocation: undefined, searchKeywords: undefined, filters: "1" }, "marciNotice")}>Choose filters instead</Link> : null}
          {error.code === "unsupported" ? <Link className="mt-3 inline-block font-medium underline" href={removeSearchFilterHref({ ...query, filters: "1" }, "marciNotice")}>Adjust filters</Link> : null}
        </Card></div> : null}
        {response && queryValue(query, "marciNotice") !== "state" ? <>
          <div className="mb-4">
            <h1 className="text-2xl font-semibold">{response.data.length} {response.data.length === 1 ? "listing" : "listings"} on this page</h1>
          </div>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(360px,1fr)] lg:items-start">
          <div className="grid min-w-0 gap-4">
            {response.data.map((listing, index) => {
              const reasons = searchMatchReasons({
                type: listing.type, publicCity: listing.location.city, publicState: listing.location.state,
                populationServedOptions: listing.population, matAccepted: listing.matAccepted, pricePerWeek: listing.pricePerWeek
              }, { type: queryValue(query, "type") || "sober_living", location: location ? q : undefined, population, mat, matAny, maxPrice });
              for (const value of listing.insuranceAccepted.filter(value => params?.getAll("insurance").includes(value))) reasons.push(`Reports accepting ${value}`);
              for (const value of listing.amenities.filter(value => params?.getAll("amenity").includes(value))) reasons.push(`Offers ${value}`);
              for (const value of listing.levelsOfCare.filter(value => params?.getAll("levelOfCare").includes(value))) reasons.push(`Offers ${value}`);
              const phone = normalizePhoneNumber(listing.contact.phone || "");
              const medications = listing.matAccepted.filter(value => (matOptions as readonly string[]).includes(value));
              const populationSummary = Array.from(new Set([...listing.population, ...listing.specialtyPopulations]
                .map(value => value.trim()).filter(Boolean)))
                .map(value => value === "Adults (18+)" ? "Adults 18+" : value).join(" · ");
              return <Card key={listing.slug} id={`listing-${listing.slug}`} className={`search-result-card relative scroll-mt-24 overflow-hidden p-0${selected === listing.slug ? " ring-2 ring-primary ring-offset-2" : ""}`}>
                <div className="search-result-layout">
                  <div className="search-result-photo">
                    <div className="absolute inset-0">
                      <AdaptiveProfileImage
                        alt={profilePlaceholderAlt(listing.type)}
                        sizes="(max-width: 540px) 100vw, 25vw"
                        src={profilePlaceholderImage(listing.type)}
                      />
                      <div className="absolute left-3 top-3 rounded-full bg-white/90 px-2 py-1 text-xs font-semibold">{index + 1}</div>
                    </div>
                  </div>
                  <div className="search-result-body">
                    <div className="search-result-heading">
                      <div className="search-result-heading-main">
                        <div className="search-result-title-row">
                          <a className="search-result-title" data-search-action="profile_opened" data-search-listing={listing.slug} href={listing.profileUrl}><h2>{listing.name}</h2></a>
                        </div>
                        {populationSummary ? <p className="text-sm text-muted-foreground">{populationSummary}</p> : null}
                        <p className="search-result-location"><MapPin size={15} aria-hidden="true" />{[listing.location.city, listing.location.state].filter(Boolean).join(", ")}</p>
                      </div>
                      {listing.pricePerWeek !== null ? <div className="search-result-price"><p className="search-result-price-main">${listing.pricePerWeek}<small>/week</small></p></div> : null}
                    </div>
                    <div className="search-result-details">
                      {listing.levelsOfCare.length || listing.insuranceAccepted.length || medications.length ? <div className="flex flex-wrap gap-2">
                        {listing.levelsOfCare.slice(0, 2).map(value => <Tag key={value}><House size={14} aria-hidden="true" />{value}</Tag>)}
                        {listing.insuranceAccepted.slice(0, 2).map(value => <Tag key={value}><CreditCard size={14} aria-hidden="true" />{value}</Tag>)}
                        {medications.length ? <Tag><Pill size={14} aria-hidden="true" /><span title={medications.join(" · ")}>MAT accepted</span></Tag> : null}
                      </div> : null}
                      {reasons.length ? <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-950"><p className="font-semibold">Why this matches</p>
                        <ul className="mt-1 grid gap-1">{reasons.map(reason => <li key={reason} className="flex gap-2"><Check size={15} aria-hidden="true" className="mt-0.5 shrink-0" />{reason}</li>)}</ul>
                      </div> : null}
                      {listing.description ? <p className="search-result-description">{listing.description}</p> : null}
                      {listing.amenities.length ? <div className="search-result-amenities">{listing.amenities.slice(0, 3).map(value => <Tag key={value} variant="tertiary">{value}</Tag>)}{listing.amenities.length > 3 ? <Tag variant="tertiary">+{listing.amenities.length - 3} more</Tag> : null}</div> : null}
                    </div>
                    <div className="search-result-footer">
                      <div className="flex flex-wrap gap-2">
                        {phone ? <a className="search-result-call focus-ring" data-search-action="call_clicked" data-search-listing={listing.slug} href={`tel:${phone}`} aria-label={`Call ${listing.name} for availability`}><Phone size={16} aria-hidden="true" />Call for availability</a> : null}
                        <a className="ac-contact-button focus-ring relative z-10" data-search-action="contact_clicked" data-search-listing={listing.slug} href={`${listing.profileUrl}#contact`}><Mail size={16} aria-hidden="true" />Contact this program</a>
                      </div>
                    </div>
                  </div>
                </div>
              </Card>;
            })}
            {!response.data.length ? <Card><h2 className="text-xl font-semibold">{response.pagination.nextCursor ? "No matches on this page" : insuranceAny ? "No listings report accepting insurance for your search" : insuranceSelected ? "No listings report accepting this insurance for your search" : "No listings returned for these filters"}</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{response.pagination.nextCursor ? "There are more records to check. Continue to the next page with the same filters." : insuranceSelected ? "Some programs haven’t shared their insurance details. Try another location, or remove the insurance filter to see more options. Confirm coverage for your plan directly with the program." : "No homes were returned by the connected directory for this search. This is not proof that no suitable home exists. Edit a filter to try another search; requirements stay in place until you change them."}</p>
              {insuranceSelected ? <Link className="focus-ring mt-3 inline-block font-medium underline" href={removeSearchFilterHref({ ...query, insurance: undefined, insuranceAny: undefined }, "insurance")}>Show listings without the insurance filter</Link> : null}
            </Card> : null}
          </div>
          <ConnectedResultsMap selected={selected} listings={response.data.map((listing, index) => {
            const params = new URLSearchParams(searchHref(query, queryValue(query, "cursor") || null).split("?")[1]);
            params.set("selected", listing.slug);
            return { slug: listing.slug, name: listing.name, number: index + 1, mapLocation: listing.mapLocation || null, virtualOnly: listing.delivery.virtualOnly, selectionHref: `/search?${params}` };
          })} />
          </div>
          <nav aria-label="Listing pages" className="mt-6 flex flex-wrap items-center gap-4">
            {response.pagination.nextCursor ? <Link className="focus-ring ac-button ac-button--primary" href={searchHref(query, response.pagination.nextCursor)}>Next page of listings</Link> : null}
            {queryValue(query, "cursor") ? <Link className="focus-ring text-sm font-medium underline" href={searchHref(query, null)}>Back to first page</Link> : null}
          </nav>
        </> : null}
      </div>
    </main>
  </>;
}
