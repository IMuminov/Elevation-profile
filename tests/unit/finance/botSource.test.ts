import { describe, expect, it } from 'vitest';
import { FINANCE } from '../../../src/config';
import { normalizeBotUrl, unreachableMessage } from '../../../src/finance/botSource';

describe('bot address', () => {
  it('defaults to the Worker that exists (weekly-net)', () => {
    expect(FINANCE.botDefaultUrl).toBe('https://weekly-net.imuminov1-618.workers.dev');
    expect(normalizeBotUrl(`${FINANCE.botDefaultUrl}/status `)).toBe(FINANCE.botDefaultUrl);
  });
  it('names the right address when another one cannot be reached', () => {
    const m = unreachableMessage('https://load-profit-bot.imuminov1-618.workers.dev');
    expect(m).toContain('https://load-profit-bot.imuminov1-618.workers.dev');
    expect(m).toContain(FINANCE.botDefaultUrl);
    expect(unreachableMessage(FINANCE.botDefaultUrl)).not.toContain('load-profit-bot');
  });
});
