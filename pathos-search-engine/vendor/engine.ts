// PathOS Moment Engine: Start, Context, Authorize, Resolve (document 03), plus
// supporting Timeline and bounded material-event ingestion (document 05).
// Validation precedence follows document 03 §7 exactly; steps 4–8 of every POST
// run inside one serialized SQLite transaction.
import { randomUUID } from 'node:crypto';
import type { Authority } from './config.ts';
import {
  ACTION_TYPES, CONTRACT_VERSION, INGEST_PRODUCER, INGEST_TYPES, authorizeRequestSchema, ingestPayloadSchemas,
  resolveRequestSchema, startRequestSchema,
  type ActionType, type Catalogue, type ClaimSet, type Definition, type EventRecord, type IngestType, type Moment,
  type Policy, type ResolutionType, type SourceClass,
} from './contract.ts';
import type { IdentityStore, Principal } from './identity.ts';
import { canonicalJson, decodeUtf8Strict, parseStrictJson, sha256Hex, type Json } from './json.ts';
import { SchemaError, id, isPlainObject, literal, obj, validate, type Check } from './schema.ts';
import { decideAction, isAllowedProposal, resolutionEvidenceValid, type ConfigSnapshot, type Decision, type EvidenceView } from './evidence.ts';
import { INTEGRATION_ERROR_SUMMARY, containsSensitive } from './sensitive.ts';
import type { DecisionRow, Store } from './store.ts';

export const MAX_BODY_BYTES = 32 * 1024;

export interface EngineRequest {
  method: string;
  url: string; // path + optional query
  headers: Record<string, string | string[] | undefined>;
  body: Uint8Array;
  bodyTooLarge?: boolean;
}

export interface EngineResponse {
  status: number;
  /** Exact serialized JSON body. Durable retries return the stored string unchanged. */
  body: string;
  /** Fault simulation: the commit happened but the response is lost. */
  drop?: boolean;
}

export type Operation = 'start' | 'context' | 'authorize' | 'resolve' | 'ingest' | 'timeline';

export interface FaultHooks {
  /** Throwing here simulates a crash/failure before commit (CON-04). */
  beforeCommit?: (op: Operation) => void;
  /** Returning true simulates loss of the response after commit (CON-04). */
  afterCommit?: (op: Operation) => boolean;
}

export interface EngineOptions {
  store: Store;
  authority: Authority;
  identity: IdentityStore;
  now?: () => number;
  faults?: FaultHooks;
}

class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const MESSAGES: Record<string, string> = {
  INVALID_REQUEST: 'The request is malformed or violates the closed schema.',
  REQUEST_TOO_LARGE: 'The request body exceeds 32 KiB.',
  UNAUTHENTICATED: 'A valid credential is required.',
  ROUTE_FORBIDDEN: 'This principal role may not use this route.',
  EVENT_TYPE_FORBIDDEN: 'This principal role may not submit this event type.',
  MOMENT_NOT_FOUND: 'Moment not found.',
  ROUTE_NOT_FOUND: 'Route not found.',
  IDEMPOTENCY_CONFLICT: 'The idempotency key was already used with a different request.',
  ACTION_ID_CONFLICT: 'The action ID was already used in this Moment.',
  MOMENT_TERMINAL: 'The Moment is terminal.',
  MOMENT_VERSION_CONFLICT: 'The expected Moment version does not match.',
  POLICY_VERSION_CONFLICT: 'Policy version conflict.',
  CATALOGUE_VERSION_CONFLICT: 'Catalogue version conflict.',
  CLAIM_SET_VERSION_CONFLICT: 'Claim set version conflict.',
  DEFINITION_VERSION_CONFLICT: 'Definition version conflict.',
  DEFINITION_INVALID: 'The Moment definition is not available.',
  OWNER_INVALID: 'The configured accountable owner is not valid.',
  TRIGGER_INVALID: 'The trigger kind is not configured for this definition.',
  POLICY_UNAVAILABLE: 'Policy authority is unavailable.',
  CATALOGUE_UNAVAILABLE: 'Catalogue authority is unavailable.',
  RESOLUTION_AUTHORIZATION_INVALID: 'No current matching resolution authorization.',
  RESOLUTION_EVIDENCE_INVALID: 'Resolution evidence is not sufficient.',
  EVENT_EVIDENCE_INVALID: 'Event references or evidence are invalid.',
  STORE_UNAVAILABLE: 'Storage is unavailable; nothing was committed.',
};

/** Roles permitted per route (document 06 §1). */
const ROUTE_ROLES: Record<Operation, readonly string[]> = {
  start: ['entry_gateway'],
  context: ['entry_gateway', 'agent_adapter', 'owner', 'reviewer'],
  timeline: ['entry_gateway', 'agent_adapter', 'owner', 'reviewer'],
  authorize: ['agent_adapter'],
  resolve: ['agent_adapter'],
  ingest: ['entry_gateway', 'agent_adapter'],
};

interface Route { op: Operation; momentId?: string }

function matchRoute(method: string, path: string): Route | undefined {
  if (path === '/v1/moments' && method === 'POST') return { op: 'start' };
  const m = /^\/v1\/moments\/([^/]+)\/(context|authorizations|resolve|events)$/.exec(path);
  if (!m) return undefined;
  let momentId: string;
  try {
    momentId = decodeURIComponent(m[1]!);
  } catch {
    momentId = '';
  }
  const tail = m[2];
  if (tail === 'context' && method === 'GET') return { op: 'context', momentId };
  if (tail === 'authorizations' && method === 'POST') return { op: 'authorize', momentId };
  if (tail === 'resolve' && method === 'POST') return { op: 'resolve', momentId };
  if (tail === 'events' && method === 'POST') return { op: 'ingest', momentId };
  if (tail === 'events' && method === 'GET') return { op: 'timeline', momentId };
  return undefined;
}

const newId = (prefix: string): string => `${prefix}_${randomUUID().replaceAll('-', '')}`;


interface Ctx { principal: Principal; correlationId: string; now: number }

const ingestEnvelopeSchema: Check = obj({ eventType: literal(...INGEST_TYPES), payload: () => undefined, idempotencyKey: id });

export class Engine {
  readonly store: Store;
  readonly authority: Authority;
  readonly identity: IdentityStore;
  private readonly now: () => number;
  private readonly faults: FaultHooks;

  constructor(opts: EngineOptions) {
    this.store = opts.store;
    this.authority = opts.authority;
    this.identity = opts.identity;
    this.now = opts.now ?? Date.now;
    this.faults = opts.faults ?? {};
    this.store.archiveArtifacts(this.authority.allArtifacts());
  }

  // ---- Trusted host bindings (document 06 §1); not API routes ----
  /** Attach a Moment's engagement grant to a principal (e.g. the chosen adapter). */
  grantEngagement(principalId: string, momentId: string): void {
    const m = this.store.getMoment(momentId);
    const p = this.identity.byPrincipalId(principalId);
    if (!m || !p || p.organizationId !== m.organizationId) throw new Error('grant target invalid');
    this.store.setGrant(principalId, m.organizationId, m.engagementId, true);
  }
  revokeEngagement(principalId: string, momentId: string): void {
    const m = this.store.getMoment(momentId);
    if (!m) throw new Error('grant target invalid');
    this.store.setGrant(principalId, m.organizationId, m.engagementId, false);
  }

  handle(req: EngineRequest): EngineResponse {
    const correlationId = newId('cor');
    try {
      return this.dispatch(req, correlationId);
    } catch (e) {
      if (e instanceof HttpError) return errorResponse(e.status, e.code, correlationId);
      // Never leak internals; storage or unexpected failure commits nothing.
      return errorResponse(503, 'STORE_UNAVAILABLE', correlationId);
    }
  }

  private dispatch(req: EngineRequest, correlationId: string): EngineResponse {
    const qIndex = req.url.indexOf('?');
    const path = qIndex === -1 ? req.url : req.url.slice(0, qIndex);
    const query = qIndex === -1 ? undefined : req.url.slice(qIndex + 1);
    const route = matchRoute(req.method, path);
    if (!route) throw new HttpError(404, 'ROUTE_NOT_FOUND');

    // Step 1: transport validity, then authentication.
    if (req.bodyTooLarge || req.body.byteLength > MAX_BODY_BYTES) throw new HttpError(413, 'REQUEST_TOO_LARGE');
    const isPost = req.method === 'POST';
    let body: Json | undefined;
    if (isPost) {
      if (query !== undefined) throw new HttpError(400, 'INVALID_REQUEST');
      try {
        body = parseStrictJson(decodeUtf8Strict(req.body));
      } catch {
        throw new HttpError(400, 'INVALID_REQUEST');
      }
    }
    const principal = this.identity.authenticate(bearer(req.headers));
    if (!principal) throw new HttpError(401, 'UNAUTHENTICATED');

    // Step 2: route permission, then tenant-scoped target and engagement grant.
    if (!ROUTE_ROLES[route.op].includes(principal.role)) throw new HttpError(403, 'ROUTE_FORBIDDEN');
    let moment: Moment | undefined;
    if (route.momentId !== undefined) moment = this.loadScoped(principal, route.momentId);
    if (route.op === 'ingest' && isPlainObject(body) && typeof body.eventType === 'string'
      && (INGEST_TYPES as readonly string[]).includes(body.eventType)) {
      if (INGEST_PRODUCER[body.eventType as IngestType] !== principal.role) throw new HttpError(403, 'EVENT_TYPE_FORBIDDEN');
    }

    const ctx: Ctx = { principal, correlationId, now: this.now() };
    switch (route.op) {
      case 'start': return this.start(ctx, body);
      case 'authorize': return this.authorize(ctx, moment!, body);
      case 'resolve': return this.resolve(ctx, moment!, body);
      case 'ingest': return this.ingest(ctx, moment!, body);
      case 'context': return this.context(ctx, moment!, query, req.body);
      case 'timeline': return this.timeline(ctx, moment!, query, req.body);
    }
  }

  private loadScoped(principal: Principal, momentId: string): Moment {
    const m = this.store.getMoment(momentId);
    if (!m || m.organizationId !== principal.organizationId) throw new HttpError(404, 'MOMENT_NOT_FOUND');
    const granted =
      principal.role === 'owner' ||
      (principal.role === 'reviewer' && principal.tenantReadGrant) ||
      ((principal.role === 'entry_gateway' || principal.role === 'agent_adapter') &&
        this.store.hasGrant(principal.principalId, m.organizationId, m.engagementId));
    if (!granted) throw new HttpError(404, 'MOMENT_NOT_FOUND');
    return m;
  }

  // ---------------------------------------------------------------- POST core
  /**
   * Runs document 03 §7 steps 4–8 in one serialized transaction. `work` performs
   * steps 5–7 and returns the 2xx result; it persists its own effects through
   * the store inside this transaction.
   */
  private committed(
    op: Operation, ctx: Ctx, scope: string, body: Record<string, unknown>,
    work: () => { status: number; body: unknown },
  ): EngineResponse {
    const key = body.idempotencyKey as string;
    const { idempotencyKey: _omit, ...rest } = body;
    const canonical = canonicalJson(rest);
    const org = ctx.principal.organizationId;
    const actor = ctx.principal.principalId;
    let result: EngineResponse | undefined;
    try {
      this.store.transaction(() => {
        const prior = this.store.getDedup(org, actor, op, scope, key);
        if (prior) {
          if (prior.canonicalBody !== canonical) throw new HttpError(409, 'IDEMPOTENCY_CONFLICT');
          result = { status: prior.status, body: prior.response };
          return;
        }
        const out = work();
        const serialized = JSON.stringify(out.body);
        this.store.insertDedup(org, actor, op, scope, key, canonical, out.status, serialized);
        this.faults.beforeCommit?.(op);
        result = { status: out.status, body: serialized };
      });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(503, 'STORE_UNAVAILABLE');
    }
    if (this.faults.afterCommit?.(op)) return { ...result!, drop: true };
    return result!;
  }

  private parseBody(schema: Check, body: Json | undefined): Record<string, unknown> {
    try {
      validate(schema, body);
    } catch (e) {
      if (e instanceof SchemaError) throw new HttpError(400, 'INVALID_REQUEST');
      throw e;
    }
    // Credential-disclosure guard over the entire body (keys and values), before
    // dedup canonicalization or any persistence (QA-01).
    if (containsSensitive(body, this.identity.credentialIndex())) throw new HttpError(400, 'INVALID_REQUEST');
    return body as Record<string, unknown>;
  }

  /** Document 03 §7 step 6 for an existing Moment. */
  private checkConfig(m: Moment, req?: { policyVersion: string; catalogueVersion: string; claimSetVersion: string }): ConfigSnapshot {
    const org = m.organizationId;
    const def = this.authority.currentDefinition(org, m.definitionId);
    if (!def) throw new HttpError(409, 'DEFINITION_VERSION_CONFLICT');
    const policy = this.authority.policy(org, def.policyVersion);
    if (!policy) throw new HttpError(503, 'POLICY_UNAVAILABLE');
    const catalogue = this.authority.catalogue(org, def.catalogueVersion);
    const claimSet = this.authority.claimSet(org, def.claimSetVersion);
    if (!catalogue || !claimSet) throw new HttpError(503, 'CATALOGUE_UNAVAILABLE');
    if (m.policyVersion !== def.policyVersion || (req && req.policyVersion !== m.policyVersion)) {
      throw new HttpError(409, 'POLICY_VERSION_CONFLICT');
    }
    if (m.catalogueVersion !== def.catalogueVersion || (req && req.catalogueVersion !== m.catalogueVersion)) {
      throw new HttpError(409, 'CATALOGUE_VERSION_CONFLICT');
    }
    if (m.claimSetVersion !== def.claimSetVersion || (req && req.claimSetVersion !== m.claimSetVersion)) {
      throw new HttpError(409, 'CLAIM_SET_VERSION_CONFLICT');
    }
    if (m.definitionVersion !== def.definitionVersion) throw new HttpError(409, 'DEFINITION_VERSION_CONFLICT');
    return { definition: def, policy, catalogue, claimSet };
  }

  private appendEvent(
    ctx: Ctx, m: Moment,
    e: { eventType: string; sourceClass: SourceClass; result: string; payload: Record<string, unknown>;
      actionId: string | null; causationId?: string | null; eventId?: string },
  ): EventRecord {
    const latest = this.store.latestEvent(m.momentId);
    const ts = iso(ctx.now);
    const ev: EventRecord = {
      contractVersion: CONTRACT_VERSION,
      eventId: e.eventId ?? newId('evt'),
      organizationId: m.organizationId,
      momentId: m.momentId,
      engagementId: m.engagementId,
      sequence: (latest?.sequence ?? 0) + 1,
      occurredAt: ts,
      recordedAt: ts,
      actor: { principalId: ctx.principal.principalId, role: ctx.principal.role },
      eventType: e.eventType,
      sourceClass: e.sourceClass,
      policyVersion: m.policyVersion,
      catalogueVersion: m.catalogueVersion,
      claimSetVersion: m.claimSetVersion,
      definitionVersion: m.definitionVersion,
      momentVersion: m.version,
      correlationId: ctx.correlationId,
      causationId: e.causationId !== undefined ? e.causationId : (latest?.eventId ?? null),
      actionId: e.actionId,
      result: e.result,
      payload: e.payload,
    };
    this.store.insertEvent(ev);
    return ev;
  }

  // ---------------------------------------------------------------- Start
  private start(ctx: Ctx, raw: Json | undefined): EngineResponse {
    const body = this.parseBody(startRequestSchema, raw);
    const org = ctx.principal.organizationId;
    return this.committed('start', ctx, 'start', body, () => {
      const trigger = body.trigger as { kind: string; statement: string };
      const def = this.authority.currentDefinition(org, body.definitionId as string);
      if (!def) throw new HttpError(422, 'DEFINITION_INVALID');
      const owner = this.identity.byPrincipalId(def.ownerPrincipalId);
      if (!owner || owner.organizationId !== org || owner.role !== 'owner' || !owner.enabled) {
        throw new HttpError(422, 'OWNER_INVALID');
      }
      if (!def.triggerKinds.includes(trigger.kind)) throw new HttpError(422, 'TRIGGER_INVALID');
      if (!this.authority.policy(org, def.policyVersion)) throw new HttpError(503, 'POLICY_UNAVAILABLE');
      if (!this.authority.catalogue(org, def.catalogueVersion) || !this.authority.claimSet(org, def.claimSetVersion)) {
        throw new HttpError(503, 'CATALOGUE_UNAVAILABLE');
      }
      const moment: Moment = {
        momentId: newId('mom'),
        organizationId: org,
        definitionId: def.definitionId,
        definitionVersion: def.definitionVersion,
        engagementId: newId('eng'),
        ownerPrincipalId: def.ownerPrincipalId,
        objective: def.objective,
        status: 'active',
        version: 1,
        policyVersion: def.policyVersion,
        catalogueVersion: def.catalogueVersion,
        claimSetVersion: def.claimSetVersion,
        createdAt: iso(ctx.now),
      };
      this.store.insertMoment(moment);
      // Bind the generated engagement to the gateway's entry session (06 §1).
      this.store.setGrant(ctx.principal.principalId, org, moment.engagementId, true);
      const ev = this.appendEvent(ctx, moment, {
        eventType: 'moment.started', sourceClass: 'organizational_source', result: 'active', actionId: null, causationId: null,
        payload: {
          moment,
          trigger: { kind: trigger.kind, statement: trigger.statement, sourceClass: 'customer_statement', observedBy: ctx.principal.principalId },
        },
      });
      return { status: 201, body: { contractVersion: CONTRACT_VERSION, moment, eventId: ev.eventId, correlationId: ctx.correlationId } };
    });
  }

  // ---------------------------------------------------------------- Context
  private context(ctx: Ctx, scoped: Moment, query: string | undefined, rawBody: Uint8Array): EngineResponse {
    if (query !== undefined || rawBody.byteLength > 0) throw new HttpError(400, 'INVALID_REQUEST');
    this.checkConfig(scoped);
    let response: unknown;
    try {
      this.store.transaction(() => {
        const m = this.store.getMoment(scoped.momentId)!;
        const cfg = this.checkConfig(m);
        const evidence = this.store.recentEvidence(m.momentId, 100);
        const capabilities = cfg.catalogue.capabilities.filter((c) => c.active && cfg.definition.allowedCapabilityIds.includes(c.capabilityId));
        const capIds = new Set(capabilities.map((c) => c.capabilityId));
        const claims = cfg.claimSet.claims.filter((c) => c.reviewStatus === 'approved' && capIds.has(c.capabilityId));
        const active = m.status === 'active';
        let contextEventId: string | undefined;
        if (active) {
          contextEventId = this.appendEvent(ctx, m, {
            eventType: 'context.served', sourceClass: 'organizational_source', result: 'served', actionId: null,
            payload: { momentVersion: m.version },
          }).eventId;
        }
        response = {
          contractVersion: CONTRACT_VERSION, moment: m, definition: cfg.definition, policy: cfg.policy, capabilities, claims, evidence,
          allowedActionTypes: active ? [...cfg.policy.enabledActionTypes] : [],
          ...(contextEventId ? { contextEventId } : {}),
          correlationId: ctx.correlationId,
        };
        if (active) this.faults.beforeCommit?.('context');
      });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(503, 'STORE_UNAVAILABLE');
    }
    return { status: 200, body: JSON.stringify(response) };
  }

  // ---------------------------------------------------------------- Timeline
  private timeline(ctx: Ctx, m: Moment, query: string | undefined, rawBody: Uint8Array): EngineResponse {
    if (rawBody.byteLength > 0) throw new HttpError(400, 'INVALID_REQUEST');
    const params = new Map<string, string>();
    if (query !== undefined) {
      if (query.length === 0) throw new HttpError(400, 'INVALID_REQUEST');
      for (const part of query.split('&')) {
        const eq = part.indexOf('=');
        if (eq <= 0) throw new HttpError(400, 'INVALID_REQUEST');
        const k = part.slice(0, eq);
        const v = part.slice(eq + 1);
        if ((k !== 'cursor' && k !== 'limit') || params.has(k)) throw new HttpError(400, 'INVALID_REQUEST');
        params.set(k, v);
      }
    }
    const DEC = /^(0|[1-9][0-9]{0,15})$/;
    let limit = 50;
    if (params.has('limit')) {
      const l = params.get('limit')!;
      if (!DEC.test(l)) throw new HttpError(400, 'INVALID_REQUEST');
      limit = Number(l);
      if (limit < 1 || limit > 100) throw new HttpError(400, 'INVALID_REQUEST');
    }
    const max = this.store.maxSequence(m.momentId);
    let after = 0;
    let upper = max;
    if (params.has('cursor')) {
      const c = /^s\.(0|[1-9][0-9]{0,15})\.u\.(0|[1-9][0-9]{0,15})$/.exec(params.get('cursor')!);
      if (!c) throw new HttpError(400, 'INVALID_REQUEST');
      after = Number(c[1]);
      upper = Number(c[2]);
      if (!Number.isSafeInteger(after) || !Number.isSafeInteger(upper) || after > upper || upper > max) {
        throw new HttpError(400, 'INVALID_REQUEST');
      }
    }
    const events = this.store.eventsInRange(m.momentId, after, upper, limit);
    const last = events.length > 0 ? events[events.length - 1]!.sequence : after;
    const nextCursor = last < upper ? `s.${last}.u.${upper}` : null;
    return {
      status: 200,
      body: JSON.stringify({ contractVersion: CONTRACT_VERSION, events, nextCursor, upperSequence: upper, correlationId: ctx.correlationId }),
    };
  }

  // ---------------------------------------------------------------- Authorize
  private authorize(ctx: Ctx, scoped: Moment, raw: Json | undefined): EngineResponse {
    const body = this.parseBody(authorizeRequestSchema, raw);
    return this.committed('authorize', ctx, scoped.momentId, body, () => {
      const m = this.store.getMoment(scoped.momentId)!;
      if (m.status !== 'active') throw new HttpError(409, 'MOMENT_TERMINAL');
      if (body.expectedMomentVersion !== m.version) throw new HttpError(409, 'MOMENT_VERSION_CONFLICT');
      const cfg = this.checkConfig(m, body as never);
      const actionId = body.actionId as string;
      if (this.store.actionIdExists(m.organizationId, m.momentId, actionId)) throw new HttpError(409, 'ACTION_ID_CONFLICT');

      const [decision, reasonCode] = this.decide(m, cfg, body.actionType as string, body.parameters as Record<string, unknown>);
      const { idempotencyKey: _k, ...unkeyed } = body;
      const actionDigest = sha256Hex(canonicalJson({
        ...unkeyed, organizationId: m.organizationId, momentId: m.momentId, actorPrincipalId: ctx.principal.principalId,
      }));
      const decisionId = newId('dec');
      const eventId = newId('evt');
      const response = {
        contractVersion: CONTRACT_VERSION, decisionId, actionId, decision, reasonCode, actionDigest,
        policyVersion: m.policyVersion, catalogueVersion: m.catalogueVersion, claimSetVersion: m.claimSetVersion,
        momentVersion: m.version, actorPrincipalId: ctx.principal.principalId, issuedAt: iso(ctx.now),
        expiresAt: iso(ctx.now + cfg.policy.authorizationTtlSeconds * 1000), eventId, correlationId: ctx.correlationId,
      };
      this.appendEvent(ctx, m, {
        eventId, eventType: 'authorization.decided', sourceClass: 'policy_decision', result: decision, actionId,
        payload: { request: body, decision: response },
      });
      const row: DecisionRow = {
        decisionId, organizationId: m.organizationId, momentId: m.momentId, actionId, actionType: body.actionType as string,
        actorPrincipalId: ctx.principal.principalId, decision, eventId, request: body, response,
      };
      this.store.insertDecision(row);
      return { status: 200, body: response };
    });
  }

  /** Document 03 §5 fixed decision order (pure, shared with replay). */
  private decide(m: Moment, cfg: ConfigSnapshot, actionType: string, params: Record<string, unknown>): [Decision, string] {
    return decideAction(m, cfg, actionType, params, this.evidenceView(m));
  }

  private evidenceView(m: Moment): EvidenceView {
    const store = this.store;
    return {
      event: (eventId) => store.getEventInMoment(m.momentId, eventId),
      latestCustomerDecision: () => store.latestEventOfType(m.momentId, 'customer.decision_recorded'),
      decision: (decisionId) => store.getDecisionInMoment(m.organizationId, m.momentId, decisionId),
    };
  }

  /** Document 03 §6 fixed evidence predicates (pure, shared with replay). Evaluated at authorization and again at Resolve. */
  private resolutionEvidenceValid(m: Moment, def: Definition, type: ResolutionType, refs: string[]): boolean {
    return resolutionEvidenceValid(m, def, type, refs, this.evidenceView(m));
  }

  private isAllowedProposal(d: DecisionRow): boolean {
    return isAllowedProposal(d);
  }

  // ---------------------------------------------------------------- Resolve
  private resolve(ctx: Ctx, scoped: Moment, raw: Json | undefined): EngineResponse {
    const body = this.parseBody(resolveRequestSchema, raw);
    return this.committed('resolve', ctx, scoped.momentId, body, () => {
      const m = this.store.getMoment(scoped.momentId)!;
      if (m.status !== 'active') throw new HttpError(409, 'MOMENT_TERMINAL');
      if (body.expectedMomentVersion !== m.version) throw new HttpError(409, 'MOMENT_VERSION_CONFLICT');
      const cfg = this.checkConfig(m, body as never);
      const type = body.resolutionType as ResolutionType;
      const refs = body.evidenceRefs as string[];
      const d = this.store.getDecisionInMoment(m.organizationId, m.momentId, body.authorizationDecisionId as string);
      const p = d?.request.parameters as Record<string, unknown> | undefined;
      const bound = d !== undefined && d.decision === 'allow' && d.actionType === 'resolve_moment'
        && d.actorPrincipalId === ctx.principal.principalId
        && p?.resolutionType === type && canonicalJson(p?.evidenceRefs) === canonicalJson(refs)
        && d.response.momentVersion === body.expectedMomentVersion
        && d.response.policyVersion === body.policyVersion && d.response.catalogueVersion === body.catalogueVersion
        && d.response.claimSetVersion === body.claimSetVersion
        && ctx.now < Date.parse(d.response.expiresAt as string);
      if (!bound) throw new HttpError(422, 'RESOLUTION_AUTHORIZATION_INVALID');
      if (!this.resolutionEvidenceValid(m, cfg.definition, type, refs)) throw new HttpError(422, 'RESOLUTION_EVIDENCE_INVALID');

      const status = type === 'escalated' ? 'escalated' : 'resolved';
      const next: Moment = {
        ...m, status, version: 2, resolvedAt: iso(ctx.now),
        resolution: { resolutionType: type, authorizationDecisionId: d!.decisionId, evidenceRefs: refs },
      };
      this.store.updateMoment(next);
      const ev = this.appendEvent(ctx, next, {
        eventType: status === 'escalated' ? 'moment.escalated' : 'moment.resolved', sourceClass: 'organizational_source',
        result: status, actionId: d!.actionId, causationId: d!.eventId,
        payload: { moment: next, authorizationDecisionId: d!.decisionId, evidenceRefs: refs },
      });
      return { status: 200, body: { contractVersion: CONTRACT_VERSION, moment: next, eventId: ev.eventId, correlationId: ctx.correlationId } };
    });
  }

  // ---------------------------------------------------------------- Ingest
  private ingest(ctx: Ctx, scoped: Moment, raw: Json | undefined): EngineResponse {
    const body = this.parseBody(ingestEnvelopeSchema, raw);
    const type = body.eventType as IngestType;
    try {
      validate(ingestPayloadSchemas[type], body.payload, '$.payload');
    } catch (e) {
      if (e instanceof SchemaError) throw new HttpError(400, 'INVALID_REQUEST');
      throw e;
    }
    let payload = body.payload as Record<string, unknown>;
    return this.committed('ingest', ctx, scoped.momentId, body, () => {
      const m = this.store.getMoment(scoped.momentId)!;
      if (m.status !== 'active') throw new HttpError(409, 'MOMENT_TERMINAL');
      const cfg = this.checkConfig(m);
      const invalid = (): never => {
        throw new HttpError(422, 'EVENT_EVIDENCE_INVALID');
      };
      let sourceClass: SourceClass = 'agent_claim';
      let result = '';
      let actionId: string | null = null;
      let causationId: string | null | undefined;
      switch (type) {
        case 'customer.statement_recorded':
          sourceClass = 'customer_statement'; result = 'recorded';
          break;
        case 'customer.decision_recorded': {
          sourceClass = 'customer_statement'; result = payload.disposition as string;
          if (payload.proposalDecisionId !== undefined) {
            const p = this.store.getDecisionInMoment(m.organizationId, m.momentId, payload.proposalDecisionId as string);
            if (!p || !this.isAllowedProposal(p)) invalid();
            if (payload.disposition === 'referral_requested'
              && !(p!.actionType === 'suggest_next_step' && (p!.request.parameters as Record<string, unknown>).kind === 'human_referral')) invalid();
            const presented = this.store.allEvents(m.momentId).some((e) => e.eventType === 'recommendation.presented'
              && e.payload.proposalDecisionId === p!.decisionId);
            if (!presented) invalid();
            actionId = p!.actionId; causationId = p!.eventId;
          }
          break;
        }
        case 'recommendation.presented': {
          sourceClass = 'authorized_action'; result = 'presented';
          const p = this.store.getDecisionInMoment(m.organizationId, m.momentId, payload.proposalDecisionId as string);
          if (!p || !this.isAllowedProposal(p)) invalid();
          if (!(ctx.now < Date.parse(p!.response.expiresAt as string))) invalid();
          if (p!.response.policyVersion !== m.policyVersion || p!.response.catalogueVersion !== m.catalogueVersion
            || p!.response.claimSetVersion !== m.claimSetVersion) invalid();
          actionId = p!.actionId; causationId = p!.eventId;
          break;
        }
        case 'agent.observation_recorded':
          result = 'observed';
          for (const ref of payload.evidenceRefs as string[]) if (!this.store.getEventInMoment(m.momentId, ref)) invalid();
          break;
        case 'capability.considered': {
          result = payload.matchResult as string;
          const ids = payload.capabilityIds as string[];
          if (payload.matchResult !== 'no_match' && ids.length === 0) invalid();
          for (const capId of ids) {
            const cap = cfg.catalogue.capabilities.find((c) => c.capabilityId === capId);
            if (!cap || !cap.active || !cfg.definition.allowedCapabilityIds.includes(capId)) invalid();
          }
          break;
        }
        case 'agent.usage_recorded':
          result = 'reported';
          if (payload.estimatedCostMicrousd !== null && payload.rateCardVersion === null) invalid();
          break;
        case 'integration.error':
          result = 'failed';
          payload = { code: payload.code, detail: INTEGRATION_ERROR_SUMMARY[payload.code as keyof typeof INTEGRATION_ERROR_SUMMARY] };
          break;
      }
      const ev = this.appendEvent(ctx, m, { eventType: type, sourceClass, result, actionId, causationId, payload });
      return { status: 201, body: { contractVersion: CONTRACT_VERSION, event: ev, correlationId: ctx.correlationId } };
    });
  }
}

function bearer(headers: Record<string, string | string[] | undefined>): string | undefined {
  const h = headers.authorization;
  if (typeof h !== 'string') return undefined;
  const m = /^Bearer ([A-Za-z0-9._~+/=-]{1,512})$/.exec(h);
  return m ? m[1] : undefined;
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function errorResponse(status: number, code: string, correlationId: string): EngineResponse {
  return { status, body: JSON.stringify({ error: { code, message: MESSAGES[code] ?? 'Request failed.', correlationId } }) };
}
