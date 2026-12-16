// Builds the static toll tariff files in public/tolls/ from official sources, one adapter per operator
// (scripts/tolls/ops/*.mjs). See docs/TOLLS.md "Refreshing the tariffs".
//   node scripts/tolls/build.mjs                    # use cached downloads in .cache/tolls when present
//   node scripts/tolls/build.mjs --refresh          # download every source again
//   node scripts/tolls/build.mjs --only=ohio        # rebuild one operator; the others keep their published data
//   node scripts/tolls/build.mjs --allow-fail=ohio  # exit 0 even if that operator fails (its previous data is kept)
//   node scripts/tolls/build.mjs --refresh-fhwa     # re-download FHWA Table T-1 into scripts/tolls/data/fhwa-t1.json
// Requires curl and pdftotext (poppler-utils). Output is deterministic for the same inputs, and a region whose
// content did not change keeps its file (name and bytes), so a refresh that finds nothing new changes nothing.
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { TRACTOR_TRAILER, axleMap, classesFor } from './classes.mjs';
import { FACILITY_STATUSES, STATUSES, coverageRows, loadInventory, refreshFhwa } from './inventory.mjs';
import { ManualSourceMissing, bboxOf, compact, createContext, fixtureCents, sha256 } from './lib.mjs';
import { ADAPTERS } from './ops/index.mjs';
import { MAX_GZIP_KIB, REGION_PAD_DEG, REGIONS } from './regions.mjs';
import { coverageMarkdown, writeCoverageDoc } from './report.mjs';

const OUT = 'public/tolls';
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1]?.split(',').filter(Boolean) ?? null;
const ONLY = arg('only');
const ALLOW_FAIL = new Set(arg('allow-fail') ?? []);
const TODAY = process.env.TOLLS_VERIFIED ?? new Date().toISOString().slice(0, 10);
mkdirSync(OUT, { recursive: true });
const base = createContext({ refresh: process.argv.includes('--refresh'), today: TODAY });
if (process.argv.includes('--refresh-fhwa')) console.warn(`FHWA T-1: ${refreshFhwa(base)} rows`);

// ---- previous output: kept for operators that fail, are manual and missing, or are not rebuilt (--only) -------
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const prevIndex = existsSync(`${OUT}/index.json`) ? readJson(`${OUT}/index.json`) : { regions: [] };
const prevRegions = new Map(
  prevIndex.regions.filter((r) => existsSync(`${OUT}/${r.file}`)).map((r) => [r.id, { ...r, data: readJson(`${OUT}/${r.file}`) }]),
);
const prevFacility = new Map([...prevRegions.values()].flatMap((r) => r.data.facilities.map((f) => [f.id, f])));
const prevOf = (a) => (prevIndex.ops?.[a.id]?.facilities ?? []).map((id) => prevFacility.get(id)).filter(Boolean);

// ---- run every adapter -----------------------------------------------------------------------------------
const inOrder = (vs) => vs.every((v, i) => i === 0 || (vs[i - 1].to != null && Date.parse(vs[i - 1].to) <= Date.parse(v.from)));
function validate(a, facilities) {
  if (!REGIONS[a.region]) throw new Error(`unknown region ${a.region}`);
  if (a.classes) {
    const ids = classesFor(a.classes, TRACTOR_TRAILER);
    if (ids.length !== 1) throw new Error(`a 5-axle tractor-trailer matches ${ids.length} classes (${ids.join(', ')})`);
    axleMap(a.classes);
  }
  for (const f of facilities) {
    if (!FACILITY_STATUSES.includes(f.status)) throw new Error(`${f.id}: bad status ${f.status}`);
    if (!inOrder(f.versions)) throw new Error(`${f.id}: versions overlap or are out of order`);
    if (f.status === 'verified' && !f.versions.length) throw new Error(`${f.id}: verified without rates`);
  }
}

const HASHES = 'scripts/tolls/data/source-hashes.json';
const hashes = existsSync(HASHES) ? readJson(HASHES) : {};
/** Versions not in the previous output, e.g. "2029 from 2029-01-01T00:00:00-05:00". */
const newVersions = (a, facilities) => {
  const before = new Set(prevOf(a).flatMap((f) => f.versions.map((v) => `${f.id}/${v.id}`)));
  const fresh = facilities.flatMap((f) => f.versions.filter((v) => !before.has(`${f.id}/${v.id}`)).map((v) => `${v.id} from ${v.from}`));
  return prevOf(a).length && fresh.length ? ` NEW ${[...new Set(fresh)].join(', ')}` : '';
};

const report = [];
let failed = false;
const built = [];
for (const a of ADAPTERS) {
  const keep = (why) => {
    const prev = prevOf(a);
    built.push({ a, facilities: prev });
    return prev.length ? `${why} (kept previous data: ${prev.map((f) => f.id).join(', ')})` : why;
  };
  if (ONLY && !ONLY.includes(a.id)) {
    keep('');
    continue;
  }
  const logs = [];
  try {
    const facilities = a.build({ ...base, log: (m) => logs.push(m) }).map(compact);
    validate(a, facilities);
    let ok = 0;
    const bad = [];
    for (const fx of a.fixtures) {
      const f = facilities.find((x) => x.id === fx.facility);
      const got = f ? fixtureCents(f, fx) : null;
      if (got === fx.cents) ok++;
      else bad.push(`${fx.facility} ${fx.entry}→${fx.exit} ${fx.axles} axles ${fx.pay} at ${fx.at}: got ${got}, official ${fx.cents}`);
    }
    if (bad.length) throw new Error(`fixtures ${ok}/${a.fixtures.length}: ${bad.join('; ')}`);
    built.push({ a, facilities });
    hashes[a.id] = Object.fromEntries(a.sources.filter((u) => !(a.volatile ?? []).includes(u)).map((u) => [u, sha256(base.download(u))]));
    report.push(
      `OK ${a.id} ${a.versions().join(',') || '-'}${newVersions(a, facilities)} fixtures ${ok}/${a.fixtures.length}${logs.length ? ` (${logs.join('; ')})` : ''}`,
    );
  } catch (e) {
    if (e instanceof ManualSourceMissing) {
      report.push(`MANUAL ${a.id}: ${keep(e.message)}`);
      continue;
    }
    if (!ALLOW_FAIL.has(a.id)) failed = true;
    report.push(`FAIL ${a.id}: ${keep(String(e?.message ?? e).split('\n')[0])}`);
  }
}

// ---- region files ----------------------------------------------------------------------------------------
const strip = (r) => JSON.stringify({ ...r, generated: null, facilities: r.facilities.map((f) => ({ ...f, verified: null })) });
const regions = [];
for (const id of Object.keys(REGIONS)) {
  const facilities = built.filter((b) => b.a.region === id).flatMap((b) => b.facilities);
  if (!facilities.length) continue;
  const data = { schema: 1, region: id, generated: TODAY, bbox: bboxOf(facilities, REGION_PAD_DEG), facilities };
  const prev = prevRegions.get(id);
  const same = prev !== undefined && strip(prev.data) === strip(data);
  const json = same ? readFileSync(`${OUT}/${prev.file}`, 'utf8') : JSON.stringify(data);
  // a changed region always gets a new name: devices keep tariff files by name, so new content under a name they
  // already hold (a second build on the same day) would never reach them
  const dated = `${id}.${TODAY}.json`;
  const file = same ? prev.file : prev?.file === dated ? `${id}.${TODAY}-${createHash('sha256').update(json).digest('hex').slice(0, 8)}.json` : dated;
  if (!same) writeFileSync(`${OUT}/${file}`, json);
  const gz = gzipSync(json).length / 1024;
  if (gz > MAX_GZIP_KIB) report.push(`WARN region ${id}: ${gz.toFixed(0)} KiB gzipped (limit ${MAX_GZIP_KIB}); split it`);
  regions.push({
    id,
    file,
    bbox: data.bbox,
    states: [...new Set(facilities.flatMap((f) => f.states))],
    generated: same ? prev.data.generated : TODAY,
    kib: (json.length / 1024).toFixed(0),
    gz: gz.toFixed(0),
  });
}
const live = new Set(regions.map((r) => r.file));
for (const f of readdirSync(OUT)) if (f.endsWith('.json') && f !== 'index.json' && !live.has(f)) unlinkSync(`${OUT}/${f}`);

// ---- inventory, index, docs ----------------------------------------------------------------------------
const coverage = coverageRows({ ...loadInventory(), facilities: built.flatMap((b) => b.facilities) });
const byStatus = Object.fromEntries(STATUSES.map((s) => [s, coverage.filter((c) => c.status === s).length]));
const generated = regions.map((r) => r.generated).sort().pop() ?? TODAY;
const index = {
  schema: 1,
  generated,
  regions: regions.map(({ id, file, bbox, states }) => ({ id, file, bbox, states })),
  coverage: { verified: byStatus.verified, total: coverage.length, byStatus },
  ops: Object.fromEntries(built.map(({ a, facilities: fs }) => [a.id, { region: a.region, facilities: fs.map((f) => f.id) }])),
};
writeFileSync(`${OUT}/index.json`, JSON.stringify(index, null, 1));
writeFileSync(HASHES, `${JSON.stringify(Object.fromEntries(Object.entries(hashes).sort()), null, 1)}\n`);
writeFileSync('docs/tolls-coverage.json', `${JSON.stringify(coverage, null, 1)}\n`);
writeCoverageDoc('docs/TOLLS.md', coverageMarkdown(coverage, generated));

for (const r of regions) report.push(`REGION ${r.id} ${r.file} ${r.kib} KiB (${r.gz} KiB gzipped)`);
report.push(`COVERAGE ${Object.entries(byStatus).map(([k, v]) => `${k} ${v}`).join(', ')} of ${coverage.length}`);
const text = report.join('\n');
process.stdout.write(`${text}\n`);
writeFileSync('.cache/tolls/report.txt', `${text}\n`);
writeFileSync('.cache/tolls/sources.txt', `${base.files().sort().join('\n')}\n`);
if (failed) process.exitCode = 1;
