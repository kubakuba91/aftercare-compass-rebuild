// Strict JSON parsing and document 03 §5 canonical JSON.
// The parser rejects duplicate object keys, non-integer numbers, unsafe integers,
// lone UTF-16 surrogates and any trailing data. No coercion is performed.
import { createHash } from 'node:crypto';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export class JsonError extends Error {}

export function parseStrictJson(text: string): Json {
  let i = 0;
  const n = text.length;

  const ws = (): void => {
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) i++;
      else break;
    }
  };
  const fail = (msg: string): never => {
    throw new JsonError(msg);
  };

  const parseString = (): string => {
    // assumes text[i] === '"'
    i++;
    let out = '';
    while (true) {
      if (i >= n) fail('unterminated string');
      const c = text.charCodeAt(i);
      if (c === 0x22) {
        i++;
        break;
      }
      if (c < 0x20) fail('control character in string');
      if (c === 0x5c) {
        const e = text[i + 1];
        i += 2;
        switch (e) {
          case '"': out += '"'; break;
          case '\\': out += '\\'; break;
          case '/': out += '/'; break;
          case 'b': out += '\b'; break;
          case 'f': out += '\f'; break;
          case 'n': out += '\n'; break;
          case 'r': out += '\r'; break;
          case 't': out += '\t'; break;
          case 'u': {
            const hex = text.slice(i, i + 4);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('bad unicode escape');
            out += String.fromCharCode(parseInt(hex, 16));
            i += 4;
            break;
          }
          default:
            fail('bad escape');
        }
        continue;
      }
      out += text[i];
      i++;
    }
    if (!out.isWellFormed()) fail('lone surrogate');
    return out;
  };

  const parseNumber = (): number => {
    const m = /^-?(0|[1-9][0-9]*)([.eE])?/.exec(text.slice(i, i + 400));
    if (!m) fail('bad number');
    if (m![2] !== undefined) fail('non-integer number');
    const lit = m![0];
    i += lit.length;
    const v = Number(lit);
    if (!Number.isSafeInteger(v)) fail('unsafe integer');
    return v === 0 ? 0 : v; // normalize negative zero
  };

  const parseValue = (depth: number): Json => {
    if (depth > 64) fail('nesting too deep');
    ws();
    if (i >= n) fail('unexpected end');
    const ch = text[i];
    if (ch === '{') {
      i++;
      const obj: { [key: string]: Json } = Object.create(null);
      const seen = new Set<string>();
      ws();
      if (text[i] === '}') {
        i++;
        return { ...obj };
      }
      while (true) {
        ws();
        if (text[i] !== '"') fail('expected key');
        const key = parseString();
        if (seen.has(key)) fail('duplicate key');
        seen.add(key);
        ws();
        if (text[i] !== ':') fail('expected colon');
        i++;
        obj[key] = parseValue(depth + 1);
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === '}') {
          i++;
          break;
        }
        fail('expected , or }');
      }
      // Plain object with ordinary prototype for downstream use; keys preserved.
      const plain: { [key: string]: Json } = {};
      for (const k of Object.keys(obj)) {
        Object.defineProperty(plain, k, { value: obj[k], enumerable: true, writable: true, configurable: true });
      }
      return plain;
    }
    if (ch === '[') {
      i++;
      const arr: Json[] = [];
      ws();
      if (text[i] === ']') {
        i++;
        return arr;
      }
      while (true) {
        arr.push(parseValue(depth + 1));
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === ']') {
          i++;
          break;
        }
        fail('expected , or ]');
      }
      return arr;
    }
    if (ch === '"') return parseString();
    if (text.startsWith('true', i)) {
      i += 4;
      return true;
    }
    if (text.startsWith('false', i)) {
      i += 5;
      return false;
    }
    if (text.startsWith('null', i)) {
      i += 4;
      return null;
    }
    return parseNumber();
  };

  const v = parseValue(0);
  ws();
  if (i !== n) fail('trailing data');
  return v;
}

/** Decode UTF-8 strictly (invalid sequences rejected). */
export function decodeUtf8Strict(buf: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
}

function canonicalString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (cp <= 0x1f) out += '\\u' + cp.toString(16).padStart(4, '0');
    else out += ch;
  }
  return out + '"';
}

function compareCodePoints(a: string, b: string): number {
  const ai = [...a];
  const bi = [...b];
  const len = Math.min(ai.length, bi.length);
  for (let k = 0; k < len; k++) {
    const d = ai[k]!.codePointAt(0)! - bi[k]!.codePointAt(0)!;
    if (d !== 0) return d;
  }
  return ai.length - bi.length;
}

/** Canonical JSON per document 03 §5. */
export function canonicalJson(v: unknown): string {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) throw new JsonError('non-canonical number');
    return String(v === 0 ? 0 : v);
  }
  if (typeof v === 'string') {
    if (!v.isWellFormed()) throw new JsonError('lone surrogate');
    return canonicalString(v);
  }
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort(compareCodePoints);
    return '{' + keys.map((k) => canonicalString(k) + ':' + canonicalJson(o[k])).join(',') + '}';
  }
  throw new JsonError('unsupported value');
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}
