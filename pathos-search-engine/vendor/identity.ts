// Synthetic trusted identity (document 06 §1). Opaque bearer credentials map to
// {principalId, organizationId, role, enabled}. Only SHA-256 digests of
// credentials are held; raw secrets never enter source, fixtures or telemetry.
import { readFileSync } from 'node:fs';
import { ROLES, type Role } from './contract.ts';
import { decodeUtf8Strict, parseStrictJson, sha256Hex } from './json.ts';
import { bool, hex64, id, intRange, list, literal, obj, validate } from './schema.ts';

export interface Principal {
  principalId: string;
  organizationId: string;
  role: Role;
  enabled: boolean;
  /** Reviewer only: explicitly configured tenant-wide read grant. */
  tenantReadGrant: boolean;
}

interface PrincipalEntry extends Principal {
  credentialSha256: string;
  /** Raw credential length; enables exact known-credential disclosure scanning without storing secrets. */
  credentialLength: number;
}

const principalsFileSchema = obj({
  principals: list(obj({
    principalId: id, organizationId: id, role: literal(...ROLES), enabled: bool, credentialSha256: hex64,
    credentialLength: intRange(16, 512), 'tenantReadGrant?': bool,
  }), 1, 1000, false),
});

export class IdentityStore {
  private byCredential = new Map<string, PrincipalEntry>();
  private byId = new Map<string, PrincipalEntry>();
  private credentialLengths = new Set<number>();

  constructor(entries: (Omit<PrincipalEntry, 'tenantReadGrant'> & { tenantReadGrant?: boolean })[]) {
    for (const e of entries) {
      const entry: PrincipalEntry = { ...e, tenantReadGrant: e.tenantReadGrant === true && e.role === 'reviewer' };
      if (this.byId.has(entry.principalId)) throw new Error(`duplicate principal ${entry.principalId}`);
      if (this.byCredential.has(entry.credentialSha256)) throw new Error('duplicate credential');
      this.byId.set(entry.principalId, entry);
      this.byCredential.set(entry.credentialSha256, entry);
      if (!Number.isSafeInteger(entry.credentialLength) || entry.credentialLength < 16 || entry.credentialLength > 512) {
        throw new Error('credentialLength must be 16-512');
      }
      this.credentialLengths.add(entry.credentialLength);
    }
  }

  static fromFile(path: string): IdentityStore {
    const value = parseStrictJson(decodeUtf8Strict(readFileSync(path)));
    validate(principalsFileSchema, value);
    return new IdentityStore((value as unknown as { principals: PrincipalEntry[] }).principals);
  }

  /** Digests and lengths of every configured credential (enabled or not), for disclosure checks. */
  credentialIndex(): { digests: Set<string>; lengths: Set<number> } {
    return { digests: new Set(this.byCredential.keys()), lengths: new Set(this.credentialLengths) };
  }


  /** Authenticate an opaque credential. Missing/unknown/disabled -> undefined (401). */
  authenticate(credential: string | undefined): Principal | undefined {
    if (credential === undefined || credential.length === 0) return undefined;
    const p = this.byCredential.get(sha256Hex(credential));
    if (!p || !p.enabled) return undefined;
    return this.publicView(p);
  }

  byPrincipalId(principalId: string): Principal | undefined {
    const p = this.byId.get(principalId);
    return p ? this.publicView(p) : undefined;
  }

  /** Operator/test configuration change (e.g. revocation). Not an API route. */
  setEnabled(principalId: string, enabled: boolean): void {
    const p = this.byId.get(principalId);
    if (!p) throw new Error('unknown principal');
    p.enabled = enabled;
  }

  private publicView(p: PrincipalEntry): Principal {
    return { principalId: p.principalId, organizationId: p.organizationId, role: p.role, enabled: p.enabled, tenantReadGrant: p.tenantReadGrant };
  }
}
