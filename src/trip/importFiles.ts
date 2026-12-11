// Turns the files the owner picks (exported CSVs, or the Share zip) into recorded days. Pure apart from reading the
// files' bytes, which the caller passes in.
import { emptyRows, exportFileName, mergeDayRows, parseCsvTable, recordedDay, TripParseError, type DayRows, type Table } from './parse';
import type { RecordedDay } from './types';
import { isZip, unzip, type Inflate, inflateRaw } from './zip';

export interface PickedFile { name: string; bytes: Uint8Array }

export interface ImportResult {
  days: RecordedDay[];
  /** Files that were not Trip Logger exports (GPX files are expected and not listed). */
  skipped: string[];
}

const dec = new TextDecoder();

/**
 * Exported files → one RecordedDay per date (deviceId 'file'). A zip is opened and its CSVs used. A table file that
 * appears twice for the same day (picked twice, or in two zips) is merged, not doubled.
 */
export async function importFiles(files: readonly PickedFile[], inflate: Inflate = inflateRaw): Promise<ImportResult> {
  const byDate = new Map<string, DayRows[]>();
  const skipped: string[] = [];
  const add = (name: string, bytes: Uint8Array): void => {
    const f = exportFileName(name);
    if (!f) { if (!/\.gpx$/i.test(name)) skipped.push(name.split('/').pop() ?? name); return; }
    const rows = emptyRows();
    (rows as Record<Table, unknown[]>)[f.table] = parseCsvTable(f.table, dec.decode(bytes));
    const list = byDate.get(f.date) ?? [];
    list.push(rows);
    byDate.set(f.date, list);
  };
  for (const file of files) {
    if (isZip(file.bytes)) {
      for (const [name, bytes] of await unzip(file.bytes, (n) => /\.csv$/i.test(n), inflate)) add(name, bytes);
    } else add(file.name, file.bytes);
  }
  if (!byDate.size) throw new TripParseError('No Trip Logger files found. Pick the trip-…-points.csv files, or the zip from Share.');
  const days = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, sets]) => recordedDay(date, 'file', 'file', null, mergeDayRows(sets)));
  return { days, skipped };
}
