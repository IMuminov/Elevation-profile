// The sync of §5.3 wired to the app (Part 10): the shared stores of the corrections, the trip records, the costs and the
// mileage log, the facts store, the Telegram login. One for the app; started with the loads service.
import { loadAuth } from '../loads/auth';
import { sharedMileage } from '../loads/mileage';
import { sharedCostStore } from '../money/costs';
import { listFacts, postCosts, postEdit, postEnrich, postSeen, putFacts } from './botWork';
import { sharedEditsStore, sharedSeenStore } from './editsStore';
import { sharedEnrichStore } from './enrichStore';
import { sharedFactsStore } from './factsStore';
import { createWorkSync, type WorkSync } from './sync';

export async function createAppSync(): Promise<WorkSync> {
  const facts = await sharedFactsStore();
  let storage: Storage | null;
  try { storage = window.localStorage; } catch { storage = null; }
  return createWorkSync({
    auth: loadAuth,
    api: { postEdit, postSeen, postEnrich, postCosts, putFacts, listFacts: (a) => listFacts(a) },
    edits: sharedEditsStore(), seen: sharedSeenStore(), enrich: sharedEnrichStore(), costs: sharedCostStore(), mileage: sharedMileage(),
    facts: { all: () => facts.all(), subscribe: (fn) => facts.subscribe(fn) },
    storage,
  });
}
