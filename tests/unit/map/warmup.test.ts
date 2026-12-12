// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { preconnect } from '../../../src/map/warmup';

describe('preconnect', () => {
  it('adds one CORS preconnect per origin, once', () => {
    preconnect(['https://tiles.openfreemap.org/styles/liberty', 'https://s3.amazonaws.com/a/{z}/{x}/{y}.png']);
    preconnect(['https://tiles.openfreemap.org/planet']);
    const links = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="preconnect"]')];
    expect(links.map((l) => l.href)).toEqual(['https://tiles.openfreemap.org/', 'https://s3.amazonaws.com/']);
    expect(links.every((l) => l.crossOrigin === 'anonymous')).toBe(true);
  });
});
