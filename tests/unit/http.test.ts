import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpError, TimeoutError, fetchJson } from '../../src/util/http';

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => vi.restoreAllMocks());

describe('fetchJson', () => {
  it('retries on 500 then succeeds', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json(500))
      .mockResolvedValueOnce(json(200, { ok: 1 }));
    vi.stubGlobal('fetch', f);
    await expect(fetchJson('http://x/a')).resolves.toEqual({ ok: 1 });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('does not retry on 404', async () => {
    const f = vi.fn().mockResolvedValue(json(404));
    vi.stubGlobal('fetch', f);
    await expect(fetchJson('http://x/a')).rejects.toBeInstanceOf(HttpError);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('raises TimeoutError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_u: string, init: RequestInit) => {
        return new Promise((_res, rej) => {
          init.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
        });
      }),
    );
    await expect(fetchJson('http://x/a', { timeoutMs: 20, retries: 0 })).rejects.toBeInstanceOf(TimeoutError);
  });

  it('does not retry on external abort', async () => {
    const ctl = new AbortController();
    const f = vi.fn((_u: string, init: RequestInit) => {
      return new Promise((_res, rej) => {
        init.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
      });
    });
    vi.stubGlobal('fetch', f);
    const p = fetchJson('http://x/a', { signal: ctl.signal });
    ctl.abort();
    await expect(p).rejects.toBeInstanceOf(DOMException);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
