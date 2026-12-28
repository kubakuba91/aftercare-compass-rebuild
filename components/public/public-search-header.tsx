import { MobileNavigation } from "@/components/mobile-navigation";
import { SearchTypeSelector } from "./search-type-selector";
import { SearchExampleInput } from "./search-example-input";
import Link from "next/link";
import Image from "next/image";
import { SearchFilterPanel } from "./search-filter-panel";
import { virtualStates } from "@/lib/virtual-care";
import { MapPin, Search, SlidersHorizontal, UserCircle } from "lucide-react";
import { MultiSelectDropdown } from "@/components/onboarding/multi-select-dropdown";
import {
  averageLengthOptions,
  insuranceOptions,
  matOptions,
  populationOptions,
  specialtyPopulationOptions
} from "@/lib/sober-living-onboarding";
import { continuedCareDurationOptions } from "@/lib/continued-care-onboarding";
import { levelsOfCareOptions } from "@/lib/levels-of-care";
import { clinicalFocusOptions } from "@/lib/profile-options";
import { defaultSearchFilterSetting, searchFilterKeys, type SearchFilterSettingRow } from "@/lib/search-filter-settings";
import { dashboardAppUrl } from "@/lib/app-urls";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

type PublicSearchHeaderProps = {
  searchText?: string;
  activeFilters?: ReactNode;
  parsedQuery?: string;
  parserVersion?: string;
  searchLocation?: string;
  searchKeywords?: string;
  readOnlyConnector?: boolean;
  manualSearch?: boolean;
  matAny?: boolean;
  insuranceAny?: boolean;
  marci?: boolean;
  sort?: string;
  isSignedIn?: boolean;
  defaultType?: string;
  delivery?: string;
  virtualState?: string;
  defaultLocation?: string;
  defaultAvailability?: string;
  showFilters?: boolean;
  clearHref?: string;
  population?: string[];
  populationOptions?: string[];
  specialty?: string[];
  specialtyOptions?: string[];
  minPrice?: number;
  maxPrice?: number;
  radiusMiles?: number;
  duration?: string[];
  searchFilterSettings?: SearchFilterSettingRow[];
  amenities?: string[];
  amenityOptions?: string[];
  mat?: string[];
  matOptions?: string[];
  levelsOfCare?: string[];
  levelOfCareOptions?: string[];
  clinicalFocus?: string[];
  clinicalFocusOptions?: string[];
  insurance?: string[];
  insuranceOptions?: string[];
  verified?: boolean;
};

export function PublicSearchHeader({
  searchText,
  activeFilters,
  parsedQuery,
  parserVersion,
  searchLocation,
  searchKeywords,
  readOnlyConnector = false,
  manualSearch = false,
  matAny = false,
  insuranceAny = false,
  marci = false,
  sort,
  isSignedIn = false,
  defaultType = "",
  delivery = "",
  virtualState = "",
  defaultLocation = "",
  defaultAvailability = "",
  showFilters = false,
  clearHref = "/search",
  population = [],
  populationOptions: availablePopulationOptions = [...populationOptions],
  specialty = [],
  specialtyOptions: availableSpecialtyOptions = [...specialtyPopulationOptions],
  minPrice,
  maxPrice,
  radiusMiles,
  duration = [],
  searchFilterSettings = searchFilterKeys().map((key) => defaultSearchFilterSetting(key)),
  amenities = [],
  amenityOptions = [],
  mat = [],
  matOptions: availableMatOptions = [...matOptions],
  levelsOfCare = [],
  levelOfCareOptions: availableLevelOfCareOptions = [...levelsOfCareOptions],
  clinicalFocus = [],
  clinicalFocusOptions: availableClinicalFocusOptions = [...clinicalFocusOptions],
  insurance = [],
  insuranceOptions: availableInsuranceOptions = [...insuranceOptions],
  verified = false
}: PublicSearchHeaderProps) {
  const marciEnabled = !manualSearch && (process.env.NODE_ENV !== "production" || process.env.MARCI_SEARCH_ENABLED === "true");
  const isContinuedCare = defaultType === "continued_care";
  const durationOptions = isContinuedCare ? continuedCareDurationOptions : averageLengthOptions;
  const searchFilterByKey = new Map(searchFilterSettings.map((setting) => [setting.key, setting]));
  const activeFilterCount = [
    searchFilterByKey.has("population") ? population.length : 0,
    specialty.length,
    searchFilterByKey.has("price") && !isContinuedCare && (minPrice !== undefined || maxPrice !== undefined) ? 1 : 0,
    searchFilterByKey.has("distance") && radiusMiles !== undefined ? 1 : 0,
    searchFilterByKey.has("duration") ? duration.length : 0,
    amenities.length,
    mat.length,
    matAny ? 1 : 0,
    insuranceAny ? 1 : 0,
    levelsOfCare.length,
    isContinuedCare ? clinicalFocus.length : 0,
    insurance.length,
    isContinuedCare && delivery ? 1 : 0,
    isContinuedCare && virtualState ? 1 : 0,
    verified ? 1 : 0
  ].reduce((sum, value) => sum + (typeof value === "number" ? value : 0), 0);

  function requiredLabel(label: string, required: boolean) {
    return required ? `${label} (required)` : label;
  }

  function renderCoreFilter(setting: SearchFilterSettingRow) {
    if (setting.key === "population") {
      return (
        <label className="grid gap-2 text-sm font-medium" key={setting.key}>
          {requiredLabel(setting.label, setting.isRequired)}
          {setting.selectionMode === "multiple" ? (
            <MultiSelectDropdown
              name="population"
              options={availablePopulationOptions}
              placeholder="Select population..."
              selected={population}
            />
          ) : (
            <select className="min-h-10 w-full rounded-md border border-border bg-white px-3 text-sm" defaultValue={population[0] || ""} name="population" required={setting.isRequired}>
              <option value="">Select population...</option>
              {availablePopulationOptions.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          )}
        </label>
      );
    }

    if (setting.key === "price" && !isContinuedCare) {
      if (readOnlyConnector) return (
        <label className="grid gap-2 text-sm font-medium" key={setting.key}>
          Maximum weekly price
          <input className="min-h-10 rounded-md border border-border px-3 text-sm" defaultValue={maxPrice ?? ""} min="0" max="100000" name="maxPrice" placeholder="$ per week" type="number" />
        </label>
      );
      return (
        <div className="grid gap-2" key={setting.key}>
          <span className="text-sm font-medium">{requiredLabel(setting.label, setting.isRequired)}</span>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
            <input className="min-h-10 w-full min-w-0 rounded-md border border-border bg-white px-3 text-sm" defaultValue={minPrice ?? ""} min="0" name="minPrice" placeholder="$ Min" required={setting.isRequired} type="number" />
            <span className="text-sm text-muted-foreground">to</span>
            <input className="min-h-10 w-full min-w-0 rounded-md border border-border bg-white px-3 text-sm" defaultValue={maxPrice ?? ""} min="0" name="maxPrice" placeholder="$ Max" type="number" />
          </div>
        </div>
      );
    }

    if (setting.key === "distance") {
      if (delivery === "virtual" || virtualState) return null;
      return (
        <label className="grid gap-2 text-sm font-medium" key={setting.key}>
          {requiredLabel(setting.label, setting.isRequired)}
          <select className="min-h-10 w-full min-w-0 rounded-md border border-border bg-white px-3 text-sm" defaultValue={radiusMiles ?? ""} name="radius" required={setting.isRequired}>
            <option value="">Any distance</option>
            <option value="5">Within 5 miles</option>
            <option value="10">Within 10 miles</option>
            <option value="25">Within 25 miles</option>
            <option value="50">Within 50 miles</option>
            <option value="100">Within 100 miles</option>
          </select>
          <span className="text-xs leading-5 text-muted-foreground">Uses public city-level locations. Enter a city and state for best results.</span>
        </label>
      );
    }

    if (setting.key === "duration") {
      return (
        <label className="grid gap-2 text-sm font-medium" key={setting.key}>
          {requiredLabel(setting.label, setting.isRequired)}
          {setting.selectionMode === "multiple" ? (
            <MultiSelectDropdown name="duration" options={durationOptions} placeholder="Select duration..." selected={duration} />
          ) : (
            <select className="min-h-10 w-full min-w-0 rounded-md border border-border bg-white px-3 text-sm" defaultValue={duration[0] || ""} name="duration" required={setting.isRequired}>
              <option value="">Select duration...</option>
              {durationOptions.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          )}
        </label>
      );
    }

    return null;
  }

  return (
    <header className="relative z-30 border-b border-black/5 bg-[#f4f3ef]">
      <div className="shell relative flex flex-col gap-2 py-3 xl:flex-row xl:items-center">
        <div className="flex items-center justify-between xl:block">
        <Link className="focus-ring inline-flex shrink-0 items-center rounded-md" href="/" aria-label="Aftercare Compass home">
          <Image
            alt="Aftercare Compass"
            className="h-10 w-10 object-contain xl:h-12 xl:w-12"
            height={48}
            src="/brand/ac-favicon.png"
            width={48}
          />
        </Link>
        <MobileNavigation isSignedIn={isSignedIn} className="xl:hidden" />
        </div>
        <form action={marciEnabled ? "/api/marci/search" : "/search"} method={marciEnabled ? "post" : "get"} className="ac-search-bar">
          {marciEnabled && searchText !== undefined ? <>
            <input type="hidden" name="searchSummary" value={searchText} />
            <input type="hidden" name="criteriaQuery" value={defaultLocation} />
          </> : null}
          {manualSearch ? <input type="hidden" name="manual" value="1" /> : null}
          {parsedQuery !== undefined ? <input type="hidden" name="parsedQ" value={parsedQuery} /> : null}
          {parserVersion ? <input type="hidden" name="parseVersion" value={parserVersion} /> : null}
          {insuranceAny && !insurance.length ? <input type="hidden" name="insuranceAny" value="yes" /> : null}
          {matAny ? <input type="hidden" name="matAny" value="yes" /> : null}
          {marci ? <input type="hidden" name="marci" value="1" /> : null}
          {sort && sort !== "recommended" ? <input type="hidden" name="sort" value={sort} /> : null}
          {(!showFilters || !isContinuedCare) && delivery ? <input type="hidden" name="delivery" value={delivery} /> : null}
          {(!showFilters || !isContinuedCare) && virtualState ? <input type="hidden" name="virtualState" value={virtualState} /> : null}
          {isContinuedCare ? amenities.map(value => <input key={`preserved-amenity-${value}`} type="hidden" name="amenity" value={value} />) : null}
          {!isContinuedCare ? levelsOfCare.map(value => <input key={`preserved-level-${value}`} type="hidden" name="levelOfCare" value={value} />) : null}
          {readOnlyConnector && isContinuedCare && maxPrice !== undefined ? <input type="hidden" name="maxPrice" value={maxPrice} /> : null}
          {!readOnlyConnector && !isContinuedCare ? insurance.map(value => <input key={`preserved-insurance-${value}`} type="hidden" name="insurance" value={value} />) : null}
          {searchLocation ? <input type="hidden" name="searchLocation" value={searchLocation} /> : null}
          {searchKeywords ? <input type="hidden" name="searchKeywords" value={searchKeywords} /> : null}
          <SearchTypeSelector defaultType={defaultType} showFilters={showFilters} />
          <label className="ac-search-bar-field">
            <span className="sr-only">Describe the location and care you need</span>
            <MapPin aria-hidden="true" className="ac-search-bar-location-icon shrink-0" size={18} />
            <SearchExampleInput
              key={marciEnabled ? searchText ?? defaultLocation : defaultLocation}
              enabled={marciEnabled}
              searchType={isContinuedCare ? "continued_care" : "sober_living"}
              className="!min-h-0 min-w-0 flex-1 appearance-none !border-0 !bg-transparent !p-0 text-base xl:text-sm font-medium !shadow-none outline-none placeholder:text-muted-foreground focus:!border-0 focus:!shadow-none focus:ring-0"
              defaultValue={marciEnabled ? searchText ?? defaultLocation : defaultLocation}
              name="q"
              maxLength={500}
              placeholder={marciEnabled ? "Describe what you need" : "City, state, or name"}
            />
          </label>
          <button hidden type="submit">
            Search
          </button>
          <button
            className="focus-ring ac-search-bar-filters"
            aria-label="Filters"
            formAction="/search"
            formMethod="get"
            name="filters"
            type="submit"
            value={showFilters ? "0" : "1"}
          >
            <SlidersHorizontal size={16} />
            <span className="ac-search-action-label">Filters</span>
            {activeFilterCount ? (
              <span className="rounded-full bg-[#12185f]/10 px-2 py-0.5 text-xs font-semibold text-[#12185f]">
                {activeFilterCount}
              </span>
            ) : null}
          </button>
          <button className="focus-ring ac-button ac-button--primary ac-search-bar-submit" type="submit" aria-label="Search">
            <Search className="ac-search-submit-icon" aria-hidden="true" size={18} />
            <span className="ac-search-action-label">Search</span>
          </button>
          {!showFilters ? (
            <>
              {searchFilterByKey.has("population") ? population.map((value) => <input key={`population-${value}`} name="population" type="hidden" value={value} />) : null}
              {specialty.map((value) => <input key={`specialty-${value}`} name="specialty" type="hidden" value={value} />)}
              {searchFilterByKey.has("price") && !isContinuedCare && minPrice !== undefined ? <input name="minPrice" type="hidden" value={minPrice} /> : null}
              {searchFilterByKey.has("price") && !isContinuedCare && maxPrice !== undefined ? <input name="maxPrice" type="hidden" value={maxPrice} /> : null}
              {searchFilterByKey.has("distance") && radiusMiles !== undefined ? <input name="radius" type="hidden" value={radiusMiles} /> : null}
              {searchFilterByKey.has("duration") ? duration.map((value) => <input key={`duration-${value}`} name="duration" type="hidden" value={value} />) : null}
              {!isContinuedCare ? amenities.map((value) => <input key={`amenity-${value}`} name="amenity" type="hidden" value={value} />) : null}
              {mat.map((value) => <input key={`mat-${value}`} name="mat" type="hidden" value={value} />)}
              {isContinuedCare ? levelsOfCare.map((value) => <input key={`level-${value}`} name="levelOfCare" type="hidden" value={value} />) : null}
              {isContinuedCare ? clinicalFocus.map((value) => <input key={`clinical-${value}`} name="clinicalFocus" type="hidden" value={value} />) : null}
              {isContinuedCare || readOnlyConnector ? insurance.map((value) => <input key={`insurance-${value}`} name="insurance" type="hidden" value={value} />) : null}
              {verified ? <input name="verified" type="hidden" value="yes" /> : null}
              {defaultAvailability === "available" ? <input name="availability" type="hidden" value="available" /> : null}
            </>
          ) : null}
          {showFilters ? (
            <SearchFilterPanel title={isContinuedCare ? "Continued Care Filters" : "Sober Living Filters"} clearHref={clearHref}>
              {isContinuedCare && !readOnlyConnector ? <>
                <label className="grid gap-2 text-sm font-medium">Delivery
                  <select name="delivery" defaultValue={delivery}>
                    <option value="">In person or virtual</option>
                    <option value="in-person">In person</option>
                    <option value="virtual">Virtual only</option>
                  </select>
                </label>
                <label className="grid gap-2 text-sm font-medium">Virtual coverage
                  <select name="virtualState" defaultValue={virtualState}>
                    <option value="">Select patient’s state</option>
                    {virtualStates.map((state) => <option key={state} value={state}>{state}</option>)}
                  </select>
                </label>
              </> : null}
              {searchFilterSettings.map(renderCoreFilter)}
              {!readOnlyConnector ? <label className="grid gap-2 text-sm font-medium">
                Specialty Populations Served
                <MultiSelectDropdown
                  closeOnSelect
                  name="specialty"
                  options={availableSpecialtyOptions}
                  placeholder="Select specialty populations..."
                  selected={specialty}
                />
              </label> : null}
              {readOnlyConnector && !isContinuedCare ? <label className="grid gap-2 text-sm font-medium">
                Insurance / Payment Accepted
                <MultiSelectDropdown name="insurance" options={availableInsuranceOptions} placeholder="Select insurance or payment..." selected={insurance} />
              </label> : null}
              {isContinuedCare ? (
                <>
                  <label className="grid gap-2 text-sm font-medium">
                    Levels of Care
                    <MultiSelectDropdown name="levelOfCare" options={availableLevelOfCareOptions} placeholder="Select levels of care..." selected={levelsOfCare} />
                  </label>
                  {!readOnlyConnector ? <label className="grid gap-2 text-sm font-medium">
                    Clinical Focus
                    <MultiSelectDropdown name="clinicalFocus" options={availableClinicalFocusOptions} placeholder="Select clinical focus..." selected={clinicalFocus} />
                  </label> : null}
                  <label className="grid gap-2 text-sm font-medium">
                    Insurance / Payment Accepted
                    <MultiSelectDropdown name="insurance" options={availableInsuranceOptions} placeholder="Select insurance or payment..." selected={insurance} />
                  </label>
                </>
              ) : (
                <label className="grid gap-2 text-sm font-medium">
                  Amenities
                  <MultiSelectDropdown name="amenity" options={amenityOptions} placeholder="Select amenities..." selected={amenities} />
                </label>
              )}
              <label className="grid gap-2 text-sm font-medium">
                MAT Medications Accepted
                <MultiSelectDropdown
                  name="mat"
                  options={availableMatOptions}
                  placeholder="Select medications..."
                  selected={mat}
                />
              </label>
              {!readOnlyConnector ? <label className="flex items-center gap-2 text-sm font-medium">
                <input defaultChecked={verified} name="verified" type="checkbox" value="yes" />
                Is verified
              </label> : null}
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  defaultChecked={defaultAvailability === "available"}
                  name="availability"
                  type="checkbox"
                  value="available"
                />
                {isContinuedCare ? "Accepting new patients" : "Available now"}
              </label>
            </SearchFilterPanel>
          ) : null}
          {activeFilters ? <div className="ac-search-bar-chips">{activeFilters}</div> : null}
        </form>
        <Link
          className={cn(
            "focus-ring ac-search-account h-14 shrink-0 items-center justify-center text-sm font-semibold",
            isSignedIn ? "w-14 rounded-lg border border-border px-3" : "ac-button ac-button--primary min-w-28 whitespace-nowrap px-4"
          )}
          href={dashboardAppUrl(isSignedIn ? "/auth/complete" : "/sign-in")}
        >
          {isSignedIn ? (
            <>
              <UserCircle size={22} />
              <span className="sr-only">Account</span>
            </>
          ) : (
            "Join or log in"
          )}
        </Link>
      </div>
    </header>
  );
}
