// The tolls of the selected route, one by one (the Route card's "Tolls on this route" sheet): the road, where it is
// entered and left, the amount, how it was priced and where the price comes from.
import type { Charge } from '../tolls/match';
import { restrictionWarnings } from '../tolls/tariff';
import { h } from './dom';

const usd = (x: number) => `$${Math.round(x)}`;
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : 'until replaced');

/** The schedule that was actually used: the one for this vehicle class and payment, when a version cites several. */
export function pickSource<T extends { title: string }>(sources: T[], axles: number, payLabel: string): T | undefined {
  const score = (t: string) =>
    (new RegExp(`class ${Math.min(axles, 6)}\\b`, 'i').test(t) ? 2 : 0) +
    (/plate|mail/i.test(payLabel) === /plate|mail/i.test(t) ? 1 : 0);
  return sources.reduce<T | undefined>((best, x) => (!best || score(x.title) > score(best.title) ? x : best), undefined);
}

function chargeRow(c: Charge, axles: number): HTMLElement {
  const f = c.facility;
  const q = c.quote;
  const where =
    c.kind === 'ticket'
      ? `${c.entry!.name} (${c.entry!.id}) → ${c.exit!.name} (${c.exit!.id})`
      : c.point
        ? c.point.name
        : c.kind === 'zone'
          ? 'On entering the zone from outside (each entry)'
          : c.names.join(' / ') || 'Unnamed road';
  const amount =
    c.kind === 'no-charge'
      ? 'No charge'
      : q?.amount != null
        ? q.max != null
          ? `≈ ${usd(q.amount)}–${usd(q.max)} (price varies)`
          : q.status === 'estimated'
            ? `≈ ${usd(q.amount)} (estimate)`
            : usd(q.amount)
        : q?.status === 'prohibited'
          ? 'Trucks not allowed'
          : q?.status === 'local'
            ? 'Local toll, rate not tracked'
            : 'Rate unavailable';
  const warnings = f && c.kind !== 'no-charge' ? restrictionWarnings(f) : [];
  const v = q?.version;
  const src = pickSource(v?.sources ?? f?.sources ?? [], axles, q?.payLabel ?? '');
  const status = c.kind === 'no-charge' ? 'not charged' : c.kind === 'unidentified' ? 'unidentified' : (q?.status ?? 'unavailable');
  return h(
    'li',
    { class: `toll-charge toll-${c.kind}` },
    h('div', { class: 'toll-charge-head' }, h('strong', null, f?.name ?? 'Tolled road not on record'), h('span', { class: 'toll-amt' }, amount)),
    h(
      'dl',
      null,
      h('dt', null, c.kind === 'ticket' ? 'Entry → exit' : c.kind === 'zone' ? 'Charged' : 'Location'),
      h('dd', null, where),
      h('dt', null, 'Direction'),
      h('dd', null, c.direction),
      c.kind !== 'unidentified' && c.kind !== 'no-charge' ? [h('dt', null, 'Class'), h('dd', null, `${axles} axles${f?.vehicleClass ? ` · ${f.vehicleClass.note}` : ''}`)] : null,
      q?.payLabel ? [h('dt', null, 'Payment'), h('dd', null, q.payLabel)] : null,
      v ? [h('dt', null, 'Effective'), h('dd', null, `${day(v.from)} – ${day(v.to)}`)] : null,
      h('dt', null, 'Status'),
      h('dd', null, status + (f?.verified && q?.status === 'verified' ? ` (checked ${f.verified})` : '')),
      src ? [h('dt', null, 'Source'), h('dd', null, h('a', { href: src.url, target: '_blank', rel: 'noopener' }, src.title))] : null,
    ),
    warnings.length ? h('p', { class: 'toll-warn', role: 'note' }, `⚠ ${warnings.join(' · ')}`) : null,
    c.note || q?.reason ? h('p', { class: 'toll-note' }, c.note ?? q?.reason ?? '') : null,
  );
}

export const TOLL_DISCLAIMER =
  'Tolls are estimates from the roads’ published prices. A toll that could not be priced is shown as “rate unavailable”, never as $0. Check the posted rates before you travel.';

/** The sheet's content: every charge of the route, or why there is none. `known` is false when the router gave no toll data. */
export function tollDetails(charges: readonly Charge[], axles: number, known: boolean): HTMLElement {
  return h(
    'div',
    { class: 'toll-details' },
    charges.length
      ? h('ul', { class: 'toll-charges' }, charges.map((c) => chargeRow(c, axles)))
      : h('p', { class: 'toll-note' }, known ? 'No tolled stretch on this route.' : 'This router gives no toll information.'),
    h('p', { class: 'toll-disclaimer' }, TOLL_DISCLAIMER),
  );
}
