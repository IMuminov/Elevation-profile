// @vitest-environment jsdom
// The miles row under the elevation: done on the left, to go on the right; any other line is plain text.
import { describe, expect, it } from 'vitest';
import { setLine } from '../../../src/today/view';

describe('setLine', () => {
  it('splits "370 of 550 mi · 180 mi to go" in two, the numbers bold, the text as it was', () => {
    const p = document.createElement('p');
    setLine(p, '1,370 of 2,550 mi · 1,180 mi to go');
    expect(p.textContent).toBe('1,370 of 2,550 mi · 1,180 mi to go');
    expect([...p.querySelectorAll('b')].map((b) => b.textContent)).toEqual(['1,370', '1,180 mi']);
    expect(p.classList.contains('td-line-split')).toBe(true);
  });
  it('another line is plain text', () => {
    const p = document.createElement('p');
    setLine(p, '1,370 of 2,550 mi · 1,180 mi to go');
    setLine(p, 'Loaded · 5 h 20 min');
    expect(p.textContent).toBe('Loaded · 5 h 20 min');
    expect(p.querySelector('b')).toBeNull();
    expect(p.classList.contains('td-line-split')).toBe(false);
  });
});
