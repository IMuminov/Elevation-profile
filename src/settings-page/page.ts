import '../styles/truck.css';
import '../styles/finance.css';
import '../styles/loads.css';
import '../styles/fuel.css';
import { createRecordedView } from '../trip/recordedView';
import { sharedTripStore, type TripStore } from '../trip/tripStore';
import { sharedSettings } from '../truck/state/sharedSettings';
import { profileFromSettings, type SettingsStore } from '../truck/state/truckSettings';
import { createSettingsPanel } from '../truck/ui/settingsPanel';
import { h } from '../ui/dom';
import { hero } from '../ui/hero';
import { infoRow } from '../ui/infoSheet';
import { row, rowGroup } from '../ui/listRow';
import { createSegmented } from '../ui/segmented';
import { openSheet } from '../ui/sheet';
import { createTitledPage } from '../ui/titledPage';

export interface SettingsPageDeps {
  showMap(): void;
  showLoads(): void;
  settings?: SettingsStore;
  tripStore?: Promise<TripStore>;
}

/**
 * The Settings page (Truck, Trip recorder, Appearance, Account). Part 4 moved the truck settings and the recorded days
 * here as they were (the existing cards); Part 6 gives them their final layout.
 */
export function mountSettingsPage(app: HTMLElement, deps: SettingsPageDeps): { open(): void; close(): void } {
  const page = createTitledPage({ page: 'settings', title: 'Settings' });
  const settings = deps.settings ?? sharedSettings();
  const truck = createSettingsPanel(settings, () => profileFromSettings(settings.get()).profile);
  const recorded = createRecordedView({ store: deps.tripStore ?? sharedTripStore(), showMap: deps.showMap, showLoads: deps.showLoads });
  page.content.append(h('div', { class: 'fp-truck' }, truck.el), h('div', { class: 'fp-recorded' }, recorded.el));
  if (/[?&]debug\b/.test(location.search)) page.content.append(demo(page));
  app.append(page.el);
  return { open() { page.open(); recorded.refresh(); }, close() { page.close(); } };
}

/** A test-only (`?debug`) demo of the UI kit: segmented control, push, sheet, switch row, hero. */
function demo(page: ReturnType<typeof createTitledPage>): HTMLElement {
  const seg = createSegmented({ items: [{ id: 'a', label: 'One' }, { id: 'b', label: 'Two' }, { id: 'c', label: 'Three' }], label: 'Demo views', key: 'demo' });
  const pushed = row({ title: 'Push a screen', subtitle: 'Slides in from the right', icon: 'layers', onClick: () => page.stack.push({
    title: 'Pushed screen', backLabel: 'Settings',
    content: h('div', { class: 'ns-content' }, hero({ caption: 'Net profit', value: '$1,487', tone: 'ok', sub: 'from $1,800 gross · 1 load',
      bar: { legend: true, segments: [{ label: 'Net', value: 1487, color: 'var(--c-ok)' }, { label: 'Company', value: 216, color: 'var(--c-primary)' }, { label: 'Fuel', value: 97, color: 'var(--c-warn)' }] } })),
  }) });
  const sheetRow = row({ title: 'Open a sheet', subtitle: 'Esc closes it', icon: 'receipt', onClick: () => openSheet({ title: 'A sheet', opener: sheetRow, content: h('div', { class: 'ns-demo-actions' }, h('p', {}, 'Sample content.'), h('button', { type: 'button', class: 'ns-btn' }, 'A button')) }) });
  return h('div', { class: 'ns-demo' }, seg.el,
    rowGroup([pushed, sheetRow, row({ title: 'Night mode', toggle: { checked: false, onChange: () => undefined } }), infoRow(['Sample explanation.'])], { heading: 'UI kit demo', note: 'Only visible with ?debug.' }));
}
