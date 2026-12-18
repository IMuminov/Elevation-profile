import { confirmAction } from '../ui/confirm';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import { localUndo } from '../ui/undo';
import { currentHistory, observeHistory } from './context';
import { rebuildHistory } from './runtime';
import { historyScope, preferences, ownerKey, savePreferences, type Preferences } from './scope';
import { pairedMetrics } from './validation';
import type { HistoryTrip } from './types';

export function repeats(trips: HistoryTrip[]) {
  const sites = new Map<string, { label: string; last: number; visits: Map<string, number> }>();
  for (const t of trips)
    for (const f of t.facilities ?? []) {
      const site = sites.get(f.key) ?? { label: f.label, last: 0, visits: new Map<string, number>() };
      site.last = Math.max(site.last, t.endTs);
      site.visits.set(t.id, (site.visits.get(t.id) ?? 0) + f.seconds);
      sites.set(f.key, site);
    }
  return [...sites].flatMap(([key, site]) => {
    const times = [...site.visits.values()].sort((a, b) => a - b);
    const n = times.length;
    const median = (times[Math.floor(n / 2)]! + times[Math.floor((n - 1) / 2)]!) / 2;
    return n < 2
      ? []
      : [{ key, label: site.label, last: site.last, count: n, minutes: Math.round(median / 60) }];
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
      try {
        savePreferences({ ...preferences(), ...patch });
      } catch {
        if (!el.querySelector('[role="alert"]')) {
          el.prepend(h('p', { role: 'alert' }, 'Could not save the change. Check available device storage.'));
        }
        return;
      }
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
        onClick: (ev) =>
          confirmAction({
            title: 'Rebuild the driving history?',
            message: 'The trips are worked out again from your recorded days. Recorded days and original forecasts are kept.',
            confirmLabel: 'Rebuild', opener: ev.currentTarget as HTMLElement, onConfirm: rebuildHistory,
          }),
      }),
      row({
        title: 'Reset learning',
        subtitle: 'Start fresh for this truck and trailer. Keeps raw days and original forecasts.',
        onClick: (ev) => {
          const scope = historyScope();
          if (!scope) return;
          confirmAction({
            title: 'Reset learning?',
            message: 'Earlier trips and accuracy scores stop counting for this truck and trailer. Recorded days and original forecasts are kept. You can undo it for a few seconds.',
            confirmLabel: 'Reset learning', danger: true, opener: ev.currentTarget as HTMLElement,
            onConfirm: () => {
              change({ resetAt: { ...p.resetAt, [scope]: Date.now() } });
              localUndo('Learning reset', 'Learning kept', () => change({ resetAt: p.resetAt }));
            },
          });
        },
      }),
      row({
        title: 'Reset facility corrections',
        subtitle: 'Shows hidden places again and puts back their names',
        onClick: (ev) =>
          confirmAction({
            title: 'Reset place names?', message: 'Every place you renamed or hid goes back to how it was found. You can undo it for a few seconds.',
            confirmLabel: 'Reset', danger: true, opener: ev.currentTarget as HTMLElement,
            onConfirm: () => {
              change({ hidden: [], labels: {} });
              localUndo('Place names reset', 'Place names kept', () => change({ hidden: p.hidden, labels: p.labels }));
            },
          }),
      }),
      row({
        title: 'Prospective validation',
        value: `${m.count} of ${m.total}`,
        subtitle: `${Math.round(m.coverage * 100)}% coverage · ${Math.round(m.miles)} ground mi · ${m.measured.toFixed(1)} measured gal`,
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
          subtitle: `${x.count} trips · median dwell ${x.minutes} min · last ${new Date(x.last).toLocaleDateString()} · edit or hide`,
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
    if (state.scores.length) {
      const gallons = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(1) + ' gal');
      const intervals = [...state.scores].reverse().map((x) =>
        row({
          title: new Date(x.fromTs!).toLocaleDateString() + ' – ' + new Date(x.toTs!).toLocaleDateString(),
          value: gallons(x.measuredGal),
          subtitle: `Measured at pumps · Recorded estimate ${gallons(x.replayGal)} · ${x.exclusion ?? 'Generic ' + gallons(x.genericGal) + ' · Personalized ' + gallons(x.personalizedGal)}`,
        }),
      );
      el.append(
        h('details', {}, h('summary', { class: 'ns-row' }, 'Full-to-full results'), rowGroup(intervals)),
      );
    }
    if (sites.length) el.append(rowGroup(sites, { heading: 'Repeat facilities' }));
  }
  observeHistory(render);
  return { el, render };
}
