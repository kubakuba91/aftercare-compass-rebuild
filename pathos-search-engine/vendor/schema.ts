// Closed-record validation for document 03 shared types, configuration records,
// and request bodies. Unknown fields, explicit nulls (unless allowed), wrong types
// and out-of-bound values are rejected. No coercion or defaults.

export class SchemaError extends Error {}

export type Check = (v: unknown, path: string) => void;

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TS_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?Z$/;
const HEX64_RE = /^[0-9a-f]{64}$/;

export const fail = (path: string, msg: string): never => {
  throw new SchemaError(`${path}: ${msg}`);
};

export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export const isId = (v: unknown): v is string => typeof v === 'string' && ID_RE.test(v);
export const scalarLength = (s: string): number => [...s].length;

export const id: Check = (v, p) => {
  if (!isId(v)) fail(p, 'invalid Id');
};
export const text: Check = (v, p) => {
  if (typeof v !== 'string' || v.length === 0 || !v.isWellFormed() || scalarLength(v) > 2000) fail(p, 'invalid Text');
};
export const description: Check = (v, p) => {
  if (typeof v !== 'string' || v.length === 0 || !v.isWellFormed() || scalarLength(v) > 20000) fail(p, 'invalid Description');
};
export const bool: Check = (v, p) => {
  if (typeof v !== 'boolean') fail(p, 'expected boolean');
};
export const positiveInt: Check = (v, p) => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 1) fail(p, 'expected positive safe integer');
};
export const nonNegIntOrNull: Check = (v, p) => {
  if (v === null) return;
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) fail(p, 'expected nonnegative safe integer or null');
};
export const intRange = (lo: number, hi: number): Check => (v, p) => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < lo || v > hi) fail(p, `expected integer ${lo}-${hi}`);
};
export const timestamp: Check = (v, p) => {
  if (typeof v !== 'string') return fail(p, 'expected Timestamp');
  const m = TS_RE.exec(v);
  if (!m) return fail(p, 'invalid Timestamp');
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number];
  const dt = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) {
    fail(p, 'invalid Timestamp');
  }
};
export const hex64: Check = (v, p) => {
  if (typeof v !== 'string' || !HEX64_RE.test(v)) fail(p, 'expected 64 lowercase hex');
};
export const httpsUrl: Check = (v, p) => {
  if (typeof v !== 'string' || v.length > 2048) return fail(p, 'invalid URL');
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return fail(p, 'invalid URL');
  }
  if (u.protocol !== 'https:') fail(p, 'URL must be absolute HTTPS');
};
export const literal = (...values: readonly string[]): Check => (v, p) => {
  if (typeof v !== 'string' || !values.includes(v)) fail(p, `expected one of ${values.join('|')}`);
};
export const nullable = (c: Check): Check => (v, p) => {
  if (v !== null) c(v, p);
};

export const list = (item: Check, min: number, max: number, unique = true): Check => (v, p) => {
  if (!Array.isArray(v)) return fail(p, 'expected array');
  if (v.length < min || v.length > max) fail(p, `expected ${min}-${max} items`);
  v.forEach((x, k) => item(x, `${p}[${k}]`));
  if (unique) {
    const keys = v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x)));
    if (new Set(keys).size !== keys.length) fail(p, 'duplicate items');
  }
};
export const idList = (min = 1, max = 20): Check => list(id, min, max, true);

export type Shape = Record<string, Check>;

/** Closed object: every required key present, optional keys (suffix '?') may be absent. */
export const obj = (shape: Shape): Check => (v, p) => {
  if (!isPlainObject(v)) return fail(p, 'expected object');
  const required = new Set<string>();
  const all = new Map<string, Check>();
  for (const [k, c] of Object.entries(shape)) {
    const opt = k.endsWith('?');
    const name = opt ? k.slice(0, -1) : k;
    all.set(name, c);
    if (!opt) required.add(name);
  }
  for (const k of Object.keys(v)) {
    if (!all.has(k)) fail(p, `unknown field ${k}`);
  }
  for (const k of required) {
    if (!(k in v)) fail(p, `missing field ${k}`);
  }
  for (const [k, c] of all) {
    if (k in v) c(v[k], `${p}.${k}`);
  }
};

export function validate(check: Check, v: unknown, path = '$'): void {
  check(v, path);
}

export function isValid(check: Check, v: unknown): boolean {
  try {
    check(v, '$');
    return true;
  } catch (e) {
    if (e instanceof SchemaError) return false;
    throw e;
  }
}
