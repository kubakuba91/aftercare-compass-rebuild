// Immutable, offline-reviewed seed artifacts (document 03 §2). Seeds are loaded
// and validated at startup; invalid or inconsistent seeds stop startup. Every
// artifact's exact bytes and SHA-256 are archived for replay (document 05 §5).
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  catalogueSchema, claimSetSchema, definitionSchema, policySchema,
  type Catalogue, type ClaimSet, type Definition, type Policy,
} from './contract.ts';
import { decodeUtf8Strict, parseStrictJson, sha256Hex } from './json.ts';
import { SchemaError, id, obj, list, literal, isPlainObject, validate } from './schema.ts';
import type { IdentityStore } from './identity.ts';

export class SeedError extends Error {}

export type ArtifactKind = 'definition' | 'policy' | 'catalogue' | 'claimSet';

export interface Artifact {
  organizationId: string;
  kind: ArtifactKind;
  /** Version key: definitionId@definitionVersion for definitions, version Id otherwise. */
  version: string;
  sha256: string;
  bytes: Uint8Array;
}

export interface OrgConfig {
  organizationId: string;
  definitions: Map<string, Definition>; // key definitionId@definitionVersion
  currentDefinitions: Map<string, string>; // definitionId -> definitionVersion
  policies: Map<string, Policy>;
  catalogues: Map<string, Catalogue>;
  claimSets: Map<string, ClaimSet>;
  artifacts: Artifact[];
}

const manifestSchema = obj({
  organizationId: id,
  artifacts: list(obj({ kind: literal('definition', 'policy', 'catalogue', 'claimSet'), path: (v, p) => {
    if (typeof v !== 'string' || v.length === 0) throw new SchemaError(`${p}: expected path`);
  } }), 1, 200, false),
  currentDefinitions: list(obj({ definitionId: id, definitionVersion: id }), 1, 20, false),
  'catalogueSources?': (v, p) => {
    if (!isPlainObject(v)) throw new SchemaError(`${p}: expected object`);
  },
});

export const defKey = (definitionId: string, definitionVersion: string): string => `${definitionId}@${definitionVersion}`;

function readJsonFile(path: string): { bytes: Uint8Array; value: unknown } {
  let bytes: Uint8Array;
  try {
    bytes = readFileSync(path);
  } catch {
    throw new SeedError(`seed artifact missing: ${path}`);
  }
  try {
    return { bytes, value: parseStrictJson(decodeUtf8Strict(bytes)) };
  } catch (e) {
    throw new SeedError(`seed artifact invalid JSON (${(e as Error).message}): ${path}`);
  }
}

/** Load one seed directory manifest into an OrgConfig and validate it fully. */
export function loadSeedManifest(manifestPath: string, identity: IdentityStore): OrgConfig {
  const { value: manifest } = readJsonFile(manifestPath);
  try {
    validate(manifestSchema, manifest);
  } catch (e) {
    throw new SeedError(`seed manifest invalid: ${(e as Error).message}`);
  }
  const m = manifest as {
    organizationId: string; artifacts: { kind: ArtifactKind; path: string }[];
    currentDefinitions: { definitionId: string; definitionVersion: string }[];
    catalogueSources?: Record<string, string>;
  };
  const base = dirname(manifestPath);
  const cfg: OrgConfig = {
    organizationId: m.organizationId, definitions: new Map(), currentDefinitions: new Map(), policies: new Map(),
    catalogues: new Map(), claimSets: new Map(), artifacts: [],
  };
  for (const a of m.artifacts) {
    const path = resolve(base, a.path);
    const { bytes, value } = readJsonFile(path);
    const schema = { definition: definitionSchema, policy: policySchema, catalogue: catalogueSchema, claimSet: claimSetSchema }[a.kind];
    try {
      validate(schema, value);
    } catch (e) {
      throw new SeedError(`${a.kind} ${a.path} invalid: ${(e as Error).message}`);
    }
    const rec = value as { organizationId: string };
    if (rec.organizationId !== m.organizationId) throw new SeedError(`${a.path}: organizationId mismatch`);
    let version: string;
    const put = <T>(map: Map<string, T>, key: string, v: T): void => {
      if (map.has(key)) throw new SeedError(`duplicate ${a.kind} version ${key}`);
      map.set(key, v);
    };
    switch (a.kind) {
      case 'definition': {
        const d = value as Definition;
        version = defKey(d.definitionId, d.definitionVersion);
        put(cfg.definitions, version, d);
        break;
      }
      case 'policy': version = (value as Policy).policyVersion; put(cfg.policies, version, value as Policy); break;
      case 'catalogue': version = (value as Catalogue).catalogueVersion; put(cfg.catalogues, version, value as Catalogue); break;
      case 'claimSet': version = (value as ClaimSet).claimSetVersion; put(cfg.claimSets, version, value as ClaimSet); break;
    }
    cfg.artifacts.push({ organizationId: m.organizationId, kind: a.kind, version, sha256: sha256Hex(bytes), bytes });
  }
  for (const c of m.currentDefinitions) {
    if (cfg.currentDefinitions.has(c.definitionId)) throw new SeedError(`duplicate current definition ${c.definitionId}`);
    if (!cfg.definitions.has(defKey(c.definitionId, c.definitionVersion))) {
      throw new SeedError(`current definition ${c.definitionId}@${c.definitionVersion} not archived`);
    }
    cfg.currentDefinitions.set(c.definitionId, c.definitionVersion);
  }
  // Catalogue source byte verification (optional per catalogue).
  for (const [ver, rel] of Object.entries(m.catalogueSources ?? {})) {
    const cat = cfg.catalogues.get(ver);
    if (!cat || typeof rel !== 'string') throw new SeedError(`catalogue source mapping invalid for ${ver}`);
    let bytes: Uint8Array;
    try {
      bytes = readFileSync(resolve(base, rel));
    } catch {
      throw new SeedError(`catalogue source missing for ${ver}`);
    }
    if (sha256Hex(bytes) !== cat.sourceSha256) throw new SeedError(`catalogue source checksum mismatch for ${ver}`);
  }
  validateOrgConfig(cfg, identity);
  return cfg;
}

/** Referential and integrity checks (document 03 §2, document 06 §1). */
export function validateOrgConfig(cfg: OrgConfig, identity: IdentityStore): void {
  const org = cfg.organizationId;
  for (const pol of cfg.policies.values()) {
    const overlap = pol.approvalActionTypes.filter((t) => (pol.enabledActionTypes as string[]).includes(t));
    if (overlap.length > 0) throw new SeedError(`policy ${pol.policyVersion}: action lists not disjoint`);
  }
  for (const cat of cfg.catalogues.values()) {
    const ids = cat.capabilities.map((c) => c.capabilityId);
    if (new Set(ids).size !== ids.length) throw new SeedError(`catalogue ${cat.catalogueVersion}: duplicate capabilityId`);
  }
  for (const cs of cfg.claimSets.values()) {
    const cat = cfg.catalogues.get(cs.catalogueVersion);
    if (!cat) throw new SeedError(`claim set ${cs.claimSetVersion}: catalogue ${cs.catalogueVersion} not found`);
    if (cs.sourceSha256 !== cat.sourceSha256) throw new SeedError(`claim set ${cs.claimSetVersion}: sourceSha256 mismatch`);
    const ids = cs.claims.map((c) => c.claimId);
    if (new Set(ids).size !== ids.length) throw new SeedError(`claim set ${cs.claimSetVersion}: duplicate claimId`);
    for (const cl of cs.claims) {
      const cap = cat.capabilities.find((c) => c.capabilityId === cl.capabilityId);
      if (!cap) throw new SeedError(`claim ${cl.claimId}: capability not in catalogue`);
      if (!cap.description.includes(cl.descriptionQuote)) throw new SeedError(`claim ${cl.claimId}: quote not verbatim in source description`);
      if (cl.reviewStatus === 'approved' && (cl.reviewedBy === undefined || cl.reviewedAt === undefined)) {
        throw new SeedError(`claim ${cl.claimId}: approved claim lacks reviewer identity/time`);
      }
    }
  }
  for (const d of cfg.definitions.values()) {
    const where = `definition ${d.definitionId}@${d.definitionVersion}`;
    const pol = cfg.policies.get(d.policyVersion);
    const cat = cfg.catalogues.get(d.catalogueVersion);
    const cs = cfg.claimSets.get(d.claimSetVersion);
    if (!pol) throw new SeedError(`${where}: policy not found`);
    if (!cat) throw new SeedError(`${where}: catalogue not found`);
    if (!cs) throw new SeedError(`${where}: claim set not found`);
    if (cs.catalogueVersion !== d.catalogueVersion) throw new SeedError(`${where}: claim set bound to other catalogue`);
    for (const capId of d.allowedCapabilityIds) {
      if (!cat.capabilities.some((c) => c.capabilityId === capId)) throw new SeedError(`${where}: capability ${capId} not in catalogue`);
    }
    const owner = identity.byPrincipalId(d.ownerPrincipalId);
    if (!owner || owner.organizationId !== org || owner.role !== 'owner' || !owner.enabled) {
      throw new SeedError(`${where}: owner must be one enabled same-tenant owner principal`);
    }
  }
}

/**
 * Current organizational authority. The static implementation serves validated
 * seeds. The withdraw/override hooks exist only for in-process fault simulation
 * (VER-01/02/03, RES-04); they are not reachable through any API route.
 */
export class Authority {
  private orgs = new Map<string, OrgConfig>();
  private withdrawn = new Set<string>();
  private currentOverride = new Map<string, string>();

  constructor(configs: OrgConfig[]) {
    for (const c of configs) {
      if (this.orgs.has(c.organizationId)) throw new SeedError(`duplicate organization ${c.organizationId}`);
      this.orgs.set(c.organizationId, c);
    }
  }

  allArtifacts(): Artifact[] {
    return [...this.orgs.values()].flatMap((o) => o.artifacts);
  }

  currentDefinition(org: string, definitionId: string): Definition | undefined {
    const cfg = this.orgs.get(org);
    if (!cfg) return undefined;
    const ver = this.currentOverride.get(`${org}/${definitionId}`) ?? cfg.currentDefinitions.get(definitionId);
    if (ver === undefined) return undefined;
    return cfg.definitions.get(defKey(definitionId, ver));
  }

  policy(org: string, ver: string): Policy | undefined {
    if (this.withdrawn.has(`${org}/policy`)) return undefined;
    return this.orgs.get(org)?.policies.get(ver);
  }

  catalogue(org: string, ver: string): Catalogue | undefined {
    if (this.withdrawn.has(`${org}/catalogue`)) return undefined;
    return this.orgs.get(org)?.catalogues.get(ver);
  }

  claimSet(org: string, ver: string): ClaimSet | undefined {
    if (this.withdrawn.has(`${org}/claimSet`)) return undefined;
    return this.orgs.get(org)?.claimSets.get(ver);
  }

  // ---- fault simulation hooks (tests/operator only) ----
  simulateWithdraw(org: string, kind: 'policy' | 'catalogue' | 'claimSet'): void {
    this.withdrawn.add(`${org}/${kind}`);
  }
  simulateRestore(org: string, kind: 'policy' | 'catalogue' | 'claimSet'): void {
    this.withdrawn.delete(`${org}/${kind}`);
  }
  simulateCurrentDefinition(org: string, definitionId: string, definitionVersion: string): void {
    const cfg = this.orgs.get(org);
    if (!cfg?.definitions.has(defKey(definitionId, definitionVersion))) throw new SeedError('definition version not archived');
    this.currentOverride.set(`${org}/${definitionId}`, definitionVersion);
  }
}
