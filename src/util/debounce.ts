export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  const wrapped = (...a: A) => {
    if (t !== undefined) clearTimeout(t);
    t = setTimeout(() => {
      t = undefined;
      fn(...a);
    }, ms);
  };
  wrapped.cancel = () => {
    if (t !== undefined) clearTimeout(t);
    t = undefined;
  };
  return wrapped;
}

/** Leading + trailing throttle. */
export function throttle<A extends unknown[]>(fn: (...a: A) => void, ms: number) {
  let last = 0;
  let t: ReturnType<typeof setTimeout> | undefined;
  let pending: A | undefined;
  return (...a: A) => {
    const now = Date.now();
    pending = a;
    const run = () => {
      last = Date.now();
      t = undefined;
      if (pending) fn(...pending);
      pending = undefined;
    };
    if (now - last >= ms) run();
    else if (t === undefined) t = setTimeout(run, ms - (now - last));
  };
}

export function rafThrottle<A extends unknown[]>(fn: (...a: A) => void) {
  let raf = 0;
  let args: A | undefined;
  return (...a: A) => {
    args = a;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (args) fn(...args);
    });
  };
}
