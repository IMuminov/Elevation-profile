// Settings: the words for the fuel model's state (pure, unit-tested).
export type FuelModelState = 'Calibrated' | 'Learning' | 'Off';

/** "Calibrated" when the fill-ups drive the estimates, "Learning" while it is on but not ready, else "Off". */
export function fuelModelState(active: boolean, enabled: boolean): FuelModelState {
  return active ? 'Calibrated' : enabled ? 'Learning' : 'Off';
}

/** The line under the title: what the fuel estimates are based on right now. */
export function settingsSummary(state: FuelModelState, good: number): string {
  if (state === 'Calibrated') return `Fuel model calibrated from ${good} fill-up${good === 1 ? '' : 's'}`;
  if (state === 'Learning') return 'Fuel model still learning from your fill-ups';
  return 'Fuel model: the standard truck';
}
