// Writes src/styles/tokens.css: every colour token of every colour scheme, day and night (design review §2.4, Part 9).
// Each scheme lists its own colours below; the rest (soft fills, glass, shadows, tags, chart grid) is derived here so
// every scheme defines the same tokens. Run: node scripts/make-tokens.mjs
import { writeFileSync } from 'node:fs';

const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const rgba = (h, a) => `rgba(${rgb(h).join(', ')}, ${a})`;
/** `amount` of `b` mixed into `a`. */
const mix = (a, b, amount) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * amount)); };
const lum = (h) => { const [r, g, b] = rgb(h).map((c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const inkOn = (bg, light = '#ffffff', dark = '#14181d') => (contrast(bg, light) >= contrast(bg, dark) ? light : dark);

// Classic green-to-red grade colours (Paper's), offered in every scheme by Settings → Grade colours.
const CLASSIC = ['#2e7d32', '#9ccc65', '#fbc02d', '#f57c00', '#c62828'];

/** bg page · card · panel (floating map panels, nav) · field · fieldHover · fg · muted · border · primary · primaryHover ·
    ok · warn · bad · dim (quiet chart marks) · viz [series 1, series 2, negative] · grades (mild → severe) ·
    signed [descent, descent soft, flat, climb soft, climb] · nav [bar, label, selected label] (optional). */
const SCHEMES = {
  instrument: {
    name: 'Instrument · Night cab',
    day: {
      bg: '#eef1f4', card: '#ffffff', panel: '#ffffff', field: '#e0e5eb', fieldHover: '#d3dae2', fg: '#111a24', muted: '#4f5d6c', border: '#c3ccd6',
      primary: '#0b4f9e', primaryHover: '#083d7a', ok: '#0b6a3a', warn: '#8a4b00', bad: '#b3211c', dim: '#c3ccd6',
      viz: ['#257de0', '#f47230', '#ec4647'],
      grades: ['#f6d58a', '#f0b03a', '#e08214', '#c8501a', '#9c1f1f'],
      signed: ['#1f5fbf', '#9dbbe9', '#d3dae2', '#ef9a9a', '#c62828'],
    },
    night: {
      bg: '#0b0a08', card: '#17140f', panel: '#17140f', field: '#241f16', fieldHover: '#2f291d', fg: '#f1e6d2', muted: '#a89a82', border: '#3a3122',
      primary: '#ffb347', primaryHover: '#ffc670', ok: '#8fd18a', warn: '#ff8f3d', bad: '#ff7b6b', dim: '#3a3122',
      viz: ['#ffb347', '#5fb3a8', '#ff7b6b'],
      grades: ['#ffe2a8', '#ffc45c', '#ff9a3d', '#f2603a', '#d13030'],
      signed: ['#6ea8ff', '#2f4f80', '#3a3122', '#8c3b38', '#ff6b5e'],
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
      bg: '#101419', card: '#1b222b', panel: '#1c242e', field: '#25313e', fieldHover: '#354456', fg: '#e4ebf3', muted: '#a9b7c8', border: '#455366',
      primary: '#65b4ff', primaryHover: '#91caff', ok: '#6fcf97', warn: '#f2b45a', bad: '#ff8a80', dim: '#3b4655',
      viz: ['#338ced', '#e76624', '#eb6263'],
      grades: CLASSIC,
      signed: ['#6ea8ff', '#2f4f80', '#3a3f47', '#8c3b38', '#ff7b72'],
    },
  },
  roadsign: {
    name: 'Road sign',
    day: {
      bg: '#f3f5f1', card: '#ffffff', panel: '#ffffff', field: '#e3e9e3', fieldHover: '#d2dbd3', fg: '#14201a', muted: '#52605a', border: '#c2cdc5',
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
      bg: '#f2f7ff', card: '#ffffff', panel: '#ffffff', field: '#e3ebfa', fieldHover: '#d3def5', fg: '#1b1640', muted: '#55507a', border: '#c9d3ee',
      primary: '#c81e66', primaryHover: '#a3154f', ok: '#086b42', warn: '#9a5200', bad: '#c2251c', dim: '#c9d3ee',
      viz: ['#7a4de0', '#ff8a00', '#e0364a'],
      grades: ['#b5f0e4', '#eab308', '#f08a1c', '#c81e66', '#4a1fa8'],
      signed: ['#0e8f80', '#9fdcd3', '#d3def5', '#f0a3c4', '#c81e66'],
      nav: ['#5b3fd6', '#e4deff', '#ffffff'],
    },
    night: {
      bg: '#15102e', card: '#211a45', panel: '#211a45', field: '#2b2358', fieldHover: '#362d6b', fg: '#f3eeff', muted: '#b3abd9', border: '#40377a',
      primary: '#ff7ab8', primaryHover: '#ff9ccb', ok: '#5fe0a0', warn: '#ffc04d', bad: '#ff8a80', dim: '#40377a',
      viz: ['#a98bff', '#ffb23f', '#ff6b7d'],
      grades: ['#d5fff5', '#ffc933', '#ff9a3d', '#f0489a', '#8a5cf0'],
      signed: ['#4fd6c4', '#256b63', '#40377a', '#7a3560', '#ff7ab8'],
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
      hatch: true,
    },
    night: {
      bg: '#0d0d0d', card: '#161616', panel: '#161616', field: '#222222', fieldHover: '#2e2e2e', fg: '#ededed', muted: '#a3a3a3', border: '#3a3a3a',
      primary: '#ededed', primaryHover: '#ffffff', ok: '#8fd1a8', warn: '#e0b35a', bad: '#f08a80', dim: '#3a3a3a',
      viz: ['#ededed', '#7a7a7a', '#f08a80'],
      grades: ['#3d3d3d', '#666666', '#909090', '#c0c0c0', '#f5f5f5'],
      signed: ['#6e6e6e', '#454545', '#2a2a2a', '#a0a0a0', '#f5f5f5'],
      hatch: true,
    },
  },
};

function tokens(s, dark) {
  const soft = dark ? 0.2 : 0.13;
  const tag = (c) => [mix(s.card, c, dark ? 0.2 : 0.1), c];
  const [tmB, tmF] = tag(s.ok), [teB, teF] = tag(s.warn), [tnB, tnF] = tag(s.primary);
  const nav = s.nav ?? [s.panel, s.muted, s.primary];
  return {
    'c-bg': s.bg, 'c-card': s.card, 'c-panel': s.panel, 'c-glass': rgba(s.panel, 0.97),
    'c-fg': s.fg, 'c-muted': s.muted, 'c-border': s.border,
    'c-field': s.field, 'c-field-hover': s.fieldHover,
    'c-primary': s.primary, 'c-primary-hover': s.primaryHover, 'c-primary-soft': rgba(s.primary, soft), 'c-on-primary': inkOn(s.primary, '#ffffff', dark ? s.bg : s.fg),
    'c-ok': s.ok, 'c-warn': s.warn, 'c-bad': s.bad,
    'c-warn-bg': mix(s.card, s.warn, dark ? 0.22 : 0.16), 'c-bad-bg': mix(s.card, s.bad, dark ? 0.22 : 0.1),
    'c-nav-bg': nav[0], 'c-nav-fg': nav[1], 'c-nav-on': nav[2], 'c-nav-on-bg': s.nav ? rgba('#000000', 0.24) : rgba(s.primary, soft),
    'shadow': dark ? '0 2px 12px rgba(0, 0, 0, .4)' : `0 2px 12px ${rgba(s.fg, 0.14)}`,
    'shadow-sm': dark ? '0 1px 4px rgba(0, 0, 0, .3)' : `0 1px 4px ${rgba(s.fg, 0.12)}`,
    'c-chart-grid': rgba(s.muted, dark ? 0.22 : 0.25), 'c-chart-tick': rgba(s.muted, dark ? 0.6 : 0.65), 'c-chart-raw': mix(s.muted, s.bg, 0.35),
    'viz-1': s.viz[0], 'viz-2': s.viz[1], 'viz-neg': s.viz[2], 'viz-dim': s.dim, 'viz-grid': rgba(s.fg, dark ? 0.16 : 0.14),
    'grade-1': s.grades[0], 'grade-2': s.grades[1], 'grade-3': s.grades[2], 'grade-4': s.grades[3], 'grade-5': s.grades[4],
    'grade-descent': s.signed[0], 'grade-descent-soft': s.signed[1], 'grade-flat': s.signed[2], 'grade-climb-soft': s.signed[3], 'grade-climb': s.signed[4],
    'grade-steep-band': rgba(s.bad, 0.18), 'grade-steep-ink': s.bad, 'grade-hatch': s.hatch ? '1' : '0',
    'lvl-0': s.ok, 'lvl-1': mix(s.ok, s.warn, 0.5), 'lvl-2': s.warn, 'lvl-3': s.bad,
    'tl-cruise': s.grades === CLASSIC ? '#2e7d32' : s.ok, 'tl-highway-slow': mix(s.ok, s.warn, 0.5), 'tl-city': s.warn, 'tl-creep': s.bad, 'tl-stop': s.muted,
    'act-stop': s.muted, 'act-stop-ink': inkOn(s.muted), 'act-held-ink': inkOn(s.viz[1]),
    'tag-measured-bg': tmB, 'tag-measured-fg': tmF, 'tag-estimated-bg': teB, 'tag-estimated-fg': teF, 'tag-entered-bg': tnB, 'tag-entered-fg': tnF,
    'map-route': dark ? mix(s.viz[0], '#ffffff', 0.1) : s.viz[0] === '#111111' ? '#111111' : '#1a73e8',
    'map-position': s.primary,
  };
}

const block = (sel, t) => `${sel} {\n${Object.entries(t).map(([k, v]) => `  --${k}: ${v};`).join('\n')}\n}\n`;
let css = `/* GENERATED by scripts/make-tokens.mjs. Do not edit: change the scheme values there and run it again.
   Every colour token of every colour scheme (design review §2.4). <html data-scheme data-theme> selects a set
   (src/util/theme.ts); any element with both attributes shows that set (the Settings swatches). */\n\n`;
const ids = Object.keys(SCHEMES);
for (const id of ids) {
  const s = SCHEMES[id];
  css += `/* ${s.name}: day */\n` + block(id === ids[0] ? `:root, [data-scheme='${id}']` : `[data-scheme='${id}']`, { 'color-scheme': null, ...tokens(s.day, false) }).replace('  --color-scheme: null;', '  color-scheme: light;');
  css += `/* ${s.name}: night */\n` + block(`[data-scheme='${id}'][data-theme='dark']`, { 'color-scheme': null, ...tokens(s.night, true) }).replace('  --color-scheme: null;', '  color-scheme: dark;');
}
// Settings → Grade colours → classic: the familiar green-to-red classes in any scheme.
css += `/* classic grade colours in any scheme */\n[data-grades='classic'] {\n${CLASSIC.map((c, i) => `  --grade-${i + 1}: ${c};`).join('\n')}\n  --grade-hatch: 0;\n}\n`;
css += `[data-grades='classic']:not([data-theme='dark']) { --grade-descent: #1f5fbf; --grade-descent-soft: #9dbbe9; --grade-climb-soft: #ef9a9a; --grade-climb: #c62828; }\n`;
css += `[data-grades='classic'][data-theme='dark'] { --grade-descent: #6ea8ff; --grade-descent-soft: #2f4f80; --grade-climb-soft: #8c3b38; --grade-climb: #ff7b72; }\n`;
css += `\n/* the same in every scheme */\n:root {\n  --c-start: #16a34a; --c-end: #dc2626; --c-via: var(--c-primary);\n  --viz-pos: var(--viz-1); --act-drive: var(--viz-1); --act-held: var(--viz-2);\n  --fin-ok: var(--c-ok); --fin-warn: var(--c-warn); --fin-bad: var(--c-bad);\n}\n`;
writeFileSync(new URL('../src/styles/tokens.css', import.meta.url), css);

// A quick report: text colours on the surfaces they sit on must reach 4.5:1.
for (const id of ids) for (const mode of ['day', 'night']) {
  const s = SCHEMES[id][mode], t = tokens(s, mode === 'night');
  const pairs = [];
  for (const fg of ['fg', 'muted', 'primary', 'ok', 'warn', 'bad']) for (const bg of ['bg', 'card', 'panel', 'field']) pairs.push([`${fg} on ${bg}`, s[fg], s[bg]]);
  pairs.push(['on-primary', t['c-on-primary'], s.primary], ['nav label', t['c-nav-fg'], t['c-nav-bg']], ['nav selected', t['c-nav-on'], t['c-nav-bg']]);
  for (const k of ['measured', 'estimated', 'entered']) pairs.push([`tag ${k}`, t[`tag-${k}-fg`], t[`tag-${k}-bg`]]);
  pairs.push(['warn banner', s.warn, t['c-warn-bg']], ['lvl-1 on panel', t['lvl-1'], s.panel], ['lvl-1 on field', t['lvl-1'], s.field]);
  const low = pairs.filter(([, a, b]) => contrast(a, b) < 4.5).map(([n, a, b]) => `${n} ${contrast(a, b).toFixed(2)}`);
  console.warn(`${id} ${mode}: ${low.length ? low.join(' · ') : 'all text ≥ 4.5:1'}`);
}
