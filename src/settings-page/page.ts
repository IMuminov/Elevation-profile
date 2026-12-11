import '../styles/truck.css';
import '../styles/finance.css';
import '../styles/loads.css';
import '../styles/fuel.css';
import { toast } from '../ui/toast';
import { createRecordedView } from '../trip/recordedView';
import { sharedCalibStore, type CalibStore } from '../trip/calibStore';
import { sharedTripStore, type TripStore } from '../trip/tripStore';
import { sharedSettings } from '../truck/state/sharedSettings';
import { profileFromSettings, type SettingsStore } from '../truck/state/truckSettings';
import { createSettingsPanel } from '../truck/ui/settingsPanel';
import { createTitledPage } from '../ui/titledPage';
import { createAccountGroup, createAppearanceGroup } from './accountGroup';
import { demo } from './demo';
import { createRecorderGroup } from './recorderGroup';
import { createTruckGroup } from './truckGroup';

export interface SettingsPageDeps {
  showMap(): void;
  showLoads(): void;
  settings?: SettingsStore;
  tripStore?: Promise<TripStore>;
  calib?: CalibStore;
}

/** The Settings page: Truck, Trip recorder, Appearance and Account, as grouped lists. */
export function mountSettingsPage(app: HTMLElement, deps: SettingsPageDeps): { open(): void; close(): void } {
  const page = createTitledPage({ page: 'settings', title: 'Settings' });
  const settings = deps.settings ?? sharedSettings();
  const store = deps.tripStore ?? sharedTripStore();
  const calib = deps.calib ?? sharedCalibStore();
  const prior = () => profileFromSettings(settings.get()).profile;
  const panel = createSettingsPanel(settings, prior);
  const recorded = createRecordedView({ store, showMap: deps.showMap, showLoads: deps.showLoads, notify: (t) => toast(t, { type: 'info' }) });
  const truck = createTruckGroup(settings, panel, page.stack);
  const recorder = createRecorderGroup({ recorded, store, calib, prior, stack: page.stack });
  const account = createAccountGroup(deps.showLoads);
  page.content.append(truck.el, truck.holder, recorder.el, recorded.input, createAppearanceGroup(), account.el);
  if (/[?&]debug\b/.test(location.search)) page.content.append(demo(page.stack));
  app.append(page.el);
  return {
    open() { page.open(); recorded.refresh(); recorder.refresh(); account.refresh(); },
    close() { page.close(); },
  };
}
