/** Candidate texts for the collapsed route pill, most to least detailed (the last is icon-only). */
export interface PillParts {
  start?: string;
  end?: string;
  /** e.g. "1,742 mi · 26 h"; shown only on the most detailed tier */
  facts: string;
  /** distance alone, e.g. "1,742 mi" */
  distance: string;
}

const first = (l: string) => l.split(',')[0]?.trim() || l;

/** "Street, City, State" → city; "City, State" → city; "Place" → place. */
const city = (l: string) => {
  const p = l.split(',').map((x) => x.trim());
  return p.length >= 3 ? (p[p.length - 2] ?? l) : (p[0] ?? l);
};

/** Last comma part (the state for geocoder labels). */
const region = (l: string) => {
  const p = l.split(',').map((x) => x.trim());
  return p[p.length - 1] || l;
};

export function pillCandidates({ start, end, facts, distance }: PillParts): string[] {
  if (!start || !end) return ['Plan a route', ''];
  const pair = (f: (l: string) => string) => `${f(start)} → ${f(end)}`;
  const out = [
    `${pair(first)}${facts}`,
    ...(distance ? [`${pair(first)} · ${distance}`] : []),
    pair(first),
    pair(city),
    pair(region),
    '',
  ];
  return out.filter((t, i) => out.indexOf(t) === i);
}

/** First candidate that fits; the last (icon-only) when none do. `fits` is injected so this stays pure. */
export function pickPillText(candidates: string[], fits: (text: string) => boolean): string {
  for (const c of candidates) if (fits(c)) return c;
  return candidates[candidates.length - 1] ?? '';
}
