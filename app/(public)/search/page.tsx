import {groupResults} from "@/lib/public-organizations";
import {directoryIndex} from "@/lib/directory-index";
import {OrganizationResult,LocationMatches} from "@/components/public/organization-result";
import { isInsuranceCoverage, insuranceOptionsForSelection } from "@/lib/marci/vocabulary";
import { normalizeConnectedSearchQuery } from "@/lib/marci/normalize-query";
import { redirect } from "next/navigation";
import { hasDatabaseConfig } from "@/lib/database-status";
import { isConnectedAftercareSearchEnabled } from "@/lib/marci/aftercare-client";
import { ConnectedAftercareSearch } from "@/components/public/connected-aftercare-search";
import { EditableSearchChip } from "@/components/public/editable-search-chip";
import { searchMatchReasons } from "@/lib/marci/search";
import { searchSummary } from "@/lib/search-summary";
import { matOptions as knownMatOptions } from "@/lib/sober-living-onboarding";
import {OrganizationLink,affiliationSelect} from "@/components/public/organization-link";
import { populationLabels, populationFilterValues } from "@/lib/population-labels";
import { ContactProgramDialog } from "@/components/public/contact-program-dialog";
import { removeSearchFilterHref } from "@/lib/search-filter-chips";
import { parseSearchLocation, searchLocationWhere } from "@/lib/search-location";
import { virtualStates, isVirtualOnly, coverageLabel, virtualSearchSelection } from "@/lib/virtual-care";
import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { Prisma, ProfileOwnershipStatus, ProfileType, Role, SubscriptionStatus } from "@prisma/client";
import { normalizePhoneNumber } from "@/lib/phone";
import { MapPin, Phone, House, CreditCard, Pill, Wifi, Zap, Armchair, Bus, WashingMachine, BedDouble, Check } from "lucide-react";
import { notFound } from "next/navigation";
import { searchMetadata } from "@/lib/search-metadata";
import { SEARCH_PAGE_SIZE, searchPage, searchPageHref, searchPagesKey, type SearchQuery } from "@/lib/search-pagination";
import { FavoriteListingButton } from "@/components/public/favorite-listing-button";
import { AdaptiveProfileImage } from "@/components/public/adaptive-profile-image";
import { LoadMoreListings, PaginatedLocationMap } from "@/components/public/load-more-listings";
import { SearchSortDropdown } from "@/components/public/search-sort-dropdown";
import { rankRecommendedProfiles } from "@/lib/search-ranking";
import { normalizeSearchSort, searchSortOrder } from "@/lib/search-sort";
import { PublicSearchHeader } from "@/components/public/public-search-header";
import { TrustBadge } from "@/components/public/trust-badge";
import { Badge } from "@/components/ui/badge";
import { Tag } from "@/components/ui/tag";
import { Card } from "@/components/ui/card";
import { hasValidClerkRuntimeConfig } from "@/lib/clerk-config";
import { canDisplayVerifiedBadge, canUseLiveAvailability, canSubmitReferrals, canReceiveDirectReferrals } from "@/lib/feature-gates";
import { geocodeSearchQuery } from "@/lib/geocoding";
import { profileOptionCategories, profileOptionCategoryKeys, type ProfileOptionCategory, getActiveProfileOptionValues } from "@/lib/profile-options";
import { defaultSearchFilterSetting, searchFilterKeys, getSearchFilterSettings } from "@/lib/search-filter-settings";
import { prisma } from "@/lib/prisma";
import { approximatePublicPoint, milesBetween, searchCenterFromQuery } from "@/lib/public-location";
import { profilePlaceholderAlt, profilePlaceholderImage } from "@/lib/public-profile-placeholder";
import { richTextToPlainText } from "@/lib/rich-text";
import { continuedCareDurationOptions } from "@/lib/continued-care-onboarding";
import { averageLengthOptions } from "@/lib/sober-living-onboarding";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata({searchParams}: {searchParams: Promise<SearchQuery>}) {
  return searchMetadata(await searchParams);
}



function availabilityText(profile: {
  type: string;
  bedsAvailable: number | null;
  acceptingNewPatients: boolean | null;
}, canShowLiveAvailability = true) {
  if (profile.type === "sober_living") {
    return canShowLiveAvailability && profile.bedsAvailable && profile.bedsAvailable > 0
      ? "Available now"
      : "Call for availability";
  }

  return profile.acceptingNewPatients ? "Accepting patients" : "Call for availability";
}

function amenityIcon(label: string) {
  if (/wi-?fi|internet/i.test(label)) return Wifi;
  if (/utilities/i.test(label)) return Zap;
  if (/furnish/i.test(label)) return Armchair;
  if (/transport/i.test(label)) return Bus;
  if (/laundry|washer/i.test(label)) return WashingMachine;
  if (/room|bed/i.test(label)) return BedDouble;
  return Check;
}

function compactItems(values: Array<string | null | undefined>, limit: number) {
  const items = Array.from(new Set(values.filter((value): value is string => Boolean(value))));
  const visible = items.slice(0, limit);
  const hiddenCount = Math.max(items.length - visible.length, 0);

  return { visible, hiddenCount };
}

function formatPricePerWeek(value: number | null) {
  if (value === null) {
    return null;
  }

  return `$${value}/week`;
}

function formatMoveInCost(value: string | null) {
  const text = value?.trim();

  if (!text) {
    return null;
  }

  const amount = text.match(/\d[\d,]*/)?.[0];

  return amount ? `$${amount} Move-in fee` : `${text} Move-in fee`;
}

function valuesFromQuery(value: string | string[] | undefined) {
  if (!value) {
    return [];
  }

  return Array.isArray(value) ? value.filter(Boolean) : [value].filter(Boolean);
}

function firstFromQuery(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function numberFromQuery(value: string | string[] | undefined) {
  const raw = firstFromQuery(value);

  if (!raw) {
    return undefined;
  }

  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export default async function SearchPage({
  searchParams
}: {
  searchParams: Promise<{
    delivery?: string;
    virtualState?: string;
    marci?: string;
    manual?: string;
    marciMode?: string;
    marciNotice?: string;
    cursor?: string;
    matAny?: string;
    insuranceAny?: string;
    searchLocation?: string;
    searchKeywords?: string;
    searchSummary?: string;
    criteriaQuery?: string;
    parsedQ?: string;
    parseVersion?: string;
    q?: string | string[];
    type?: string | string[];
    population?: string | string[];
    specialty?: string | string[];
    minPrice?: string | string[];
    maxPrice?: string | string[];
    radius?: string | string[];
    duration?: string | string[];
    amenity?: string | string[];
    mat?: string | string[];
    levelOfCare?: string | string[];
    clinicalFocus?: string | string[];
    insurance?: string | string[];
    verified?: string | string[];
    availability?: string | string[];
    filters?: string | string[];
    selected?: string | string[];
    page?: string | string[];
    sort?: string | string[];
  }>;
}) {
  const query = await searchParams;
  // The explicit local API mode never initializes a database read, including
  // auth/favorites/options. Production keeps its existing search data path.
  if (isConnectedAftercareSearchEnabled()) {
    const normalized = await normalizeConnectedSearchQuery(query);
    if (normalized) redirect(normalized);
    return <ConnectedAftercareSearch query={query} />;
  }
  if (process.env.MARCI_SEARCH_ENABLED === "true" && (query.marci === "1" || query.searchSummary !== undefined) && query.manual !== "1") {
    const normalized = await normalizeConnectedSearchQuery(query);
    if (normalized) redirect(normalized);
  }
  const session = hasValidClerkRuntimeConfig() ? await auth() : { userId: null };
  const localWithoutData = process.env.NODE_ENV === "development" && !hasDatabaseConfig();
  const appUser = session.userId && !localWithoutData
    ? await prisma.user.findUnique({
        where: { clerkUserId: session.userId },
        select: {
          id: true,
          orgId: true,
          firstName: true, lastName: true, email: true, phone: true,
          role: true,
          organization: { select: { name: true, phone: true, type: true, trialEndsAt: true, subscriptionPlan: true, subscriptionStatus: true } },
          favorites: {
            select: { profileId: true }
          }
        }
      })
    : null;
  const isSignedIn = Boolean(session.userId);
  const canFavorite =
    appUser?.role === Role.referent_admin || appUser?.role === Role.referent_manager;
  const favoriteProfileIds = new Set(appUser?.favorites.map((favorite) => favorite.profileId) ?? []);
  const q = firstFromQuery(query.q)?.trim() || "";
  const locationText = firstFromQuery(query.searchLocation)?.trim() || q;
  const searchLocation = parseSearchLocation(locationText);
  const searchKeywords = firstFromQuery(query.searchKeywords)?.trim() || "";
  const rawType = firstFromQuery(query.type);
  const type = rawType === "continued_care" ? "continued_care" : "sober_living";
  const [profileOptions, searchFilterSettings] = await Promise.all([
    localWithoutData ? Promise.resolve(Object.fromEntries(profileOptionCategoryKeys().map(key => [key, [...profileOptionCategories[key].defaults]])) as Record<ProfileOptionCategory, string[]>) : getActiveProfileOptionValues(type),
    localWithoutData ? Promise.resolve(searchFilterKeys().map(key => defaultSearchFilterSetting(key))) : getSearchFilterSettings({ includeInactive: false, profileType: type })
  ]);
  const searchFilterByKey = new Map(searchFilterSettings.map((setting) => [setting.key, setting]));
  const populationSetting = searchFilterByKey.get("population");
  const selectedPopulations = populationLabels(valuesFromQuery(query.population)).filter((value) =>
    populationLabels(profileOptions.populationServed).includes(value)
  );
  const population = populationSetting
    ? populationSetting.selectionMode === "multiple" ? selectedPopulations : selectedPopulations.slice(0, 1)
    : [];
  const specialty = valuesFromQuery(query.specialty).filter((value) =>
    profileOptions.specialtyPopulations.includes(value)
  );
  const priceFilterEnabled = searchFilterByKey.has("price") && type === "sober_living";
  const minPrice = priceFilterEnabled ? numberFromQuery(query.minPrice) : undefined;
  const maxPrice = priceFilterEnabled ? numberFromQuery(query.maxPrice) : undefined;
  const selection = virtualSearchSelection(query.delivery, query.virtualState);
  query.delivery = selection.delivery;
  query.virtualState = selection.virtualState;
  const virtualSearch = selection.virtualSearch;
  const requestedRadiusMiles = numberFromQuery(query.radius);
  const radiusMiles = !(searchLocation && !searchLocation.city) && !virtualSearch && searchFilterByKey.has("distance") && requestedRadiusMiles !== undefined && requestedRadiusMiles > 0
    ? requestedRadiusMiles
    : undefined;
  const durationOptions = type === "continued_care" ? continuedCareDurationOptions : averageLengthOptions;
  const durationSetting = searchFilterByKey.get("duration");
  const requestedDurations = valuesFromQuery(query.duration).filter((value) =>
    durationOptions.some((option) => option === value)
  );
  const durations = durationSetting
    ? durationSetting.selectionMode === "multiple" ? requestedDurations : requestedDurations.slice(0, 1)
    : [];
  const amenities = valuesFromQuery(query.amenity).filter(value => profileOptions.amenities.includes(value));
  const matAny = query.matAny === "yes";
  let needsClarification = query.marciNotice === "clarify" || query.marciNotice === "unavailable" || (type !== "continued_care" && Boolean(query.delivery || query.virtualState));
  const mat = valuesFromQuery(query.mat).filter((value) => profileOptions.matAccepted.includes(value));
  // A parsed requirement must never disappear because an administrator disabled
  // a filter or a supported option changed after interpretation.
  if (query.marci === "1" && (
    valuesFromQuery(query.population).length !== population.length ||
    valuesFromQuery(query.mat).length !== mat.length ||
    valuesFromQuery(query.specialty).length !== specialty.length ||
    valuesFromQuery(query.duration).length !== durations.length ||
    query.minPrice !== undefined && minPrice === undefined ||
    query.maxPrice !== undefined && maxPrice === undefined
  )) needsClarification = true;
  const levelsOfCare = valuesFromQuery(query.levelOfCare).filter(value => profileOptions.levelsOfCare.includes(value));
  const clinicalFocus = type === "continued_care" ? valuesFromQuery(query.clinicalFocus).filter((value) =>
    profileOptions.clinicalFocus.includes(value)
  ) : [];
  const selectedInsurance = valuesFromQuery(query.insurance);
  const insuranceAny = query.insuranceAny === "yes" && !selectedInsurance.length;
  const insurance = insuranceAny ? profileOptions.insuranceAccepted.filter(isInsuranceCoverage)
    : [...new Set(selectedInsurance.flatMap(value => insuranceOptionsForSelection(value, profileOptions.insuranceAccepted)))];
  if (query.marci === "1" && (
    valuesFromQuery(query.amenity).length !== amenities.length ||
    valuesFromQuery(query.levelOfCare).length !== levelsOfCare.length ||
    valuesFromQuery(query.clinicalFocus).length !== clinicalFocus.length ||
    selectedInsurance.some(value => !insuranceOptionsForSelection(value, profileOptions.insuranceAccepted).length) ||
    insuranceAny && !insurance.length
  )) needsClarification = true;
  const verified = firstFromQuery(query.verified) === "yes";
  const availability = firstFromQuery(query.availability) === "available" ? "available" : "";
  const showFilters = firstFromQuery(query.filters) === "1";
  const selectedListingId = firstFromQuery(query.selected);
  const page = searchPage(query.page);
  const offset = (page - 1) * SEARCH_PAGE_SIZE;
  const radiusCenter = radiusMiles ? searchCenterFromQuery(q) ?? await geocodeSearchQuery(q) : null;
  const canSortByDistance = Boolean(radiusMiles && radiusCenter && !query.virtualState);
  const sort = normalizeSearchSort(firstFromQuery(query.sort), canSortByDistance);

  function selectedListingHref(profileId: string) {
    const params = new URLSearchParams();

    for (const [key, value] of Object.entries(query)) {
      if (key === "selected") {
        continue;
      }

      for (const item of valuesFromQuery(value)) {
        params.append(key, item);
      }
    }

    params.set("selected", profileId);

    return `/search?${params.toString()}#listing-${profileId}`;
  }

  const pageHref = (nextPage: number) => searchPageHref(query, nextPage);
  const pagesKey = searchPagesKey(query);

  const andFilters: Prisma.AftercareProfileWhereInput[] = [{ status: "published" }];

  if (type) {
    andFilters.push({ type: type as ProfileType });
  }

  if (population.length) {
    andFilters.push({ populationServedOptions: { hasSome: populationFilterValues(population, profileOptions.populationServed) } });
  }

  if (specialty.length) {
    andFilters.push({ specialtyPopulations: { hasSome: specialty } });
  }

  if (durations.length) {
    andFilters.push({ averageLengthOfStay: { in: durations } });
  }

  if (amenities.length) {
    andFilters.push({ amenities: { hasSome: amenities } });
  }

  if (needsClarification) andFilters.push({ id: { in: [] } });
  if (matAny) andFilters.push({ matAccepted: { hasSome: [...knownMatOptions] } });

  if (mat.length) {
    andFilters.push({ matAccepted: { hasSome: mat } });
  }

  if (levelsOfCare.length) {
    andFilters.push({ levelsOfCare: { hasSome: levelsOfCare } });
  }

  if (clinicalFocus.length) {
    andFilters.push({ clinicalFocus: { hasSome: clinicalFocus } });
  }

  if (insurance.length) {
    andFilters.push({ insuranceAccepted: { hasSome: insurance } });
  }

  if (verified) {
    andFilters.push({
      verificationTier: { gt: 1 },
      ownershipStatus: ProfileOwnershipStatus.claimed,
      organization: {
        subscriptionPlan: { in: ["verified", "network", "virtual_basic", "virtual_growth", "virtual_network"] },
        subscriptionStatus: { in: [SubscriptionStatus.active, SubscriptionStatus.trialing] }
      }
    });
  }

  if (minPrice !== undefined || maxPrice !== undefined) {
    andFilters.push({
      pricePerWeek: {
        ...(minPrice !== undefined ? { gte: minPrice } : {}),
        ...(maxPrice !== undefined ? { lte: maxPrice } : {})
      }
    });
  }

  if (availability) {
    andFilters.push({
      OR: [
        { type: ProfileType.sober_living, bedsAvailable: { gt: 0 } },
        { type: ProfileType.continued_care, acceptingNewPatients: true }
      ]
    });
  }

  const matchedVirtualState = parseSearchLocation(query.virtualState || q)?.state.coverage;
  const appliedLocation = !radiusCenter && !query.virtualState ? searchLocation : null;
  const filterChips: Array<{ label: string; href: string; filterKey: string; value: string }> = [];
  const addChip = (key: string, label: string, value?: string) => filterChips.push({ label, filterKey: key, value: value ?? firstFromQuery(query[key as keyof typeof query]) ?? "", href: removeSearchFilterHref(query, key, value) });
  if (appliedLocation) addChip(query.searchLocation ? "searchLocation" : "q", `Location: ${locationText}`);
  else if (q && !query.virtualState && !searchKeywords) addChip("q", `Search: ${q}`);
  if (searchKeywords) addChip("searchKeywords", `Program name: ${searchKeywords}`);
  for (const [key, label, values] of [
    ["population", "Population", population], ["specialty", "Specialty", specialty],
    ["duration", "Duration", durations], ["amenity", "Amenity", amenities],
    ["mat", "MAT", mat], ["levelOfCare", "Level of care", levelsOfCare],
    ["clinicalFocus", "Clinical focus", clinicalFocus], ["insurance", "Insurance", selectedInsurance]
  ] as const) for (const value of values) addChip(key, `${label}: ${value}`, value);
  // Keep incompatible preferences removable when switching program categories.
  for (const key of ["population", "specialty", "duration", "amenity", "mat", "levelOfCare", "clinicalFocus"] as const) {
    for (const value of valuesFromQuery(query[key])) if (!filterChips.some(chip => chip.filterKey === key && chip.value === value)) addChip(key, `Review: ${value}`, value);
  }
  if (query.minPrice !== undefined && minPrice === undefined) addChip("minPrice", `Review min: $${firstFromQuery(query.minPrice)}/week`);
  if (query.maxPrice !== undefined && maxPrice === undefined) addChip("maxPrice", `Review max: $${firstFromQuery(query.maxPrice)}/week`);
  if (query.marci === "1") addChip("type", `Program: ${type === "sober_living" ? "Sober living" : "Continued care"}`);
  if (matAny) addChip("matAny", type === "continued_care" ? "MAT Offered" : "MAT Accepted");
  if (insuranceAny) addChip("insuranceAny", "Insurance accepted", "yes");
  if (minPrice !== undefined) addChip("minPrice", `Min: $${minPrice}/week`);
  if (maxPrice !== undefined) addChip("maxPrice", `Max: $${maxPrice}/week`);
  if (radiusMiles) addChip("radius", `Within ${radiusMiles} mi`);
  if (verified) addChip("verified", "Verified only");
  if (availability) addChip("availability", "Available now");
  if (query.delivery) addChip("delivery", query.delivery === "virtual" ? "Virtual only" : "In person");
  if (query.virtualState) addChip("virtualState", `Serves: ${query.virtualState}`);
  // Once a radius has a geographic center, the distance check is the location
  // filter. Keeping the text-location predicate here would exclude valid nearby
  // listings in neighboring cities before their distance can be calculated.
  const keyword = appliedLocation ? searchKeywords : q;
  const matchingOrganizations = keyword && !localWithoutData
    ? (await directoryIndex()).filter(d => d.displayName.toLowerCase().includes(keyword.toLowerCase())).map(d => d.orgId)
    : [];
  if (q && !radiusCenter && !query.virtualState) {
    andFilters.push(appliedLocation ? searchLocationWhere(appliedLocation) : {
      OR: [
        { orgId: { in: matchingOrganizations } },
        { programName: { contains: q, mode: Prisma.QueryMode.insensitive } },
        { publicCity: { contains: q, mode: Prisma.QueryMode.insensitive } },
        { publicState: { contains: q, mode: Prisma.QueryMode.insensitive } },
        { description: { contains: q, mode: Prisma.QueryMode.insensitive } },
        ...(matchedVirtualState ? [{ telehealthMode: "Virtual only", statesServed: { has: matchedVirtualState } }] : [])
      ]
    });
  }

  if (searchKeywords && appliedLocation) andFilters.push({ OR: [
    { orgId: { in: matchingOrganizations } },
    { programName: { contains: searchKeywords, mode: Prisma.QueryMode.insensitive } },
    { description: { contains: searchKeywords, mode: Prisma.QueryMode.insensitive } }
  ] });
  if (query.delivery === "virtual") andFilters.push({ type: ProfileType.continued_care, telehealthMode: "Virtual only" });
  if (query.delivery === "in-person") andFilters.push({ OR: [{ telehealthMode: null }, { telehealthMode: { not: "Virtual only" } }] });
  if (query.virtualState && (virtualStates as readonly string[]).includes(query.virtualState)) andFilters.push({ statesServed: { has: query.virtualState } });
  const where: Prisma.AftercareProfileWhereInput = {
    AND: andFilters
  };

  const profileQuery = {
    where,
    orderBy: searchSortOrder(sort),
    select: {
      id: true,
      slug: true,
      programName: true,
      type: true,
      verificationTier: true,
      ownershipStatus: true,
      telehealthMode: true,
      statesServed: true,
      publicCity: true,
      publicState: true,
      latitude: true,
      longitude: true,
      publicLatitude: true,
      publicLongitude: true,
      description: true,
      admissionsContactPhone: true,
      totalBeds: true,
      bedsAvailable: true,
      acceptingNewPatients: true,
      populationServedOptions: true,
      specialtyPopulations: true,
      averageLengthOfStay: true,
      pricePerWeek: true,
      moveInCost: true,
      levelsOfCare: true,
      recoveryResidenceLevel: true,
      amenities: true,
      certificationsHeld: true,
      accreditations: true,
      clinicalFocus: true,
      recoverySupportServices: true,
      supportServices: true,
      insuranceAccepted: true,
      matAccepted: true,
      roomTypes: true,
      organization: {
        select: {
          ...affiliationSelect,
          type: true,
          trialEndsAt: true, subscriptionPlan: true,
          subscriptionStatus: true,
          stripeSubscriptionId: true
        }
      },
      images: {
        orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
        take: 1,
        select: {
          id: true,
          url: true,
          altText: true,
          focalX: true,
          focalY: true,
          presentationMode: true
        }
      }
    }
  } satisfies Prisma.AftercareProfileFindManyArgs;
  // Group every sort before pagination, then load full details only for this page.
  const rawProfiles = localWithoutData ? [] : await prisma.aftercareProfile.findMany({
      where, orderBy: profileQuery.orderBy,
      select: {
        slug:true, bedsAvailable:true, acceptingNewPatients:true,
        id: true, programName: true, publicCity: true, publicState: true,
        verificationTier: true, ownershipStatus: true,
        type: true, telehealthMode: true, statesServed: true,
        latitude: true, longitude: true, publicLatitude: true, publicLongitude: true,
        organization: profileQuery.select.organization
      }
    });
  const radiusMatches = radiusMiles && radiusCenter && !query.virtualState
    ? rawProfiles
        .map((profile) => {
          const point = approximatePublicPoint({
            id: profile.id,
            publicCity: profile.publicCity,
            publicState: profile.publicState,
            latitude: profile.latitude ? Number(profile.latitude) : null,
            longitude: profile.longitude ? Number(profile.longitude) : null,
            publicLatitude: profile.publicLatitude ? Number(profile.publicLatitude) : null,
            publicLongitude: profile.publicLongitude ? Number(profile.publicLongitude) : null
          });

          return {
            distanceMiles: point ? milesBetween(radiusCenter, point) : Number.POSITIVE_INFINITY,
            profile
          };
        })
        .filter((item) => isVirtualOnly(item.profile) ? Boolean(matchedVirtualState && item.profile.statesServed.includes(matchedVirtualState)) : item.distanceMiles <= radiusMiles)
        .sort((first, second) => sort === "distance" ? first.distanceMiles - second.distanceMiles : 0)
        .map((item) => item.profile)
    : null;

  const candidates = radiusMatches ?? rawProfiles;
  const orderedCandidates = sort === "recommended"
    ? rankRecommendedProfiles(candidates, appliedLocation || radiusCenter || query.virtualState ? "" : q)
    : candidates;
  const results = groupResults(orderedCandidates);
  const totalListings = results.length;
  const pageResults = results.slice(offset, offset + SEARCH_PAGE_SIZE);
  const pageCandidates = pageResults.map(result => result.first);
  const groupsById = new Map(pageResults.map(result => [result.first.id, result]));
  const detailProfiles = pageCandidates.length ? await prisma.aftercareProfile.findMany({
    where: {AND: [where, {id: {in: pageCandidates.map(profile => profile.id)}}]},
    select: profileQuery.select
  }) : [];
  const byId = new Map(detailProfiles.map(profile => [profile.id, profile]));
  const profiles = pageCandidates.map(profile => byId.get(profile.id)).filter((profile): profile is NonNullable<typeof profile> => Boolean(profile));
  const hasMoreListings = offset + pageCandidates.length < totalListings;
  if (page > 1 && profiles.length === 0) notFound();

  return (
    <>
      <PublicSearchHeader
        searchText={query.marciNotice ? undefined : searchSummary({ ...query, type })}
        activeFilters={filterChips.some(chip => chip.filterKey !== "type") ? <nav aria-label="Active search filters">
          {filterChips.filter(chip => chip.filterKey !== "type").map(chip => <EditableSearchChip key={chip.label} {...chip} query={query} />)}
          <Link className="focus-ring rounded px-2 py-1 text-sm font-medium text-primary underline" href={`/search?type=${type}`}>Clear all</Link>
        </nav> : null}
        manualSearch={query.manual === "1"}
        matAny={matAny}
        insuranceAny={insuranceAny}
        marci={query.marci === "1"}
        sort={sort}
        delivery={query.delivery}
        virtualState={query.virtualState}
        amenities={amenities}
        amenityOptions={profileOptions.amenities}
        clearHref={`/search?type=${type}`}
        defaultAvailability={availability}
        defaultLocation={q}
        searchLocation={firstFromQuery(query.searchLocation)}
        searchKeywords={searchKeywords}
        parsedQuery={query.marciNotice ? undefined : firstFromQuery(query.parsedQ)}
        parserVersion={firstFromQuery(query.parseVersion)}
        defaultType={type}
        duration={durations}
        isSignedIn={isSignedIn}
        insurance={selectedInsurance}
        insuranceOptions={profileOptions.insuranceAccepted}
        clinicalFocus={clinicalFocus}
        clinicalFocusOptions={profileOptions.clinicalFocus}
        levelsOfCare={levelsOfCare}
        levelOfCareOptions={profileOptions.levelsOfCare}
        mat={mat}
        matOptions={profileOptions.matAccepted}
        maxPrice={maxPrice}
        minPrice={minPrice}
        population={population}
        populationOptions={profileOptions.populationServed}
        radiusMiles={radiusMiles}
        searchFilterSettings={searchFilterSettings}
        showFilters={showFilters}
        specialty={specialty}
        specialtyOptions={profileOptions.specialtyPopulations}
        verified={verified}
      />
      <main className="bg-[#f4f3ef]">
        <div className="shell py-4 sm:py-8">
        {needsClarification ? <div className="mb-4 rounded-lg border border-primary/10 bg-white p-4 text-sm" role="alert">
          <p className="font-semibold">{query.marciNotice === "unavailable" ? "Search is temporarily unavailable" : "Let’s adjust your search"}</p>
          <p className="mt-1 text-muted-foreground">{query.marciNotice === "unavailable" ? "We couldn’t interpret your search right now. Try again, or enter a city and state and choose your filters." : "We couldn’t use every detail in your search. Try a city and state with a few key needs, or choose your filters."}</p>
          <Link className="mt-2 inline-block underline" href={removeSearchFilterHref({ ...query, manual: "1", q: undefined, parsedQ: undefined, searchLocation: undefined, searchKeywords: undefined, filters: "1" }, "marciNotice")}>Choose filters manually</Link>
        </div> : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-black/5 pb-2 sm:gap-x-6 sm:gap-y-3 sm:pb-4">
          <h1 className="text-base leading-6 font-semibold tracking-[-0.02em] text-[#17212b] sm:text-2xl">
            {localWithoutData ? "Search preview · " : ""}{totalListings.toLocaleString("en-US")} {totalListings === 1 ? "result" : "results"}
            {query.virtualState ? ` serving ${query.virtualState}` : radiusCenter ? ` near ${q}` : appliedLocation ? ` in ${appliedLocation.city ? `${appliedLocation.city}, ` : ""}${appliedLocation.state.name}` : " in your search"}
          </h1>
          <div className="ml-auto shrink-0">
            <SearchSortDropdown value={sort} canSortByDistance={canSortByDistance} />
          </div>
        </div>

      <div className={`grid gap-4 py-3 sm:gap-5 sm:py-6 ${virtualSearch ? "" : "lg:grid-cols-[minmax(0,2fr)_minmax(360px,1fr)] lg:items-start"}`}>
        <div className="grid gap-4">
          {radiusMiles && !radiusCenter ? (
            <Card className="border-amber-200 bg-amber-50">
              <h2 className="font-semibold text-amber-950">We couldn&apos;t locate that search area</h2>
              <p className="mt-1 text-sm leading-6 text-amber-900">
                Enter a city and state, then try the {radiusMiles}-mile distance filter again.
              </p>
            </Card>
          ) : null}
          <LoadMoreListings key={pagesKey} searchKey={pagesKey} page={page}
            hasMore={hasMoreListings} loadedCount={profiles.length}
            nextHref={pageHref(page + 1)} previousHref={page > 1 ? pageHref(page - 1) : undefined}
            totalCount={totalListings}>
          {profiles.length ? (
            profiles.map((profile, index) => {
              const group = groupsById.get(profile.id);
              if (group?.directory) return <OrganizationResult key={profile.id}
                directory={group.directory} number={offset + index + 1}
                count={profile.organization._count.profiles} matches={group.members}
                selected={group.members.some(p=>p.id===selectedListingId)} center={radiusCenter}
                image={profile.images[0]?.url || profilePlaceholderImage(profile.type)} />;
              if (group && group.members.length > 1) return <LocationMatches key={profile.id}
                matches={group.members} number={offset + index + 1} />;
              const matchReasons = searchMatchReasons(profile, { type: query.marci === "1" ? type : undefined, location: appliedLocation && !isVirtualOnly(profile) ? locationText : undefined, population, mat, matAny, maxPrice });
              for (const value of profile.insuranceAccepted.filter(value => insurance.includes(value))) matchReasons.push(`Reports accepting ${value}`);
              const populationSummary = Array.from(new Set([...populationLabels(profile.populationServedOptions), ...profile.specialtyPopulations]
                .map(value => value.trim()).filter(Boolean)))
                .map(value => value === "Adults (18+)" ? "Adults 18+" : value).join(" · ");
              const offerings = compactItems(
                [
                  ...profile.certificationsHeld,
                  ...(profile.type === ProfileType.sober_living ? [] : profile.accreditations),
                  ...(profile.type === ProfileType.sober_living ? profile.recoverySupportServices : profile.clinicalFocus)
                ],
                3
              );
              const amenitySummary = compactItems(
                [
                  ...profile.amenities,
                  ...profile.supportServices,
                  ...profile.roomTypes.map((roomType) => `${roomType} rooms`)
                ],
                3
              );
              const careSummary = compactItems(profile.type === ProfileType.sober_living ? [profile.recoveryResidenceLevel || ""] : profile.levelsOfCare, 2);
              const insuranceSummary = compactItems(profile.insuranceAccepted, 2);
              const matSummary = compactItems(profile.matAccepted, 2);
              const primaryTags = [
                { label: profile.type === ProfileType.sober_living ? "Residence level" : "Level of care", summary: careSummary, Icon: House },
                { label: "Payment", summary: insuranceSummary, Icon: CreditCard },
                { label: "MAT", summary: matSummary, Icon: Pill }
              ].filter(tag => tag.summary.visible.length);
              const phone = normalizePhoneNumber(profile.admissionsContactPhone || "");
              const description = richTextToPlainText(profile.description);
              const locationLabel = isVirtualOnly(profile) ? `Virtual Only · ${coverageLabel(profile.statesServed)}` : [profile.publicCity, profile.publicState].filter(Boolean).join(", ");
              const point = radiusCenter && !isVirtualOnly(profile) ? approximatePublicPoint({
                id: profile.id, publicCity: profile.publicCity, publicState: profile.publicState,
                latitude: profile.latitude ? Number(profile.latitude) : null,
                longitude: profile.longitude ? Number(profile.longitude) : null,
                publicLatitude: profile.publicLatitude ? Number(profile.publicLatitude) : null,
                publicLongitude: profile.publicLongitude ? Number(profile.publicLongitude) : null
              }) : null;
              const distance = radiusCenter && point ? milesBetween(radiusCenter, point) : null;
              const price = formatPricePerWeek(profile.pricePerWeek);
              const moveInCost = formatMoveInCost(profile.moveInCost);
              const showVerifiedBadge = canDisplayVerifiedBadge(profile.organization, profile);
              const showLiveAvailability =
                profile.type !== ProfileType.sober_living || canUseLiveAvailability(profile.organization, profile);
              const availabilityLabel = availabilityText(profile, showLiveAvailability);

              return (
                <div key={profile.id} className="scroll-mt-24" id={`listing-${profile.id}`}>
                <Card
                  className={cn(
                    "search-result-card relative overflow-hidden p-0",
                    selectedListingId === profile.id ? "ring-2 ring-primary ring-offset-2" : null
                  )}
                >
                  <div className="search-result-layout">
                  <div className="search-result-photo">
                    <div className="absolute inset-0">
                      {profile.images[0] ? (
                        <AdaptiveProfileImage
                          alt={profile.images[0].altText || profile.programName}
                          focalX={profile.images[0].focalX}
                          focalY={profile.images[0].focalY}
                          mode={profile.images[0].presentationMode}
                          sizes="(max-width: 540px) 100vw, (max-width: 1023px) 25vw, 240px"
                          src={profile.images[0].url}
                        />
                      ) : (
                        <AdaptiveProfileImage
                          alt={profilePlaceholderAlt(profile.type)}
                          sizes="(max-width: 540px) 100vw, (max-width: 1023px) 25vw, 240px"
                          src={profilePlaceholderImage(profile.type)}
                        />
                      )}
                      <div className="absolute left-3 top-3 rounded-full bg-white/90 px-2 py-1 text-xs font-semibold">
                        {offset + index + 1}
                      </div>
                    </div>

                  </div>
                  <div className="search-result-body">
                    <div className="search-result-heading">
                      <div className="search-result-heading-main">
                        <div className="search-result-title-row">
                        <Link className="search-result-title" href={`/profiles/${profile.slug}`}><h2>{profile.programName}</h2></Link>
                        {showVerifiedBadge ? <TrustBadge compact isVerified verificationTier={profile.verificationTier} /> : null}
                        {availabilityLabel !== "Call for availability" ? <Badge tone="availability">{availabilityLabel}</Badge> : null}
                        </div>
                      {populationSummary ? <p className="text-sm text-muted-foreground">{populationSummary}</p> : null}
                        <OrganizationLink org={profile.organization}/>
                      {locationLabel ? <p className="search-result-location">
                        <MapPin aria-hidden="true" size={15} />{locationLabel}
                        {distance !== null && Number.isFinite(distance) ? <span aria-label={`Approximately ${distance.toFixed(1)} miles from search location`}>· ~{distance.toFixed(1)} mi from search location</span> : null}
                      </p> : null}
                      </div>
                      {price || moveInCost ? <div className="search-result-price">
                        {price ? <p className="search-result-price-main">{price.replace("/week", "")}<small>/week</small></p> : null}
                        {moveInCost ? <p className="search-result-fee">{moveInCost}</p> : null}
                      </div> : null}
                    </div>
                    <div className="search-result-details">
                      {primaryTags.length ? <div className="flex flex-wrap gap-2">
                        {primaryTags.map(({ label, summary, Icon }) => <Tag key={label}>
                          <Icon aria-hidden="true" className="mt-0.5 shrink-0" size={14} />
                          <span title={`${label}: ${summary.visible.join(" · ")}${summary.hiddenCount ? ` · +${summary.hiddenCount} more (see profile)` : ""}`}>
                            {label === "MAT" ? "MAT accepted" : summary.visible.map(value => label === "Residence level" ? value.replace(/^(Level [IVX]+).*$/, "$1 Recovery Residence") : value).join(" · ")}{label !== "MAT" && summary.hiddenCount ? ` +${summary.hiddenCount}` : ""}
                          </span>
                        </Tag>)}
                      </div> : null}
                      {offerings.visible.length ? <div className="flex flex-wrap gap-1.5">
                        {offerings.visible.map(item => <Tag key={item} variant="secondary">{item}</Tag>)}
                        {offerings.hiddenCount ? <span className="px-1 py-0.5 text-xs font-medium text-primary">+{offerings.hiddenCount} more</span> : null}
                      </div> : null}
                      {matchReasons.length ? <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-950">
                        <p className="font-semibold">Why this matches</p>
                        <ul className="mt-1 grid gap-1">{matchReasons.map(reason => <li key={reason} className="flex gap-2"><Check aria-hidden="true" size={15} className="mt-0.5 shrink-0" />{reason}</li>)}</ul>
                      </div> : null}
                      {description ? <p className="search-result-description">{description}</p> : null}
                      {amenitySummary.visible.length ? <p className="search-result-amenities">
                        {amenitySummary.visible.map(item => {
                          const Icon = amenityIcon(item);
                          return <Tag key={item} variant="tertiary"><Icon aria-hidden="true" size={15} />{item}</Tag>;
                        })}{amenitySummary.hiddenCount ? <Tag variant="tertiary">+{amenitySummary.hiddenCount} more</Tag> : null}
                      </p> : null}
                    </div>
                    <div className="search-result-footer">
                      <div className="grid gap-2">
                        <div className="flex flex-wrap gap-2">
                        {phone ? <a className="search-result-call focus-ring" href={`tel:${phone}`} aria-label={`Call ${profile.programName} for availability`}>
                          <Phone aria-hidden="true" size={16} />Call for availability
                        </a> : null}
                        <ContactProgramDialog
                          profile={{ id: profile.id, slug: profile.slug, name: profile.programName }}
                          contact={appUser ? { name: [appUser.firstName, appUser.lastName].filter(Boolean).join(" "), email: appUser.email, phone: appUser.phone || appUser.organization?.phone || "" } : undefined}
                          referralContact={appUser?.role.startsWith("referent") && canSubmitReferrals(appUser.organization) && canReceiveDirectReferrals(profile.organization, profile) ? {
                            name: [appUser.firstName, appUser.lastName].filter(Boolean).join(" "), email: appUser.email,
                            phone: appUser.phone || appUser.organization?.phone || "", organization: appUser.organization?.name || ""
                          } : undefined}
                        />
                        </div>
                      </div>
                      <FavoriteListingButton large canFavorite={canFavorite} initialFavorited={favoriteProfileIds.has(profile.id)} isSignedIn={isSignedIn} profileId={profile.id} programName={profile.programName} />
                    </div>
                  </div>
                  </div>
                </Card>
                </div>
              );
            })
          ) : (
            <Card>
              <h2 className="text-xl font-semibold">{localWithoutData ? "Local listing data is not connected" : "No matching listings yet"}</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {localWithoutData ? "You can try the search and adjust filters here. Real provider results and match explanations require the app’s permitted local listing connection. No listings were queried, and this does not mean there are no matching homes." : "No published listings meet all current filters. Edit a filter above or change the location. Medication and population requirements stay in place until you change them."}
              </p>
            </Card>
          )}
          </LoadMoreListings>
        </div>
        {virtualSearch || localWithoutData ? null : <PaginatedLocationMap key={pagesKey} searchKey={pagesKey} page={page}
          listings={pageResults.flatMap((result,index) => result.members.filter(profile => !isVirtualOnly(profile)).map(profile => {
            const point = approximatePublicPoint({
              id:profile.id, publicCity:profile.publicCity, publicState:profile.publicState,
              latitude:profile.latitude ? Number(profile.latitude):null, longitude:profile.longitude ? Number(profile.longitude):null,
              publicLatitude:profile.publicLatitude ? Number(profile.publicLatitude):null, publicLongitude:profile.publicLongitude ? Number(profile.publicLongitude):null
            });
            return {
            id: profile.id,
            slug: profile.slug,
            resultNumber: offset + index + 1,
            programName: profile.programName,
            type: profile.type,
            publicCity: profile.publicCity,
            publicState: profile.publicState,
            latitude:null, longitude:null,
            publicLatitude:point?.lat ?? null, publicLongitude:point?.lng ?? null,
            isAvailable: Boolean(
              profile.type === ProfileType.sober_living
                ? canUseLiveAvailability(profile.organization, profile) && profile.bedsAvailable
                : profile.acceptingNewPatients
            ),
            selectionHref: result.directory || result.members.length > 1 ? "/profiles/" + profile.slug : selectedListingHref(profile.id)
          }; }))}
          selectedListingId={selectedListingId}
        />}
      </div>
        </div>
      </main>
    </>
  );
}
