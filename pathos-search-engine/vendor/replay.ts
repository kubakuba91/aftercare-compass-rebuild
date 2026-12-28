// Deterministic replay (document 05 §5). Rebuilds Moment and decision projections
// from the append-only journal plus archived seed artifacts, compares them with
// persisted records, and validates every event-specific reference against the
// journal prefix that preceded it (QA-02). Any gap, mismatch, dangling/foreign
// reference or missing/tampered artifact stops replay.
import { canonicalJson, decodeUtf8Strict, parseStrictJson, sha256Hex } from './json.ts';
import {
  INGEST_PRODUCER, INGEST_TYPES, authorizeRequestSchema, ingestPayloadSchemas,
  type Catalogue, type ClaimSet, type Definition, type EventRecord, type IngestType, type Moment, type Policy, type ResolutionType,
} from './contract.ts';
import {
  decideAction, isAllowedProposal, isHumanReferral, resolutionEvidenceValid, type DecisionLike, type EvidenceView,
} from './evidence.ts';
import { INTEGRATION_ERROR_SUMMARY, isSensitiveString } from './sensitive.ts';
import { isValid } from './schema.ts';
import type { Store } from './store.ts';

export class ReplayError extends Error {}

export interface ReplayReport { moments: number; events: number; decisions: number; artifactsVerified: number }

const SOURCE_CLASS: Record<string, string> = {
  'moment.started': 'organizational_source', 'context.served': 'organizational_source', 'authorization.decided': 'policy_decision',
  'moment.resolved': 'organizational_source', 'moment.escalated': 'organizational_source',
  'customer.statement_recorded': 'customer_statement', 'customer.decision_recorded': 'customer_statement',
  'recommendation.presented': 'authorized_action', 'agent.observation_recorded': 'agent_claim', 'capability.considered': 'agent_claim',
  'agent.usage_recorded': 'agent_claim', 'integration.error': 'agent_claim',
};
const NO_SECRETS = { digests: new Set<string>(), lengths: new Set<number>() };

function fail(msg: string): never {
  throw new ReplayError(msg);
}

function anyString(v: unknown, pred: (s: string) => boolean): boolean {
  if (typeof v === 'string') return pred(v);
  if (Array.isArray(v)) return v.some((x) => anyString(x, pred));
  if (typeof v === 'object' && v !== null) return Object.entries(v).some(([k, x]) => pred(k) || anyString(x, pred));
  return false;
}

export function replay(store: Store): ReplayReport {
  const db = store.db;
  const artifacts = db.prepare('SELECT organization_id, kind, version, sha256, bytes FROM artifacts').all() as
    { organization_id: string; kind: string; version: string; sha256: string; bytes: Uint8Array }[];
  const archive = new Map<string, unknown>();
  for (const a of artifacts) {
    if (sha256Hex(a.bytes) !== a.sha256) fail(`artifact ${a.kind} ${a.version} tampered`);
    let parsed: unknown;
    try {
      parsed = parseStrictJson(decodeUtf8Strict(a.bytes));
    } catch {
      fail(`artifact ${a.kind} ${a.version} unreadable`);
    }
    archive.set(`${a.organization_id}/${a.kind}/${a.version}`, parsed);
  }
  const need = <T>(org: string, kind: string, version: string): T => {
    const v = archive.get(`${org}/${kind}/${version}`);
    if (!v) fail(`archived artifact missing: ${kind} ${version}`);
    return v as T;
  };

  const momentRows = db.prepare('SELECT moment_id, json FROM moments ORDER BY moment_id').all() as { moment_id: string; json: string }[];
  let eventCount = 0;
  let decisionCount = 0;
  for (const row of momentRows) {
    const stored = JSON.parse(row.json) as Moment;
    const events = store.allEvents(row.moment_id);
    if (events.length === 0) fail(`moment ${row.moment_id} has no history`);

    let projection: Moment | undefined;
    let cfg: { definition: Definition; policy: Policy; catalogue: Catalogue; claimSet: ClaimSet } | undefined;
    const seen = new Map<string, EventRecord>();
    const decisions = new Map<string, DecisionLike & { actorPrincipalId: string }>();
    const actionIds = new Set<string>();
    let latestCustomerDecision: EventRecord | undefined;
    // Evidence view over the journal prefix replayed so far.
    const view: EvidenceView = {
      event: (id) => seen.get(id),
      latestCustomerDecision: () => latestCustomerDecision,
      decision: (id) => decisions.get(id),
    };
    const presentedBefore = (decisionId: string): boolean =>
      [...seen.values()].some((x) => x.eventType === 'recommendation.presented' && x.payload.proposalDecisionId === decisionId);

    events.forEach((e, idx) => {
      const where = `${row.moment_id}#${e.sequence} ${e.eventType}`;
      if (e.sequence !== idx + 1) fail(`sequence gap in ${row.moment_id}`);
      if (seen.has(e.eventId)) fail('duplicate event id');
      if (e.momentId !== row.moment_id || e.organizationId !== stored.organizationId || e.engagementId !== stored.engagementId) {
        fail(`${where}: event scope mismatch`);
      }
      if (SOURCE_CLASS[e.eventType] === undefined) fail(`${where}: unknown event type`);
      if (e.sourceClass !== SOURCE_CLASS[e.eventType]) fail(`${where}: wrong source class`);
      if (e.occurredAt !== e.recordedAt) fail(`${where}: timestamp mismatch`);
      if (anyString(e.payload, (s) => isSensitiveString(s, NO_SECRETS))) fail(`${where}: credential-shaped material in payload`);
      const latest = idx > 0 ? events[idx - 1]! : undefined;

      if (idx === 0) {
        if (e.eventType !== 'moment.started' || e.causationId !== null || e.actionId !== null) fail('history must begin with moment.started');
        if (e.actor.role !== 'entry_gateway') fail(`${where}: started by non-gateway`);
        projection = e.payload.moment as Moment;
        const trig = e.payload.trigger as Record<string, unknown>;
        if (trig.observedBy !== e.actor.principalId || trig.sourceClass !== 'customer_statement') fail(`${where}: trigger attribution mismatch`);
        const org = projection.organizationId;
        const definition = need<Definition>(org, 'definition', `${projection.definitionId}@${projection.definitionVersion}`);
        cfg = {
          definition,
          policy: need<Policy>(org, 'policy', projection.policyVersion),
          catalogue: need<Catalogue>(org, 'catalogue', projection.catalogueVersion),
          claimSet: need<ClaimSet>(org, 'claimSet', projection.claimSetVersion),
        };
        if (definition.ownerPrincipalId !== projection.ownerPrincipalId || definition.policyVersion !== projection.policyVersion
          || definition.catalogueVersion !== projection.catalogueVersion || definition.claimSetVersion !== projection.claimSetVersion
          || projection.status !== 'active' || projection.version !== 1 || e.momentVersion !== 1) {
          fail('moment pins do not match archived definition');
        }
      } else {
        if (e.eventType === 'moment.started') fail(`${where}: second start`);
        if (projection!.status !== 'active') fail('event after terminal state');
        if (e.causationId === null || !seen.has(e.causationId)) fail(`${where}: causation not backward`);
      }
      const p = projection!;
      const c = cfg!;
      if (e.policyVersion !== p.policyVersion || e.catalogueVersion !== p.catalogueVersion
        || e.claimSetVersion !== p.claimSetVersion || e.definitionVersion !== p.definitionVersion) {
        fail(`${where}: event versions differ from pinned configuration`);
      }
      const expectCause = (id: string): void => {
        if (e.causationId !== id) fail(`${where}: causation mismatch`);
      };
      const expectLatestCause = (): void => {
        if (idx > 0) expectCause(latest!.eventId);
      };
      const ingest = (INGEST_TYPES as readonly string[]).includes(e.eventType);
      if (ingest) {
        if (e.actor.role !== INGEST_PRODUCER[e.eventType as IngestType]) fail(`${where}: producer role mismatch`);
        if (e.eventType !== 'integration.error' && !isValid(ingestPayloadSchemas[e.eventType as IngestType], e.payload)) {
          fail(`${where}: payload violates closed schema`);
        }
      }

      switch (e.eventType) {
        case 'moment.started':
          break;
        case 'context.served':
          if (e.actionId !== null || e.result !== 'served' || e.payload.momentVersion !== p.version) fail(`${where}: invalid context audit`);
          expectLatestCause();
          break;
        case 'authorization.decided': {
          const req = e.payload.request as Record<string, unknown>;
          const d = e.payload.decision as Record<string, unknown>;
          if (!isValid(authorizeRequestSchema, req)) fail(`${where}: journaled request invalid`);
          if (e.actor.role !== 'agent_adapter') fail(`${where}: decision actor role`);
          if (d.eventId !== e.eventId || d.actionId !== e.actionId || req.actionId !== e.actionId) fail(`${where}: decision/action linkage mismatch`);
          if (d.actorPrincipalId !== e.actor.principalId || d.decision !== e.result || d.issuedAt !== e.recordedAt) fail(`${where}: decision attribution mismatch`);
          if (d.momentVersion !== p.version || req.expectedMomentVersion !== p.version
            || d.policyVersion !== p.policyVersion || d.catalogueVersion !== p.catalogueVersion || d.claimSetVersion !== p.claimSetVersion
            || req.policyVersion !== p.policyVersion || req.catalogueVersion !== p.catalogueVersion || req.claimSetVersion !== p.claimSetVersion) {
            fail(`${where}: decision versions mismatch`);
          }
          if (Date.parse(d.expiresAt as string) !== Date.parse(d.issuedAt as string) + c.policy.authorizationTtlSeconds * 1000) fail(`${where}: expiry mismatch`);
          if (actionIds.has(e.actionId!) || decisions.has(d.decisionId as string)) fail(`${where}: duplicate action or decision`);
          const { idempotencyKey: _k, ...unkeyed } = req;
          const digest = sha256Hex(canonicalJson({ ...unkeyed, organizationId: p.organizationId, momentId: p.momentId, actorPrincipalId: e.actor.principalId }));
          if (d.actionDigest !== digest) fail(`${where}: action digest mismatch`);
          // Re-derive the decision from archived configuration and the journal prefix.
          const [decision, reason] = decideAction(p, c, req.actionType as string, req.parameters as Record<string, unknown>, view);
          if (decision !== d.decision || reason !== d.reasonCode) fail(`${where}: decision not reproducible from archived configuration`);
          expectLatestCause();
          actionIds.add(e.actionId!);
          decisions.set(d.decisionId as string, {
            decisionId: d.decisionId as string, actionId: e.actionId!, actionType: req.actionType as string, decision: d.decision as string,
            eventId: e.eventId, request: req, response: d, actorPrincipalId: e.actor.principalId,
          });
          break;
        }
        case 'recommendation.presented': {
          const d = decisions.get(e.payload.proposalDecisionId as string);
          if (!d || !isAllowedProposal(d)) fail(`${where}: presentation references no allowed proposal in this Moment`);
          if (e.actionId !== d!.actionId || e.result !== 'presented') fail(`${where}: presentation action mismatch`);
          if (!(Date.parse(e.recordedAt) < Date.parse(d!.response.expiresAt as string))) fail(`${where}: presented after expiry`);
          expectCause(d!.eventId);
          break;
        }
        case 'customer.decision_recorded': {
          if (e.result !== e.payload.disposition) fail(`${where}: result/disposition mismatch`);
          const pid = e.payload.proposalDecisionId as string | undefined;
          if (pid !== undefined) {
            const d = decisions.get(pid);
            if (!d || !isAllowedProposal(d)) fail(`${where}: customer decision references no allowed proposal in this Moment`);
            if (e.payload.disposition === 'referral_requested' && !isHumanReferral(d!)) fail(`${where}: referral without human_referral proposal`);
            if (!presentedBefore(pid)) fail(`${where}: customer decision precedes presentation`);
            if (e.actionId !== d!.actionId) fail(`${where}: customer decision action mismatch`);
            expectCause(d!.eventId);
          } else {
            if (e.actionId !== null) fail(`${where}: unexpected action link`);
            expectLatestCause();
          }
          latestCustomerDecision = e;
          break;
        }
        case 'agent.observation_recorded':
          if (e.actionId !== null || e.result !== 'observed') fail(`${where}: invalid observation envelope`);
          for (const ref of e.payload.evidenceRefs as string[]) if (!seen.has(ref)) fail(`${where}: dangling or foreign evidence reference`);
          expectLatestCause();
          break;
        case 'capability.considered': {
          const ids = e.payload.capabilityIds as string[];
          if (e.result !== e.payload.matchResult || e.actionId !== null) fail(`${where}: invalid consideration envelope`);
          if (e.payload.matchResult !== 'no_match' && ids.length === 0) fail(`${where}: empty match`);
          for (const id of ids) {
            const cap = c.catalogue.capabilities.find((x) => x.capabilityId === id);
            if (!cap || !cap.active || !c.definition.allowedCapabilityIds.includes(id)) fail(`${where}: capability outside archived snapshot`);
          }
          expectLatestCause();
          break;
        }
        case 'agent.usage_recorded':
          if (e.actionId !== null || e.result !== 'reported') fail(`${where}: invalid usage envelope`);
          if (e.payload.estimatedCostMicrousd !== null && e.payload.rateCardVersion === null) fail(`${where}: estimate without rate card`);
          expectLatestCause();
          break;
        case 'integration.error': {
          const code = e.payload.code as keyof typeof INTEGRATION_ERROR_SUMMARY;
          if (canonicalJson(e.payload) !== canonicalJson({ code, detail: INTEGRATION_ERROR_SUMMARY[code] }) || INTEGRATION_ERROR_SUMMARY[code] === undefined) {
            fail(`${where}: integration error detail is not the engine-generated summary`);
          }
          if (e.actionId !== null || e.result !== 'failed') fail(`${where}: invalid error envelope`);
          expectLatestCause();
          break;
        }
        case 'customer.statement_recorded':
          if (e.actionId !== null || e.result !== 'recorded') fail(`${where}: invalid statement envelope`);
          expectLatestCause();
          break;
        case 'moment.resolved':
        case 'moment.escalated': {
          const next = e.payload.moment as Moment;
          if (p.status !== 'active' || p.version !== 1 || next.version !== 2 || next.status !== e.result || e.momentVersion !== 2
            || next.momentId !== p.momentId || next.ownerPrincipalId !== p.ownerPrincipalId || `moment.${next.status}` !== e.eventType) {
            fail(`${where}: invalid terminal transition`);
          }
          const { status: _s, version: _v, resolvedAt: _r, resolution, ...rest } = next;
          const { status: _s2, version: _v2, ...prevRest } = p;
          if (canonicalJson(rest) !== canonicalJson(prevRest)) fail(`${where}: terminal event rewrote immutable Moment fields`);
          if (!resolution || next.resolvedAt !== e.recordedAt) fail(`${where}: terminal resolution missing`);
          const refs = e.payload.evidenceRefs as string[];
          if (e.payload.authorizationDecisionId !== resolution!.authorizationDecisionId || canonicalJson(refs) !== canonicalJson(resolution!.evidenceRefs)) {
            fail(`${where}: terminal payload disagrees with resolution`);
          }
          const d = decisions.get(resolution!.authorizationDecisionId);
          if (!d || d.decision !== 'allow' || d.actionType !== 'resolve_moment') fail(`${where}: terminal lacks resolve_moment allow in this Moment`);
          const params = d!.request.parameters as Record<string, unknown>;
          if (d!.actorPrincipalId !== e.actor.principalId || params.resolutionType !== resolution!.resolutionType
            || canonicalJson(params.evidenceRefs) !== canonicalJson(refs) || e.actionId !== d!.actionId) {
            fail(`${where}: terminal not bound to its authorization`);
          }
          if (!(Date.parse(e.recordedAt) < Date.parse(d!.response.expiresAt as string))) fail(`${where}: resolved on expired authorization`);
          if ((resolution!.resolutionType === 'escalated') !== (next.status === 'escalated')) fail(`${where}: status/type mismatch`);
          if (!resolutionEvidenceValid(p, c.definition, resolution!.resolutionType as ResolutionType, refs, view)) {
            fail(`${where}: terminal evidence invalid against journal`);
          }
          expectCause(d!.eventId);
          projection = next;
          break;
        }
        default:
          fail(`${where}: unknown event type`);
      }
      if (!e.eventType.startsWith('moment.') && e.momentVersion !== p.version) fail(`${where}: non-terminal event changed moment version`);
      seen.set(e.eventId, e);
    });

    if (canonicalJson(projection) !== canonicalJson(stored)) fail(`moment projection mismatch ${row.moment_id}`);
    const decRows = db.prepare('SELECT decision_id, action_id, action_type, actor_principal_id, decision, event_id, request_json, response_json FROM decisions WHERE moment_id=?').all(row.moment_id) as
      Record<string, string>[];
    if (decRows.length !== decisions.size) fail('decision count mismatch');
    for (const r of decRows) {
      const j = decisions.get(r.decision_id!);
      if (!j || canonicalJson(j.request) !== canonicalJson(JSON.parse(r.request_json!))
        || canonicalJson(j.response) !== canonicalJson(JSON.parse(r.response_json!)) || j.actionId !== r.action_id
        || j.actionType !== r.action_type || j.actorPrincipalId !== r.actor_principal_id || j.decision !== r.decision || j.eventId !== r.event_id) {
        fail('decision projection mismatch');
      }
    }
    eventCount += events.length;
    decisionCount += decRows.length;
  }
  return { moments: momentRows.length, events: eventCount, decisions: decisionCount, artifactsVerified: artifacts.length };
}
