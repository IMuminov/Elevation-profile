// Immersive view's tilt button: the next camera pitch from the current one (pure; src/map/immersiveControl.ts).

/** Pitches within this many degrees of a stop count as that stop (the camera eases and rounds). */
const NEAR = 3;

/** The first stop above `pitch` (by more than NEAR), or the first stop once the last one is reached. */
export function nextTilt(pitch: number, stops: readonly number[]): number {
  if (stops.length === 0) return pitch;
  const sorted = [...stops].sort((a, b) => a - b);
  return sorted.find((s) => s > pitch + NEAR) ?? sorted[0]!;
}

/** Words for the tilt button's name: flat, tilted, or almost to the horizon. */
export function tiltLabel(pitch: number): string {
  if (pitch < NEAR) return 'flat';
  return `${Math.round(pitch)}°`;
}
