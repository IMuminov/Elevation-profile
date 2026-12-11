import { toGpx } from '../io/gpx';
import { holdGpxWaypoints } from '../routing/gpxGuard';
import { currentShareUrl } from '../state/persist';
import type { Store } from '../state/store';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { toast } from './toast';

async function share(store: Store): Promise<void> {
  const url = currentShareUrl(store);
  const s = store.get();
  const title = `Elevation profile: ${s.slots.start?.label ?? 'Start'} → ${s.slots.end?.label ?? 'End'}`;
  try {
    if (typeof navigator.share === 'function') {
      await navigator.share({ title, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    toast('Link copied', { type: 'success' });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    toast('Could not share the link', { type: 'error' });
  }
}

function exportGpx(store: Store): void {
  const s = store.get();
  const route = s.routes[s.activeRouteIndex];
  if (!route) {
    toast('Find a route first', { type: 'error' });
    return;
  }
  const name = `${s.slots.start?.label ?? 'Route'} → ${s.slots.end?.label ?? ''}`.trim();
  const blob = new Blob([toGpx(route, s.profile, name)], { type: 'application/gpx+xml' });
  const a = h('a', { href: URL.createObjectURL(blob), download: 'route.gpx' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Share / Import GPX / Export GPX / Clear route buttons. */
export function createRouteTools(store: Store): HTMLElement {
  const file = h('input', {
    type: 'file',
    accept: '.gpx,application/gpx+xml',
    hidden: true,
    'aria-label': 'GPX file',
  });
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    file.value = '';
    if (f) void import('../io/importGpx').then((m) => m.importGpxFile(store, f));
  });
  const btn = (name: IconName, text: string, onclick: () => void) =>
    h('button', { type: 'button', class: 'rp-chip rp-tool', 'aria-label': text, title: text, onclick }, icon(name, 20));
  const hasRoute = () => store.get().routes.length > 0;
  const shareBtn = btn('share', 'Share', () => void share(store));
  const exportBtn = btn('download', 'Export GPX', () => exportGpx(store));
  const clearBtn = btn('trash', 'Clear route', () => {
    holdGpxWaypoints(null);
    store.set({
      slots: { start: null, via: [], end: null },
      waypoints: [],
      routes: [],
      routeStatus: 'idle',
      activeRouteIndex: 0,
      routeSource: { kind: 'user' },
    });
  });
  const sync = () => {
    const has = hasRoute();
    shareBtn.disabled = exportBtn.disabled = clearBtn.disabled = !has;
  };
  store.subscribe(['routes'], sync);
  sync();
  return h(
    'div',
    { class: 'rp-actions rp-tools' },
    shareBtn,
    btn('upload', 'Import GPX', () => file.click()),
    exportBtn,
    clearBtn,
    file,
  );
}
