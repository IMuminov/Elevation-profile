// The audit report as plain text (Part 13), to copy from Weeks → Data → Audit and paste into a review. It prints only
// what `auditWork` keeps: labels, dates, sources, shares and percentages, never a dollar amount or a load number.
import type { AuditReport, Check } from './audit';
import type { StopCheck } from './auditStops';

const p1 = (x: number | null): string => (x === null ? '—' : `${x >= 0 ? '+' : ''}${x.toFixed(1)} %`);
const share = (x: number | null): string => (x === null ? '—' : `${Math.round(x * 100)} %`);
const yn = (b: boolean): string => (b ? 'yes' : 'no');

function checkText(c: Check): string[] {
  const head = `${c.id} ${c.title}: ${c.failures.length ? `FAIL (${c.failures.length} of ${c.checked})` : `ok (${c.checked} checked)`}${c.skipped.length ? `, ${c.skipped.length} skipped` : ''}`;
  return [head, ...c.failures.map((f) => `  ✗ ${f}`), ...c.skipped.map((s) => `  · skipped: ${s}`)];
}

function table(head: readonly string[], rows: readonly (readonly string[])[]): string[] {
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const line = (r: readonly string[]): string => r.map((c, i) => c.padEnd(w[i]!)).join('  ').trimEnd();
  return [line(head), ...rows.map(line)];
}

const stopCells = (c: StopCheck): string[] => [c.matched ? 'yes' : 'no', c.found, String(c.around),
  c.nearKm === null ? '—' : `${c.nearKm < 10 ? c.nearKm.toFixed(1) : Math.round(c.nearKm)} km`, c.nearH === null ? '—' : `${c.nearH.toFixed(1)} h`, c.nearMin === null ? '—' : `${Math.round(c.nearMin)} min`, c.nearKind ?? '—'];

export function auditText(r: AuditReport, madeAt: string): string {
  const out: string[] = [`Work model audit · ${madeAt} · ${r.trips.length} trips, ${r.weeks.length} weeks, ${r.undated} undated loads`, '', '## Invariants'];
  for (const c of r.checks) out.push(...checkText(c));
  out.push('', '## Sources (trips per source; ≈ an estimate)');
  for (const [k, v] of Object.entries(r.tally)) out.push(`${k}: ${Object.entries(v).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${n}`).join(', ')}`);
  out.push('', '## Trips (moments: pickup arrive / depart, delivery arrive / depart)');
  out.push(...table(['trip', 'week', 'by', 'status', 'moments', 'loaded mi', 'GPS vs used', 'cover', 'weight', 'fuel', 'measured', 'rate', 'net', 'notes'],
    r.trips.map((t) => [t.label, t.week ?? '—', t.weekSrc ?? '—', t.status, t.moments.join('/'), t.loadedMiles, p1(t.gpsDiffPct), share(t.coverage), t.weight, t.fuelMethod, share(t.measuredShare), yn(t.rate), yn(t.net), String(t.notes)])));
  out.push('', '## Weeks: miles cross-check (against loaded + empty)');
  out.push(...table(['week', 'status', 'trips', 'empty by', 'GPS', 'dash', 'carrier', 'empty share', 'work view', 'tank notes'],
    r.weeks.map((w) => [w.key, w.status, String(w.trips), w.emptySrc, p1(w.gpsPct), p1(w.dashPct), p1(w.carrierPct), share(w.emptyShare), yn(w.work), String(w.tankNotes)])));
  out.push('', '## Stops matched to loads (address found by; recorded stops ±24 h of the appointment; the stop matched, else the nearest: km from the address, hours outside the window, length, kind)');
  out.push(...table(['trip', 'pickup', 'found', 'stops', 'km', 'off by', 'length', 'kind', 'delivery', 'found', 'stops', 'km', 'off by', 'length', 'kind'],
    r.stops.map((t) => [t.label, ...stopCells(t.pickup), ...stopCells(t.delivery)])));
  if (r.stops.length && r.stops.every((t) => t.pickup.found === 'no place' && t.delivery.found === 'no place')) {
    out.push('No load address was looked up on this device yet, so no stop could be matched: keep Weeks open until its chip is gone, then copy again.');
  }
  return out.join('\n');
}
