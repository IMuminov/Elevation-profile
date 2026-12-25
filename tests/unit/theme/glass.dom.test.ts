// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GLASS } from '../../../src/config';
import { createGlassGroup } from '../../../src/settings-page/glassGroup';
import { canBend } from '../../../src/ui/glassLens';
import { lensPixels } from '../../../src/ui/lensMap';
import { applyGlass, glassClear, glassOn, parseClear, setGlass, setGlassClear } from '../../../src/util/glass';

const root = document.documentElement;
beforeEach(() => { localStorage.clear(); applyGlass(); });

describe('the saved choice', () => {
  it('is off until switched on, and is kept', () => {
    expect(root.dataset.glass).toBeUndefined();
    const heard = vi.fn();
    window.addEventListener('ep:glass', heard, { once: true });
    setGlass(true);
    expect(root.dataset.glass).toBe('on');
    expect(glassOn()).toBe(true);
    expect(heard).toHaveBeenCalledOnce();
    setGlass(false);
    expect(root.dataset.glass).toBeUndefined();
  });
  it('clearness is 0 to 100; anything else is the start value', () => {
    expect(['0', '35', '100'].map(parseClear)).toEqual([0, 35, 100]);
    expect([null, '', '-5', '101', '3.5', 'x'].map(parseClear)).toEqual(Array(6).fill(GLASS.clearStart));
    setGlassClear(80);
    expect(glassClear()).toBe(80);
    expect(root.style.getPropertyValue('--lg-k')).toBe('0.8');
  });
});

describe('the setting', () => {
  it('the slider shows only while the glass is on; left is clear, right is tinted', () => {
    const el = createGlassGroup();
    const tune = el.querySelector<HTMLElement>('.lg-tune')!, input = el.querySelector('input')!;
    expect(tune.hidden).toBe(true);
    el.querySelector<HTMLElement>('[role="switch"]')!.click();
    expect(tune.hidden).toBe(false);
    expect(el.querySelector('output')!.textContent).toBe('Default');
    input.value = '0';
    input.dispatchEvent(new Event('input'));
    expect(glassClear()).toBe(100);
    expect(input.getAttribute('aria-valuetext')).toBe('100% clear');
    input.value = '100';
    input.dispatchEvent(new Event('input'));
    expect(glassClear()).toBe(0);
    expect(input.getAttribute('aria-valuetext')).toBe('100% tinted');
  });
});

describe('the bent edge', () => {
  it('shifts inwards at the rim, most at the very edge, and nothing in the middle', () => {
    const w = 100, h = 60, px = lensPixels(w, h, 30, 15);
    const at = (x: number, y: number) => [px[(y * w + x) * 4], px[(y * w + x) * 4 + 1]];
    expect(at(50, 30)).toEqual([128, 128]);
    const [l0] = at(0, 30), [l5] = at(5, 30), [r0] = at(99, 30);
    expect(l0).toBeGreaterThan(l5!); // left edge: looks to the right
    expect(l5).toBeGreaterThan(128);
    expect(r0).toBeLessThan(128);
    expect(at(50, 0)[1]).toBeGreaterThan(128);
    expect(at(50, 59)[1]).toBeLessThan(128);
  });
  it('is for Chromium only: Safari, Chrome on an iPad and Firefox get plain frosted glass', () => {
    expect(canBend('Mozilla/5.0 (Linux; Android 15; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36')).toBe(true);
    expect(canBend('Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15')).toBe(false);
    expect(canBend('Mozilla/5.0 (iPad) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1')).toBe(false);
    expect(canBend('Mozilla/5.0 (X11; Linux) Gecko/20100101 Firefox/145.0')).toBe(false);
  });
});
