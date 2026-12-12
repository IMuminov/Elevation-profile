import type { Profile } from '../types';
import { h } from '../ui/dom';
import { cssVar } from '../util/theme';
import { clampWindow } from './chartMath';

export interface Overview {
  el: HTMLCanvasElement;
  setProfile(p: Profile | null): void;
  setWindow(startM: number, endM: number): void;
  destroy(): void;
}

/** Thin whole-route strip with a draggable rectangle for the chart's current window. */
export function createOverview(onMove: (startM: number, endM: number) => void): Overview {
  const canvas = h('canvas', {
    class: 'overview',
    'aria-label': 'Route overview — drag to move the chart window',
  });
  let profile: Profile | null = null;
  let win: [number, number] = [0, 0];
  let dragOffset: number | null = null;

  const total = () => profile?.stats.totalDistance ?? 0;

  function draw(): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const hh = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== hh) {
      canvas.width = w;
      canvas.height = hh;
    }
    ctx.clearRect(0, 0, w, hh);
    if (!profile || total() <= 0) return;
    const { minElev, maxElev } = profile.stats;
    const span = Math.max(maxElev - minElev, 1);
    const pts = profile.points;
    ctx.beginPath();
    ctx.moveTo(0, hh);
    for (const p of pts) ctx.lineTo((p.d / total()) * w, hh - 2 - ((p.e - minElev) / span) * (hh - 6));
    ctx.lineTo(w, hh);
    ctx.closePath();
    ctx.fillStyle = cssVar('--c-chart-raw') || '#8a97a3'; // the whole route's silhouette, quiet under the window
    ctx.fill();
    const x0 = (win[0] / total()) * w;
    const x1 = (win[1] / total()) * w;
    ctx.fillStyle = cssVar('--c-primary-soft') || 'rgba(21,101,192,0.22)';
    ctx.strokeStyle = cssVar('--c-primary') || '#1565c0';
    ctx.lineWidth = 2 * dpr;
    ctx.fillRect(x0, 0, Math.max(2, x1 - x0), hh);
    ctx.strokeRect(x0, 0, Math.max(2, x1 - x0), hh);
  }

  const toMeters = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return ((e.clientX - r.left) / Math.max(1, r.width)) * total();
  };
  const emit = (start: number) => {
    const [s, e] = clampWindow(start, start + (win[1] - win[0]), total());
    win = [s, e];
    draw();
    onMove(s, e);
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (!profile) return;
    canvas.setPointerCapture(e.pointerId);
    const m = toMeters(e);
    dragOffset = m >= win[0] && m <= win[1] ? m - win[0] : (win[1] - win[0]) / 2;
    emit(m - dragOffset);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (dragOffset == null) return;
    emit(toMeters(e) - dragOffset);
  });
  const end = () => {
    dragOffset = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  const ro = new ResizeObserver(draw);
  ro.observe(canvas);
  window.addEventListener('ep:theme', draw); // scheme or day/night changed

  return {
    el: canvas,
    setProfile(p) {
      profile = p;
      win = [0, p?.stats.totalDistance ?? 0];
      draw();
    },
    setWindow(s, e) {
      win = [s, e];
      draw();
    },
    destroy() {
      ro.disconnect();
      window.removeEventListener('ep:theme', draw);
    },
  };
}
