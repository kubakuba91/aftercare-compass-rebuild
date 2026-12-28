// SQLite persistence: Moments, append-only event journal, decisions, durable
// idempotency results, engagement grants and archived seed artifacts.
// Journal, decision and dedup rows are immutable (enforced by triggers).
import { DatabaseSync } from 'node:sqlite';
import type { Artifact } from './config.ts';
import type { EventRecord, Moment } from './contract.ts';
import { sha256Hex } from './json.ts';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = FULL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS artifacts (
  organization_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  version TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes BLOB NOT NULL,
  PRIMARY KEY (organization_id, kind, version)
);

CREATE TABLE IF NOT EXISTS moments (
  moment_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  engagement_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('active','resolved','escalated')),
  version INTEGER NOT NULL CHECK (version IN (1,2)),
  json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  event_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  moment_id TEXT NOT NULL REFERENCES moments(moment_id),
  sequence INTEGER NOT NULL CHECK (sequence >= 1),
  event_type TEXT NOT NULL,
  json TEXT NOT NULL,
  UNIQUE (moment_id, sequence)
);

CREATE TABLE IF NOT EXISTS decisions (
  decision_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  moment_id TEXT NOT NULL REFERENCES moments(moment_id),
  action_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  actor_principal_id TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('allow','deny','approval_required')),
  event_id TEXT NOT NULL REFERENCES events(event_id),
  request_json TEXT NOT NULL,
  response_json TEXT NOT NULL,
  UNIQUE (organization_id, moment_id, action_id)
);

CREATE TABLE IF NOT EXISTS dedup (
  organization_id TEXT NOT NULL,
  actor_principal_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  scope TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  canonical_body TEXT NOT NULL,
  status INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  PRIMARY KEY (organization_id, actor_principal_id, operation, scope, idempotency_key)
);

CREATE TABLE IF NOT EXISTS grants (
  principal_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  engagement_id TEXT NOT NULL,
  active INTEGER NOT NULL CHECK (active IN (0,1)),
  PRIMARY KEY (principal_id, engagement_id)
);

CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS decisions_no_update BEFORE UPDATE ON decisions BEGIN SELECT RAISE(ABORT, 'decisions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS decisions_no_delete BEFORE DELETE ON decisions BEGIN SELECT RAISE(ABORT, 'decisions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS dedup_no_update BEFORE UPDATE ON dedup BEGIN SELECT RAISE(ABORT, 'dedup results are immutable'); END;
CREATE TRIGGER IF NOT EXISTS dedup_no_delete BEFORE DELETE ON dedup BEGIN SELECT RAISE(ABORT, 'dedup results are immutable'); END;
CREATE TRIGGER IF NOT EXISTS artifacts_no_update BEFORE UPDATE ON artifacts BEGIN SELECT RAISE(ABORT, 'artifacts are immutable'); END;
CREATE TRIGGER IF NOT EXISTS artifacts_no_delete BEFORE DELETE ON artifacts BEGIN SELECT RAISE(ABORT, 'artifacts are immutable'); END;
CREATE TRIGGER IF NOT EXISTS moments_no_delete BEFORE DELETE ON moments BEGIN SELECT RAISE(ABORT, 'moments cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS moments_terminal_only BEFORE UPDATE ON moments
  WHEN NOT (OLD.status = 'active' AND OLD.version = 1 AND NEW.status IN ('resolved','escalated') AND NEW.version = 2
            AND NEW.moment_id = OLD.moment_id AND NEW.organization_id = OLD.organization_id AND NEW.engagement_id = OLD.engagement_id)
  BEGIN SELECT RAISE(ABORT, 'invalid moment transition'); END;
`;

export interface DecisionRow {
  decisionId: string; organizationId: string; momentId: string; actionId: string; actionType: string;
  actorPrincipalId: string; decision: 'allow' | 'deny' | 'approval_required'; eventId: string;
  request: Record<string, unknown>; response: Record<string, unknown>;
}

export interface DedupRow { canonicalBody: string; status: number; response: string }

export class Store {
  readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  /** Archive seed artifacts; an existing version with different bytes is an integrity failure. */
  archiveArtifacts(artifacts: Artifact[]): void {
    const get = this.db.prepare('SELECT sha256 FROM artifacts WHERE organization_id=? AND kind=? AND version=?');
    const put = this.db.prepare('INSERT INTO artifacts (organization_id, kind, version, sha256, bytes) VALUES (?,?,?,?,?)');
    this.transaction(() => {
      for (const a of artifacts) {
        const row = get.get(a.organizationId, a.kind, a.version) as { sha256: string } | undefined;
        if (row) {
          if (row.sha256 !== a.sha256) throw new Error(`archived artifact ${a.kind} ${a.version} differs from seed (immutable version changed)`);
          continue;
        }
        if (sha256Hex(a.bytes) !== a.sha256) throw new Error('artifact checksum mismatch');
        put.run(a.organizationId, a.kind, a.version, a.sha256, a.bytes);
      }
    });
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* already rolled back */
      }
      throw e;
    }
  }

  // ---- Moments ----
  getMoment(momentId: string): Moment | undefined {
    const row = this.db.prepare('SELECT json FROM moments WHERE moment_id=?').get(momentId) as { json: string } | undefined;
    return row ? (JSON.parse(row.json) as Moment) : undefined;
  }
  insertMoment(m: Moment): void {
    this.db.prepare('INSERT INTO moments (moment_id, organization_id, engagement_id, status, version, json) VALUES (?,?,?,?,?,?)')
      .run(m.momentId, m.organizationId, m.engagementId, m.status, m.version, JSON.stringify(m));
  }
  updateMoment(m: Moment): void {
    this.db.prepare('UPDATE moments SET status=?, version=?, json=? WHERE moment_id=?').run(m.status, m.version, JSON.stringify(m), m.momentId);
  }

  // ---- Events ----
  maxSequence(momentId: string): number {
    const r = this.db.prepare('SELECT COALESCE(MAX(sequence),0) AS s FROM events WHERE moment_id=?').get(momentId) as { s: number };
    return Number(r.s);
  }
  latestEvent(momentId: string): EventRecord | undefined {
    const r = this.db.prepare('SELECT json FROM events WHERE moment_id=? ORDER BY sequence DESC LIMIT 1').get(momentId) as { json: string } | undefined;
    return r ? (JSON.parse(r.json) as EventRecord) : undefined;
  }
  insertEvent(e: EventRecord): void {
    this.db.prepare('INSERT INTO events (event_id, organization_id, moment_id, sequence, event_type, json) VALUES (?,?,?,?,?,?)')
      .run(e.eventId, e.organizationId, e.momentId, e.sequence, e.eventType, JSON.stringify(e));
  }
  /** Event by ID, constrained to one Moment (foreign IDs simply do not resolve). */
  getEventInMoment(momentId: string, eventId: string): EventRecord | undefined {
    const r = this.db.prepare('SELECT json FROM events WHERE moment_id=? AND event_id=?').get(momentId, eventId) as { json: string } | undefined;
    return r ? (JSON.parse(r.json) as EventRecord) : undefined;
  }
  eventsInRange(momentId: string, afterSequence: number, upTo: number, limit: number): EventRecord[] {
    const rows = this.db.prepare('SELECT json FROM events WHERE moment_id=? AND sequence>? AND sequence<=? ORDER BY sequence ASC LIMIT ?')
      .all(momentId, afterSequence, upTo, limit) as { json: string }[];
    return rows.map((r) => JSON.parse(r.json) as EventRecord);
  }
  allEvents(momentId: string): EventRecord[] {
    const rows = this.db.prepare('SELECT json FROM events WHERE moment_id=? ORDER BY sequence ASC').all(momentId) as { json: string }[];
    return rows.map((r) => JSON.parse(r.json) as EventRecord);
  }
  recentEvidence(momentId: string, limit: number): EventRecord[] {
    const rows = this.db.prepare(
      `SELECT json FROM events WHERE moment_id=? AND event_type NOT IN ('context.served','agent.usage_recorded')
       ORDER BY sequence DESC LIMIT ?`,
    ).all(momentId, limit) as { json: string }[];
    return rows.map((r) => JSON.parse(r.json) as EventRecord).reverse();
  }
  latestEventOfType(momentId: string, eventType: string): EventRecord | undefined {
    const r = this.db.prepare('SELECT json FROM events WHERE moment_id=? AND event_type=? ORDER BY sequence DESC LIMIT 1')
      .get(momentId, eventType) as { json: string } | undefined;
    return r ? (JSON.parse(r.json) as EventRecord) : undefined;
  }

  // ---- Decisions ----
  insertDecision(d: DecisionRow): void {
    this.db.prepare(`INSERT INTO decisions (decision_id, organization_id, moment_id, action_id, action_type, actor_principal_id,
      decision, event_id, request_json, response_json) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(d.decisionId, d.organizationId, d.momentId, d.actionId, d.actionType, d.actorPrincipalId, d.decision, d.eventId,
        JSON.stringify(d.request), JSON.stringify(d.response));
  }
  actionIdExists(organizationId: string, momentId: string, actionId: string): boolean {
    return this.db.prepare('SELECT 1 FROM decisions WHERE organization_id=? AND moment_id=? AND action_id=?').get(organizationId, momentId, actionId) !== undefined;
  }
  /** Decision by ID, constrained to one tenant/Moment. */
  getDecisionInMoment(organizationId: string, momentId: string, decisionId: string): DecisionRow | undefined {
    const r = this.db.prepare('SELECT * FROM decisions WHERE organization_id=? AND moment_id=? AND decision_id=?')
      .get(organizationId, momentId, decisionId) as Record<string, string> | undefined;
    if (!r) return undefined;
    return {
      decisionId: r.decision_id!, organizationId: r.organization_id!, momentId: r.moment_id!, actionId: r.action_id!,
      actionType: r.action_type!, actorPrincipalId: r.actor_principal_id!, decision: r.decision as DecisionRow['decision'],
      eventId: r.event_id!, request: JSON.parse(r.request_json!), response: JSON.parse(r.response_json!),
    };
  }

  // ---- Dedup ----
  getDedup(org: string, actor: string, operation: string, scope: string, key: string): DedupRow | undefined {
    const r = this.db.prepare(`SELECT canonical_body, status, response_json FROM dedup
      WHERE organization_id=? AND actor_principal_id=? AND operation=? AND scope=? AND idempotency_key=?`)
      .get(org, actor, operation, scope, key) as { canonical_body: string; status: number; response_json: string } | undefined;
    return r ? { canonicalBody: r.canonical_body, status: Number(r.status), response: r.response_json } : undefined;
  }
  insertDedup(org: string, actor: string, operation: string, scope: string, key: string, canonicalBody: string, status: number, response: string): void {
    this.db.prepare(`INSERT INTO dedup (organization_id, actor_principal_id, operation, scope, idempotency_key, canonical_body, status, response_json)
      VALUES (?,?,?,?,?,?,?,?)`).run(org, actor, operation, scope, key, canonicalBody, status, response);
  }

  // ---- Grants (trusted host bindings) ----
  setGrant(principalId: string, organizationId: string, engagementId: string, active: boolean): void {
    this.db.prepare(`INSERT INTO grants (principal_id, organization_id, engagement_id, active) VALUES (?,?,?,?)
      ON CONFLICT(principal_id, engagement_id) DO UPDATE SET active=excluded.active`)
      .run(principalId, organizationId, engagementId, active ? 1 : 0);
  }
  hasGrant(principalId: string, organizationId: string, engagementId: string): boolean {
    return this.db.prepare('SELECT 1 FROM grants WHERE principal_id=? AND organization_id=? AND engagement_id=? AND active=1')
      .get(principalId, organizationId, engagementId) !== undefined;
  }

  // ---- Counts (evidence snapshots) ----
  counts(): { moments: number; events: number; decisions: number; dedup: number } {
    const c = (t: string): number => Number((this.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n);
    return { moments: c('moments'), events: c('events'), decisions: c('decisions'), dedup: c('dedup') };
  }
}
