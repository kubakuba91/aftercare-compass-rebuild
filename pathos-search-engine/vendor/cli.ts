// Local operator CLI. Commands:
//   credentials  generate synthetic local credentials (default .local/, gitignored)
//   serve        start the local API on 127.0.0.1 (PATHOS_PORT, default 8787)
//   replay       verify the local database by deterministic replay
// Raw credentials are written only to credentials.json beside the principals
// file (PATHOS_PRINCIPALS) and are never printed.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { bootEngine, REPO_ROOT } from './bootstrap.ts';
import { createHttpServer } from './http.ts';
import { IdentityStore } from './identity.ts';
import { sha256Hex } from './json.ts';
import { replay } from './replay.ts';
import { Store } from './store.ts';

const LOCAL = resolve(REPO_ROOT, '.local');
const PRINCIPALS = process.env.PATHOS_PRINCIPALS ?? resolve(LOCAL, 'principals.json');
const DB = process.env.PATHOS_DB ?? resolve(LOCAL, 'pathos.db');

const SYNTHETIC_PRINCIPALS: [string, string, string, boolean?][] = [];
for (const [org, s] of [['org_a', 'a'], ['org_b', 'b'], ['org_marci_demo', 'marci']] as const) {
  SYNTHETIC_PRINCIPALS.push([`gw_${s}`, org, 'entry_gateway'], [`ad_${s}`, org, 'agent_adapter'], [`own_${s}`, org, 'owner'], [`rev_${s}`, org, 'reviewer', true]);
}

const cmd = process.argv[2];
if (cmd === 'credentials') {
  mkdirSync(dirname(PRINCIPALS), { recursive: true });
  if (existsSync(PRINCIPALS)) {
    console.error(`refusing to overwrite ${PRINCIPALS}`);
    process.exit(1);
  }
  const tokens: Record<string, string> = {};
  const principals = SYNTHETIC_PRINCIPALS.map(([principalId, organizationId, role, grant]) => {
    const token = randomBytes(32).toString('base64url');
    tokens[principalId] = token;
    return { principalId, organizationId, role, enabled: true, credentialSha256: sha256Hex(token), credentialLength: token.length, ...(grant ? { tenantReadGrant: true } : {}) };
  });
  writeFileSync(PRINCIPALS, JSON.stringify({ principals }, null, 2) + '\n', { mode: 0o600 });
  writeFileSync(resolve(dirname(PRINCIPALS), 'credentials.json'), JSON.stringify(tokens, null, 2) + '\n', { mode: 0o600 });
  console.log(`wrote ${PRINCIPALS} and credentials.json beside it (secrets not printed)`);
} else if (cmd === 'serve') {
  const identity = IdentityStore.fromFile(PRINCIPALS);
  const engine = bootEngine({ dbPath: DB, identity });
  const port = Number(process.env.PATHOS_PORT ?? 8787);
  createHttpServer(engine).listen(port, '127.0.0.1', () => console.log(`PathOS Moment Engine listening on http://127.0.0.1:${port}`));
} else if (cmd === 'replay') {
  const store = new Store(DB);
  try {
    console.log(JSON.stringify(replay(store)));
  } finally {
    store.close();
  }
} else {
  console.error('usage: node engine/src/cli.ts credentials|serve|replay');
  process.exit(2);
}
