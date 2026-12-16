import { describe, expect, it } from 'vitest';
import { TRIP } from '../../../src/config';
import { addWork, emptyWork, FEATURES, featureVec, segmentWork } from '../../../src/trip/calibFeatures';
import { calibratedProfile, fitBest, fitRidge, fitScale, judge, select, type CalibRow } from '../../../src/trip/calibrate';
import { calibView, createCalibStore, parseSaved } from '../../../src/trip/calibStore';
import { loadWindows, massLookup, parseCargoLb } from '../../../src/trip/loadMass';
import type { Stop } from '../../../src/trip/types';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { lbToKg } from '../../../src/truck/physics/units';
import { defaultTraceParams, RUNS, runSegment, type TraceSegment } from '../../../src/truck/simulation/drivenTrace';

const C = TRIP.calib;

describe('parseCargoLb', () => {
  it('reads common weight texts', () => {
    expect(parseCargoLb('42,000 lbs')).toBe(42000);
    expect(parseCargoLb('Weight: 38000 lb')).toBe(38000);
    expect(parseCargoLb('42k')).toBe(42000);
    expect(parseCargoLb('19.5 tons')).toBe(39000);
    expect(parseCargoLb('18000 kg')).toBe(39683);
    expect(parseCargoLb('44000')).toBe(44000);
  });
  it('does not guess: ranges, nothing, absurd values', () => {
    for (const t of [null, undefined, '', 'TBD', '40,000 - 44,000 lbs', '80,000 lbs', '12', 'FTL 2 pallets 1000 lbs 3 skids']) expect(parseCargoLb(t), String(t)).toBeNull();
  });
});

const stop = (kind: Stop['kind'], startTs: number, endTs: number, loadId: string): Stop =>
  ({ startTs, endTs, lng: 0, lat: 0, kind, engine: 'off', loadId } as unknown as Stop);
describe('mass along the trip', () => {
  const stops = [stop('pickup', 1000, 2000, 'L1'), stop('delivery', 9000, 9500, 'L1')];
  it('is tare + cargo between pickup departure and delivery arrival, tare only (deadhead) elsewhere', () => {
    const w = loadWindows(stops, [{ loadId: 'L1', cargoLb: 41000 }], 0, 20000);
    const at = massLookup(w, 25000, true);
    expect(at(1500)).toEqual({ massKg: lbToKg(C.tareLb), kind: 'deadhead' });
    expect(at(5000)).toEqual({ massKg: lbToKg(C.tareLb + 41000), kind: 'loaded' });
    expect(at(9800).kind).toBe('deadhead');
  });
  it('an unreadable weight is the typical cargo and flagged; no matched load = unknown, the fallback weight', () => {
    const w = loadWindows(stops, [{ loadId: 'L1', cargoLb: null }], 0, 20000);
    expect(massLookup(w, 25000, true)(5000)).toEqual({ massKg: lbToKg(C.tareLb + C.typicalCargoLb), kind: 'loaded-assumed' });
    const none = loadWindows(stops, [{ loadId: 'other', cargoLb: 30000 }], 0, 20000);
    expect(none).toEqual([]);
    expect(massLookup(none, 25000, false)(5000)).toEqual({ massKg: 25000, kind: 'unknown' });
  });
  it('a delivery with no pickup on the track is loaded from the track start; a pickup with no delivery to its end', () => {
    expect(loadWindows([stops[1]!], [{ loadId: 'L1', cargoLb: 1000 }], 100, 20000)[0]).toMatchObject({ fromTs: 100, toTs: 9000 });
    expect(loadWindows([stops[0]!], [{ loadId: 'L1', cargoLb: 1000 }], 100, 20000)[0]).toMatchObject({ fromTs: 2000, toTs: 20000 });
  });
});

// ---- a deterministic synthetic world: intervals whose "measured" fuel comes from the full model run with a TRUE profile ----
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
interface Synth { seg: TraceSegment; massKg: number; idleExtraS: number }
function synthInterval(r: () => number): Synth[] {
  const out: Synth[] = [];
  const nSeg = 10 + Math.floor(r() * 5); // about 100–130 gal, like a real fill-up interval
  const loaded = r() < 0.6;
  const massKg = lbToKg(C.tareLb + (loaded ? 20000 + r() * 24000 : 0));
  for (let s = 0; s < nSeg; s++) {
    const n = 1500 + Math.floor(r() * 1500);
    const city = r() < 0.2;
    const base = city ? 8 + r() * 6 : 26 + r() * 7;
    const amp = r() * 0.015, phase = r() * 6, wl = 400 + r() * 800;
    const dt = new Float64Array(n).fill(1), v0 = new Float64Array(n), v1 = new Float64Array(n), grade = new Float64Array(n), moving = new Uint8Array(n).fill(1);
    let v = base;
    for (let i = 0; i < n; i++) {
      v0[i] = v;
      v = Math.max(0, Math.min(34, v + (city ? (r() - 0.5) * 3 : (r() - 0.5) * 0.5) + (base - v) * 0.05));
      v1[i] = v;
      grade[i] = amp * Math.sin(phase + i / wl);
      if (city && r() < 0.01) { moving[i] = 0; v0[i] = 0; v1[i] = 0; }
    }
    out.push({
      seg: { mode: city ? 'city' : 'cruise', dt, v0, v1, grade, moving, headMps: (r() - 0.5) * 14, crossMps: (r() - 0.5) * 10, rho: 1.0 + r() * 0.22, wet: r() < 0.15 },
      massKg, idleExtraS: 0,
    });
  }
  out[0]!.idleExtraS = r() * 3 * 3600; // engine-on stop time
  return out;
}

const params = defaultTraceParams(32);
const prior = defaultProfile();
const truth = {
  ...prior, cdA: prior.cdA * 1.25, crr: prior.crr * 1.1, idleFuelGalPerH: prior.idleFuelGalPerH * 1.5,
  efficiency: prior.efficiency.kind === 'willans' ? { ...prior.efficiency, etaRef: prior.efficiency.etaRef * 0.94 } : prior.efficiency,
};
const trueGal = (iv: Synth[], p: typeof prior): number =>
  iv.reduce((t, s) => t + runSegment({ ...s.seg, massKg: s.massKg }, p, RUNS[0]!, params), 0) + (iv.reduce((t, s) => t + s.idleExtraS, 0) / 3600) * p.idleFuelGalPerH;
const xOf = (iv: Synth[]): number[] => {
  let w = emptyWork();
  for (const s of iv) w = addWork(w, segmentWork(s.seg, prior, s.massKg, params));
  return featureVec(w, iv.reduce((t, s) => t + s.idleExtraS, 0), prior);
};
function rowOf(i: number, iv: Synth[], gal: number, over: Partial<CalibRow> = {}): CalibRow {
  return { key: `f${i}>f${i + 1}`, fromTs: i * 1e6, toTs: (i + 1) * 1e6, measuredGal: gal, x: xOf(iv), miles: 600, usable: true,
    gradeGapShare: 0, noWeatherShare: 0, massKnownShare: 1, assumedCargoShare: 0, unknownIdleGal: 0, basis: 'b', savedAt: 0, ...over };
}

describe('features reproduce the prior model', () => {
  it('Σ features at θ = 1 equals the model\'s own fuel for the same drive (within 1.5 %)', () => {
    const r = rng(7);
    for (let k = 0; k < 6; k++) {
      const iv = synthInterval(r);
      const model = trueGal(iv, prior);
      const lin = xOf(iv).reduce((t, v) => t + v, 0);
      expect(Math.abs(lin - model) / model, `interval ${k}`).toBeLessThan(0.015);
    }
  });
});

describe('ridge fit toward the priors', () => {
  const r = rng(11);
  const world = Array.from({ length: 30 }, () => synthInterval(r));
  const noisy = world.map((iv, i) => rowOf(i, iv, trueGal(iv, truth) + (r() - 0.5) * 2 * 2));

  it('recovers a known truth: the fitted profile predicts the measured fuel within a few percent, better than the priors', () => {
    const fit = fitRidge(noisy)!;
    expect(fit.n).toBe(30);
    expect(fit.fitMae).toBeLessThan(0.025);
    expect(fit.priorMae).toBeGreaterThan(fit.fitMae * 2);
    expect(fit.looMae).toBeLessThan(0.04); // honest accuracy: each interval predicted without itself
    // the idle rate (truth ×1.5) is found; air drag (×1.25 CdA) goes up. Climbing alone is weakly identified (it shares the engine's efficiency with drag and rolling), so it stays near its prior and the others absorb the difference
    expect(fit.theta[FEATURES.indexOf('idle')]!).toBeGreaterThan(1.05);
    expect(fit.theta[FEATURES.indexOf('aero')]!).toBeGreaterThan(1.1);
    expect(fit.sd.every((s, k) => s > 0 && s <= C.priorSd[FEATURES[k]!])).toBe(true); // the data only narrows each value
    expect(fit.sd[FEATURES.indexOf('aero')]!).toBeLessThan(C.priorSd.aero * 0.9);
  });
  it('the calibrated profile, run through the full model, tracks the truth model on new drives', () => {
    const fit = fitRidge(noisy)!;
    const cal = calibratedProfile(prior, fit.theta);
    expect(cal.clamped).toEqual([]);
    const r2 = rng(99);
    let errPrior = 0, errCal = 0;
    for (let k = 0; k < 8; k++) {
      const iv = synthInterval(r2);
      const t = trueGal(iv, truth);
      errPrior += Math.abs(trueGal(iv, prior) - t) / t;
      errCal += Math.abs(trueGal(iv, cal.profile) - t) / t;
    }
    expect(errCal / 8).toBeLessThan(0.04);
    expect(errCal).toBeLessThan(errPrior / 2);
  });
  it('noise-free data with many intervals is recovered almost exactly', () => {
    const r3 = rng(5);
    const rows = Array.from({ length: 120 }, (_, i) => { const iv = synthInterval(r3); return rowOf(i, iv, trueGal(iv, truth)); });
    const fit = fitRidge(rows)!;
    expect(fit.fitMae).toBeLessThan(0.012);
  });
  it('a few intervals cannot push the values to nonsense, even when they are well off', () => {
    const r4 = rng(3);
    const bad = Array.from({ length: 3 }, (_, i) => { const iv = synthInterval(r4); return rowOf(i, iv, trueGal(iv, prior) * (i === 0 ? 1.35 : 0.7)); });
    const fit = fitRidge(bad)!;
    for (const t of fit.theta) { expect(t).toBeGreaterThan(0.3); expect(t).toBeLessThan(2.2); }
    const one = fitRidge([bad[0]!])!;
    for (const t of one.theta) { expect(t).toBeGreaterThan(0.3); expect(t).toBeLessThan(2.2); }
    // and the profile built from it stays inside the plausible ranges
    expect(calibratedProfile(prior, fit.theta).profile.cdA).toBeGreaterThan(2);
    expect(fitRidge([])).toBeNull();
  });
  it('θ = 1 gives the prior profile back', () => {
    const cal = calibratedProfile(prior, FEATURES.map(() => 1));
    expect(cal.profile.cdA).toBeCloseTo(prior.cdA, 9);
    expect(cal.profile.crr).toBeCloseTo(prior.crr, 9);
    expect(cal.profile.idleFuelGalPerH).toBeCloseTo(prior.idleFuelGalPerH, 9);
    expect(cal.profile.auxPowerW).toBeCloseTo(prior.auxPowerW, 6);
    expect(cal.profile.rotatingMassFraction).toBeCloseTo(prior.rotatingMassFraction, 9);
    if (prior.efficiency.kind === 'willans' && cal.profile.efficiency.kind === 'willans') expect(cal.profile.efficiency.etaRef).toBeCloseTo(prior.efficiency.etaRef, 9);
  });
  it('multipliers outside the allowed range are clamped and named', () => {
    const cal = calibratedProfile(prior, [3, 1, 1, 1, 1, 1]);
    expect(cal.clamped).toEqual(['aero']);
  });
});

describe('which intervals count, and the 15-interval gate', () => {
  const r = rng(21);
  const rows = (n: number): CalibRow[] => Array.from({ length: n }, (_, i) => { const iv = synthInterval(r); return rowOf(i, iv, trueGal(iv, truth)); });
  it('judge names what is wrong', () => {
    const [ok] = rows(1);
    expect(judge(ok!).good).toBe(true);
    expect(judge({ ...ok!, gradeGapShare: 0.5 }).reasons[0]).toMatch(/elevation/);
    expect(judge({ ...ok!, noWeatherShare: 0.9 }).good).toBe(false);
    expect(judge({ ...ok!, massKnownShare: 0.2 }).reasons[0]).toMatch(/load/);
    expect(judge({ ...ok!, usable: false }).good).toBe(false);
    // measured fuel 2.2× what the model says: a missing fill-up or a typo, kept out of the fit
    expect(judge({ ...ok!, measuredGal: ok!.x.reduce((t, v) => t + v, 0) * 2.2 }).reasons[0]).toMatch(/far from/);
  });
  it('rows made with other settings are not mixed in', () => {
    const rs = [...rows(2), { ...rows(1)[0]!, key: 'x>y', basis: 'old' }];
    const s = select(rs, 'b');
    expect(s.good).toHaveLength(2);
    expect(s.status.staleCount).toBe(1);
  });
  it('the calibrated profile stays off below 3 good intervals even when switched on, and goes live at 3 with one multiplier', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
    const store = createCalibStore(storage);
    store.upsert(rows(2));
    store.setEnabled(true);
    let v = calibView(store.get(), 'b');
    expect(v.status).toMatchObject({ goodCount: 2, needed: 3, ready: false });
    expect(v.enabled).toBe(true);
    expect(v.active).toBe(false);
    store.upsert(rows(3).slice(2));
    v = calibView(store.get(), 'b');
    expect(v.status.ready).toBe(true);
    expect(v.active).toBe(true);
    expect(v.fitKind).toBe('scale');
    // it survives a reload (a new store over the same storage) with the rows and the switch
    const again = createCalibStore(storage);
    expect(Object.keys(again.get().rows)).toHaveLength(3);
    expect(calibView(again.get(), 'b').active).toBe(true);
    // a row that goes bad drops the count below 3 and the profile off again
    const first = Object.values(again.get().rows)[0]!;
    again.upsert([{ ...first, massKnownShare: 0 }]);
    expect(calibView(again.get(), 'b').active).toBe(false);
    again.clear();
    expect(again.get()).toEqual({ rows: {}, enabled: false, chosen: false });
  });
  it('switches itself on once it is ready and beats the priors on intervals it did not see; the owner\'s switch wins', () => {
    const store = createCalibStore(null);
    // a truck that burns 12 % more than the priors say, every time (made up)
    const off = rows(4).map((x) => ({ ...x, measuredGal: x.x.reduce((t, v) => t + v, 0) * 1.12 }));
    store.upsert(off.slice(0, 2));
    expect(calibView(store.get(), 'b')).toMatchObject({ active: false, auto: false }); // not enough yet
    store.upsert(off.slice(2));
    const v = calibView(store.get(), 'b');
    expect(v.fit!.looMae).toBeLessThan(v.fit!.priorMae);
    expect(v).toMatchObject({ active: true, enabled: true, auto: true });
    store.setEnabled(false); // the owner turns it off: it stays off
    expect(calibView(store.get(), 'b')).toMatchObject({ active: false, enabled: false, auto: false });
    // a truck the priors already describe exactly: nothing to gain, so it is not switched on
    const exact = createCalibStore(null);
    exact.upsert(rows(4).map((x) => ({ ...x, measuredGal: x.x.reduce((t, v) => t + v, 0) })));
    expect(calibView(exact.get(), 'b')).toMatchObject({ active: false, auto: false });
    // saved before this change with the switch off: never touched by the owner, so it may switch itself on
    expect(parseSaved({ rows: {}, enabled: false }).chosen).toBe(false);
  });
  it('one multiplier (model audit M9): fits the overall level from a few intervals, the six only when they predict better', () => {
    const r5 = rng(21);
    // the truck burns 12 % more than the priors everywhere
    const few = Array.from({ length: 4 }, (_, i) => { const iv = synthInterval(r5); return rowOf(i, iv, trueGal(iv, prior) * 1.12); });
    const sc = fitScale(few)!;
    expect(sc.theta.every((t) => t === sc.theta[0])).toBe(true);
    expect(sc.theta[0]!).toBeGreaterThan(1.08);
    expect(sc.theta[0]!).toBeLessThan(1.13);
    expect(sc.looMae).toBeLessThan(0.03);
    const p = calibratedProfile(prior, sc.theta);
    expect(p.applied).toBe(true);
    expect(fitBest(few)!.kind).toBe('scale');
    expect(fitScale([])).toBeNull();
    // with many intervals of a truth that differs by cause, the six-way fit wins on honest error
    const r6 = rng(17);
    const many = Array.from({ length: 40 }, (_, i) => { const iv = synthInterval(r6); return rowOf(i, iv, trueGal(iv, truth)); });
    const best = fitBest(many)!;
    expect(best.kind).toBe('six');
    expect(best.fit.looMae).toBeLessThan(fitScale(many)!.looMae);
  });
  it('unreadable saved data is ignored', () => {
    expect(parseSaved('nope')).toEqual({ rows: {}, enabled: false, chosen: false });
    expect(parseSaved({ rows: { a: { key: 'a' } }, enabled: true })).toEqual({ rows: {}, enabled: true, chosen: true });
    const bad = { getItem: () => '{not json', setItem: () => { throw new Error('quota'); } };
    const s = createCalibStore(bad);
    expect(() => s.upsert(rows(1))).not.toThrow();
  });
});
