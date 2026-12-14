// Illinois Tollway truck rate documents → rows per plaza (pure; used by illinois.mjs and tested in tollIllinois.test.ts).
//   2027 (from 2027-01-01): "Proposed Toll Rates effective January 1, 2027", approved by the Board on 2026-08-19.
//     Three lines per plaza (I-PASS, Pay By Plate, Invoice), each with 7 amounts: passenger, then commercial
//     small / medium / large by day and by night. A name ending in "*" is a ramp plaza.
//   2026: "New truck/trailer rates by plaza 2026": one line per plaza (6 amounts: small / medium / large by day and
//     night, "I-PASS or Pay Online"); Illinois 390 has an I-PASS line and a Pay Online line.
// A row: { plaza, name, ramp, n (occurrence of that plaza number, 0 for the first), cols: { <payKey>: [6 cents] } }
// where the 6 cents are day small, medium, large, night small, medium, large.
import { cents } from '../lib.mjs';

const MONEY = /\$\s?[\d.,]+/g;
const amounts = (s) => (s.match(MONEY) ?? []).map(cents);
const PLAZA = /^\d{1,3}[A-Z]?$/;

/** Split "Name    64A" into { name, plaza }: the plaza number is the last two-space-separated token. */
function leftPart(left) {
  const toks = left.trim().split(/\s{2,}/).filter(Boolean);
  const last = toks.at(-1);
  if (last && PLAZA.test(last)) return { name: toks.slice(0, -1).join(' '), plaza: last };
  return { name: toks.join(' '), plaza: null };
}

const finish = (rows) => {
  const seen = {};
  return rows.map((r) => ({ ...r, ramp: r.name.includes('*'), name: r.name.replace(/\*/g, '').replace(/\s+/g, ' ').trim(), n: (seen[r.plaza] = (seen[r.plaza] ?? -1) + 1) }));
};

/** 2027 document text pages → rows. Throws when a plaza group is incomplete. */
export function parse2027(pages) {
  const rows = [];
  for (const page of pages) {
    const lines = page.split('\n');
    let g = null;
    const close = () => {
      if (!g) return;
      if (!g.plaza || !g.cols.ipass || !g.cols.plate || !g.cols.invoice) throw new Error(`Illinois 2027 rates: incomplete plaza group "${g.name}" (${g.plaza})`);
      rows.push({ plaza: g.plaza, name: g.name, cols: g.cols });
      g = null;
    };
    for (const line of lines) {
      const m = line.match(/^(.*?)\s*\b(I-PASS|Pay By Plate|Invoice)\s+((?:\$\s?[\d.,]+\s*)+)$/);
      if (m) {
        const a = amounts(m[3]);
        if (a.length !== 7) throw new Error(`Illinois 2027 rates: expected 7 amounts, got ${a.length}: ${line.trim()}`);
        if (m[2] === 'I-PASS') {
          close();
          g = { name: '', plaza: null, cols: {} };
        }
        if (!g) throw new Error(`Illinois 2027 rates: ${m[2]} line outside a plaza group: ${line.trim()}`);
        const { name, plaza } = leftPart(m[1]);
        g.name = `${g.name} ${name}`;
        g.plaza = plaza ?? g.plaza;
        g.cols[{ 'I-PASS': 'ipass', 'Pay By Plate': 'plate', Invoice: 'invoice' }[m[2]]] = a.slice(1);
        if (m[2] === 'Invoice') close();
      } else if (g && line.trim() && !line.includes('$')) {
        g.name = `${g.name} ${line.trim().split(/\s{2,}/)[0]}`;
      }
    }
    close();
  }
  if (!rows.length) throw new Error('Illinois 2027 rates: no plaza rows');
  return finish(rows);
}

/** 2026 document text pages → rows (plate and invoice = the "Pay Online" column, which equals I-PASS except on Illinois 390). */
export function parse2026(pages) {
  const rows = [];
  for (const page of pages) {
    const lines = page.split('\n').map((l) => l.replace(/\.\.(\d\d)/g, '.$1')); // one printed cell reads "$1..60"
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const one = line.match(/^(.*?\S)\s{2,}(\d{1,3}[A-Z]?)\s+((?:\$\s?[\d.,]+\s*){6})$/);
      if (one) {
        const a = amounts(one[3]);
        rows.push({ plaza: one[2], name: one[1], cols: { ipass: a, plate: a, invoice: a } });
        continue;
      }
      const ip = line.match(/^(.*?)\s*\bI-PASS\s+((?:\$\s?[\d.,]+\s*){6})$/);
      if (ip) {
        // Illinois 390: an I-PASS line and, below it, a Pay Online line; the name wraps and the number sits between
        const next = lines.slice(i + 1, i + 3).find((l) => /Pay Online\s+\$/.test(l));
        if (!next) throw new Error(`Illinois 2026 rates: no Pay Online line after ${line.trim()}`);
        const po = amounts(next.match(/Pay Online\s+(.*)$/)[1]);
        const around = [line, ...lines.slice(i + 1, i + 3)].map((l) => l.replace(/\b(I-PASS|Pay Online)\b.*$/, ''));
        const num = around.map((l) => leftPart(l).plaza).find(Boolean) ?? around.join(' ').match(/\s(\d{3})\s*$/m)?.[1];
        const name = around.map((l) => leftPart(l).name).filter(Boolean).join(' ');
        rows.push({ plaza: num, name, cols: { ipass: amounts(ip[2]), plate: po, invoice: po } });
      }
    }
  }
  if (!rows.length) throw new Error('Illinois 2026 rates: no plaza rows');
  return finish(rows);
}
