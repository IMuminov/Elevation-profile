// Settings → Export all data: a zip of everything the app holds, to give to Claude. In the Android
// app a file can be at most 20 MB, so a bigger export is saved as several zips (part 1 of 3 …).
import { NATIVE_APP } from '../config';
import { exportFiles } from '../export/exportData';
import { exportName } from '../export/names';
import { browserSources } from '../export/sources';
import { isNative } from '../native/bridge';
import { saveFile } from '../native/saveFile';
import { confirmAction } from '../ui/confirm';
import { row } from '../ui/listRow';
import { toast } from '../ui/toast';
import { buildZip, splitParts, zipEntry } from '../util/zipWrite';

/** "Export all data": a confirm page first (owner, 2026-12-18), then the zip. */
export function createExportRow(work: (() => Promise<unknown>) | null = null): HTMLElement {
  let busy = false;
  const exportRow: HTMLElement = row({
    title: 'Export all data', icon: 'download', tint: 'grey',
    onClick: () => {
      if (busy) return;
      confirmAction({
        title: 'Export all data?',
        message: 'Makes a zip of your loads, fill-ups, trips, recordings and settings, to give to Claude to improve the model. Your login and keys are left out.',
        confirmLabel: 'Export', opener: exportRow,
        onConfirm: () => {
          busy = true;
          toast('Preparing the export… this can take a minute');
          void run(work).finally(() => { busy = false; });
        },
      });
    },
  });
  exportRow.dataset.setting = 'export';
  return exportRow;
}

async function run(work: (() => Promise<unknown>) | null): Promise<void> {
  try {
    const src = browserSources(work);
    const files = await exportFiles(src);
    const entries = [];
    for (const f of files) entries.push(await zipEntry(f.name, f.bytes));
    const parts = splitParts(entries, isNative() ? NATIVE_APP.saveMaxBytes : Infinity);
    for (const [i, part] of parts.entries()) {
      const name = exportName(src.now, i + 1, parts.length);
      await saveFile(name, 'application/zip', new Blob([buildZip(part, src.now) as BlobPart], { type: 'application/zip' }));
    }
    if (parts.length > 1) toast(`Saved in ${parts.length} parts: give Claude all of them`, { type: 'success' });
  } catch (e) {
    toast(e instanceof Error ? `The export did not work: ${e.message}` : 'The export did not work', { type: 'error' });
  }
}
