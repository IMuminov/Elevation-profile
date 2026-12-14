// New York State Thruway (FHWA 157–159, 169, 183–188). Official sources only:
// - closed-segment fares: the Thruway's "cashless tolling fare tables" (one PDF per payment group, one page per class);
// - fixed gantries (Harriman, Yonkers, New Rochelle, Grand Island): the "fixed toll gantry fare tables" PDF;
// - interchanges and gantry positions/directions: the Thruway's own map data feeds.
// A trip is priced the way the official calculator composes it (checked against it on 2026-12-14, see fixtures):
// each closed segment the trip uses (entry/exit clipped to the segment's ends), plus every fixed highway gantry
// between them, plus Harriman for a trip between exit 16 and points south of it; at 25A the two gantries east of
// it are free and the segment-4 fare gets the published 25A credit.
// New fare year: add its two fare-table PDFs and the gantry chart's column group to SRC.versions, plus fixtures.
import { axleMap } from '../classes.mjs';
import { AXLES, r6 } from '../lib.mjs';
import { GANTRIES, parseChart, parseFares, parseGmmcb, parseIncentive, SEGMENTS, trip } from './ny-thruway-fares.mjs';

const SITE = 'https://thruway.ny.gov/sites/default/files';
const SRC = {
  operator: 'New York State Thruway Authority',
  schedules: 'https://thruway.ny.gov/travelers/toll-schedules',
  calculator: 'https://tollcalculator.thruway.ny.gov/index.aspx',
  interchanges: 'https://webdataapi.thruway.ny.gov/api/data/interchanges/xml',
  gantries: 'https://webdataapi.thruway.ny.gov/api/data/gantrylocations/xml',
  gantryChart: `${SITE}/2025-07/gantry-rate-toll-charts.pdf`,
  gmmcbChart: `${SITE}/2025-07/gmmcb-toll-charts.pdf`,
  /** NY E-ZPass time-of-day steps ("incentive pricing") at the Mario Cuomo Bridge and Spring Valley, 2026 rates */
  incentive2026: `${SITE}/2025-12/2026-incentive-tolls-charts.pdf`,
  /** Valhalla, used once at build time to read the heading of the road under each charge point. */
  locate: 'https://valhalla1.openstreetmap.de/locate',
  versions: [
    {
      id: '2024',
      from: '2024-01-01T00:00:00-05:00',
      to: '2027-01-01T00:00:00-05:00',
      ny: `${SITE}/2025-07/2024-ny-e-zpass-cpm.pdf`,
      nonny: `${SITE}/2025-07/2024-non-ny-tbm-cpm.pdf`,
      chart: /^Current rates/i,
    },
    {
      id: '2027',
      from: '2027-01-01T00:00:00-05:00',
      to: null,
      ny: `${SITE}/2025-07/2027-ny-e-zpass-cpm.pdf`,
      nonny: `${SITE}/2025-07/2027-non-ny-tbm-cpm.pdf`,
      chart: /^Proposed rates.*1\/1\/27/i,
    },
  ],
};

/** Thruway classes: axles + height (H = over 7 ft 6 in). Trucks are 2H–7H; 7H is "7 or more axles". */
const CLASSES = {
  scheme: 'axles-height',
  classes: [
    ...[2, 3, 4].map((n) => ({ id: `${n}L`, axles: [n], high: false })),
    ...[2, 3, 4, 5, 6, 7].map((n) => ({ id: `${n}H`, axles: [n], high: true })),
  ],
};
const CLASS_OF = axleMap(CLASSES);

const attrs = (tag) => Object.fromEntries([...tag.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2].replace(/&amp;/g, '&')]));

/** Mainline (ML) and Berkshire (B) interchanges from the official feed, in road order. */
function interchanges(ctx) {
  const all = [...ctx.text(SRC.interchanges).matchAll(/<interchange [^>]*>/g)].map((m) => attrs(m[0]));
  const ml = all.filter((x) => x.routeid === 'ML' && x.type === 'Interchange' && x.exitid);
  const b = all.filter((x) => x.routeid === 'B' && x.exitid);
  const node = (x, road) => ({ id: x.exitid, name: x.description, road, mp: Number(x.milepost), at: [[r6(+x.longitude), r6(+x.latitude)]] });
  const nodes = [...ml.map((x) => node(x, 'New York State Thruway')), ...b.map((x) => node(x, 'Berkshire Connector'))];
  for (const id of [...SEGMENTS.flatMap((s) => s.members), ...GANTRIES.flat()]) {
    if (!nodes.some((n) => n.id === id)) throw new Error(`interchange feed: no exit ${id}`);
  }
  // road order: mainline by milepost; the Berkshire exits branch off at 21A
  const at21A = Number(ml.find((x) => x.exitid === '21A').milepost);
  const pos = Object.fromEntries(nodes.map((n) => [n.id, n.road === 'Berkshire Connector' ? at21A : n.mp]));
  return { nodes: nodes.filter((n) => n.id !== '21A'), pos };
}

/** Compass bearing of the road under a charge point, in the charged direction (Valhalla's edge heading). */
function headingAt(ctx, at, wantDeg, roadName) {
  const q = JSON.stringify({ locations: [{ lat: at[1], lon: at[0] }], costing: 'auto', verbose: true });
  const edges = JSON.parse(ctx.text(`${SRC.locate}?json=${encodeURIComponent(q)}`))[0]?.edges ?? [];
  const diff = (h) => Math.abs(((h - wantDeg + 540) % 360) - 180);
  const ok = edges.filter((e) => (e.edge_info?.names ?? []).some((n) => n.includes(roadName))).sort((x, y) => x.distance - y.distance);
  if (!ok.length) throw new Error(`no ${roadName} edge at ${at}`);
  // the nearest carriageway may be the opposite one: a divided highway's two sides run in opposite directions
  const h = ok.find((e) => diff(e.heading) < 90)?.heading ?? (ok[0].heading + 180) % 360;
  if (diff(h) >= 60) throw new Error(`${roadName} at ${at}: heading ${h}° is not near ${wantDeg}°`);
  return Math.round(h);
}

/** Highway gantries from the official feed, by name prefix. */
function gantry(ctx, prefix) {
  const g = [...ctx.text(SRC.gantries).matchAll(/<gantry [^>]*>/g)].map((m) => attrs(m[0])).find((x) => x.name.startsWith(prefix));
  if (!g) throw new Error(`gantry feed: no "${prefix}"`);
  return { ...g, at: [r6(+g.longitude), r6(+g.latitude)] };
}

const ZONE = 'America/New_York';
const PLATE = { plate: { key: 'nonny', label: 'Tolls by Mail' }, cash: { key: 'nonny', label: 'Tolls by Mail (cashless: no cash lanes)' } };
// The NY E-ZPass rate is an issuer discount: a transponder issued in New York pays the `ny` column at all hours.
const PAYMENTS = { ezpass: { key: 'nonny', label: 'E-ZPass (non-NY)', issuers: [{ agencies: ['NY'], key: 'ny', label: 'NY E-ZPass' }] }, ...PLATE };
const CLASS_NOTE = { scheme: 'axles-height', note: 'Classes 2H–7H: vehicles over 7 ft 6 in with 2–7+ axles (5-axle tractor-trailer = 5H)' };
const COMMON = { operator: SRC.operator, states: ['NY'], vehicleClass: CLASS_NOTE, payments: PAYMENTS, accepts: ['e-zpass'] };
const TRUCKS = ['2H', '3H', '4H', '5H', '6H', '7H'];

/**
 * Mario Cuomo Bridge and Spring Valley: NY E-ZPass pays by time of entry on weekdays (off-peak, 15-minute shoulder
 * steps, peak; weekends off-peak all day), everyone else one rate. From the 2026 incentive-pricing chart (steps) and
 * the per-year peak / off-peak / non-NY tables. Columns: `ny` (off-peak), `ny-peak`, `ny-HHMM` (shoulder from HH:MM),
 * `nonny`. A year with no published incentive chart: its shoulder steps are estimated (see `shoulder`, `estimatedCols`).
 * `years`: [{ id, from, to, rows: { [class]: { peak, offPeak, nonny } }, sources }]; the first year matches the chart.
 */
function incentivePricing(ctx, title, years) {
  const { bands, rows } = parseIncentive(ctx, SRC.incentive2026, title);
  const last = bands.length - 1;
  const peakIdx = rows['5H'].indexOf(Math.max(...rows['5H']));
  const keyOf = (i) => (i === 0 || i === last ? 'ny' : i === peakIdx ? 'ny-peak' : `ny-${bands[i][0].replace(':', '')}`);
  for (const c of TRUCKS) {
    const r = rows[c], y = years[0].rows[c];
    if (r[0] !== r[last] || r[0] !== y.offPeak || r[peakIdx] !== y.peak) {
      throw new Error(`${title}: incentive chart class ${c} (${r[0]}/${r[peakIdx]}) does not match the ${years[0].id} table (${y.offPeak}/${y.peak})`);
    }
  }
  const steps = bands
    .map((b, i) => ({ i, b }))
    .filter(({ i }) => keyOf(i) !== 'ny')
    .map(({ i, b }) => ({ key: keyOf(i), label: i === peakIdx ? 'NY E-ZPass peak' : `NY E-ZPass shoulder (${b[0]}–${b[1]})`, weekdays: [b] }));
  const payments = {
    ezpass: { key: 'nonny', label: 'E-ZPass (non-NY)', issuers: [{ agencies: ['NY'], key: 'ny', label: 'NY E-ZPass off-peak', zone: ZONE, steps }] },
    ...PLATE,
  };
  const versions = (pid) =>
    years.map((y, yi) => {
      // a later year has no incentive chart: each shoulder step keeps its 2026 position between off-peak and peak
      // (an estimate, within cents; the owner prefers an estimate to "Rate unavailable", 2026-12-14)
      const shoulder = (ax, i) => {
        const c = rows[CLASS_OF[ax]], t = y.rows[CLASS_OF[ax]];
        const span = c[peakIdx] - c[0];
        return Math.round(t.offPeak + (span ? (c[i] - c[0]) / span : 0) * (t.peak - t.offPeak));
      };
      const col = (ax, i) => (yi === 0 ? rows[CLASS_OF[ax]][i] : keyOf(i) === 'ny' ? y.rows[CLASS_OF[ax]].offPeak : i === peakIdx ? y.rows[CLASS_OF[ax]].peak : shoulder(ax, i));
      const r = { nonny: AXLES.map((ax) => y.rows[CLASS_OF[ax]].nonny) };
      bands.forEach((_, i) => (r[keyOf(i)] ??= AXLES.map((ax) => col(ax, i))));
      const est = yi === 0 ? [] : [...new Set(bands.map((_, i) => keyOf(i)).filter((k) => k !== 'ny' && k !== 'ny-peak'))];
      const estimate = est.length
        ? { estimatedCols: est, estimateNote: `Estimate: the ${y.id} shoulder step is not published yet; scaled from the 2026 step between this year's off-peak and peak rates` }
        : {};
      return { id: y.id, from: y.from, to: y.to, sources: y.sources, rates: { [pid]: { '*': r } }, ...estimate };
    });
  return { payments, versions };
}

function build(ctx) {
  const { nodes, pos } = interchanges(ctx);
  const data = SRC.versions.map((v) => ({
    v,
    fares: { ny: parseFares(ctx, v.ny), nonny: parseFares(ctx, v.nonny) },
    chart: { ny: parseChart(ctx, SRC.gantryChart, v.chart, 'ny'), nonny: parseChart(ctx, SRC.gantryChart, v.chart, 'nonny') },
  }));
  const sources = (v) => [
    { title: `NYS Thruway ${v.id} fare tables, NY E-ZPass`, url: v.ny },
    { title: `NYS Thruway ${v.id} fare tables, non-NY E-ZPass and Tolls by Mail`, url: v.nonny },
    { title: 'NYS Thruway fixed toll gantry fare tables', url: SRC.gantryChart },
  ];
  const ticketVersions = data.map(({ v, fares, chart }) => {
    const rates = {};
    for (const en of nodes) {
      for (const ex of nodes) {
        if (en.id === ex.id) continue;
        const row = {};
        for (const g of ['nonny', 'ny']) row[g] = AXLES.map((ax) => trip(en.id, ex.id, pos, fares[g][CLASS_OF[ax]], chart[g][CLASS_OF[ax]]));
        if (row.nonny.some((c) => c != null)) (rates[en.id] ??= {})[ex.id] = row;
      }
    }
    return { id: v.id, from: v.from, to: v.to, sources: sources(v), rates };
  });
  const pointVersions = (cols) =>
    data.map(({ v, chart }) => {
      const rates = {};
      for (const [pid, col] of Object.entries(cols)) {
        rates[pid] = { '*': Object.fromEntries(['nonny', 'ny'].map((g) => [g, AXLES.map((ax) => chart[g][CLASS_OF[ax]][col])])) };
      }
      return { id: v.id, from: v.from, to: v.to, sources: sources(v).slice(2), rates };
    });
  const point = (id, name, g, deg, road) => ({ id, name, at: g.at, bearing: headingAt(ctx, g.at, deg, road) });
  const yonkers = gantry(ctx, 'Yonkers Highway Gantry');
  const newRochelle = gantry(ctx, 'New Rochelle Highway Gantry');
  const giSouth = gantry(ctx, 'Grand Island South Bridge');
  const giNorth = gantry(ctx, 'Grand Island North Bridge');
  const gmmcb = gantry(ctx, 'Governor Mario M. Cuomo Bridge Highway Gantry');
  const springValley = gantry(ctx, 'Spring Valley Highway Gantry');
  const feedNote = (...gs) => `Charged direction from the official gantry feed: ${gs.map((g) => `${g.name}: ${g.description}`).join('; ')}.`;
  const verified = ctx.today;
  const year = (id, from, to, rows, sources) => ({ id, from, to, rows, sources });
  const Y2026 = ['2026-01-01T00:00:00-05:00', '2027-01-01T00:00:00-05:00'];
  const Y2027 = ['2027-01-01T00:00:00-05:00', null];
  const incentiveSrc = { title: 'NYS Thruway 2026 incentive pricing toll schedules', url: SRC.incentive2026 };
  const gmmcbSrc = { title: 'NYS Thruway Mario Cuomo Bridge toll chart', url: SRC.gmmcbChart };
  const chartSrc = { title: 'NYS Thruway fixed toll gantry fare tables', url: SRC.gantryChart };
  const gmmcbPricing = incentivePricing(ctx, /MARIO M\.? CUOMO BRIDGE/, [
    year('2026', ...Y2026, parseGmmcb(ctx, SRC.gmmcbChart, /^Current Toll Rates 1\/1\/26/), [gmmcbSrc, incentiveSrc]),
    year('2027', ...Y2027, parseGmmcb(ctx, SRC.gmmcbChart, /^Toll Rates 1\/1\/27/), [gmmcbSrc]),
  ]);
  const svRows = (chart) => {
    const [ny, nonny] = ['ny', 'nonny'].map((g) => parseChart(ctx, SRC.gantryChart, chart, g));
    return Object.fromEntries(TRUCKS.map((c) => [c, { peak: ny[c].springValleyPeak, offPeak: ny[c].springValleyOffPeak, nonny: nonny[c].springValleyPeak }]));
  };
  const springValleyPricing = incentivePricing(ctx, /SPRING VALLEY TOLL BARRIER/, [
    year('2026', ...Y2026, svRows(SRC.versions[0].chart), [chartSrc, incentiveSrc]),
    year('2027', ...Y2027, svRows(SRC.versions[1].chart), [chartSrc]),
  ]);
  return [
    {
      id: 'ny-thruway',
      name: 'New York State Thruway',
      ...COMMON,
      fhwaIds: [183, 184, 187, 169, 188],
      kind: 'ticket',
      status: 'verified',
      roads: ['New York State Thruway', 'Governor Thomas E. Dewey Thruway', 'Berkshire Connector', 'Berkshire Spur'],
      restrictions: { maxHeightIn: 162 },
      nodes,
      notes: [
        'Cashless. Priced like the official calculator: the closed segments used (15 Woodbury–23 and B1–B3, 25A–34A, 36–39, 39–44, 47–50, 55–61), the fixed highway gantries between them (23–24, 24–25, 25–25A, 34A–35, 35–36, 44–45, 45–46, 46–47) and the Harriman ramp toll at exit 16.',
        'Berkshire (B1–B3) fares include the Castleton-on-Hudson Bridge surcharge. Exits south of Woodbury (1–15A) and 50–55 (Buffalo) have no mainline fare; Yonkers, the Mario Cuomo Bridge, Spring Valley, New Rochelle and the Grand Island bridges are separate charge points.',
        'The Garden State Parkway connector (exit 14A) has no toll gantry in the official gantry feed: toll-free, like the mainline south of Woodbury.',
        'NY E-ZPass customers pay the NY E-ZPass column; other E-ZPass and Tolls by Mail pay the non-NY column. Interchange positions from the official Thruway map feed.',
      ],
      sources: [
        { title: 'NYS Thruway toll schedules', url: SRC.schedules },
        { title: 'NYS Thruway interchange feed', url: SRC.interchanges },
      ],
      verified,
      versions: ticketVersions,
    },
    {
      id: 'ny-thruway-yonkers',
      name: 'Yonkers toll gantry (NYS Thruway)',
      ...COMMON,
      fhwaIds: [],
      kind: 'point',
      status: 'verified',
      roads: ['New York State Thruway', 'I 87'],
      points: [point('yonkers-n', 'Yonkers gantry (northbound)', yonkers, 0, 'Thruway'), point('yonkers-s', 'Yonkers gantry (southbound)', yonkers, 180, 'Thruway')],
      notes: [feedNote(yonkers)],
      sources: [{ title: 'NYS Thruway gantry locations', url: SRC.gantries }],
      verified,
      versions: pointVersions({ 'yonkers-n': 'yonkers', 'yonkers-s': 'yonkers' }),
    },
    {
      id: 'ny-thruway-new-rochelle',
      name: 'New Rochelle toll gantry (New England Thruway)',
      ...COMMON,
      fhwaIds: [186],
      kind: 'point',
      status: 'verified',
      roads: ['New England Thruway', 'I 95'],
      points: [point('new-rochelle-n', 'New Rochelle gantry (northbound)', newRochelle, 45, 'I 95')],
      notes: [feedNote(newRochelle), 'The ramp gantry at exit 17 is 40 m away and charges the same toll; one charge point covers both.'],
      sources: [{ title: 'NYS Thruway gantry locations', url: SRC.gantries }],
      verified,
      versions: pointVersions({ 'new-rochelle-n': 'newRochelle' }),
    },
    {
      id: 'ny-thruway-grand-island',
      name: 'Grand Island bridges (Niagara Thruway)',
      ...COMMON,
      fhwaIds: [157, 158, 185],
      kind: 'point',
      status: 'verified',
      roads: ['Niagara Thruway', 'I 190'],
      points: [point('south-bridge-n', 'South Grand Island Bridge (northbound)', giSouth, 0, 'I 190'), point('north-bridge-s', 'North Grand Island Bridge (southbound)', giNorth, 180, 'I 190')],
      notes: [feedNote(giSouth, giNorth), 'The rest of the Niagara Thruway (I-190) has no toll gantry in the official gantry feed.'],
      sources: [{ title: 'NYS Thruway gantry locations', url: SRC.gantries }],
      verified,
      versions: pointVersions({ 'south-bridge-n': 'grandIsland', 'north-bridge-s': 'grandIsland' }),
    },
    {
      id: 'ny-mario-cuomo-bridge',
      name: 'Governor Mario M. Cuomo Bridge',
      ...COMMON,
      payments: gmmcbPricing.payments,
      fhwaIds: [159],
      kind: 'point',
      status: 'verified',
      roads: ['New York State Thruway', 'I 87', 'I 287'],
      points: [point('gmmcb-s', 'Mario Cuomo Bridge gantry (southbound, i.e. eastbound over the Hudson)', gmmcb, 100, 'Thruway')],
      notes: [
        feedNote(gmmcb),
        'Round-trip toll collected southbound only. NY E-ZPass: peak weekdays 7:00–9:00, 15-minute shoulder steps 6:15–7:00 and 9:00–9:45, off-peak otherwise and all weekend (incentive pricing schedule). Non-NY E-ZPass and Tolls by Mail: one rate at all times (Mario Cuomo Bridge toll chart).',
        'Holidays are not modelled (the schedule names none). The NY E-ZPass Special Commercial Discount (qualified non-tandem 5–7 axle vehicles, by enrollment) is not applied.',
      ],
      sources: [
        { title: 'NYS Thruway Mario Cuomo Bridge toll chart', url: SRC.gmmcbChart },
        { title: 'NYS Thruway 2026 incentive pricing toll schedules', url: SRC.incentive2026 },
      ],
      verified,
      versions: gmmcbPricing.versions('gmmcb-s'),
    },
    {
      id: 'ny-thruway-spring-valley',
      name: 'Spring Valley commercial toll gantry (NYS Thruway)',
      ...COMMON,
      payments: springValleyPricing.payments,
      fhwaIds: [],
      kind: 'point',
      status: 'verified',
      roads: ['New York State Thruway', 'I 87', 'I 287'],
      points: [point('spring-valley-n', 'Spring Valley gantry (northbound, commercial vehicles)', springValley, 290, 'Thruway')],
      notes: [
        feedNote(springValley),
        'Round-trip toll collected northbound only, from classes 3L–7H. NY E-ZPass: peak weekdays 16:00–18:00, 15-minute shoulder steps 15:15–16:00 and 18:00–18:45, off-peak otherwise and all weekend (incentive pricing schedule). Non-NY E-ZPass and Tolls by Mail: one rate at all times (fixed toll gantry chart).',
        'Holidays are not modelled (the schedule names none). The NY E-ZPass Special Commercial Discount is not applied.',
      ],
      sources: [
        { title: 'NYS Thruway fixed toll gantry fare tables', url: SRC.gantryChart },
        { title: 'NYS Thruway 2026 incentive pricing toll schedules', url: SRC.incentive2026 },
      ],
      verified,
      versions: springValleyPricing.versions('spring-valley-n'),
    },
  ];
}

export default {
  id: 'ny-thruway',
  operator: SRC.operator,
  region: 'northeast',
  fhwaIds: [157, 158, 159, 169, 183, 184, 185, 186, 187, 188],
  sources: [SRC.interchanges, SRC.gantries, SRC.gantryChart, SRC.gmmcbChart, SRC.incentive2026, ...SRC.versions.flatMap((v) => [v.ny, v.nonny])],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  /** Official examples; checked on every build and by tests/unit/tollFramework.test.ts. */
  fixtures: [
    // official toll calculator, class 5H (5 axles, over 7 ft 6 in), checked 2026-12-14
    { facility: 'ny-thruway', entry: '17', exit: '50', axles: 5, pay: 'ny', at: '2026-12-14T10:00:00-05:00', cents: 8589, source: 'NYS Thruway toll calculator 2026-12-14, 17 → 50, 5H, NY E-ZPass' },
    { facility: 'ny-thruway', entry: '17', exit: '50', axles: 5, pay: 'nonny', at: '2026-12-14T10:00:00-05:00', cents: 15035, source: 'NYS Thruway toll calculator 2026-12-14, 17 → 50, 5H, non-NY E-ZPass / Tolls by Mail' },
    { facility: 'ny-thruway', entry: '50', exit: '17', axles: 5, pay: 'ny', at: '2026-12-14T10:00:00-05:00', cents: 8589, source: 'NYS Thruway toll calculator 2026-12-14, 50 → 17, 5H, NY E-ZPass' },
    { facility: 'ny-thruway', entry: '25A', exit: '28', axles: 5, pay: 'ny', at: '2026-12-14T10:00:00-05:00', cents: 476, source: 'NYS Thruway toll calculator 2026-12-14, 25A → 28 (25A credit), 5H, NY E-ZPass' },
    { facility: 'ny-thruway', entry: '23', exit: '25A', axles: 5, pay: 'nonny', at: '2026-12-14T10:00:00-05:00', cents: 248, source: 'NYS Thruway toll calculator 2026-12-14, 23 → 25A, 5H, non-NY E-ZPass / Tolls by Mail' },
    { facility: 'ny-thruway', entry: '24', exit: '26', axles: 5, pay: 'nonny', at: '2026-12-14T10:00:00-05:00', cents: 599, source: 'NYS Thruway toll calculator 2026-12-14, 24 → 26, 5H, non-NY E-ZPass / Tolls by Mail' },
    { facility: 'ny-thruway', entry: 'B3', exit: '26', axles: 5, pay: 'nonny', at: '2026-12-14T10:00:00-05:00', cents: 2681, source: 'NYS Thruway toll calculator 2026-12-14, B3 → 26, 5H, non-NY E-ZPass / Tolls by Mail' },
    { facility: 'ny-thruway', entry: '47', exit: '61', axles: 5, pay: 'ny', at: '2026-12-14T10:00:00-05:00', cents: 2583, source: 'NYS Thruway toll calculator 2026-12-14, 47 → 61, 5H, NY E-ZPass' },
    { facility: 'ny-thruway', entry: '23', exit: '53', axles: 5, pay: 'ny', at: '2026-12-14T10:00:00-05:00', cents: 6638, source: 'NYS Thruway toll calculator 2026-12-14, 23 → 53, 5H, NY E-ZPass' },
    { facility: 'ny-thruway', entry: '13', exit: '16', axles: 5, pay: 'nonny', at: '2026-12-14T10:00:00-05:00', cents: 742, source: 'NYS Thruway toll calculator 2026-12-14, 13 → 16: Harriman gantry, 5H, non-NY E-ZPass / Tolls by Mail' },
    { facility: 'ny-thruway', entry: '13', exit: '16', axles: 4, pay: 'nonny', at: '2026-12-14T10:00:00-05:00', cents: 523, source: 'NYS Thruway toll calculator 2026-12-14, 13 → 16: Harriman gantry, 4H, non-NY E-ZPass / Tolls by Mail' },
    { facility: 'ny-thruway-yonkers', entry: 'yonkers-n', exit: '*', axles: 5, pay: 'nonny', at: '2026-12-14T10:00:00-05:00', cents: 742, source: 'NYS Thruway toll calculator 2026-12-14, Yonkers highway gantry, 5H, non-NY E-ZPass / Tolls by Mail' },
    { facility: 'ny-thruway-yonkers', entry: 'yonkers-s', exit: '*', axles: 5, pay: 'ny', at: '2026-12-14T10:00:00-05:00', cents: 424, source: 'NYS Thruway toll calculator 2026-12-14, Yonkers highway gantry, 5H, NY E-ZPass' },
    // official fare tables
    { facility: 'ny-thruway-new-rochelle', entry: 'new-rochelle-n', exit: '*', axles: 5, pay: 'nonny', at: '2026-12-14T10:00:00-05:00', cents: 1397, source: 'NYS Thruway fixed toll gantry fare tables, current rates, New Rochelle, 5H, non-NY E-ZPass / Tolls by Mail' },
    { facility: 'ny-thruway-grand-island', entry: 'south-bridge-n', exit: '*', axles: 5, pay: 'ny', at: '2026-12-14T10:00:00-05:00', cents: 424, source: 'NYS Thruway fixed toll gantry fare tables, current rates, Grand Island bridges, 5H, NY E-ZPass' },
    { facility: 'ny-thruway', entry: '17', exit: '23', axles: 5, pay: 'ny', at: '2027-02-01T10:00:00-05:00', cents: 2049, source: 'NYS Thruway 2027 fare tables, class 5H NY E-ZPass, 17 → 23' },
    { facility: 'ny-thruway', entry: '17', exit: '23', axles: 5, pay: 'nonny', at: '2027-02-01T10:00:00-05:00', cents: 3585, source: 'NYS Thruway 2027 fare tables, class 5H non-NY E-ZPass / Tolls by Mail, 17 → 23' },
    { facility: 'ny-thruway-yonkers', entry: 'yonkers-n', exit: '*', axles: 5, pay: 'nonny', at: '2027-02-01T10:00:00-05:00', cents: 779, source: 'NYS Thruway fixed toll gantry fare tables, proposed rates 1/1/27, Yonkers, 5H, non-NY E-ZPass / Tolls by Mail' },
    // Mario Cuomo Bridge toll chart (gmmcb-toll-charts.pdf) and 2026 incentive pricing chart, class 5H
    { facility: 'ny-mario-cuomo-bridge', entry: 'gmmcb-s', exit: '*', axles: 5, pay: 'nonny', at: '2026-12-15T08:00:00-05:00', cents: 12306, source: 'NYS Thruway Mario Cuomo Bridge toll chart, current rates 1/1/26, 5H, non-NY E-ZPass / Tolls by Mail' },
    { facility: 'ny-mario-cuomo-bridge', entry: 'gmmcb-s', exit: '*', axles: 5, pay: 'ny-peak', at: '2026-12-15T08:00:00-05:00', cents: 7032, source: 'NYS Thruway Mario Cuomo Bridge toll chart, current rates 1/1/26, 5H, NY E-ZPass peak' },
    { facility: 'ny-mario-cuomo-bridge', entry: 'gmmcb-s', exit: '*', axles: 5, pay: 'ny', at: '2026-12-15T12:00:00-05:00', cents: 3516, source: 'NYS Thruway Mario Cuomo Bridge toll chart, current rates 1/1/26, 5H, NY E-ZPass off-peak' },
    { facility: 'ny-mario-cuomo-bridge', entry: 'gmmcb-s', exit: '*', axles: 5, pay: 'ny-0615', at: '2026-12-15T06:20:00-05:00', cents: 4395, source: 'NYS Thruway 2026 incentive pricing toll schedules, Mario Cuomo Bridge, 5H, 6:15AM–6:29AM' },
    { facility: 'ny-mario-cuomo-bridge', entry: 'gmmcb-s', exit: '*', axles: 5, pay: 'ny-peak', at: '2027-02-01T08:00:00-05:00', cents: 7517, source: 'NYS Thruway Mario Cuomo Bridge toll chart, toll rates 1/1/27, 5H, NY E-ZPass peak' },
    { facility: 'ny-mario-cuomo-bridge', entry: 'gmmcb-s', exit: '*', axles: 5, pay: 'nonny', at: '2027-02-01T08:00:00-05:00', cents: 13155, source: 'NYS Thruway Mario Cuomo Bridge toll chart, toll rates 1/1/27, 5H, non-NY E-ZPass / Tolls by Mail' },
    // Spring Valley: fixed toll gantry fare tables and 2026 incentive pricing chart, class 5H
    { facility: 'ny-thruway-spring-valley', entry: 'spring-valley-n', exit: '*', axles: 5, pay: 'nonny', at: '2026-12-15T17:00:00-05:00', cents: 2482, source: 'NYS Thruway fixed toll gantry fare tables, current rates, Spring Valley, 5H, non-NY E-ZPass / Tolls by Mail' },
    { facility: 'ny-thruway-spring-valley', entry: 'spring-valley-n', exit: '*', axles: 5, pay: 'ny-peak', at: '2026-12-15T17:00:00-05:00', cents: 1418, source: 'NYS Thruway fixed toll gantry fare tables, current rates, Spring Valley peak, 5H, NY E-ZPass' },
    { facility: 'ny-thruway-spring-valley', entry: 'spring-valley-n', exit: '*', axles: 5, pay: 'ny-1515', at: '2026-12-15T15:20:00-05:00', cents: 885, source: 'NYS Thruway 2026 incentive pricing toll schedules, Spring Valley, 5H, 3:15PM–3:29PM' },
    { facility: 'ny-thruway-spring-valley', entry: 'spring-valley-n', exit: '*', axles: 5, pay: 'ny', at: '2027-02-01T10:00:00-05:00', cents: 745, source: 'NYS Thruway fixed toll gantry fare tables, proposed rates 1/1/27, Spring Valley off-peak, 5H, NY E-ZPass' },
  ],
};
