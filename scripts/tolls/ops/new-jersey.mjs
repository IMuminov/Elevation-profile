// New Jersey Turnpike (FHWA 150–152), incl. the Newark Bay and Pearl Harbor Memorial extensions, and NJ 495 (FHWA 153:
// the NJTA's 0.78-mile Route 495 link at interchange 16E/17 has no plaza of its own; the Turnpike ticket covers it).
// Interchanges from the official NJTA toll calculator; rates parsed (by word position) from the official class PDFs.
// A new year: add its class PDFs as a version in SRC.versions (from/to in America/New_York) and fixtures below.
import { axleMap } from '../classes.mjs';
import { AXLES, cents, r6 } from '../lib.mjs';

const SRC = {
  operator: 'New Jersey Turnpike Authority',
  calculator: 'https://www.njta.gov/travel-resources/toll-calculator/',
  interchanges: 'https://www.njta.gov/wp-json/njta/v1/partials?slug=map/mode/toll-calculator',
  versions: [
    {
      id: '2026',
      from: '2026-01-01T00:00:00-05:00',
      to: '2027-01-01T00:00:00-05:00',
      classes: {
        2: 'https://www.njta.gov/document/2026-turnpike-class-2-2-axle-trucks/',
        3: 'https://www.njta.gov/document/2026-turnpike-class-3-3-axle-trucks/',
        4: 'https://www.njta.gov/document/2026-turnpike-class-4-4-axle-trucks/',
        5: 'https://www.njta.gov/document/2026-turnpike-class-5-5-axle-trucks/',
        6: 'https://www.njta.gov/document/2026-turnpike-class-6-6-axle-trucks/',
      },
    },
  ],
};

function njWords(ctx, url) {
  const html = ctx.pdfBbox(url);
  const pages = html.split('<page').slice(1);
  return pages.map((p) =>
    [...p.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="[\d.]+">([^<]*)<\/word>/g)].map((m) => ({
      x0: +m[1],
      y: +m[2],
      x1: +m[3],
      w: m[4].replace(/&amp;/g, '&'),
    })),
  );
}
const NJ_ID = (s) => s.replace(/\*$/, '').replace(/^0(\d)$/, '$1').replace(/^(\d)([A-Z])$/, '$1$2');

function parseNjClass(ctx, url) {
  const rates = {};
  for (const words of njWords(ctx, url)) {
    // cluster words into text lines (rows are ~7 pt apart; labels and numbers differ by up to ~1.5 pt)
    const lines = [];
    for (const w of [...words].sort((a, b) => a.y - b.y)) {
      const cur = lines[lines.length - 1];
      if (cur && w.y - cur.y0 <= 3) cur.ws.push(w);
      else lines.push({ y0: w.y, ws: [w] });
    }
    for (const l of lines) l.ws.sort((a, b) => a.x0 - b.x0);
    const header = lines.map((l) => l.ws).find((ws) => ws[0]?.w === 'Entry');
    if (!header) continue;
    const cols = header.slice(1).map((w) => ({ id: NJ_ID(w.w), x: (w.x0 + w.x1) / 2 }));
    const firstCol = cols[0].x;
    let pending = {};
    let entry = null;
    for (const { ws } of lines) {
      const label = ws.filter((w) => w.x1 < firstCol - 8).map((w) => w.w).join(' ');
      const kind = /Off-Peak/.test(label) ? 'offpeak' : /E-ZPass/.test(label) ? 'peak' : /Cash/.test(label) ? 'cash' : null;
      if (!kind) continue;
      const id = label.match(/^(\d+[A-Z]?)\b/)?.[1];
      if (kind === 'peak' && id) entry = NJ_ID(id.padStart(2, '0'));
      const vals = {};
      for (const w of ws) {
        if (!/^\d+\.\d\d$/.test(w.w)) continue;
        const cx = (w.x0 + w.x1) / 2;
        const col = cols.reduce((best, c) => (Math.abs(c.x - cx) < Math.abs(best.x - cx) ? c : best));
        vals[col.id] = cents(w.w);
      }
      pending[kind] = vals;
      if (kind === 'offpeak') {
        if (entry) {
          for (const ex of Object.keys(pending.peak ?? {})) {
            (rates[entry] ??= {})[ex] = { cash: pending.cash?.[ex] ?? null, peak: pending.peak[ex], offpeak: pending.offpeak?.[ex] ?? null };
          }
        }
        pending = {};
        entry = null;
      }
    }
  }
  return rates;
}

/** NJ truck classes 2–6 by axles; class 6 is "6 or more axles", so 7-axle vehicles pay class 6. */
const CLASSES = {
  scheme: 'axles',
  classes: [
    { id: '2', axles: [2] },
    { id: '3', axles: [3] },
    { id: '4', axles: [4] },
    { id: '5', axles: [5] },
    { id: '6', axles: [6, 7], note: '6 or more axles' },
  ],
};
const CLASS_OF = axleMap(CLASSES);
const CLASS_FOR_AXLES = AXLES.map((a) => Number(CLASS_OF[a]));

/**
 * Positions the calculator gets wrong (Part QA-3). It puts 18E at 40.7782, −74.0576, beside 16E in Secaucus, but 18E is
 * the end of the tolled Eastern Spur in Ridgefield Park: OpenStreetMap's `toll=yes` on the spur ends at node
 * (−74.026735, 40.825196) northbound (way 1505437029 → 315632748) and starts at (−74.025876, 40.827598) southbound
 * (way 60256691), read 2026-12-16.
 */
export const AT_OVERRIDE = { '18E': [[-74.026735, 40.825196], [-74.025876, 40.827598]] };

function build(ctx) {
  const html = ctx.text(SRC.interchanges);
  const sel = html.split('id="exit"')[0];
  const nodes = [...sel.matchAll(/value="([^"]+)"\s+data-lat="([^"]+)"\s+data-lng="([^"]+)"\s+data-milemarker="([^"]*)"[\s\S]*?>\s*([^<]+?)\s*</g)].map(
    (m) => ({ id: NJ_ID(m[1]), name: m[5].replace(/^\w+:\s*/, ''), road: 'New Jersey Turnpike', mp: Number(m[4]), at: [[r6(+m[3]), r6(+m[2])]] }),
  );
  for (const n of nodes) if (AT_OVERRIDE[n.id]) n.at = AT_OVERRIDE[n.id];
  const versions = SRC.versions.map((v) => {
    const byClass = Object.fromEntries(Object.entries(v.classes).map(([c, url]) => [c, parseNjClass(ctx, url)]));
    const rates = {};
    for (const en of nodes) {
      for (const ex of nodes) {
        const row = { cash: [], peak: [], offpeak: [] };
        let any = false;
        CLASS_FOR_AXLES.forEach((c) => {
          const r = byClass[c][en.id]?.[ex.id];
          for (const k of ['cash', 'peak', 'offpeak']) row[k].push(r?.[k] ?? null);
          if (r) any = true;
        });
        if (any) (rates[en.id] ??= {})[ex.id] = row;
      }
    }
    // 17 ↔ 18E (Part QA-3): the schedule prints only "17 → 17", the toll of the Interchange 17 plaza on the NJ 495
    // ramps, and no 16E ↔ 18E toll, so no other toll point is passed between 17 and 18E. The pair pays the 17 toll
    // (an estimate: NJTA prints no 17 → 18E figure).
    const t17 = rates['17']?.['17'];
    if (t17) {
      (rates['17'] ??= {})['18E'] = t17;
      (rates['18E'] ??= {})['17'] = t17;
    }
    return {
      id: v.id,
      from: v.from,
      to: v.to,
      pricing: 'time-of-day',
      sources: Object.entries(v.classes).map(([c, url]) => ({ title: `NJ Turnpike ${v.id} toll schedule, class ${c}`, url })),
      rates,
      ...(rates['17']?.['18E']
        ? {
            estimated: { 17: ['18E'], '18E': ['17'] },
            estimateNote:
              'NJTA prints no 17 ↔ 18E toll: the Interchange 17 toll (the only toll point between them) is charged.',
          }
        : {}),
    };
  });
  return [
    {
      id: 'nj-turnpike',
      name: 'New Jersey Turnpike',
      operator: SRC.operator,
      states: ['NJ'],
      fhwaIds: [150, 151, 152, 153],
      kind: 'ticket',
      status: 'verified',
      roads: ['New Jersey Turnpike', 'Turnpike', 'Newark Bay Extension', 'I 95', 'I 78'],
      vehicleClass: { scheme: 'axles', note: 'Classes 2–6: trucks with 2–6+ axles (7-axle vehicles pay class 6)' },
      payments: {
        ezpass: { key: 'peak', label: 'E-ZPass', offPeak: { key: 'offpeak', agencies: ['NJ'], label: 'NJ E-ZPass off-peak' } },
        plate: { key: 'cash', label: 'Toll By Mail (cash rate)' },
        cash: { key: 'cash', label: 'Cash' },
      },
      accepts: ['e-zpass'],
      timeBands: {
        zone: 'America/New_York',
        peak: { weekdays: [['07:00', '09:00'], ['16:30', '18:30']], weekendAllDay: true },
        basis: 'time of entry',
      },
      nodes,
      notes: [
        'Off-peak E-ZPass discount applies to NJ-issued E-ZPass only; peak = Mon–Fri 7–9 am and 4:30–6:30 pm, all day Sat–Sun (time of entry).',
        'When a vehicle exits at 18W and 19W within 20 minutes only the 18W toll is charged (not modelled; both are listed separately).',
        'Interchange coordinates and mileposts from the official NJTA toll calculator, except 18E (the calculator puts it beside 16E): placed where OpenStreetMap ends the tolled Eastern Spur in Ridgefield Park.',
      ],
      sources: [{ title: 'NJTA toll calculator interchanges', url: SRC.interchanges }],
      verified: ctx.today,
      versions,
    },
  ];
}

export default {
  id: 'new-jersey',
  operator: SRC.operator,
  region: 'midatlantic',
  fhwaIds: [150, 151, 152, 153],
  sources: [SRC.interchanges, ...SRC.versions.flatMap((v) => Object.values(v.classes))],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    { facility: 'nj-turnpike', entry: '14', exit: '14C', axles: 5, pay: 'peak', at: '2026-12-09T08:00:00-05:00', cents: 1429, source: 'NJTA 2026 class 5 schedule, 14 → 14C, E-ZPass peak' },
    { facility: 'nj-turnpike', entry: '14', exit: '14C', axles: 5, pay: 'offpeak', at: '2026-12-09T10:00:00-05:00', cents: 1358, source: 'NJTA 2026 class 5 schedule, 14 → 14C, NJ E-ZPass off-peak' },
    { facility: 'nj-turnpike', entry: '14', exit: '14C', axles: 5, pay: 'cash', at: '2026-12-09T10:00:00-05:00', cents: 1570, source: 'NJTA 2026 class 5 schedule, 14 → 14C, cash' },
  ],
};
