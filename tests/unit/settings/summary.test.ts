import { describe, expect, it, vi } from 'vitest';
import { fuelModelState, settingsSummary } from '../../../src/settings-page/summary';
import { undoChange } from '../../../src/ui/undo';

describe('fuelModelState', () => {
  it('is Calibrated when the fill-ups drive the estimates, Learning while on but not ready, else Off', () => {
    expect(fuelModelState(true, true)).toBe('Calibrated');
    expect(fuelModelState(false, true)).toBe('Learning');
    expect(fuelModelState(false, false)).toBe('Off');
  });
});

describe('settingsSummary', () => {
  it('says what the fuel estimates are based on', () => {
    expect(settingsSummary('Calibrated', 6)).toBe('Fuel model calibrated from 6 fill-ups');
    expect(settingsSummary('Calibrated', 1)).toBe('Fuel model calibrated from 1 fill-up');
    expect(settingsSummary('Learning', 2)).toBe('Fuel model still learning from your fill-ups');
    expect(settingsSummary('Off', 0)).toBe('Fuel model: the standard truck');
  });
});

describe('undoChange', () => {
  it('drops a change that still waits out its hold, and leaves one already sent', async () => {
    const discard = vi.fn(async () => undefined);
    expect(await undoChange({ undoable: () => true, discard }, 'a')).toBe(true);
    expect(discard).toHaveBeenCalledWith('a');
    expect(await undoChange({ undoable: () => false, discard }, 'b')).toBe(false);
    expect(discard).toHaveBeenCalledTimes(1);
  });
});
