// Shared helpers for the toll adapters (scripts/tolls/ops/*.mjs). Build-time only: never imported by the app.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const CACHE = '.cache/tolls';
/** Axle counts 2..7 → index 0..5 in every rate array. */
export const AXLES = [2, 3, 4, 5, 6, 7];

export const slug = (u) => u.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '_').slice(0, 150);
export const cents = (s) => Math.round(Number(String(s).replace(/[$,]/g, '')) * 100);
export const r6 = (n) => Math.round(n * 1e6) / 1e6;

/** A source the operator's site will not serve to scripts (plan §6.3): the owner downloads it by hand. */
export class ManualSourceMissing extends Error {
  constructor(url, file) {
    super(`download ${url} to ${file}`);
    this.url = url;
    this.file = file;
  }
}

/** Hosts that answer a browser-like User-Agent with 403 but serve a plain client (MTA, T1-D2). */
const PLAIN_AGENT_HOSTS = ['www.mta.info'];
const agentFor = (url) => (PLAIN_AGENT_HOSTS.includes(new URL(url).hostname) ? 'curl/8.5.0' : 'Mozilla/5.0 (toll tariff build)');

/**
 * Download context handed to every adapter's build(). `refresh` re-downloads; otherwise cached copies are reused.
 * `manual(op, name, url)` reads a hand-downloaded file from .cache/tolls/<op>/<name> and never downloads it.
 */
export function createContext({ refresh = false, today, cache = CACHE } = {}) {
  mkdirSync(cache, { recursive: true });
  const downloads = new Set();
  const download = (url) => {
    const file = `${cache}/${slug(url)}`;
    if (refresh ? !downloads.has(url) : !existsSync(file)) {
      execFileSync('curl', ['-sSfL', '--retry', '3', '-A', agentFor(url), '-o', file, url]);
    }
    downloads.add(url);
    return file;
  };
  const ctx = {
    today,
    refresh,
    download,
    /** every file this run read, for the report and the source hash watch */
    files: () => [...downloads],
    text: (url) => readFileSync(download(url), 'utf8'),
    pdfPages: (url) =>
      execFileSync('pdftotext', ['-layout', download(url), '-'], { maxBuffer: 1 << 28 })
        .toString()
        .split('\f'),
    pdfBbox: (url) => execFileSync('pdftotext', ['-bbox', download(url), '-'], { maxBuffer: 1 << 26 }).toString(),
    manual(op, name, url) {
      const file = `${cache}/${op}/${name}`;
      if (!existsSync(file)) {
        mkdirSync(dirname(file), { recursive: true });
        throw new ManualSourceMissing(url, file);
      }
      return file;
    },
  };
  return ctx;
}

export function decode6(str) {
  const pts = [];
  let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const k of [0, 1]) {
      let b, shift = 0, res = 0;
      do {
        b = str.charCodeAt(i++) - 63;
        res |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const d = res & 1 ? ~(res >> 1) : res >> 1;
      if (k === 0) lat += d;
      else lng += d;
    }
    pts.push([lng / 1e6, lat / 1e6]);
  }
  return pts;
}

export function hav(a, b) {
  const R = 6371008.8, rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad, dLng = (b[0] - a[0]) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** Compact form: per version a `pay` list; each entry→exit pair is one flat array of cents, pay-major × axles 2–7 (-1 = no rate). */
export function compact(f) {
  return {
    ...f,
    versions: f.versions.map((v) => {
      const pay = [...new Set(Object.values(v.rates).flatMap((row) => Object.values(row).flatMap((r) => Object.keys(r))))];
      const flat = (rates) => {
        const out = {};
        for (const [en, row] of Object.entries(rates)) {
          for (const [ex, r] of Object.entries(row)) {
            (out[en] ??= {})[ex] = pay.flatMap((k) => (r[k] ?? AXLES.map(() => null)).map((c) => (c == null ? -1 : c)));
          }
        }
        return out;
      };
      const { ratesMax, ...rest } = v;
      const out = { ...rest, axles: AXLES, pay, rates: flat(v.rates) };
      // dynamic pricing: the published maximum, same shape as `rates` (which then holds the minimum)
      if (ratesMax) out.ratesMax = flat(ratesMax);
      return out;
    }),
  };
}

/** Bounding box [w, s, e, n] of every node, charge point and zone polygon, grown by `pad` degrees on each side. */
export function bboxOf(facilities, pad = 0) {
  const b = [180, 90, -180, -90];
  for (const f of facilities) {
    for (const p of [...(f.nodes ?? []).flatMap((n) => n.at), ...(f.points ?? []).map((p) => p.at), ...(f.zone?.polygons ?? []).flat(), ...(f.lanes ?? []).flatMap((l) => l.line)]) {
      b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]);
    }
  }
  return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad].map((v) => r6(v));
}

/**
 * Cents a compact facility charges for one official example, or null. A fixture is
 * `{ facility, entry, exit, axles, pay, at, cents, source }` where `pay` is the rate column and `at` the time of
 * entry (exit '*' for a charge point). For dynamic pricing, `max: true` reads the published maximum.
 */
export function fixtureCents(f, fx) {
  const t = Date.parse(fx.at);
  const v = f.versions.find((x) => Date.parse(x.from) <= t && (x.to == null || t < Date.parse(x.to)));
  if (!v) return null;
  const arr = (fx.max ? v.ratesMax : v.rates)?.[fx.entry]?.[fx.exit];
  const pi = v.pay.indexOf(fx.pay);
  const ai = v.axles.indexOf(fx.axles);
  if (!arr || pi < 0 || ai < 0) return null;
  const c = arr[pi * v.axles.length + ai];
  return c == null || c < 0 ? null : c;
}

export const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
