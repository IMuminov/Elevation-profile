// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_FS_WORDS, appFullscreenSupported, createAppFullscreenButton, showAppFullscreen } from '../../src/ui/appFullscreen';

describe('app full screen', () => {
  afterEach(() => { document.body.replaceChildren(); document.querySelector('.toasts')?.remove(); vi.restoreAllMocks(); });

  it('is supported where the document says so, standard or webkit', () => {
    expect(appFullscreenSupported({ fullscreenEnabled: true } as unknown as Document)).toBe(true);
    expect(appFullscreenSupported({ webkitFullscreenEnabled: true } as unknown as Document)).toBe(true);
    expect(appFullscreenSupported({} as unknown as Document)).toBe(false);
    expect(appFullscreenSupported({ fullscreenEnabled: false } as unknown as Document)).toBe(false);
  });

  it('shows the button where it works, or where Add to Home Screen still helps', () => {
    expect(showAppFullscreen(true, false)).toBe(true);
    expect(showAppFullscreen(true, true)).toBe(true); // Android from the Home Screen: the status bar still hides
    expect(showAppFullscreen(false, false)).toBe(true); // iPhone Safari: the hint
    expect(showAppFullscreen(false, true)).toBe(false); // iPhone from the Home Screen: nothing more to hide
    expect(showAppFullscreen(true, false, true)).toBe(false); // the Android app: not needed (owner)
  });

  it('names itself, asks the browser for full screen, and follows its state', () => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    let el: Element | null = null;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el });
    const req = vi.fn(() => { el = document.documentElement; return Promise.resolve(); });
    const exit = vi.fn(() => { el = null; return Promise.resolve(); });
    Object.defineProperty(document.documentElement, 'requestFullscreen', { configurable: true, value: req });
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit });

    const disc = createAppFullscreenButton({ kind: 'disc' });
    const plain = createAppFullscreenButton({ kind: 'icon', cls: 'rp-icon-btn' });
    document.body.append(disc, plain);
    expect(disc.hidden).toBe(false);
    expect(disc.getAttribute('aria-label')).toBe(APP_FS_WORDS.enter);
    expect(disc.querySelector('.td-gear-disc svg')).not.toBeNull();
    expect(plain.classList.contains('rp-icon-btn')).toBe(true);

    disc.click();
    expect(req).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(disc.getAttribute('aria-label')).toBe(APP_FS_WORDS.exit);
    expect(plain.getAttribute('aria-pressed')).toBe('true');

    plain.click();
    expect(exit).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(disc.getAttribute('aria-label')).toBe(APP_FS_WORDS.enter);
  });

  it('gives the Add to Home Screen hint where a page cannot go full screen', () => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false });
    const btn = createAppFullscreenButton({ kind: 'disc' });
    document.body.append(btn);
    btn.click();
    expect(document.querySelector('.toasts')?.textContent).toContain('Add to Home Screen');
  });
});
