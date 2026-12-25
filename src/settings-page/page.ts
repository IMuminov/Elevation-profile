import { createHabitsRow } from '../driver-page/row';
import type { HabitsAppDeps } from '../driver-page/source';
import '../styles/truck.css';
import '../styles/finance.css';
import '../styles/loads.css';
import '../styles/fuel.css';
import { sharedCalibStore, type CalibStore } from '../trip/calibStore';
import { sharedSettings } from '../truck/state/sharedSettings';
import { profileFromSettings, type SettingsStore } from '../truck/state/truckSettings';
import { createSettingsPanel } from '../truck/ui/settingsPanel';
import { createAppFullscreenButton } from '../ui/appFullscreen';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import { createTitledPage } from '../ui/titledPage';
import { createAccountRow } from './accountGroup';
import { createNightRow, createSchemeRow, createTimesRow } from './appearanceGroup';
import { createBackupRow } from './backupGroup';
import { demo } from './demo';
import { createExportRow } from './exportGroup';
import { createNativeRows } from './nativeGroup';
import { createFuelModelRow } from './recorderGroup';
import { settingsSummary } from './summary';
import { createTruckChoice, createTruckRows } from './truckGroup';

export interface SettingsPageDeps {
  /** Money, where the driver logs in. */
  showMoney(): void;
  settings?: SettingsStore;
  calib?: CalibStore;
  /** The work model, for the data export (none: the export has no trips). */
  work?: () => Promise<unknown>;
  /** What Driving habits reads (the row shows inside the Android app only). */
  habits?: HabitsAppDeps;
}

/**
 * The Settings page, design C (owner, 2026-12-18): one short list of what is used most (night mode, the recorder,
 * cruising speed, the fuel model), a second short list (colours, the bot, export, backup), and Advanced for what is
 * rarely needed or no longer needed (typical MPG, weight, the model's details, the resets).
 */
export function mountSettingsPage(app: HTMLElement, deps: SettingsPageDeps): { open(): void; close(): void } {
  const page = createTitledPage({ page: 'settings', title: 'Settings', actions: [createAppFullscreenButton({ kind: 'icon', cls: 'ns-icon-btn' })] });
  const settings = deps.settings ?? sharedSettings();
  const calib = deps.calib ?? sharedCalibStore();
  const prior = () => profileFromSettings(settings.get()).profile;
  const panel = createSettingsPanel(settings, prior);
  const truck = createTruckRows(settings, panel);
  const fuel = createFuelModelRow({ calib, prior, stack: page.stack });
  const account = createAccountRow(deps.showMoney);
  const phone = createNativeRows();
  const habits = createHabitsRow(page.stack, deps.habits);

  const summary = h('p', { class: 'ns-page-sub' });
  const note = h('p', { class: 'ns-note' });
  const paintSummary = (): void => {
    const s = fuel.state();
    summary.textContent = settingsSummary(s.state, s.good);
    note.textContent = s.state === 'Calibrated'
      ? `Fuel estimates use your fill-ups (${s.good} good ones so far). The weight comes from each load. You only need to keep the cruising speed right.`
      : 'Fuel estimates get better with every fill-up. The weight comes from each load. Keep the cruising speed right.';
  };
  calib.subscribe(paintSummary);
  paintSummary();

  const advanced: HTMLElement = row({
    title: 'Advanced', subtitle: 'Rarely needed', icon: 'settings', tint: 'grey',
    onClick: () => {
      page.stack.push({
        title: 'Advanced', backLabel: 'Settings',
        content: h('div', { class: 'ns-content tk-advanced-screen' },
          rowGroup(truck.obsolete, { heading: 'No longer needed', note: 'Your fill-ups and each load\'s own weight are used instead. Kept here in case a route is not a load.' }),
          h('section', { class: 'ns-group' }, h('h2', { class: 'ns-group-title' }, 'Truck model'), panel.advanced),
          rowGroup([truck.reset], { heading: 'Start over', note: 'Each asks first, and can be undone for a few seconds.' })),
      });
    },
  });
  advanced.dataset.setting = 'advanced';

  const top = [createNightRow(), createTimesRow(), ...(phone ? [phone.recorder] : []), ...(habits ? [habits] : []), truck.cruise, fuel.el];
  const more = [createSchemeRow(), account.el, createExportRow(deps.work ?? null), createBackupRow(page.stack), ...(phone ? [phone.version] : [])];
  page.content.append(summary, createTruckChoice(settings), rowGroup(top), rowGroup(more), rowGroup([advanced]), note, truck.holder);
  if (/[?&]debug\b/.test(location.search)) page.content.append(demo(page.stack));
  app.append(page.el);
  return {
    open() { page.open(); phone?.refresh(); fuel.refresh(); paintSummary(); account.refresh(); },
    close() { page.close(); },
  };
}
