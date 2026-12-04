/** Display aliases for historical population labels; stored values stay intact. */
export function populationLabel(value: string) {
  const match = value.trim().match(/^gender[\s\u2010-\u2015-]*responsive\s*\(\s*(men|women)\s+only\s*\)$/i);
  return match ? (match[1].toLowerCase() === "men" ? "Men" : "Women") : value;
}

export function populationLabels(values: readonly string[]) {
  return Array.from(new Set(values.map(populationLabel)));
}

/** Keep searches compatible with saved profiles and old bookmarked filter URLs. */
export function populationFilterValues(selected: readonly string[], available: readonly string[]) {
  const labels = new Set(populationLabels(selected));
  const legacy = ["Gender-responsive (Men only)", "Gender-responsive (Women only)"];
  return Array.from(new Set([...populationLabels(selected), ...selected, ...available, ...legacy].filter((value) => labels.has(populationLabel(value)))));
}

/** One checkbox per label, retaining a saved raw value when it is selected. */
export function populationOptionChoices(options: readonly string[], selected: readonly string[] = []) {
  return populationLabels(options).map((label) =>
    selected.find((value) => populationLabel(value) === label) ?? options.find((value) => populationLabel(value) === label)!
  );
}
