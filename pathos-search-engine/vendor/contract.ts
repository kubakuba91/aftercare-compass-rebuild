// Document 03 / 05 record types and closed schemas. These mirror the normative
// contract; they are not an independent definition.
import {
  fail, bool, description, hex64, httpsUrl, id, idList, intRange, list, literal, nonNegIntOrNull, nullable, obj,
  positiveInt, text, timestamp, type Check,
} from './schema.ts';

export const CONTRACT_VERSION = '1.1';

export const ACTION_TYPES = ['recommend_capability', 'suggest_next_step', 'resolve_moment'] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const RESOLUTION_TYPES = ['way_forward_accepted', 'declined', 'no_supported_option', 'referred', 'escalated'] as const;
export type ResolutionType = (typeof RESOLUTION_TYPES)[number];

export const ROLES = ['entry_gateway', 'agent_adapter', 'owner', 'reviewer'] as const;
export type Role = (typeof ROLES)[number];

export type MomentStatus = 'active' | 'resolved' | 'escalated';

export interface Definition {
  organizationId: string; definitionId: string; definitionVersion: string; triggerKinds: string[];
  ownerPrincipalId: string; objective: string; allowedCapabilityIds: string[]; policyVersion: string;
  catalogueVersion: string; claimSetVersion: string; resolutionTypes: ResolutionType[];
}
export interface Capability {
  capabilityId: string; title: string; description: string; sourceUrl: string; sourceRecordId: string; active: boolean;
}
export interface Catalogue {
  organizationId: string; catalogueVersion: string; sourceSha256: string; snapshotAt: string; provenance: string;
  capabilities: Capability[];
}
export interface Claim {
  claimId: string; capabilityId: string; statement: string; descriptionQuote: string;
  reviewStatus: 'proposed' | 'approved'; reviewedBy?: string; reviewedAt?: string;
}
export interface ClaimSet {
  organizationId: string; claimSetVersion: string; catalogueVersion: string; sourceSha256: string; claims: Claim[];
}
export interface Policy {
  organizationId: string; policyVersion: string; enabledActionTypes: ActionType[]; approvalActionTypes: string[];
  authorizationTtlSeconds: number;
}

export interface Moment {
  momentId: string; organizationId: string; definitionId: string; definitionVersion: string; engagementId: string;
  ownerPrincipalId: string; objective: string; status: MomentStatus; version: number; policyVersion: string;
  catalogueVersion: string; claimSetVersion: string; createdAt: string; resolvedAt?: string;
  resolution?: { resolutionType: ResolutionType; authorizationDecisionId: string; evidenceRefs: string[] };
}

export type SourceClass =
  | 'customer_statement' | 'agent_claim' | 'organizational_source' | 'policy_decision' | 'authorized_action'
  | 'verified_external_receipt' | 'human_attestation' | 'derived_metric';

export interface EventRecord {
  contractVersion: '1.1'; eventId: string; organizationId: string; momentId: string; engagementId: string;
  sequence: number; occurredAt: string; recordedAt: string;
  actor: { principalId: string; role: Role | 'engine' };
  eventType: string; sourceClass: SourceClass; policyVersion: string; catalogueVersion: string;
  claimSetVersion: string; definitionVersion: string; momentVersion: number; correlationId: string;
  causationId: string | null; actionId: string | null; result: string; payload: Record<string, unknown>;
}

// ---- Configuration record schemas (document 03 §2) ----
export const definitionSchema: Check = obj({
  organizationId: id, definitionId: id, definitionVersion: id, triggerKinds: idList(1, 20), ownerPrincipalId: id,
  objective: text, allowedCapabilityIds: idList(0, 100), policyVersion: id, catalogueVersion: id, claimSetVersion: id,
  resolutionTypes: list(literal(...RESOLUTION_TYPES), 1, 5),
});
export const capabilitySchema: Check = obj({
  capabilityId: id, title: text, description, sourceUrl: httpsUrl, sourceRecordId: id, active: bool,
});
export const catalogueSchema: Check = obj({
  organizationId: id, catalogueVersion: id, sourceSha256: hex64, snapshotAt: timestamp, provenance: text,
  capabilities: list(capabilitySchema, 0, 100, false),
});
export const claimSchema: Check = obj({
  claimId: id, capabilityId: id, statement: text, descriptionQuote: text,
  reviewStatus: literal('proposed', 'approved'), 'reviewedBy?': id, 'reviewedAt?': timestamp,
});
export const claimSetSchema: Check = obj({
  organizationId: id, claimSetVersion: id, catalogueVersion: id, sourceSha256: hex64,
  claims: list(claimSchema, 0, 100, false),
});
export const policySchema: Check = obj({
  organizationId: id, policyVersion: id, enabledActionTypes: list(literal(...ACTION_TYPES), 0, 3),
  approvalActionTypes: idList(0, 20), authorizationTtlSeconds: intRange(1, 300),
});

// ---- Request schemas (document 03 §§4–6, document 05 §3) ----
export const startRequestSchema: Check = obj({
  definitionId: id, trigger: obj({ kind: id, statement: text }), idempotencyKey: id,
});

const authorizeEnvelope = {
  actionId: id, actionType: id, expectedMomentVersion: positiveInt, policyVersion: id, catalogueVersion: id,
  claimSetVersion: id, idempotencyKey: id,
};

export const actionParameterSchemas: Record<ActionType, Check> = {
  recommend_capability: obj({
    capabilityId: id, claimIds: idList(1, 20), relationship: literal('direct', 'enabling'), 'applicationSuggestion?': text,
  }),
  suggest_next_step: obj({ kind: literal('personal_step', 'human_referral'), suggestion: text }),
  resolve_moment: obj({ resolutionType: literal(...RESOLUTION_TYPES), evidenceRefs: idList(1, 20) }),
};
const emptyParameters: Check = obj({});

export const authorizeRequestSchema: Check = (v, p) => {
  obj({ ...authorizeEnvelope, parameters: () => undefined })(v, p);
  const body = v as Record<string, unknown>;
  const t = body.actionType as string;
  const ps = (ACTION_TYPES as readonly string[]).includes(t) ? actionParameterSchemas[t as ActionType] : emptyParameters;
  ps(body.parameters, `${p}.parameters`);
};

export const resolveRequestSchema: Check = obj({
  resolutionType: literal(...RESOLUTION_TYPES), evidenceRefs: idList(1, 20), authorizationDecisionId: id,
  expectedMomentVersion: positiveInt, policyVersion: id, catalogueVersion: id, claimSetVersion: id, idempotencyKey: id,
});

export const INGEST_TYPES = [
  'customer.statement_recorded', 'customer.decision_recorded', 'recommendation.presented',
  'agent.observation_recorded', 'capability.considered', 'agent.usage_recorded', 'integration.error',
] as const;
export type IngestType = (typeof INGEST_TYPES)[number];

export const ingestPayloadSchemas: Record<IngestType, Check> = {
  'customer.statement_recorded': obj({ statement: text }),
  'customer.decision_recorded': (v, p) => {
    obj({
      disposition: literal('accepted', 'declined', 'gap_acknowledged', 'referral_requested', 'escalation_requested'),
      statement: text, 'proposalDecisionId?': id,
    })(v, p);
    const b = v as Record<string, unknown>;
    const needs = b.disposition === 'accepted' || b.disposition === 'referral_requested';
    if (needs && !('proposalDecisionId' in b)) fail(p, 'proposalDecisionId required for this disposition');
    if (!needs && 'proposalDecisionId' in b) fail(p, 'proposalDecisionId forbidden for this disposition');
  },
  'recommendation.presented': obj({ proposalDecisionId: id }),
  'agent.observation_recorded': obj({
    kind: literal('intent', 'reported_skill', 'constraint', 'interpretation'), observation: text, evidenceRefs: idList(0, 20),
  }),
  'capability.considered': obj({
    capabilityIds: idList(0, 20), matchResult: literal('direct', 'enabling', 'no_match'), rationale: text,
  }),
  'agent.usage_recorded': obj({
    provider: literal('openai', 'anthropic'), model: id, inputTokens: nonNegIntOrNull, outputTokens: nonNegIntOrNull,
    latencyMs: nonNegIntOrNull, estimatedCostMicrousd: nonNegIntOrNull, rateCardVersion: nullable(id),
  }),
  // Request accepts only the enumerated code. The persisted payload keeps the
  // document 05 shape {code, detail}, with detail generated by the engine
  // (sensitive.ts INTEGRATION_ERROR_SUMMARY); raw provider text is never accepted.
  'integration.error': obj({ code: literal('PROVIDER_UNAVAILABLE', 'PROVIDER_MALFORMED_OUTPUT') }),
};

/** Producer permission per document 05 §3 / 06 §1. */
export const INGEST_PRODUCER: Record<IngestType, Role> = {
  'customer.statement_recorded': 'entry_gateway',
  'customer.decision_recorded': 'entry_gateway',
  'recommendation.presented': 'entry_gateway',
  'agent.observation_recorded': 'agent_adapter',
  'capability.considered': 'agent_adapter',
  'agent.usage_recorded': 'agent_adapter',
  'integration.error': 'agent_adapter',
};
