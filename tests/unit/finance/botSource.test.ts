import { describe, expect, it } from 'vitest';
import { FINANCE } from '../../../src/config';
import { normalizeBotUrl, parseBotLink, unreachableMessage } from '../../../src/finance/botSource';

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

describe('bot link from Telegram (/website)', () => {
  const tok = 'ab'.repeat(24);
  it('reads the bot address and token after "#"', () => {
    expect(parseBotLink(`#bot=${encodeURIComponent('https://weekly-net.x.workers.dev')}&token=${tok}`)).toEqual({ url: 'https://weekly-net.x.workers.dev', token: tok });
  });
  it('refuses incomplete or unsafe links', () => {
    expect(parseBotLink(`#token=${tok}`)).toBeNull();
    expect(parseBotLink(`#bot=${encodeURIComponent('http://weekly-net.x.workers.dev')}&token=${tok}`)).toBeNull();
    expect(parseBotLink(`#bot=${encodeURIComponent('https://weekly-net.x.workers.dev')}&token=short`)).toBeNull();
    expect(parseBotLink('')).toBeNull();
  });
});
