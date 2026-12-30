export function removeSearchFilterHref(
  query: Record<string, string | string[] | undefined>,
  key: string,
  value?: string
) {
  const params = new URLSearchParams();
  for (const [name, raw] of Object.entries(query)) {
    if (["page", "selected", "cursor"].includes(name) || (key === "delivery" && name === "virtualState")) continue;
    const values = Array.isArray(raw) ? raw : raw ? [raw] : [];
    for (const item of values) {
      if (name === key && (value === undefined || item === value)) continue;
      params.append(name, item);
    }
  }
  if (key === "searchLocation" || key === "searchKeywords") {
    const remaining = params.get(key === "searchLocation" ? "searchKeywords" : "searchLocation") || "";
    params.delete("searchLocation"); params.delete("searchKeywords");
    params.set("q", remaining); params.set("parsedQ", remaining);
  }
  if ((key === "q" || key === "searchLocation") && params.get("marciNotice") === "state") {
    for (const field of ["confirmCity", "confirmationNotice", "marciNotice", "parsedQ", "parseVersion"]) params.delete(field);
  }
  return `/search?${params.toString()}`;
}
