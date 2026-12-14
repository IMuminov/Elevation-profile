import { NATIVE_APP } from '../config';
import { h } from '../ui/dom';
import { toast } from '../ui/toast';
import { call, has, isNative } from './bridge';

/** Base64 of bytes, in slices (no spread of a big array into one call). */
export function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const step = NATIVE_APP.base64ChunkBytes;
  for (let i = 0; i < bytes.length; i += step) {
    let s = '';
    for (const b of bytes.subarray(i, i + step)) s += String.fromCharCode(b);
    parts.push(btoa(s));
  }
  return parts.join('');
}

function browserDownload(name: string, blob: Blob): void {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/**
 * Saves a file: into Downloads/Elevation in the Android app, as a normal browser download elsewhere.
 * A failure is a toast; the page stays usable.
 */
export async function saveFile(name: string, mime: string, blob: Blob): Promise<void> {
  try {
    if (isNative() && (await has('file.save'))) {
      const base64 = bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
      await call<{ where: string }>('file.save', { name, mime, base64 });
      toast(`Saved to ${NATIVE_APP.downloadsFolder}/${name}`, { type: 'success' });
      return;
    }
    browserDownload(name, blob);
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Could not save the file', { type: 'error' });
  }
}
