import { describe, expect, it } from 'vitest';
import { isPhoneScreen } from '../../src/ui/compact';

describe('isPhoneScreen', () => {
  it('treats a touch screen with a phone-sized short side as a phone in either orientation', () => {
    expect(isPhoneScreen(393, 852, 5)).toBe(true);
    expect(isPhoneScreen(852, 393, 5)).toBe(true);
    expect(isPhoneScreen(440, 956, 5)).toBe(true);
  });
  it('leaves tablets and desktops alone', () => {
    expect(isPhoneScreen(744, 1133, 5)).toBe(false); // smallest iPad
    expect(isPhoneScreen(1180, 820, 5)).toBe(false);
    expect(isPhoneScreen(393, 852, 0)).toBe(false); // no touch: a narrow desktop window is decided by its width
    expect(isPhoneScreen(0, 0, 5)).toBe(false);
  });
});
