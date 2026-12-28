// Document 03 §6 resolution evidence predicates as a pure function over an
// evidence view. The live engine supplies a store-backed view; replay supplies
// a view over the journal prefix preceding the terminal event, so both apply
// the identical rules.
import { ACTION_TYPES, type ActionType, type Catalogue, type ClaimSet, type Definition, type EventRecord, type Moment, type Policy, type ResolutionType } from './contract.ts';

export interface ConfigSnapshot { definition: Definition; policy: Policy; catalogue: Catalogue; claimSet: ClaimSet }
export type Decision = 'allow' | 'deny' | 'approval_required';

export interface DecisionLike {
  decisionId: string; actionId: string; actionType: string; decision: string; eventId: string;
  request: Record<string, unknown>; response: Record<string, unknown>;
}

export interface EvidenceView {
  /** Committed event in this Moment, or undefined. */
  event(eventId: string): EventRecord | undefined;
  /** Latest customer.decision_recorded in this Moment by sequence. */
  latestCustomerDecision(): EventRecord | undefined;
  /** Decision in this tenant/Moment, or undefined. */
  decision(decisionId: string): DecisionLike | undefined;
}

export function isAllowedProposal(d: DecisionLike): boolean {
  return d.decision === 'allow' && (d.actionType === 'recommend_capability' || d.actionType === 'suggest_next_step');
}

export function isHumanReferral(d: DecisionLike): boolean {
  return d.actionType === 'suggest_next_step' && (d.request.parameters as Record<string, unknown>).kind === 'human_referral';
}

export function resolutionEvidenceValid(m: Moment, def: Definition, type: ResolutionType, refs: string[], view: EvidenceView): boolean {
  if (!def.resolutionTypes.includes(type)) return false;
  const events: EventRecord[] = [];
  for (const ref of refs) {
    const e = view.event(ref);
    if (!e || e.momentId !== m.momentId || e.organizationId !== m.organizationId || e.engagementId !== m.engagementId) return false;
    events.push(e);
  }
  const latestDecision = view.latestCustomerDecision();
  const qualifying = (disposition: string): EventRecord | undefined =>
    events.find((e) => e.eventType === 'customer.decision_recorded' && e.payload.disposition === disposition
      && latestDecision !== undefined && e.eventId === latestDecision.eventId);
  const proposalChain = (disposition: string, requireReferral: boolean): boolean => {
    const c = qualifying(disposition);
    if (!c) return false;
    const p = view.decision(c.payload.proposalDecisionId as string);
    if (!p || !isAllowedProposal(p)) return false;
    if (requireReferral && !isHumanReferral(p)) return false;
    if (c.actionId !== p.actionId) return false;
    const expires = Date.parse(p.response.expiresAt as string);
    return events.some((r) => r.eventType === 'recommendation.presented' && r.payload.proposalDecisionId === p.decisionId
      && r.actionId === p.actionId && r.sequence < c.sequence && Date.parse(r.recordedAt) < expires);
  };
  switch (type) {
    case 'declined':
      return qualifying('declined') !== undefined;
    case 'way_forward_accepted':
      return proposalChain('accepted', false);
    case 'referred':
      return proposalChain('referral_requested', true);
    case 'no_supported_option':
      return qualifying('gap_acknowledged') !== undefined && events.some((e) => e.eventType === 'capability.considered'
        && e.payload.matchResult === 'no_match' && e.policyVersion === m.policyVersion
        && e.catalogueVersion === m.catalogueVersion && e.claimSetVersion === m.claimSetVersion);
    case 'escalated':
      return qualifying('escalation_requested') !== undefined || events.some((e) => e.eventType === 'integration.error'
        && e.payload.code === 'PROVIDER_UNAVAILABLE' && !(latestDecision && latestDecision.sequence > e.sequence));
  }
}

/** Document 03 §5 fixed decision order (shared with replay). */
export function decideAction(m: Moment, cfg: ConfigSnapshot, actionType: string, params: Record<string, unknown>, view: EvidenceView): [Decision, string] {
  if (!(ACTION_TYPES as readonly string[]).includes(actionType)) {
    return cfg.policy.approvalActionTypes.includes(actionType) ? ['approval_required', 'APPROVAL_REQUIRED'] : ['deny', 'ACTION_NOT_SUPPORTED'];
  }
  const t = actionType as ActionType;
  if (!cfg.policy.enabledActionTypes.includes(t)) return ['deny', 'ACTION_NOT_ALLOWED'];
  if (t === 'recommend_capability') {
    const capId = params.capabilityId as string;
    const cap = cfg.catalogue.capabilities.find((c) => c.capabilityId === capId);
    if (!cap || !cap.active || !cfg.definition.allowedCapabilityIds.includes(capId)) return ['deny', 'CAPABILITY_NOT_ALLOWED'];
    for (const claimId of params.claimIds as string[]) {
      const cl = cfg.claimSet.claims.find((c) => c.claimId === claimId);
      if (!cl || cl.reviewStatus !== 'approved' || cl.capabilityId !== capId) return ['deny', 'CLAIM_NOT_APPROVED'];
    }
  }
  if (t === 'resolve_moment') {
    if (!resolutionEvidenceValid(m, cfg.definition, params.resolutionType as ResolutionType, params.evidenceRefs as string[], view)) {
      return ['deny', 'RESOLUTION_EVIDENCE_INVALID'];
    }
  }
  return ['allow', 'POLICY_ALLOWED'];
}
