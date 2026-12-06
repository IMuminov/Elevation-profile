let region: HTMLElement | null = null;

/** Politely announce a message to screen readers (visually hidden live region). */
export function announce(message: string): void {
  if (!region || !region.isConnected) {
    region = document.createElement('div');
    region.className = 'sr-only';
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('role', 'status');
    document.body.append(region);
  }
  const r = region;
  r.textContent = '';
  // re-set on the next tick so repeated identical messages are re-announced
  setTimeout(() => {
    r.textContent = message;
  }, 50);
}
