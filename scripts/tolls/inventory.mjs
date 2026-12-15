// Nationwide inventory: FHWA Table T-1 (snapshot in data/fhwa-t1.json), the additions FHWA lacks
// (data/inventory-extra.json) and the tier plan (docs/tolls-tiers.json) → docs/tolls-coverage.json rows.
import { readFileSync, writeFileSync } from 'node:fs';

const FHWA_SNAPSHOT = 'scripts/tolls/data/fhwa-t1.json';
const EXTRA = 'scripts/tolls/data/inventory-extra.json';
const TIERS = 'docs/tolls-tiers.json';
export const FHWA_TABLES = [1, 2, 3, 4].map((n) => `https://www.fhwa.dot.gov/policyinformation/tollpage/t1part1_table${n}.cfm`);

/** Statuses a facility can have (src/tolls/types.ts `FacilityStatus`). */
export const FACILITY_STATUSES = ['verified', 'pending', 'trucks-prohibited', 'local', 'out-of-scope'];
/**
 * Statuses a coverage row can have: a facility's, or `no-truck-toll` (the operator's rule means a 5-axle truck is never
 * charged, e.g. express lanes that are free off-peak and give large trucks no tag at peak; coverage only, no facility).
 * `trucks-prohibited?` in the tier plan is still `pending` until confirmed.
 */
export const STATUSES = [...FACILITY_STATUSES, 'no-truck-toll'];
/** Tier-plan statuses that need the operator's rule (`{ rule, url, checked }`) in the named field. */
const RULED = { 'trucks-prohibited': 'ban', 'no-truck-toll': 'noToll' };

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));

/**
 * Re-download FHWA T-1 (`--refresh-fhwa`) and rewrite the snapshot. FHWA updates the table rarely and its site
 * resets scripted connections from some networks, so the routine build reads the snapshot.
 */
export function refreshFhwa(ctx) {
  const out = new Map();
  for (const url of FHWA_TABLES) {
    const html = ctx.text(url).replace(/Â/g, '');
    const part = html.match(/<caption[^>]*>([\s\S]*?)<\/caption>/)?.[1].replace(/<[^>]+>|\s+/g, ' ').trim() ?? '';
    for (const row of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const cells = [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) =>
        c[1].replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ').trim(),
      );
      if (cells.length < 9 || !/^\d+$/.test(cells[2])) continue;
      const id = Number(cells[2]);
      const miles = Number(part.includes('PART 3') || part.includes('PART 4') ? cells[6] : cells[7]) || 0;
      const e = out.get(id) ?? { id, state: cells[0].replace(/\s*\d+\/$/, ''), name: cells[1], authority: cells[3], part, miles: 0 };
      e.miles = Math.round((e.miles + miles) * 100) / 100;
      out.set(id, e);
    }
  }
  const rows = [...out.values()].sort((a, b) => a.state.localeCompare(b.state) || a.id - b.id);
  writeFileSync(FHWA_SNAPSHOT, `${JSON.stringify({ title: 'FHWA Toll Facilities in the United States, Table T-1', snapshot: ctx.today, rows }, null, 1)}\n`);
  return rows.length;
}

/**
 * Pure: one coverage row per FHWA row and per addition. Status: the facility's own status when an adapter covers
 * the row; otherwise `local` / `out-of-scope` from the tier plan, or `trucks-prohibited` where the plan records a
 * confirmed ban (`planned_status: 'trucks-prohibited'` with `ban: { rule, url, checked }`, the operator's own rule:
 * express lanes beside general lanes get no charge point, which would flag every truck on the general lanes) or
 * `no-truck-toll` where it records the rule that never charges a 5-axle truck (`noToll: { rule, url, checked }`);
 * otherwise `pending`.
 */
export function coverageRows({ fhwa, extra, notes, tiers, facilities }) {
  const tierOf = new Map(tiers.map((t) => [String(t.id), t]));
  const byId = new Map();
  for (const f of facilities) for (const id of [...f.fhwaIds, ...(f.extraIds ?? [])]) byId.set(String(id), f);
  const row = (e, table, source) => {
    const t = tierOf.get(String(e.id)) ?? e;
    const f = byId.get(String(e.id));
    const planned = t.planned_status ?? 'pending';
    const field = RULED[planned];
    if (field && !f && !t[field]?.url) throw new Error(`a confirmed ${planned} needs its official rule: ${field}.url for ${e.id}`);
    const status = f ? f.status : ['local', 'out-of-scope', 'trucks-prohibited', 'no-truck-toll'].includes(planned) ? planned : 'pending';
    return {
      id: e.id,
      state: e.state,
      name: e.name,
      authority: e.authority,
      table,
      miles: e.miles ?? null,
      tier: t.tier ?? null,
      part: t.part ?? null,
      planned,
      facility: f?.id ?? null,
      status,
      ...(source ? { source } : {}),
      ...(notes[String(e.id)] ? { note: notes[String(e.id)] } : {}),
      ...(t.ban && !f ? { ban: t.ban } : {}),
      ...(t.noToll && !f ? { noToll: t.noToll } : {}),
    };
  };
  const missing = fhwa.filter((e) => !tierOf.has(String(e.id)));
  if (missing.length) throw new Error(`docs/tolls-tiers.json has no row for FHWA ${missing.map((e) => e.id).join(', ')}`);
  return [...fhwa.map((e) => row(e, e.part, null)), ...extra.map((e) => row(e, 'Addition (not in FHWA T-1)', e.source))];
}

export function loadInventory() {
  const x = readJson(EXTRA);
  return { fhwa: readJson(FHWA_SNAPSHOT).rows, extra: x.extra, notes: x.fhwaNotes, tiers: readJson(TIERS).rows };
}
