import { describe, expect, it } from 'vitest';
import { WORK } from '../../../src/config';
import { createEditsStore } from '../../../src/work/editsStore';
import { choicesFor, correctionRows, editFromInputs, fromLocalInput, stopsAround, toLocalInput } from '../../../src/work/corrections';
import { buildWork } from '../../../src/work/model';
import { load, stop, Z } from './helpers';

// Made up. Eastern standard time: 08:00 local = 13:00Z.
const A = load('A', '12-08-2026 08:00-10:00', '12-09-2026 14:00-16:00');
const B = load('B', '12-10-2026 08:00', '12-10-2026 18:00');
const PICK = stop('pickup', '2026-12-08T12:40:00Z', '2026-12-08T14:30:00Z', 'A');
const REST = stop('rest', '2026-12-08T22:00:00Z', '2026-12-09T08:00:00Z');
const DEL = stop('delivery', '2026-12-09T18:50:00Z', '2026-12-09T21:20:00Z', 'A');
const WAIT = stop('rest', '2026-12-09T22:00:00Z', '2026-12-10T06:00:00Z');
const NOW = Z('2026-12-12T12:00:00Z');

const model = (edits = {}) => buildWork({ loads: [A, B], fillups: [], settlements: [], costs: null, estimates: {}, edits, facts: [], enrich: {}, stops: [PICK, REST, DEL, WAIT], now: NOW });

describe('the corrections sheet (Part 12)', () => {
  it('each of the four moments is prefilled with what is used now and its source (the appointments: never the recorded stops)', () => {
    const m = model();
    const t = m.trips.find((x) => x.id === 'A')!;
    const rows = correctionRows(t, null, stopsAround(t, m.gaps));
    expect(rows.map((r) => r.key)).toEqual(['pickupTs', 'pickupEndTs', 'deliveryTs', 'deliveryEndTs']);
    expect(rows.map((r) => r.current?.src)).toEqual(['board', 'board', 'board', 'board']);
    expect(rows[0]!.current!.ts).toBe(Z('2026-12-08T13:00:00Z'));
    expect(rows[3]!.current!.ts).toBe(Z('2026-12-09T21:00:00Z'));
    expect(rows.every((r) => r.corrected === null)).toBe(true);
  });

  it('offers the recorded stops near each moment, the load\'s own stop first, from the trip and the gaps beside it', () => {
    const m = model();
    const t = m.trips.find((x) => x.id === 'A')!;
    const stops = stopsAround(t, m.gaps);
    expect(stops).toContainEqual(WAIT); // in the gap after A
    const rows = correctionRows(t, null, stops);
    const leftReceiver = rows[3]!;
    expect(leftReceiver.choices[0]!.stop).toEqual(DEL);
    expect(leftReceiver.choices[0]!.ts).toBe(DEL.endTs); // a departure takes the stop's end
    expect(leftReceiver.choices.map((c) => c.ts)).toContain(WAIT.endTs);
    expect(rows[2]!.choices[0]!.ts).toBe(DEL.startTs); // an arrival takes its start
  });

  it('a stop further than the window from the moment is not offered; at most the set number', () => {
    const far = stop('rest', '2026-12-01T00:00:00Z', '2026-12-01T05:00:00Z');
    expect(choicesFor('pickupTs', PICK.startTs, [far, PICK], 'A').map((c) => c.stop)).toEqual([PICK]);
    const many = Array.from({ length: 9 }, (_, i) => stop('rest', `2026-12-08T1${i}:00:00Z`, `2026-12-08T1${i}:10:00Z`));
    expect(choicesFor('pickupTs', PICK.startTs, many, 'A')).toHaveLength(WORK.corrections.choices);
  });

  it('a box left as its source gave it is no correction; a changed box is; an empty box clears it', () => {
    const m = model();
    const t = m.trips.find((x) => x.id === 'A')!;
    const rows = correctionRows(t, null, []);
    const same = { pickupTs: Z('2026-12-08T13:00:00Z') + 20_000, pickupEndTs: Z('2026-12-08T15:00:00Z'), deliveryTs: Z('2026-12-09T19:00:00Z'), deliveryEndTs: Z('2026-12-09T21:00:00Z') };
    expect(editFromInputs(rows, same)).toBeNull();
    const later = Z('2026-12-09T22:30:00Z');
    expect(editFromInputs(rows, { ...same, deliveryEndTs: later })).toEqual({ v: 1, deliveryEndTs: later });
    expect(editFromInputs(rows, { pickupTs: null, pickupEndTs: null, deliveryTs: null, deliveryEndTs: null })).toBeNull();
  });

  it('a saved correction moves the trip, shows as Corrected, stays when left alone and goes when cleared', () => {
    const edits = createEditsStore(null);
    const later = Z('2026-12-09T22:30:00Z');
    let t = model().trips.find((x) => x.id === 'A')!;
    edits.set('A', editFromInputs(correctionRows(t, null, []), { deliveryEndTs: later }));
    t = model(edits.all()).trips.find((x) => x.id === 'A')!;
    expect(t.delivery.depart).toEqual({ ts: later, src: 'override' });
    expect(t.endTs).toBe(later);
    const rows = correctionRows(t, edits.all().A, []);
    expect(rows[3]!.corrected).toBe(later);
    // saved again unchanged: the correction is kept
    const board = { pickupTs: Z('2026-12-08T13:00:00Z'), pickupEndTs: Z('2026-12-08T15:00:00Z'), deliveryTs: Z('2026-12-09T19:00:00Z') };
    expect(editFromInputs(rows, { ...board, deliveryEndTs: later })).toEqual({ v: 1, deliveryEndTs: later });
    // cleared: back to the appointment
    edits.set('A', editFromInputs(rows, { ...board, deliveryEndTs: null }));
    expect(edits.all().A).toBeUndefined();
    expect(model(edits.all()).trips.find((x) => x.id === 'A')!.delivery.depart).toEqual({ ts: Z('2026-12-09T21:00:00Z'), src: 'board' });
  });

  it('the boxes read and write the week clock, also across a change of the clocks', () => {
    expect(toLocalInput(Z('2026-12-08T13:05:00Z'))).toBe('2026-12-08T08:05');
    expect(fromLocalInput('2026-12-08T08:05')).toBe(Z('2026-12-08T13:05:00Z'));
    expect(toLocalInput(Z('2026-07-01T16:00:00Z'))).toBe('2026-07-01T12:00');
    expect(fromLocalInput('2026-11-01T03:30')).toBe(Z('2026-11-01T08:30:00Z'));
    expect(toLocalInput(Z('2026-11-01T08:30:00Z'))).toBe('2026-11-01T03:30');
    expect(fromLocalInput('')).toBeNull();
    expect(fromLocalInput('2026-12-08T25:00')).toBeNull();
  });
});
