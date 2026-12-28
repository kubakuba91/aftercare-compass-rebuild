import { MapPin } from "lucide-react";
import { SearchExampleInput } from "./search-example-input";

/** Native form controls styled as tabs; selection is submitted with the search. */
export function HeroSearchForm() {
  const marciEnabled = process.env.NODE_ENV !== "production" || process.env.MARCI_SEARCH_ENABLED === "true";
  return (
    <form action={marciEnabled ? "/api/marci/search" : "/search"} method={marciEnabled ? "post" : "get"} className="ac-hero-search">
      <fieldset className="ac-search-tabs">
        <legend className="sr-only">Program type</legend>
        <label className="ac-search-tab">
          <input className="sr-only" type="radio" name="type" value="sober_living" defaultChecked />
          Sober Living
        </label>
        <label className="ac-search-tab">
          <input className="sr-only" type="radio" name="type" value="continued_care" />
          Continued Care
        </label>
      </fieldset>
      <div className="ac-hero-search-row">
        <label className="ac-hero-search-field">
          <MapPin aria-hidden="true" size={22} />
          <span className="sr-only">Describe the location and care you need</span>
          <SearchExampleInput enabled={marciEnabled} className="!min-h-8 !border-0 !bg-transparent !p-0 !text-base" name="q" maxLength={500} placeholder="City, state, or program name" />
        </label>
        <button className="focus-ring ac-button ac-button--primary" type="submit">Search</button>
      </div>
      {marciEnabled ? <p className="px-3 pb-3 text-sm text-muted-foreground">Describe what you need, then refine your results with filters.</p> : null}
    </form>
  );
}
