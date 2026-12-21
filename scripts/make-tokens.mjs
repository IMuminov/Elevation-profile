// Writes src/styles/tokens.css: every colour token of every colour scheme, day and night (design review §2.4, Part 9).
// Each scheme lists its own colours below; the rest (soft fills, glass, shadows, tags, chart grid) is derived here so
// every scheme defines the same tokens. Run: node scripts/make-tokens.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const rgba = (h, a) => `rgba(${rgb(h).join(', ')}, ${a})`;
/** `amount` of `b` mixed into `a`. */
const mix = (a, b, amount) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * amount)); };
const lum = (h) => { const [r, g, b] = rgb(h).map((c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const inkOn = (bg, light = '#ffffff', dark = '#14181d') => (contrast(bg, light) >= contrast(bg, dark) ? light : dark);

// Classic green-to-red grade colours (Paper's), offered in every scheme by Settings → Grade colours.
export const CLASSIC = ['#2e7d32', '#9ccc65', '#fbc02d', '#f57c00', '#c62828'];

/** bg page · card · panel (floating map panels, nav) · field · fieldHover · fg · muted · border · primary · primaryHover ·
    ok · warn · bad · dim (quiet chart marks) · viz [series 1, series 2, negative] · grades (mild → severe) ·
    signed [descent, descent soft, flat, climb soft, climb] · nav [bar, label, selected label] (optional) ·
    route (map route line, optional) · ends [route start, route end] (optional: ok and bad) · hatch (no hues: hatch the
    steepest class and mark climb/descent with ▲/▼). */
export const SCHEMES = {
  // the app's own look (owner, 2026-12-17): day is the colours of the chosen Today mock-up ("Calm with a terrain
  // line"); night is "Warm graphite"
  instrument: {
    name: 'Calm',
    day: {
      bg: '#f2f2f7', card: '#ffffff', panel: '#ffffff', field: '#e3e3e8', fieldHover: '#d8d8de', fg: '#0b0b0f', muted: '#5c5c66', border: '#c7c7cc',
      primary: '#0b4f9e', primaryHover: '#083d7a', ok: '#0b6a3a', warn: '#8a4b00', bad: '#b3211c', dim: '#c7c7cc',
      viz: ['#257de0', '#f47230', '#ec4647'],
      grades: ['#f6d58a', '#f0b03a', '#e08214', '#c8501a', '#9c1f1f'],
      signed: ['#1f5fbf', '#9dbbe9', '#d8d8de', '#ef9a9a', '#c62828'],
      nav: ['#ffffff', '#5c5c66', '#0b4f9e'], navOnBg: 'rgba(11, 79, 158, 0.12)',
    },
    // "Warm graphite" (owner, 2026-12-18): a true black page and clearly separated cards, in warm, low-glare colours:
    // off-white text, a soft blue, muted green, amber and red
    night: {
      bg: '#000000', card: '#1d1b19', panel: '#1d1b19', field: '#2b2825', fieldHover: '#35312d', fg: '#d6cfc4', muted: '#a39b8f', border: '#38342f',
      primary: '#93add0', primaryHover: '#a8bedb', ok: '#84b58b', warn: '#cfa65e', bad: '#d6897d', dim: '#38342f',
      viz: ['#93add0', '#cf9055', '#d6897d'],
      grades: ['#f6ecc6', '#e6c77a', '#d9a25a', '#cc7a4a', '#bd5140'],
      signed: ['#93add0', '#2c3f5c', '#38342f', '#6b3632', '#d6897d'],
      nav: ['#1d1b19', '#a39b8f', '#93add0'], navOnBg: 'rgba(147, 173, 208, 0.16)',
    },
  },
  paper: {
    name: 'Paper',
    day: {
      bg: '#f7f2e7', card: '#ffffff', panel: '#ebe4d6', field: '#f7f2e7', fieldHover: '#e2d9c8', fg: '#30291e', muted: '#64594b', border: '#c9bda9',
      primary: '#205d83', primaryHover: '#174765', ok: '#1f6b40', warn: '#8a5200', bad: '#b3261e', dim: '#c9d0d9',
      viz: ['#257de0', '#f47230', '#ec4647'],
      grades: CLASSIC,
      signed: ['#1f5fbf', '#9dbbe9', '#d6d0c2', '#ef9a9a', '#c62828'],
    },
    night: {
      bg: '#101419', card: '#1b222b', panel: '#1c242e', field: '#25313e', fieldHover: '#334153', fg: '#e4ebf3', muted: '#a9b7c8', border: '#455366',
      primary: '#65b4ff', primaryHover: '#91caff', ok: '#6fcf97', warn: '#f2b45a', bad: '#ff8a80', dim: '#3b4655',
      viz: ['#338ced', '#e76624', '#eb6263'],
      grades: CLASSIC,
      signed: ['#6ea8ff', '#2f4f80', '#3a3f47', '#8c3b38', '#ff7b72'],
    },
  },
  roadsign: {
    name: 'Road sign',
    day: {
      bg: '#f3f5f1', card: '#ffffff', panel: '#ffffff', field: '#e7ece7', fieldHover: '#dce3dd', fg: '#14201a', muted: '#52605a', border: '#c2cdc5',
      primary: '#17509e', primaryHover: '#113d7a', ok: '#006b4d', warn: '#8a5a00', bad: '#b3211c', dim: '#c2cdc5',
      viz: ['#1f66c1', '#e08a00', '#c4332c'],
      grades: ['#f5dc5a', '#f2b400', '#e8820c', '#d2501e', '#a81c1c'],
      signed: ['#17509e', '#9db7e0', '#d2dbd3', '#f3b983', '#d9660a'],
      nav: ['#006b4d', '#d7ebe3', '#ffffff'],
    },
    night: {
      bg: '#0c1512', card: '#14221d', panel: '#14221d', field: '#1c2e27', fieldHover: '#2a4037', fg: '#e6efe9', muted: '#9db3a9', border: '#2f453c',
      primary: '#7db1ff', primaryHover: '#a3c8ff', ok: '#4fd1a1', warn: '#ffc531', bad: '#ff8a80', dim: '#2f453c',
      viz: ['#7db1ff', '#ffc531', '#ff8a80'],
      grades: ['#fff0b0', '#ffc531', '#ff9a2e', '#f2643a', '#cf3030'],
      signed: ['#7db1ff', '#2f4a78', '#2f453c', '#7a4a1c', '#ff9a2e'],
      nav: ['#0d4a39', '#b5d6ca', '#ffffff'],
    },
  },
  carnival: {
    name: 'Carnival',
    day: {
      bg: '#f2f7ff', card: '#ffffff', panel: '#ffffff', field: '#e3ebfa', fieldHover: '#efe6fc', fg: '#1b1640', muted: '#55507a', border: '#c9d3ee',
      primary: '#c81e66', primaryHover: '#a3154f', ok: '#086b42', warn: '#9a5200', bad: '#c2251c', dim: '#c9d3ee',
      viz: ['#7a4de0', '#ff8a00', '#e0364a'],
      grades: ['#b5f0e4', '#eab308', '#f08a1c', '#c81e66', '#4a1fa8'],
      signed: ['#1f6fe5', '#a5c5f5', '#d3def5', '#f0a3c4', '#c81e66'],
      nav: ['#5b3fd6', '#e4deff', '#ffffff'],
      route: '#7a4de0',
    },
    night: {
      bg: '#15102e', card: '#211a45', panel: '#211a45', field: '#2b2358', fieldHover: '#362d6b', fg: '#f3eeff', muted: '#b3abd9', border: '#40377a',
      primary: '#ff7ab8', primaryHover: '#ff9ccb', ok: '#5fe0a0', warn: '#ffc04d', bad: '#ff8a80', dim: '#40377a',
      viz: ['#a98bff', '#ffb23f', '#ff6b7d'],
      grades: ['#d5fff5', '#ffc933', '#ff9a3d', '#f0489a', '#7346e0'],
      signed: ['#3d8bff', '#254182', '#40377a', '#7a3560', '#ff7ab8'],
      nav: ['#3a2a96', '#d5ccff', '#ffffff'],
    },
  },
  ink: {
    name: 'Ink',
    day: {
      bg: '#fafafa', card: '#ffffff', panel: '#ffffff', field: '#ededed', fieldHover: '#e0e0e0', fg: '#111111', muted: '#555555', border: '#cfcfcf',
      primary: '#111111', primaryHover: '#333333', ok: '#14532d', warn: '#7a4a00', bad: '#9b1c1c', dim: '#d0d0d0',
      viz: ['#111111', '#8a8a8a', '#9b1c1c'],
      grades: ['#d9d9d9', '#b0b0b0', '#808080', '#4d4d4d', '#111111'],
      signed: ['#8c8c8c', '#c4c4c4', '#e6e6e6', '#5a5a5a', '#111111'],
      hatch: true, route: '#111111', ends: ['#6b6b6b', '#111111'],
    },
    night: {
      bg: '#0d0d0d', card: '#161616', panel: '#161616', field: '#222222', fieldHover: '#2e2e2e', fg: '#ededed', muted: '#a3a3a3', border: '#3a3a3a',
      primary: '#ededed', primaryHover: '#ffffff', ok: '#8fd1a8', warn: '#e0b35a', bad: '#f08a80', dim: '#3a3a3a',
      viz: ['#ededed', '#7a7a7a', '#f08a80'],
      grades: ['#3d3d3d', '#666666', '#909090', '#c0c0c0', '#f5f5f5'],
      signed: ['#6e6e6e', '#454545', '#2a2a2a', '#a0a0a0', '#f5f5f5'],
      hatch: true, ends: ['#8a8a8a', '#f5f5f5'],
    },
  },
};

const TEXT = ['fg', 'muted', 'primary', 'ok', 'warn', 'bad'];
/** The largest amount of `tint` (at most `max`, in steps of 0.005) mixed into every one of `unders` that keeps every text
    colour of the set at 4.5:1 or better on the result: tinted fills that text sits on (selection, banners) stay readable. */
function fitTint(s, unders, tint, max, min = 0.06) {
  for (let a = max; a >= min - 1e-9; a -= 0.005) {
    if (unders.every((u) => TEXT.every((k) => contrast(s[k], mix(u, tint, a)) >= 4.5))) return Math.round(a * 1000) / 1000;
  }
  throw new Error(`no ${tint} fill ≥ ${min} keeps text readable on ${unders.join(', ')}`);
}

export function tokens(s, dark) {
  const soft = fitTint(s, [s.card, s.bg, s.panel], s.primary, dark ? 0.2 : 0.13);
  const tag = (c) => [mix(s.card, c, dark ? 0.2 : 0.1), c];
  const [tmB, tmF] = tag(s.ok), [teB, teF] = tag(s.warn), [tnB, tnF] = tag(s.primary);
  const nav = s.nav ?? [s.panel, s.muted, s.primary];
  const [start, end] = s.ends ?? [s.ok, s.bad];
  return {
    'c-bg': s.bg, 'c-card': s.card, 'c-panel': s.panel, 'c-glass': rgba(s.panel, 0.97),
    'c-fg': s.fg, 'c-muted': s.muted, 'c-border': s.border,
    'c-field': s.field, 'c-field-hover': s.fieldHover,
    'c-primary': s.primary, 'c-primary-hover': s.primaryHover, 'c-primary-soft': rgba(s.primary, soft), 'c-on-primary': inkOn(s.primary, '#ffffff', dark ? s.bg : s.fg),
    'c-ok': s.ok, 'c-warn': s.warn, 'c-bad': s.bad,
    'c-warn-bg': mix(s.card, s.warn, fitTint(s, [s.card], s.warn, dark ? 0.22 : 0.16)),
    'c-bad-bg': mix(s.card, s.bad, fitTint(s, [s.card], s.bad, dark ? 0.22 : 0.1)),
    'c-nav-bg': nav[0], 'c-nav-fg': nav[1], 'c-nav-on': nav[2], 'c-nav-on-bg': s.navOnBg ?? (s.nav ? rgba('#000000', 0.24) : rgba(s.primary, soft)),
    'shadow': dark ? '0 2px 12px rgba(0, 0, 0, .4)' : `0 2px 12px ${rgba(s.fg, 0.14)}`,
    'shadow-sm': dark ? '0 1px 4px rgba(0, 0, 0, .3)' : `0 1px 4px ${rgba(s.fg, 0.12)}`,
    'c-chart-grid': rgba(s.muted, dark ? 0.22 : 0.25), 'c-chart-tick': rgba(s.muted, dark ? 0.6 : 0.65), 'c-chart-raw': mix(s.muted, s.bg, 0.35),
    'viz-1': s.viz[0], 'viz-2': s.viz[1], 'viz-neg': s.viz[2], 'viz-dim': s.dim, 'viz-grid': rgba(s.fg, dark ? 0.16 : 0.14),
    'grade-1': s.grades[0], 'grade-2': s.grades[1], 'grade-3': s.grades[2], 'grade-4': s.grades[3], 'grade-5': s.grades[4],
    'grade-descent': s.signed[0], 'grade-descent-soft': s.signed[1], 'grade-flat': s.signed[2], 'grade-climb-soft': s.signed[3], 'grade-climb': s.signed[4],
    'grade-steep-band': rgba(s.bad, 0.18), 'grade-steep-ink': s.bad, 'grade-hatch': s.hatch ? '1' : '0', 'grade-marks': s.hatch ? '1' : '0',
    'lvl-0': s.ok, 'lvl-1': mix(s.ok, s.warn, 0.5), 'lvl-2': s.warn, 'lvl-3': s.bad,
    'act-stop': s.muted, 'act-stop-ink': inkOn(s.muted), 'act-held-ink': inkOn(s.viz[1]),
    'tag-measured-bg': tmB, 'tag-measured-fg': tmF, 'tag-estimated-bg': teB, 'tag-estimated-fg': teF, 'tag-entered-bg': tnB, 'tag-entered-fg': tnF,
    'map-route': s.route ?? (dark ? mix(s.viz[0], '#ffffff', 0.1) : '#1a73e8'),
    'map-position': s.primary,
    // route start and end (map markers, search-box dots, the chart's elevation tick); the end is also square
    'c-start': start, 'c-end': end, 'c-on-start': inkOn(start, '#ffffff', '#14181d'), 'c-on-end': inkOn(end, '#ffffff', '#14181d'),
  };
}

const block = (sel, t) => `${sel} {\n${Object.entries(t).map(([k, v]) => `  --${k}: ${v};`).join('\n')}\n}\n`;

/** The text of src/styles/tokens.css (pure: the same input gives the same bytes). */
export function buildTokensCss() {
  let css = `/* GENERATED by scripts/make-tokens.mjs. Do not edit: change the scheme values there and run it again.
   Every colour token of every colour scheme (design review §2.4). <html data-scheme data-theme> selects a set
   (src/util/theme.ts); any element with both attributes shows that set (the Settings swatches). */\n\n`;
  const ids = Object.keys(SCHEMES);
  for (const id of ids) {
    const s = SCHEMES[id];
    css += `/* ${s.name}: day */\n` + block(id === ids[0] ? `:root, [data-scheme='${id}']` : `[data-scheme='${id}']`, { 'color-scheme': null, ...tokens(s.day, false) }).replace('  --color-scheme: null;', '  color-scheme: light;');
    css += `/* ${s.name}: night */\n` + block(`[data-scheme='${id}'][data-theme='dark']`, { 'color-scheme': null, ...tokens(s.night, true) }).replace('  --color-scheme: null;', '  color-scheme: dark;');
  }
  // Settings → Grade colours → classic: the familiar green-to-red classes in any scheme. The night selector has the
  // same weight as a scheme's night block ([data-scheme][data-theme='dark']) and comes later, so it wins there too.
  css += `/* classic grade colours in any scheme, day and night */\n[data-grades='classic'], [data-grades='classic'][data-theme='dark'] {\n${CLASSIC.map((c, i) => `  --grade-${i + 1}: ${c};`).join('\n')}\n  --grade-hatch: 0;\n  --grade-marks: 0;\n}\n`;
  css += `[data-grades='classic']:not([data-theme='dark']) { --grade-descent: #1f5fbf; --grade-descent-soft: #9dbbe9; --grade-climb-soft: #ef9a9a; --grade-climb: #c62828; }\n`;
  css += `[data-grades='classic'][data-theme='dark'] { --grade-descent: #6ea8ff; --grade-descent-soft: #2f4f80; --grade-climb-soft: #8c3b38; --grade-climb: #ff7b72; }\n`;
  css += `/* the elevation chart's running tags, in every scheme: amber for the current elevation, blue for the current mile */\n:root {\n  --chart-live-elev: #f2a900; --chart-on-live-elev: #1b1300;\n  --chart-live-dist: #0b4f9e; --chart-on-live-dist: #ffffff;\n}\n[data-theme='dark'] { --chart-live-elev: #f2b33d; --chart-live-dist: #2f6fbf; }\n`;
  css += `\n/* the same in every scheme */\n:root {\n  --c-via: var(--c-primary);\n  --act-drive: var(--viz-1); --act-held: var(--viz-2);\n  --fin-ok: var(--c-ok); --fin-warn: var(--c-warn); --fin-bad: var(--c-bad);\n}\n`;
  return css;
}

/** Text colours over every surface text sits on (a translucent fill is composited over what it covers). */
export function textPairs(s, t) {
  const soft = (under) => mix(under, s.primary, Number(/, ([0-9.]+)\)$/.exec(t['c-primary-soft'])[1]));
  const surfaces = {
    bg: s.bg, card: s.card, panel: s.panel, field: s.field, 'field-hover': s.fieldHover,
    'primary-soft on card': soft(s.card), 'primary-soft on bg': soft(s.bg), 'primary-soft on panel': soft(s.panel),
    'warn-bg': t['c-warn-bg'], 'bad-bg': t['c-bad-bg'],
  };
  const pairs = [];
  for (const fg of ['fg', 'muted', 'primary', 'ok', 'warn', 'bad']) for (const [n, bg] of Object.entries(surfaces)) pairs.push([`${fg} on ${n}`, s[fg], bg]);
  pairs.push(['on-primary', t['c-on-primary'], s.primary], ['on-primary on hover', t['c-on-primary'], s.primaryHover]);
  pairs.push(['on start', t['c-on-start'], t['c-start']], ['on end', t['c-on-end'], t['c-end']]);
  pairs.push(['nav label', t['c-nav-fg'], t['c-nav-bg']], ['nav selected', t['c-nav-on'], t['c-nav-bg']]);
  for (const k of ['measured', 'estimated', 'entered']) pairs.push([`tag ${k}`, t[`tag-${k}-fg`], t[`tag-${k}-bg`]]);
  pairs.push(['lvl-1 on panel', t['lvl-1'], s.panel], ['lvl-1 on field', t['lvl-1'], s.field]);
  return pairs;
}

export { contrast };

/** Each scheme's page colour, day and night: the browser bar (<meta name="theme-color">). index.html's inline bootstrap
    script carries a copy (tests/unit/theme/bootstrap.test.ts keeps them equal). */
export const THEME_COLORS = Object.fromEntries(Object.entries(SCHEMES).map(([id, s]) => [id, [s.day.bg, s.night.bg]]));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(new URL('../src/styles/tokens.css', import.meta.url), buildTokensCss());
  // A quick report: text colours on the surfaces they sit on must reach 4.5:1.
  for (const id of Object.keys(SCHEMES)) for (const mode of ['day', 'night']) {
    const s = SCHEMES[id][mode];
    const low = textPairs(s, tokens(s, mode === 'night')).filter(([, a, b]) => contrast(a, b) < 4.5).map(([n, a, b]) => `${n} ${contrast(a, b).toFixed(2)}`);
    console.warn(`${id} ${mode}: ${low.length ? low.join(' · ') : 'all text ≥ 4.5:1'}`);
  }
}
