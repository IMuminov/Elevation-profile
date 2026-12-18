import '../styles/truck.css';
import { historyPanel } from '../history/panel';
import '../styles/finance.css';
import '../styles/loads.css';
import '../styles/fuel.css';
import { sharedCalibStore, type CalibStore } from '../trip/calibStore';
import { sharedSettings } from '../truck/state/sharedSettings';
import { profileFromSettings, type SettingsStore } from '../truck/state/truckSettings';
import { createSettingsPanel } from '../truck/ui/settingsPanel';
import { createAppFullscreenButton } from '../ui/appFullscreen';
import { createTitledPage } from '../ui/titledPage';
import { createAccountGroup } from './accountGroup';
import { createAppearanceGroup } from './appearanceGroup';
import { createBackupGroup } from './backupGroup';
import { demo } from './demo';
import { createExportGroup } from './exportGroup';
import { createNativeGroup } from './nativeGroup';
import { createRecorderGroup } from './recorderGroup';
import { createTruckGroup } from './truckGroup';

export interface SettingsPageDeps {
  /** Money, where the driver logs in. */
  showMoney(): void;
  settings?: SettingsStore;
  calib?: CalibStore;
  /** The work model, for the data export (none: the export has no trips). */
  work?: () => Promise<unknown>;
}

/** The Settings page: Truck, Fuel model, Appearance and Account, as grouped lists. (The recorded days are on Trips.) */
export function mountSettingsPage(app: HTMLElement, deps: SettingsPageDeps): { open(): void; close(): void } {
  const page = createTitledPage({ page: 'settings', title: 'Settings', actions: [createAppFullscreenButton({ kind: 'icon', cls: 'ns-icon-btn' })] });
  const settings = deps.settings ?? sharedSettings();
  const calib = deps.calib ?? sharedCalibStore();
  const prior = () => profileFromSettings(settings.get()).profile;
  const panel = createSettingsPanel(settings, prior);
  const truck = createTruckGroup(settings, panel, page.stack);
  const recorder = createRecorderGroup({ calib, prior, stack: page.stack });
  const account = createAccountGroup(deps.showMoney);
  const history = historyPanel();
  const phone = createNativeGroup();
  if (phone) page.content.append(phone.el);
  page.content.append(truck.el, truck.holder, recorder.el, history.el, createAppearanceGroup(), account.el, createBackupGroup());
  if (/[?&]debug\b/.test(location.search)) page.content.append(demo(page.stack));
  page.content.append(createExportGroup(deps.work ?? null)); // the very bottom
  app.append(page.el);
  return {
    open() { page.open(); history.render(); phone?.refresh(); recorder.refresh(); account.refresh(); },
    close() { page.close(); },
  };
}
