// Settings → Export all data (the very bottom): a zip of everything the app holds, to give to Claude. In the Android
// app a file can be at most 20 MB, so a bigger export is saved as several zips (part 1 of 3 …).
import { NATIVE_APP } from '../config';
import { exportFiles } from '../export/exportData';
import { exportName } from '../export/names';
import { browserSources } from '../export/sources';
import { isNative } from '../native/bridge';
import { saveFile } from '../native/saveFile';
import { row, rowGroup } from '../ui/listRow';
import { toast } from '../ui/toast';
import { buildZip, splitParts, zipEntry } from '../util/zipWrite';

export function createExportGroup(work: (() => Promise<unknown>) | null = null): HTMLElement {
  let busy = false;
  const exportRow = row({
    title: 'Export all data', subtitle: 'Loads, fill-ups, trips, recordings and settings, as a zip file', icon: 'download',
    onClick: () => {
      if (busy) return;
      busy = true;
      toast('Preparing the export… this can take a minute');
      void run(work).finally(() => { busy = false; });
    },
  });
  return rowGroup([exportRow], {
    heading: 'Export',
    note: 'Everything this app has on this device and in your bot, to give to Claude to improve the model. Your login and keys are left out.',
  });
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
