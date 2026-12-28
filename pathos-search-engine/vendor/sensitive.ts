// Deterministic credential-disclosure guard applied to every POST body at the
// request boundary (document 03 §7 step 3), before idempotency canonicalization
// or persistence. A rejected request has no Moment effects and reserves no key.
//
// Two rule families:
//  1. Known credentials: any substring whose SHA-256 equals a configured
//     principal credential digest (enabled or disabled). Exact, no heuristics.
//  2. Credential-shaped material: bearer tokens, provider-style API keys and
//     private-key blocks. Fixed patterns; no semantic inference.
import { sha256Hex } from './json.ts';

const BEARER_CHARS = /^[A-Za-z0-9._~+/=-]+$/;
const PATTERNS: RegExp[] = [
  /\bbearer\s+[A-Za-z0-9._~+/=-]{8,}/i,
  /\bsk-[A-Za-z0-9_-]{16,}/, // provider-style secret keys (sk-..., incl. sk-ant-/sk-proj- forms)
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/, // cloud access key IDs
  /\bgh[pousr]_[A-Za-z0-9]{30,}/, // source-host tokens
];

export interface CredentialIndex {
  digests: ReadonlySet<string>;
  lengths: ReadonlySet<number>;
}

function stringContainsKnownCredential(s: string, idx: CredentialIndex): boolean {
  for (const len of idx.lengths) {
    if (s.length < len) continue;
    for (let i = 0; i + len <= s.length; i++) {
      const window = s.slice(i, i + len);
      if (!BEARER_CHARS.test(window)) continue;
      if (idx.digests.has(sha256Hex(window))) return true;
    }
  }
  return false;
}

export function isSensitiveString(s: string, idx: CredentialIndex): boolean {
  return PATTERNS.some((p) => p.test(s)) || stringContainsKnownCredential(s, idx);
}

/** True if any string (object key or value) anywhere in the value is sensitive. */
export function containsSensitive(v: unknown, idx: CredentialIndex): boolean {
  if (typeof v === 'string') return isSensitiveString(v, idx);
  if (Array.isArray(v)) return v.some((x) => containsSensitive(x, idx));
  if (typeof v === 'object' && v !== null) {
    return Object.entries(v).some(([k, x]) => isSensitiveString(k, idx) || containsSensitive(x, idx));
  }
  return false;
}

/** Engine-generated safe summaries; raw provider error text is never accepted or stored. */
export const INTEGRATION_ERROR_SUMMARY: Record<'PROVIDER_UNAVAILABLE' | 'PROVIDER_MALFORMED_OUTPUT', string> = {
  PROVIDER_UNAVAILABLE: 'Agentware provider was unavailable. Engine-generated summary; provider detail not retained.',
  PROVIDER_MALFORMED_OUTPUT: 'Agentware provider output failed validation. Engine-generated summary; provider detail not retained.',
};
