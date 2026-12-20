// The trip's departure forecast (the fuel the plan said at the start, and the revisions after it), read from the
// device's departure store for the truck and trailer the trip is assigned to. Shown under "Money and fuel" on the Trip
// screen (design C, 2026-12-20); hidden until the store answers, and when it has nothing for the trip.
import { destinationTime } from '../history/arrival';
import { sharedDepartureDb } from '../history/departureStore';
import { preferences, historyScope } from '../history/scope';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import type { Trip } from '../work/types';

export function departureSection(t: Trip): HTMLElement {
  const box = h('div', { hidden: true });
  const prefs = preferences();
  const active = historyScope();
  const scope = active ? prefs.assignments[t.id] ?? active : null;
  if (scope) void sharedDepartureDb().then(async db => Promise.all([db.original(scope,t.id),db.candidates(scope,t.id)])).then(([record,versions]) => {
    if (historyScope() !== active) return;
    const latest = versions.filter(v => v.id !== record?.id && (!record || v.createdAt >= record.createdAt)).sort((a,b) => b.createdAt-a.createdAt)[0];
    const updates = latest ? [row({title: latest.version === 'reroute' ? 'Reroute estimate' : latest.remainingFromM != null ? 'Remaining route estimate' : latest.version === 'late' ? 'Late full-route estimate' : 'Revised estimate',
      value:`${latest.curve.fuelGal.at(-1)?.toFixed(1)} gal`,subtitle:`${new Date(latest.createdAt).toLocaleString()} · ${latest.remainingFromM == null ? '' : 'Partial coverage · '}Moving fuel only · excluded from original scoring`})] : [];
    if (!record) {
      if (latest) {
        box.replaceChildren(rowGroup(updates,{heading:'No locked departure forecast'}));
        box.hidden=false;
      }
      return;
    }
    const pair = record.paired;
    const curve = pair?.promoted ? pair.personal : record.curve;
    const idle = pair ? (pair.promoted ? pair.personalIdlePerM : pair.genericIdlePerM) * (curve.distanceM.at(-1) ?? 0) : 0;
    const gal = (curve.fuelGal.at(-1) ?? 0) + idle;
    const seconds = curve.timeS.at(-1);
    if (gal === undefined || seconds === undefined) return;
    box.replaceChildren(rowGroup([
      row({ title: 'Original departure forecast', value: `${gal.toFixed(1)} gal`, subtitle: pair ? `Loaded route including ${idle.toFixed(1)} gal planned idle · ${pair.promoted ? 'personalized' : 'generic'}` : 'Loaded route, moving fuel only' }),
      ...(pair?.deadheadGal != null ? [row({title:'All planned miles',value:`${(gal+pair.deadheadGal).toFixed(1)} gal`,subtitle:'Includes estimated deadhead fuel'})] : []),
      ...(pair?.promoted && pair.stopS != null ? [row({title:'Expected arrival',value:destinationTime((record.departedAt ?? record.createdAt)+(seconds+pair.stopS)*1000,t.load.delivery),subtitle:`Includes ${Math.round(pair.stopS/60)} min of expected stops`})] : []),
      ...updates,
      ...(t.miles.gps != null ? [row({title:'Recorded vs planned loaded distance',value:`${(t.miles.gps-(curve.distanceM.at(-1) ?? 0)/1609.344).toFixed(1)} mi`,subtitle:'GPS miles minus original route miles'})] : []),
      row({ title: 'Predicted moving time', value: `${(seconds / 3600).toFixed(1)} h` }),
    ], { heading: 'Departure forecast' }));
    box.hidden = false;
  }).catch(() => undefined);
  return box;
}
