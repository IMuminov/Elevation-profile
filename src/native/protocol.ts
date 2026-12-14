// Messages between the page and the Android app (JSON text both ways). Pure: no window, no timers started here.

export class NativeError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'NativeError';
  }
}

export interface Pending {
  resolve(v: unknown): void;
  reject(e: NativeError): void;
  timer: ReturnType<typeof setTimeout>;
}

export type Decoded =
  | { kind: 'reply'; id: number; ok: true; result: unknown }
  | { kind: 'reply'; id: number; ok: false; error: { code: string; message: string } }
  | { kind: 'event'; name: string; data: unknown };

export function encodeRequest(id: number, method: string, params?: Record<string, unknown>): string {
  return JSON.stringify(params === undefined ? { id, method } : { id, method, params });
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A reply → `kind: 'reply'`; an event (no id) → `kind: 'event'`; anything else → null. */
export function decodeMessage(text: unknown): Decoded | null {
  if (typeof text !== 'string') return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(v)) return null;
  if (typeof v.event === 'string' && v.event) return { kind: 'event', name: v.event, data: v.data };
  const id = v.id;
  if (typeof id !== 'number' || !Number.isInteger(id) || id < 1) return null;
  if (v.ok === true) return { kind: 'reply', id, ok: true, result: v.result };
  if (v.ok === false && isRecord(v.error)) {
    const { code, message } = v.error;
    return {
      kind: 'reply',
      id,
      ok: false,
      error: { code: typeof code === 'string' ? code : 'failed', message: typeof message === 'string' ? message : 'That did not work.' },
    };
  }
  return null;
}
