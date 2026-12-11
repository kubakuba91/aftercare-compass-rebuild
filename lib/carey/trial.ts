import { CareyInputError, type CareySearch } from "./search";
import { parseSearchLocation } from "@/lib/search-location";

export type CareyTrial = { state: string; limit: number; expiresAt: string | null };
export function readCareyTrial(env: Record<string, string | undefined>, now = Date.now()): CareyTrial | null | "disabled" | "expired" {
  if (!Object.keys(env).some(key => key.startsWith("CAREY_TRIAL_"))) return null;
  if (env.CAREY_TRIAL_ACTIVE !== "true") return "disabled";
  const noExpiry = env.CAREY_TRIAL_NO_EXPIRY === "true";
  const expiry = Date.parse(env.CAREY_TRIAL_EXPIRES_AT ?? "");
  const state = parseSearchLocation(env.CAREY_TRIAL_STATE ?? "");
  const limit = Number(env.CAREY_TRIAL_MAX_RESULTS);
  if ((!noExpiry && !Number.isFinite(expiry)) || !state || state.city || !Number.isInteger(limit) || limit < 1 || limit > 5) return "disabled";
  if (!noExpiry && expiry <= now) return "expired";
  return { state: state.state.code, limit, expiresAt: noExpiry ? null : new Date(expiry).toISOString() };
}

export function constrainCareyTrial(input: CareySearch, trial: CareyTrial) {
  if (input.type !== "sober_living") throw new CareyInputError("This trial supports sober_living houses only.");
  const location = input.state ? parseSearchLocation(input.state) : parseSearchLocation(input.q);
  if (location && location.state.code !== trial.state) throw new CareyInputError(`This trial supports ${trial.state} only.`);
  return { ...input, state: trial.state, limit: Math.min(input.limit, trial.limit),
    ...(location && !input.state ? { city: location.city, q: "" } : {}) };
}
