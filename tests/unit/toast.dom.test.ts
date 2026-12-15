// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { toast } from '../../src/ui/toast';

describe('toast', () => {
  it('the same message is shown once, not stacked; a different one is added', () => {
    toast('The fuel model could not be run.', { type: 'error' });
    toast('The fuel model could not be run.', { type: 'error' });
    toast('The fuel model could not be run.', { type: 'error' });
    toast('Something else.', { type: 'error' });
    expect([...document.querySelectorAll('.toast')].map((t) => t.textContent)).toEqual(['The fuel model could not be run.', 'Something else.']);
  });
});
