// High tilts, up to 90°: MapLibre keeps the point the camera looks at on the ground, so as the tilt nears the horizon
// the camera sinks to ground level and into the hills. Past about 72° this raises that point into the air (the camera
// rides along), keeping the camera at least CAMERA_MIN_HEIGHT_SHARE of its distance above the ground, like a drone
// hovering and looking out. Below that tilt the point is on the ground as usual.
import type { Map as MlMap } from 'maplibre-gl';
import { CAMERA_MIN_HEIGHT_SHARE } from '../config';

/** Height (m) to raise the looked-at point so the camera is at least `share` × `distM` above it (pure). */
export function liftFor(pitchDeg: number, distM: number, share = CAMERA_MIN_HEIGHT_SHARE): number {
  const height = Math.cos((pitchDeg * Math.PI) / 180) * distM; // camera height above the looked-at point
  return Math.max(0, share * distM - height);
}

/** Camera-to-centre distance in metres at the map's centre. */
function cameraDistanceM(map: MlMap): number {
  const h = map.getContainer().clientHeight || 1;
  const fov = (map.getVerticalFieldOfView() * Math.PI) / 180;
  const px = (0.5 * h) / Math.tan(fov / 2);
  const lat = map.getCenter().lat;
  const mPerPx = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
  return px * mPerPx;
}

/**
 * Camera options for a tilt: with the looked-at point already raised when the tilt needs it. Raising it in the same
 * move matters: MapLibre pulls back a tilt that would put the camera under the terrain before any later fix-up.
 */
export function liftedCamera(map: MlMap, pitch: number): { pitch: number; elevation?: number } {
  const lift = map.getTerrain() ? liftFor(pitch, cameraDistanceM(map)) : 0;
  const ground = lift > 0 ? map.queryTerrainElevation(map.getCenter()) : null;
  if (ground == null) return { pitch };
  if (map.getCenterClampedToGround()) map.setCenterClampedToGround(false);
  return { pitch, elevation: ground + lift };
}

/** Tilt the camera now (the tilt slider), lifting it at high tilts. */
export function tiltTo(map: MlMap, pitch: number): void {
  map.jumpTo(liftedCamera(map, pitch));
}

export function mountCameraLift(map: MlMap): void {
  let raf = 0;
  const apply = () => {
    raf = 0;
    if (!map.getTerrain()) {
      if (!map.getCenterClampedToGround()) map.setCenterClampedToGround(true);
      return;
    }
    const lift = liftFor(map.getPitch(), cameraDistanceM(map));
    if (lift <= 0) {
      if (!map.getCenterClampedToGround()) map.setCenterClampedToGround(true);
      return;
    }
    const ground = map.queryTerrainElevation(map.getCenter());
    if (ground == null) return;
    const want = ground + lift;
    if (map.getCenterClampedToGround()) map.setCenterClampedToGround(false);
    if (Math.abs(map.getCenterElevation() - want) > 1) map.setCenterElevation(want);
  };
  map.on('move', () => { if (!raf) raf = requestAnimationFrame(apply); });
  map.on('terrain', () => { if (!raf) raf = requestAnimationFrame(apply); });
}
