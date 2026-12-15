// Shared helpers for point facilities made of a few toll plazas and ramp booths (T2-E): page text, money cells, and
// charge points from OSM nodes.

/** Page HTML → text with table cells kept apart by " | " and rows by new lines. */
export function pageText(html) {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(td|th)[^>]*>/gi, ' | ')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#8217;|&rsquo;/g, '’')
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/[ \t]+/g, ' ');
}

/** "$1.30" → 130 (cents). */
export const money = (s) => Math.round(Number(String(s).replace(/[$,\s]/g, '')) * 100);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "April 1, 2026" → "2026-04-01". */
export function dateOf(s) {
  const m = String(s).match(/([A-Z][a-z]+)\.? (\d{1,2}),? (\d{4})/);
  if (!m || !MONTHS.includes(m[1])) throw new Error(`unreadable date "${s}"`);
  return `${m[3]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

export const slugOf = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * Plazas → charge points. `nodes`: [lng, lat, bearing of the charged direction]; `both`: also charge the opposite
 * direction at the same spot (a two-way plaza on one OSM node).
 * @param {string} prefix
 * @param {Array<{ label: string, name?: string, nodes: number[][], radiusM?: number, both?: boolean }>} plazas
 */
export function plazaPoints(prefix, plazas) {
  return plazas.flatMap((p) => {
    const sites = p.both ? p.nodes.flatMap(([lng, lat, b]) => [[lng, lat, b], [lng, lat, (b + 180) % 360]]) : p.nodes;
    return sites.map(([lng, lat, bearing], i) => ({
      id: `${prefix}-${slugOf(p.label)}-${i + 1}`,
      plaza: p.label,
      point: { id: `${prefix}-${slugOf(p.label)}-${i + 1}`, name: p.name ?? p.label, at: [lng, lat], bearing, ...(p.radiusM ? { radiusM: p.radiusM } : {}) },
    }));
  });
}

/** Points and per-plaza rates ({ plaza label: { column: cents[6] } }) → a version's `rates`. */
export function pointRates(points, byPlaza) {
  return Object.fromEntries(
    points.map((p) => {
      const r = byPlaza[p.plaza];
      if (!r) throw new Error(`no rates for plaza "${p.plaza}"`);
      return [p.id, { '*': r }];
    }),
  );
}
