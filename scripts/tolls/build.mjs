// Interim runner (Part 1 step 1): same single-region output as before the move to ops/.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { bboxOf, compact, createContext } from './lib.mjs';
import ohio from './ops/ohio.mjs';
import pennsylvania from './ops/pennsylvania.mjs';
import newJersey from './ops/new-jersey.mjs';
import portAuthority from './ops/port-authority.mjs';

const OUT = 'public/tolls';
const TODAY = process.env.TOLLS_VERIFIED ?? new Date().toISOString().slice(0, 10);
mkdirSync(OUT, { recursive: true });
const ctx = { ...createContext({ refresh: process.argv.includes('--refresh'), today: TODAY }), log: (m) => console.warn(m) };
const facilities = [ohio, pennsylvania, newJersey, portAuthority].flatMap((a) => a.build(ctx)).map(compact);
const region = { schema: 1, region: 'oh-pa-nj', generated: TODAY, bbox: bboxOf(facilities), facilities };
const file = `oh-pa-nj.${TODAY}.json`;
writeFileSync(`${OUT}/${file}`, JSON.stringify(region));
const inventory = JSON.parse(readFileSync('scripts/tolls/data/fhwa-t1.json', 'utf8')).rows;
const covered = new Map();
for (const f of facilities) for (const id of f.fhwaIds) covered.set(id, f);
const coverage = inventory.map((e) => {
  const f = covered.get(e.id);
  return { ...e, facility: f?.id ?? null, status: f ? f.status : 'pending' };
});
writeFileSync(`${OUT}/index.json`, JSON.stringify({ schema: 1, generated: TODAY, regions: [{ id: 'oh-pa-nj', file, bbox: region.bbox, states: ['OH', 'PA', 'NJ'] }], coverage: { verified: coverage.filter((c) => c.status === 'verified').length, total: coverage.length } }, null, 1));
writeFileSync('docs/tolls-coverage.json', JSON.stringify(coverage, null, 1));
