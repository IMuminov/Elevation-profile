// The "Calibrating the truck model" card, shown on Settings → Fuel model → Model calibration (PLAN Part 9): how many good fill-up intervals there are,
// what the fit says (with its uncertainty), the honest accuracy, and the owner's switch for the calibrated profile.
import '../styles/trips.css'; // its classes (tr-calib-*, tr-tag): Settings can open before the Trip Logger's views have loaded
import { TRIP } from '../config';
import { h } from '../ui/dom';
import type { TruckProfile } from '../truck/physics/profile';
import { FEATURES, FEATURE_TEXT, idleRate, moveRate, type FeatureKey } from './calibFeatures';
import { calibratedProfile } from './calibrate';
import type { CalibView } from './calibStore';

const tag = (kind: 'measured' | 'estimated') => h('b', { class: `tr-tag tr-${kind}` }, kind === 'measured' ? 'Measured' : 'Estimated');
const pct = (e: number): string => `${e > 0.0005 ? '+' : e < -0.0005 ? '−' : ''}${(Math.abs(e) * 100).toFixed(1)} %`;
const f2 = (v: number): string => v.toFixed(2);

export interface CalibActions { setEnabled(on: boolean): void; forget(ev?: Event): void }

/** A value in the units of its feature: a multiplier, or gal/h for the two hour features. */
function shown(k: FeatureKey, v: number, prior: TruckProfile): string {
  if (k === 'idle') return `${f2(v * idleRate(prior))} gal/h`;
  if (k === 'move') return `${f2(v * moveRate(prior))} gal/h`;
  return `× ${f2(v)}`;
}

/** What the calibration is (the paragraph that used to open the card; now behind "How this is worked out"). */
export const CALIB_NOTE = 'Every fill-up interval you drive with the logger is measured fuel; new ones are modelled in the background as their days arrive. The model\'s prior numbers (air drag, rolling, engine, idle) are nudged toward what your truck actually burned, but only slowly and only once there are enough good intervals. Fitted values are Estimated; the gallons they are fitted to are Measured.';

/** `matchedLoads` is null when no days are picked (Settings), so the "no load matched" hint is left out. */
export function renderCalibration(v: CalibView, prior: TruckProfile, a: CalibActions, o: { forgetArmed: boolean; matchedLoads: number | null; hasSaved: boolean; compact?: boolean }): HTMLElement {
  const need = v.status.needed, have = v.status.goodCount;
  const cal = v.fit ? calibratedProfile(prior, v.fit.theta) : null;
  const usedFit = v.active && cal !== null && cal.applied;
  const kids: Array<HTMLElement | null> = [o.compact ? null : h('h2', { class: 'fp-card-title' }, 'Calibrating the truck model')];

  if (!o.compact) kids.push(h('p', { class: 'tr-hint' }, CALIB_NOTE));

  // progress: "2 of 3 good intervals so far"
  const meter = h('progress', { class: 'tr-calib-meter', max: String(need), value: String(Math.min(have, need)), 'aria-label': `Good fill-up intervals: ${have} of ${need}` });
  kids.push(h('p', { class: 'tr-calib-count', role: 'status' }, h('b', null, have >= need ? `${have} good intervals so far` : `${have} of ${need} good intervals so far`), ' ', tag('measured'),
    h('span', { class: 'tr-meta' }, v.status.ready ? ' · enough to calibrate' : ` · ${need - have} more needed; until then the model keeps using its priors`)), meter);

  // the owner's switch
  const sw = h('input', { type: 'checkbox', role: 'switch', id: 'tr-calib-switch', class: 'tr-calib-input' }) as HTMLInputElement;
  sw.checked = v.enabled && v.status.ready;
  sw.disabled = !v.status.ready;
  sw.addEventListener('change', () => { a.setEnabled(sw.checked); });
  kids.push(h('div', { class: 'tr-calib-switch' },
    h('label', { for: 'tr-calib-switch', class: 'tr-calib-label' }, sw, h('span', null, 'Use the calibrated truck profile')),
    h('p', { class: 'tr-meta' }, v.status.ready
      ? (usedFit ? `On${v.auto ? ' by itself, because the fitted values predict your fill-ups better than the priors' : ''}: the fuel model above runs with the fitted values. Turn it off to see the priors again.`
        : v.active ? '⚑ On, but the fitted values give a truck outside the physical limits, so the fuel model above still runs with the priors. Check the loads\' weights and the fill-up log.'
          : 'Off: the fuel model above runs with the priors. The fitted values below are only a preview.')
      : `Off until ${need} good intervals exist (${have} now). The priors stay available either way.`)));

  if (!have) {
    kids.push(h('p', { class: 'tr-empty' }, v.rows.length || v.status.staleCount ? 'None of the saved intervals can be used yet; see why below.' : 'No fill-up interval has been modelled yet. Each new fill-up is added here on its own once every day since the fill-up before it is saved on this device (read from the bot or imported).'));
  } else if (v.fit) {
    const fit = v.fit;
    const rows = FEATURES.map((k, i) => h('tr', null,
      h('th', { scope: 'row' }, h('span', { class: 'tr-wf-name' }, FEATURE_TEXT[k].label), h('span', { class: 'tr-meta' }, FEATURE_TEXT[k].what)),
      h('td', { 'data-label': 'Prior' }, shown(k, 1, prior)),
      h('td', { 'data-label': 'Fitted' }, h('b', null, shown(k, fit.theta[i]!, prior))),
      h('td', { 'data-label': 'Uncertainty' }, `± ${shown(k, fit.sd[i]!, prior).replace('× ', '')}`)));
    kids.push(h('table', { class: 'tr-wf-table tr-calib-table' },
      h('caption', { class: 'tr-meta' }, `What ${fit.n} good interval${fit.n === 1 ? '' : 's'} say${fit.n === 1 ? 's' : ''} ${v.status.ready ? '' : '(a preview, not applied) '}· one standard deviation`
        + (v.fitKind === 'scale' ? ` · one multiplier for the whole model: the causes are fitted apart from ${TRIP.calib.minGoodIntervals} intervals, when that predicts better` : '')),
      h('thead', null, h('tr', null, ['Cause', 'Prior', 'Fitted', 'Uncertainty'].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', null, rows)));
    kids.push(h('p', { class: 'tr-calib-acc' }, tag('estimated'), ' ',
      h('b', null, `Model vs measured over ${fit.n} intervals: priors off by ${(fit.priorMae * 100).toFixed(1)} % on average (${pct(fit.priorBias)} bias), honest accuracy after calibration ${(fit.looMae * 100).toFixed(1)} % (${pct(fit.looBias)} bias)`),
      h('span', { class: 'tr-meta' }, ` · "honest" = each interval predicted by a fit made without it; the fit's own error is ${(fit.fitMae * 100).toFixed(1)} %, which flatters it`)));
    const tangled: string[] = [];
    if (v.fitKind === 'six') for (let i = 0; i < FEATURES.length; i++) for (let j = i + 1; j < FEATURES.length; j++) {
      const c = fit.corr[i]![j]!;
      if (Math.abs(c) >= TRIP.calib.tangledCorr) tangled.push(`${FEATURE_TEXT[FEATURES[i]!].label} and ${FEATURE_TEXT[FEATURES[j]!].label} (correlation ${c.toFixed(2)})`);
    }
    if (tangled.length) kids.push(h('p', { class: 'tr-hint' }, `These causes cannot be told apart by the intervals so far: ${tangled.join('; ')}. Their combined effect is reliable; how it is split between them mostly comes from the priors.`));
    if (cal && cal.clamped.length) kids.push(h('p', { class: 'tr-hint tr-flag' }, `⚑ ${cal.clamped.map((k) => FEATURE_TEXT[k as FeatureKey]?.label ?? k).join(', ')} hit a limit (${TRIP.calib.multMin}–${TRIP.calib.multMax} × the prior, or the truck's physical range); the profile keeps it at the limit, so the model does not follow the fit there and the accuracy above is better than the model in use. Check the loads' weights and the fill-up log.`));
  }

  const ex = v.status.excluded;
  if (ex.length || v.status.staleCount || v.status.supersededCount) {
    kids.push(h('details', { class: 'tr-wf-what' }, h('summary', null, `Left out of the fit (${ex.length + v.status.staleCount + v.status.supersededCount})`),
      h('ul', { class: 'tr-notes' },
        ...ex.map((e) => h('li', null, `${e.key.replace('>', ' → ')}: ${e.reasons.join('; ')}`)),
        v.status.supersededCount ? h('li', null, `${v.status.supersededCount} older saved interval${v.status.supersededCount === 1 ? '' : 's'} replaced by newer ones over the same time (a fill-up was changed or removed since).`) : null,
        v.status.staleCount ? h('li', null, `${v.status.staleCount} saved interval${v.status.staleCount === 1 ? '' : 's'} made with other truck settings (open those days again to redo them).`) : null)));
  }
  if (o.matchedLoads === 0) kids.push(h('p', { class: 'tr-hint' }, 'No load is matched to these days, so the truck\'s weight is unknown: the Truck page\'s weight is used and these intervals cannot be used for calibration. Sign in to the loads and pick days with a pickup and delivery.'));
  kids.push(h('p', { class: 'tr-meta' }, `Weight: tare ${TRIP.calib.tareLb.toLocaleString('en-US')} lb, plus the load's cargo while loaded (${TRIP.calib.typicalCargoLb.toLocaleString('en-US')} lb is assumed when a load's weight cannot be read). Saved on this device.`));

  if (o.hasSaved) {
    const b = h('button', { type: 'button', class: 'fin-btn' }, o.forgetArmed ? 'Tap again to forget everything saved' : 'Forget saved calibration');
    b.addEventListener('click', a.forget);
    kids.push(h('div', { class: 'tr-actions' }, b));
  }
  return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Calibration' }, ...kids.filter((x): x is HTMLElement => x !== null));
}
