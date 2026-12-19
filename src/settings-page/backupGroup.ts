// Settings → Back up settings (a pushed screen): save this device's settings to a file, or load them from one. Both
// ask first.
import { saveFile } from '../native/saveFile';
import { backupDateLabel, backupFileName, exportFromStorage, importToStorage, readBackup } from '../state/deviceBackup';
import { h } from '../ui/dom';
import { confirmAction } from '../ui/confirm';
import { row, rowGroup } from '../ui/listRow';
import { openSheet } from '../ui/sheet';
import type { Stack } from '../ui/stack';
import { toast } from '../ui/toast';

export function createBackupGroup(reload: () => void = () => location.reload()): HTMLElement {
  const save = (): void => {
    const now = new Date();
    const blob = new Blob([JSON.stringify(exportFromStorage(now), null, 2)], { type: 'application/json' });
    void saveFile(backupFileName(now), 'application/json', blob);
  };
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, 'aria-label': 'Settings file' });
  const saveRow: HTMLElement = row({
    title: 'Save settings to a file', subtitle: 'Truck, colours, calibration', icon: 'download',
    onClick: () => confirmAction({ title: 'Save settings to a file?', message: 'A file with this device\'s settings is saved to the phone. Nothing on the device changes.', confirmLabel: 'Save file', opener: saveRow, onConfirm: save }),
  });
  const loadRow = row({ title: 'Load settings from a file', subtitle: 'Replaces the settings on this device', icon: 'upload', onClick: () => file.click() });

  file.addEventListener('change', () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    void f.text().then((text) => {
      const r = readBackup(text);
      if (!r.ok) { toast(r.message, { type: 'error' }); return; }
      const date = backupDateLabel(r.madeAt);
      const sheet = openSheet({
        title: 'Load settings?', opener: loadRow,
        content: h('div', { class: 'ns-demo-actions' },
          h('p', {}, `Replace this device's settings with the file${date ? ` from ${date}` : ''}? Your loads and fill-ups are not affected.`),
          h('button', { type: 'button', class: 'ns-btn ns-btn-primary', onclick: () => { importToStorage(r.items); sheet.close(); reload(); } }, 'Replace settings'),
          h('button', { type: 'button', class: 'ns-btn', onclick: () => sheet.close() }, 'Cancel')),
      });
    }, () => toast('Could not read that file.', { type: 'error' }));
  });

  return h('div', { class: 'ns-backup' },
    rowGroup([saveRow, loadRow], {
      heading: 'Settings file',
      note: 'Truck settings, colours and the fuel-model calibration. Loads, fill-ups and recorded days come from your bot and need no backup here.',
    }),
    file);
}

/** The row on Settings that opens the screen above. */
export function createBackupRow(stack: Stack): HTMLElement {
  const r = row({
    title: 'Back up settings', icon: 'upload', tint: 'grey',
    onClick: () => stack.push({ title: 'Back up settings', backLabel: 'Settings', content: h('div', { class: 'ns-content' }, createBackupGroup()) }),
  });
  r.dataset.setting = 'backup';
  return r;
}
