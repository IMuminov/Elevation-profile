export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly url: string,
    message?: string,
    public readonly response?: Response,
  ) {
    super(message ?? `HTTP ${status} for ${url}`);
    this.name = 'HttpError';
  }
}

export class TimeoutError extends Error {
  constructor(public readonly url: string) {
    super(`Request timed out: ${url}`);
    this.name = 'TimeoutError';
  }
}

export interface FetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit | null;
  timeoutMs?: number;
  signal?: AbortSignal;
  retries?: number;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function attempt(url: string, opts: FetchOptions, timeoutMs: number): Promise<Response> {
  const timeoutCtl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    timeoutCtl.abort();
  }, timeoutMs);
  const ext = opts.signal;
  const onExt = () => timeoutCtl.abort();
  if (ext) {
    if (ext.aborted) timeoutCtl.abort();
    else ext.addEventListener('abort', onExt, { once: true });
  }
  try {
    return await fetch(url, {
      method: opts.method ?? 'GET',
      headers: opts.headers,
      body: opts.body,
      signal: timeoutCtl.signal,
    });
  } catch (err) {
    if (timedOut) throw new TimeoutError(url);
    throw err;
  } finally {
    clearTimeout(timer);
    ext?.removeEventListener('abort', onExt);
  }
}

/** Fetch with timeout, abort, and limited retry (network errors / 5xx / 429 only; never on abort). */
export async function fetchResponse(url: string, opts: FetchOptions = {}): Promise<Response> {
  const { timeoutMs = 15000, retries = 1 } = opts;
  for (let n = 0; ; n++) {
    let retryable = false;
    try {
      const res = await attempt(url, opts, timeoutMs);
      if (res.ok) return res;
      retryable = res.status >= 500 || res.status === 429;
      if (!retryable || n >= retries) throw new HttpError(res.status, url, undefined, res);
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      if (err instanceof HttpError) {
        if (!retryable || n >= retries) throw err;
      } else if (err instanceof TimeoutError) {
        if (n >= retries) throw err;
      } else if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      } else if (n >= retries) throw err;
    }
    await sleep(500 * (n + 1));
  }
}

export async function fetchJson<T>(url: string, opts: FetchOptions = {}): Promise<T> {
  const res = await fetchResponse(url, opts);
  return (await res.json()) as T;
}
