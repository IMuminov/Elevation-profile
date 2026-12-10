import { describe, expect, it } from 'vitest';
import { authHeader, fromLocation, fromWidget } from '../../../src/loads/auth';
import { loadLines } from '../../../src/loads/format';
import type { Load } from '../../../src/loads/api';

describe('Telegram login on this device', () => {
  it('passes the login button data on unchanged (base64url JSON)', () => {
    const u = { id: 42, first_name: 'Ĵ', auth_date: 1765000000, hash: 'ab' };
    const a = fromWidget(u)!;
    expect(a.kind).toBe('tg');
    const json = new TextDecoder().decode(Uint8Array.from(atob(a.value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
    expect(JSON.parse(json)).toEqual(u);
    expect(fromWidget({ id: 1 })).toBeNull();
  });
  it('reads the Mini App data Telegram puts after "#"', () => {
    const init = 'query_id=q&user=%7B%22id%22%3A42%7D&auth_date=1765000000&hash=abc';
    const a = fromLocation(`#tgWebAppData=${encodeURIComponent(init)}&tgWebAppVersion=8.0`)!;
    expect(a).toEqual({ kind: 'tma', value: init });
    expect(authHeader(a)).toBe(`tma ${init}`);
    expect(fromLocation('#tgWebAppVersion=8.0')).toBeNull();
    expect(fromLocation('')).toBeNull();
  });
});

describe('a load as plain text', () => {
  const base: Load = {
    id: 'T1', loadNo: 'T1', broker: 'MADE-UP FREIGHT', rate: null, weight: null, equipment: 'Dry Van', commodity: null,
    pickup: { when: '12-06-2026 asap', address: '100 TEST RD JERSEY CITY, NJ 07097', zip: '07097' },
    delivery: { when: '12/08/26 @ 21:00', address: null, zip: null },
    miles: { deadhead: 30, loaded: 870, total: 900 },
  };
  it('keeps dates and times as written and says what is missing', () => {
    expect(loadLines(base)).toEqual([
      'Pickup: 12-06-2026 asap — 100 TEST RD JERSEY CITY, NJ 07097',
      'Delivery: 12/08/26 @ 21:00',
      'Miles: 900 mi (loaded 870, deadhead 30)',
      'Rate: not set — reply to the bot with the rate',
      'Dry Van',
    ]);
    expect(loadLines({ ...base, rate: 2150.5, pickup: null, equipment: null })).toContain('Rate: $2,150.50');
    expect(loadLines({ ...base, pickup: null })[0]).toBe('Pickup: not in the message');
  });
});
