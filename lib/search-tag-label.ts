/** Public wording belongs to the filter meaning, not an internal category label. */
export function searchTagLabel(filterKey: string, value: string, type: string) {
  const clinical = type === "continued_care";
  switch (filterKey) {
    case "matAny": return clinical ? "MAT Offered" : "MAT Accepted";
    case "insuranceAny": return "Insurance Accepted";
    case "availability": return clinical ? "Accepting New Patients" : "Available Beds";
    case "verified": return "Verified";
    case "delivery": return value === "virtual" ? "Virtual Only" : "In Person";
    case "virtualState": return `Serves ${value}`;
    case "type": return clinical ? "Continued Care" : "Sober Living";
    case "minPrice": return `From $${value}/week`;
    case "maxPrice": return `Up to $${value}/week`;
    case "radius": return `Within ${value} miles`;
    default: return value === "Adults (18+)" ? "Adults 18+" : value;
  }
}
