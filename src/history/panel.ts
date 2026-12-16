import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import { currentHistory, observeHistory } from './context';
import { rebuildHistory } from './runtime';
import { historyScope, preferences, ownerKey, savePreferences, type Preferences } from './scope';
import { pairedMetrics } from './validation';
import type { HistoryTrip } from './types';

export function repeats(trips: HistoryTrip[]) {
  const sites = new Map<string, { label: string; visits: Map<string, number> }>();
  for (const t of trips)
    for (const f of t.facilities ?? []) {
      const site = sites.get(f.key) ?? { label: f.label, visits: new Map<string, number>() };
      site.visits.set(t.id, (site.visits.get(t.id) ?? 0) + f.seconds);
      sites.set(f.key, site);
    }
  return [...sites].flatMap(([key, site]) => {
    const times = [...site.visits.values()].sort((a, b) => a - b);
    const n = times.length;
    const median = (times[Math.floor(n / 2)]! + times[Math.floor((n - 1) / 2)]!) / 2;
    return n < 2 ? [] : [{ key, label: site.label, count: n, minutes: Math.round(median / 60) }];
  });
}
export function historyPanel() {
  const el = h('div', { class: 'history-settings' });
  function render() {
    if (!ownerKey()) {
      el.replaceChildren();
      return;
    }
    const p = preferences(),
      state = currentHistory(),
      m = pairedMetrics(state.scores);
    const change = (patch: Partial<Preferences>) => {
      savePreferences({ ...preferences(), ...patch });
      rebuildHistory();
      render();
    };
    const stats = (x: typeof m.generic) =>
      x
        ? `Weighted error ${x.wape.toFixed(1)}% · bias ${x.bias.toFixed(1)}% · within 5% on ${Math.round(x.within5 * 100)}%`
        : 'No eligible intervals yet';
    const items = [
      row({
        title: 'Driving history',
        value: p.enabled ? (m.promoted ? 'Personalized' : 'Learning') : 'Off',
        subtitle:
          state.error ?? 'Tap to enable or disable local learning. Original forecasts stay on this device.',
        onClick: () => change({ enabled: !p.enabled }),
      }),
      ...(['vehicle', 'trailer'] as const).map((k) =>
        row({
          title: k === 'vehicle' ? 'Truck' : 'Trailer',
          value: p[k],
          subtitle: 'Switch for new trips',
          onClick: () => {
            const name = window.prompt('Name for this ' + k, p[k])?.trim();
            if (name) change({ [k]: name });
          },
        }),
      ),
      row({
        title: 'Rebuild history',
        subtitle: `${state.trips.length} closed trips · preserves recorded days and originals`,
        onClick: rebuildHistory,
      }),
      row({
        title: 'Reset learning',
        subtitle: 'Start fresh for this truck and trailer. Keeps raw days and original forecasts.',
        onClick: () => {
          const scope = historyScope();
          if (
            scope &&
            window.confirm(
              'Exclude earlier trips and validation scores from learning for this truck and trailer?',
            )
          ) {
            change({ resetAt: { ...p.resetAt, [scope]: Date.now() } });
          }
        },
      }),
      row({ title: 'Reset facility corrections', onClick: () => change({ hidden: [], labels: {} }) }),
      row({
        title: 'Prospective validation',
        value: `${m.count} of ${m.total}`,
        subtitle: 'Full fill-up intervals with aligned paired forecasts',
      }),
      row({ title: 'Generic model', subtitle: stats(m.generic) }),
      row({ title: 'Personalized model', subtitle: stats(m.personalized) }),
    ];
    const exclusions = new Map<string, number>();
    for (const score of state.scores)
      if (score.exclusion) exclusions.set(score.exclusion, (exclusions.get(score.exclusion) ?? 0) + 1);
    for (const [title, n] of exclusions) items.push(row({ title, value: String(n) }));
    const sites = repeats(state.trips)
      .filter((x) => !p.hidden.includes(x.key))
      .map((x) =>
        row({
          title: p.labels[x.key] || x.label,
          subtitle: `${x.count} trips · median dwell ${x.minutes} min · edit or hide`,
          onClick: () => {
            const label = window
              .prompt('Edit facility name or clear to hide', p.labels[x.key] || x.label)
              ?.trim();
            if (label !== undefined)
              change(label ? { labels: { ...p.labels, [x.key]: label } } : { hidden: [...p.hidden, x.key] });
          },
        }),
      );
    el.replaceChildren(rowGroup(items, { heading: 'Driving history and fuel' }));
    if (sites.length) el.append(rowGroup(sites, { heading: 'Repeat facilities' }));
  }
  observeHistory(render);
  return { el, render };
}
