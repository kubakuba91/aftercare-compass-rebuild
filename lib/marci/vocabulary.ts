export function isInsuranceCoverage(value: string) {
  // Placeholder/negative option labels are not positive insurance evidence.
  return !/\b(no|not|unknown|call|verify|confirm|contact)\b/i.test(value) &&
    /insurance|medicaid|medicare|commercial|tricare|veterans affairs|community care network/i.test(value);
}
export function insuranceOptionsForSelection(value: string, allowed: readonly string[]) {
  const family = /^(medicaid|medicare)$/i.exec(value)?.[1];
  if (family) return allowed.filter(option => new RegExp(`\\b${family}\\b`, "i").test(option));
  if (/^commercial insurance$/i.test(value)) return allowed.filter(option => /commercial|private insurance/i.test(option));
  return allowed.filter(option => option.toLowerCase() === value.toLowerCase());
}
