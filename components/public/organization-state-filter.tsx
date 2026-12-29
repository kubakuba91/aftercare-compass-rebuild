"use client";

import { ChevronDown } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useOptimistic, useRef, useTransition } from "react";

type Option = { value: string; label: string };

export function OrganizationStateFilter({
  options,
  selected,
}: {
  options: Option[];
  selected: string[];
}) {
  const router = useRouter();
  const path = usePathname();
  const [pending, transition] = useTransition();
  const [checked, setChecked] = useOptimistic(selected);
  const dropdown = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const closeOutside = (event: Event) => {
      const menu = dropdown.current;
      if (menu?.open && !menu.contains(event.target as Node)) menu.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, []);

  function update(next: string[]) {
    const query = new URLSearchParams();
    next.forEach((value) => query.append("state", value));
    transition(() => {
      setChecked(next);
      router.replace(next.length ? path + "?" + query : path, {
        scroll: false,
      });
    });
  }

  const label = !checked.length
    ? "All states"
    : checked.length === 1
      ? options.find((o) => o.value === checked[0])?.label
      : checked.length + " states selected";

  return (
    <div className="relative z-20 h-12 w-full sm:w-64">
      <details
        ref={dropdown}
        className="ac-multiselect absolute inset-x-0 top-0 open:shadow-lg"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }
        }}
      >
        <summary className="flex cursor-pointer list-none justify-between gap-2 text-sm font-medium">
          <span className="truncate">
            <span className="sr-only">Filter by state: </span>
            {label}
          </span>
          <ChevronDown size={16} aria-hidden="true" />
        </summary>
        <fieldset
          className="ac-multiselect__menu grid max-h-72 gap-1 overflow-auto p-2"
          aria-busy={pending}
        >
          <legend className="sr-only">States</legend>
          <button
            type="button"
            className="ac-multiselect__option min-h-10 px-3 text-left text-sm font-semibold disabled:opacity-50"
            disabled={!checked.length}
            onClick={() => update([])}
          >
            All states
          </button>
          {options.map(({ value, label }) => (
            <label
              key={value}
              className="ac-multiselect__option flex min-h-10 cursor-pointer items-center gap-3 px-3 text-sm"
            >
              <input
                type="checkbox"
                checked={checked.includes(value)}
                onChange={(event) =>
                  update(
                    event.target.checked
                      ? [...checked, value]
                      : checked.filter((v) => v !== value),
                  )
                }
              />
              {label}
            </label>
          ))}
        </fieldset>
      </details>
    </div>
  );
}
