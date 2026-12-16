import type { RouteFuelSource } from '../fuel/routeFuelSource';
import type { Store } from '../state/store';
import type { Charge } from '../tolls/match';
import { rankCandidates, type CandidateRow, type Ranking } from '../tolls/rank';
import type { TollStore } from '../tolls/state';
import { restrictionWarnings } from '../tolls/tariff';
import { formatDuration } from '../util/units';
import { h } from './dom';
import { createTollInputs } from './tollInputs';

const usd = (x: number) => `$${Math.round(x)}`;
const mi = (x: number) => `${x < 10 ? x.toFixed(1) : Math.round(x)} mi`;
const clock = (t: number) => new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : 'until replaced');

/** "Estimated tolls" in words, never $0 for something we could not price. */
export function tollText(r: CandidateRow): string {
  const t = tollTextExact(r);
  return r.estimated && /^\$/.test(t) ? `≈ ${t}` : t;
}

function tollTextExact(r: CandidateRow): string {
  switch (r.tollKind) {
    case 'priced':
      return usd(r.tolls);
    case 'range':
      return `≈ ${usd(r.tolls)}–${usd(r.tollsMax)} (price varies)`;
    case 'prohibited':
      return 'Trucks not allowed on part of this route';
    case 'partial':
      return `${usd(r.tolls)} + ${r.unpriced} unpriced`;
    case 'free':
      return 'No tolls';
    case 'free-unverified':
      return 'No tolls reported (not verified)';
    default:
      return 'Toll data unavailable';
  }
}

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

function candidate(r: CandidateRow, rk: Ranking, store: Store, depart: number): HTMLElement {
  const s = store.get();
  const selected = r.index === s.activeRouteIndex;
  const label = r.route.candidate === 'avoid-tolls' ? 'Avoids tolls' : `Route ${r.index + 1}`;
  return h(
    'li',
    { class: 'toll-cand', 'aria-current': selected ? 'true' : null },
    h(
      'button',
      {
        type: 'button',
        class: 'toll-cand-head',
        'aria-pressed': String(selected),
        onclick: () => store.set({ activeRouteIndex: r.index }),
      },
      h('strong', null, label),
      r.route.summary ? h('span', null, r.route.summary) : null,
      rk.best === r.index ? h('em', { class: 'toll-best' }, 'Lowest estimated cost among the routes compared') : null,
    ),
    h(
      'dl',
      { class: 'toll-grid' },
      h('dt', null, 'Distance'),
      h('dd', null, mi(r.miles)),
      h('dt', null, 'ETA'),
      h('dd', null, `${clock(depart + r.route.duration * 1000)} (${formatDuration(r.route.duration)})`),
      h('dt', null, r.modeledGallons ? `Fuel · ${r.modeledGallons.toFixed(1)} gal` : 'Fuel · planning MPG'),
      h('dd', null, usd(r.fuel)),
      h('dt', null, 'Est. tolls'),
      h('dd', { class: `toll-kind-${r.tollKind}` }, tollText(r)),
      h('dt', null, 'Fuel + tolls'),
      h('dd', null, r.trip != null ? usd(r.trip) : r.tollKind === 'range' ? `≈ ${usd(r.fuel + r.tolls)}–${usd(r.fuel + r.tollsMax)}` : `≥ ${usd(r.fuel + r.tolls)}`),
      r.breakEvenMiles != null && !selected ? [h('dt', null, 'Break-even detour'), h('dd', null, mi(r.breakEvenMiles))] : null,
      r.facilities.length ? [h('dt', null, 'Toll roads'), h('dd', null, r.facilities.join(', '))] : null,
    ),
    h('p', { class: 'toll-tradeoff' }, r.tradeoff),
  );
}

/**
 * "Compare tolls" row under the route list, opening a comparison of every candidate (distance, ETA, fuel,
 * estimated tolls, totals, tradeoff), the selected route's individual charges, and the inputs.
 */
export function createTollPanel(store: Store, tolls: TollStore, source?: RouteFuelSource): HTMLElement {
  let open = false;
  const toggle = h('button', { type: 'button', class: 'toll-row', 'aria-expanded': 'false', 'aria-controls': 'toll-body' });
  const body = h('div', { class: 'toll-body', id: 'toll-body', hidden: true });
  const inputs = createTollInputs(tolls);
  const root = h('section', { class: 'toll-panel', 'aria-label': 'Toll comparison', hidden: true }, toggle, body);
  toggle.addEventListener('click', () => {
    open = !open;
    render();
  });

  const avoidText: Record<string, string> = {
    loading: 'Looking for a toll-avoiding route…',
    same: 'The toll-avoiding request returned a route already listed.',
    none: 'No toll-avoiding route was found.',
    error: 'The toll-avoiding route could not be loaded; the routes above are unaffected.',
  };

  function render() {
    const s = store.get();
    const t = tolls.get();
    root.hidden = s.routeStatus !== 'ready' || s.routes.length === 0;
    if (root.hidden) return;
    const rk = rankCandidates(s.routes, t.results, t.free, s.activeRouteIndex, t.settings, source?.gallons);
    const sel = rk.rows[s.activeRouteIndex];
    const summary =
      t.status === 'loading' ? 'Pricing tolls…' : t.status === 'error' ? 'Toll prices unavailable' : sel ? `Estimated tolls: ${tollText(sel)}` : '';
    toggle.setAttribute('aria-expanded', String(open));
    toggle.replaceChildren(h('span', { class: 'toll-row-sum' }, summary), h('span', { class: 'toll-row-cta' }, open ? 'Hide' : 'Compare tolls'));
    body.hidden = !open;
    if (!open) return;
    const depart = t.settings.departure ?? Date.now();
    const charges = t.results[s.activeRouteIndex]?.charges ?? [];
    const parts: Array<HTMLElement | null> = [
      h('ul', { class: 'toll-cands' }, rk.rows.map((r) => candidate(r, rk, store, depart))),
      rk.note ? h('p', { class: 'toll-note' }, rk.note) : null,
      avoidText[t.avoid] ? h('p', { class: 'toll-note' }, avoidText[t.avoid]) : null,
      h('h3', null, 'Charges on the selected route'),
      charges.length
        ? h('ul', { class: 'toll-charges' }, charges.map((c) => chargeRow(c, t.settings.axles)))
        : h('p', { class: 'toll-note' }, t.results[s.activeRouteIndex] ? 'No tolled stretch on this route.' : 'This routing provider gives no toll information.'),
      inputs,
      h(
        'p',
        { class: 'toll-disclaimer' },
        'Estimated tolls from official published tariffs where verified. ' +
          'Unverified facilities are shown as “rate unavailable”, never as $0. Check posted rates before you travel.',
      ),
    ];
    body.replaceChildren(...parts.filter((x): x is HTMLElement => x !== null));
  }

  store.subscribe(['routes', 'routeStatus', 'activeRouteIndex'], render);
  tolls.subscribe(render);
  source?.subscribe(render);
  render();
  return root;
}
