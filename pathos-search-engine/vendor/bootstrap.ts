// Startup wiring: validate seeds against identity, open the store, archive
// artifacts and construct the engine. Invalid seeds stop startup.
import { resolve } from 'node:path';
import { Authority, loadSeedManifest } from './config.ts';
import { Engine, type FaultHooks } from './engine.ts';
import type { IdentityStore } from './identity.ts';
import { Store } from './store.ts';

export const REPO_ROOT = resolve(import.meta.dirname, '..', '..');
export const DEFAULT_SEEDS = ['seeds/synthetic-a', 'seeds/synthetic-b', 'seeds/marci'].map((d) => resolve(REPO_ROOT, d, 'seed-manifest.json'));

export interface BootOptions {
  dbPath: string;
  identity: IdentityStore;
  seedManifests?: string[];
  now?: () => number;
  faults?: FaultHooks;
}

export function bootEngine(opts: BootOptions): Engine {
  const configs = (opts.seedManifests ?? DEFAULT_SEEDS).map((p) => loadSeedManifest(p, opts.identity));
  const authority = new Authority(configs);
  const store = new Store(opts.dbPath);
  try {
    return new Engine({ store, authority, identity: opts.identity, ...(opts.now ? { now: opts.now } : {}), ...(opts.faults ? { faults: opts.faults } : {}) });
  } catch (e) {
    store.close();
    throw e;
  }
}
