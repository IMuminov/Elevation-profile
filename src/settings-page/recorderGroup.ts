// Settings → Trip recorder: the recorded days, import files, check the bot and the model calibration.
import { loadAuth } from '../loads/auth';
import type { RecordedView } from '../trip/recordedView';
import type { TripStore } from '../trip/tripStore';
import type { CalibStore } from '../trip/calibStore';
import type { TruckProfile } from '../truck/physics/profile';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import type { Stack } from '../ui/stack';
import { calibrationScreen } from './calibScreen';
import { setRowValue } from './truckGroup';

export interface RecorderGroupDeps {
  recorded: RecordedView;
  store: Promise<TripStore>;
  calib: CalibStore;
  prior(): TruckProfile;
  stack: Stack;
}

const days = (n: number): string => (n === 0 ? 'None yet' : `${n} day${n === 1 ? '' : 's'}`);

export function createRecorderGroup(d: RecorderGroupDeps): { el: HTMLElement; refresh(): void } {
  const recordedRow = row({
    title: 'Recorded days', subtitle: 'Saved on this device', icon: 'list', value: '…',
    onClick: () => d.stack.push({ title: 'Recorded days', backLabel: 'Settings', content: h('div', { class: 'ns-content fp-pushed' }, d.recorded.el) }),
  });
  const importRow = row({ title: 'Import files', subtitle: 'The exported CSVs or the Share zip', icon: 'upload', onClick: () => d.recorded.pickFiles() });
  const botRow = row({ title: 'Check the bot', subtitle: 'Read the days the phone uploaded', icon: 'download', onClick: () => { void d.recorded.readBot(); } });
  const calibRow = row({
    title: 'Model calibration', subtitle: '', icon: 'gauge',
    onClick: () => d.stack.push({ title: 'Model calibration', backLabel: 'Settings', content: h('div', { class: 'ns-content fp-pushed' }, calibrationScreen(d.calib, d.prior)) }),
  });

  const paint = async (): Promise<void> => {
    const rows = await (await d.store).list();
    setRowValue(recordedRow, days(new Set(rows.map((r) => r.date)).size));
    botRow.hidden = !loadAuth();
    const good = Object.values(d.calib.get().rows).filter((r) => r.usable).length;
    const sub = calibRow.querySelector('.ns-row-sub');
    if (sub) sub.textContent = `${good} usable fill-up interval${good === 1 ? '' : 's'} saved`;
  };
  void d.store.then((s) => s.subscribe(() => { void paint(); }));
  d.calib.subscribe(() => { void paint(); });
  void paint();

  const el = rowGroup([recordedRow, importRow, botRow, calibRow], { heading: 'Trip recorder', note: 'Days recorded by the Trip Logger phone: read from the bot, or imported from exported files (the CSVs or the Share zip). Saved on this device.' });
  return { el, refresh() { void paint(); } };
}
