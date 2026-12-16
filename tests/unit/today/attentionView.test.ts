// @vitest-environment jsdom
// "Needs attention" is the last block on Today and collapsed until opened (owner, 2026-12-16). Made up.
import { describe, expect, it, vi } from 'vitest';
import type { AttentionItem } from '../../../src/today/attention';
import { attentionView } from '../../../src/today/view';

const item = (id: string): AttentionItem => ({ id, kind: 'no-tap', title: `Load ${id}`, detail: 'Delivered: no Delivered time given' });

describe('attentionView', () => {
  it('is collapsed, with the count in its title, and the rows inside', () => {
    const d = attentionView([item('a'), item('b')], () => undefined) as HTMLDetailsElement;
    expect(d.tagName).toBe('DETAILS');
    expect(d.open).toBe(false);
    expect(d.querySelector('summary')?.textContent).toBe('Needs attention (2)');
    expect(d.querySelectorAll('.ns-row')).toHaveLength(2);
  });
  it('with nothing to do: still collapsed, and says so inside', () => {
    const d = attentionView([], () => undefined) as HTMLDetailsElement;
    expect(d.open).toBe(false);
    expect(d.querySelector('summary')?.textContent).toBe('Needs attention');
    expect(d.textContent).toContain('Nothing needs attention.');
  });
  it('a row opens its item; once opened it stays open over a redraw', async () => {
    const open = vi.fn();
    const first = attentionView([item('a')], open) as HTMLDetailsElement;
    document.body.append(first);
    first.querySelector<HTMLElement>('.ns-row')!.click();
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
    first.open = true;
    first.dispatchEvent(new Event('toggle'));
    expect((attentionView([item('a'), item('b')], open) as HTMLDetailsElement).open).toBe(true);
    first.open = false;
    first.dispatchEvent(new Event('toggle'));
    expect((attentionView([item('a')], open) as HTMLDetailsElement).open).toBe(false);
  });
});
