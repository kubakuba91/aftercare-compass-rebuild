"use client";
import { stateAliases } from "@/lib/us-states";
import { confirmedSearchStateHref } from "@/lib/confirm-search-state";

export function ConfirmSearchState({ city, query }: { city: string; query: Record<string, string | string[] | undefined> }) {
  return <section className="rounded-xl border border-border bg-white p-5" aria-labelledby="confirm-state-heading">
    <h1 id="confirm-state-heading" className="text-lg font-semibold">Which state is {city} in?</h1>
    <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={event => {
      event.preventDefault();
      const state = String(new FormData(event.currentTarget).get("state") || "");
      window.location.assign(confirmedSearchStateHref(query, city, state));
    }}>
      <label className="grid min-w-0 flex-1 gap-1 text-sm sm:max-w-xs">State
        <select name="state" required defaultValue="" className="min-h-11 rounded-lg border border-border bg-white px-3">
          <option value="" disabled>Choose a state</option>
          {Object.entries(stateAliases).map(([name, code]) => <option key={code} value={code}>{name.replace(/\b\w/g, letter => letter.toUpperCase())}</option>)}
        </select>
      </label>
      <button className="focus-ring ac-button ac-button--primary" type="submit">Show results</button>
    </form>
  </section>;
}
