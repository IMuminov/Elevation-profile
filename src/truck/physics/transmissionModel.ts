import { DRIVETRAIN, TRUCK } from '../config';
import { availablePowerW, rpmInWindow, rpmToRadPerS, scaledCurve } from './engineModel';
import type { TruckProfile } from './profile';
import { M_PER_MILE } from './units';

export interface Gear {
  gear: number;
  /** Effective overall ratio: engine revolutions per wheel revolution (includes axle). */
  ratio: number;
  /** observed = derived from the user's RPM observations; approximate = assumed ratio set. */
  source: 'observed' | 'approximate';
}

export interface Drivetrain {
  tireRevPerMile: number;
  gears: readonly Gear[];
  /** True when lower gears are missing: power-limited behaviour, reduced fidelity. */
  reducedFidelity: boolean;
}

export const wheelRpm = (speedMps: number, tireRevPerMile: number): number =>
  (speedMps * tireRevPerMile * 60) / M_PER_MILE;
/** Rolling radius (m) implied by tire revolutions per mile. */
export const rollingRadiusM = (tireRevPerMile: number): number => M_PER_MILE / (2 * Math.PI * tireRevPerMile);
export const engineRpm = (speedMps: number, ratio: number, tireRevPerMile: number): number =>
  wheelRpm(speedMps, tireRevPerMile) * ratio;

/** Observed ratios: rpm per mph = ratio × revPerMile / 60, inverted. 12th and 11th only. */
export function observedGears(tireRevPerMile: number = TRUCK.priors.tireRevPerMile): Gear[] {
  const k = tireRevPerMile / 60;
  return [
    { gear: 12, ratio: TRUCK.rpmPerMph.gear12 / k, source: 'observed' },
    { gear: 11, ratio: TRUCK.rpmPerMph.gear11 / k, source: 'observed' },
  ];
}

/** Full 12-speed set: observed 12th/11th plus an explicitly APPROXIMATE lower ratio set. */
export function approximateGears(tireRevPerMile: number = TRUCK.priors.tireRevPerMile): Gear[] {
  const gears = observedGears(tireRevPerMile);
  let ratio = (gears[1] as Gear).ratio;
  DRIVETRAIN.lowerGearSteps.forEach((step, i) => {
    ratio *= step;
    gears.push({ gear: 10 - i, ratio, source: 'approximate' });
  });
  return gears;
}

export function defaultDrivetrain(opts: { observedOnly?: boolean; tireRevPerMile?: number } = {}): Drivetrain {
  const rev = opts.tireRevPerMile ?? TRUCK.priors.tireRevPerMile;
  return opts.observedOnly
    ? { tireRevPerMile: rev, gears: observedGears(rev), reducedFidelity: true }
    : { tireRevPerMile: rev, gears: approximateGears(rev), reducedFidelity: false };
}

const hasLaunchGear = (dt: Drivetrain): boolean => dt.gears.some((g) => g.gear === 1);
const isLowest = (dt: Drivetrain, g: Gear): boolean => dt.gears.every((o) => o.ratio <= g.ratio);

export interface Tractive {
  rpm: number;
  forceN: number;
  /** True when the power-limited fallback replaced a real gear (reduced fidelity). */
  fallback: boolean;
  /** True when engine speed is inside the preferred window (or slipping at launch in the lowest gear). */
  inWindow: boolean;
}

/**
 * Wheel force available in `gear` at `speedMps`: F = η·(P_engine(rpm) − aux)·ratio/(ω·r), which equals η·T·ratio/r
 * below rated power. In the launch gear engine speed is held at launchRpm while the clutch slips, so the force is
 * finite at v = 0. Without a launch gear, speeds too low for every gear use the power-limited fallback.
 */
export function tractiveForce(dt: Drivetrain, profile: TruckProfile, gear: Gear, speedMps: number): Tractive {
  const v = Math.max(0, Number.isFinite(speedMps) ? speedMps : 0);
  const rpm = engineRpm(v, gear.ratio, dt.tireRevPerMile);
  const launch = hasLaunchGear(dt);
  const slip = launch && isLowest(dt, gear) && rpm < DRIVETRAIN.launchRpm;
  const rpmEff = slip ? DRIVETRAIN.launchRpm : rpm;
  const pNet = Math.max(0, availablePowerW(rpmEff, profile.ratedPowerW, scaledCurve(profile.torqueScale)) - profile.auxPowerW);
  if (!launch && rpm < DRIVETRAIN.minRpm) {
    const f = (profile.drivetrainEfficiency * pNet) / Math.max(v, DRIVETRAIN.fallbackMinSpeedMps);
    return { rpm, forceN: f, fallback: true, inWindow: false };
  }
  const omega = rpmToRadPerS(rpmEff);
  const forceN = (profile.drivetrainEfficiency * pNet * gear.ratio) / (omega * rollingRadiusM(dt.tireRevPerMile));
  return { rpm: rpmEff, forceN, fallback: false, inWindow: slip || rpmInWindow(rpm) };
}

export interface GearChoiceInput {
  speedMps: number;
  /** Force needed to hold / follow the target (N); ≤ 0 means no propulsion needed. */
  requiredForceN: number;
  currentGear: number;
  /** Seconds since the last shift. */
  dwellS: number;
  /** Estimated conditions once torque resumes after a shift. */
  postShift?: { speedMps: number; requiredForceN: number };
}

export interface GearChoice {
  gear: Gear;
  shifted: boolean;
}

/** In the power-limited branch keep the current gear if it delivers at least this fraction of the best force. */
const HOLD_FORCE_FRACTION = 0.9;

/**
 * Gear selection with hysteresis: keep the current gear while its RPM is inside the window and it keeps a small
 * reserve (downshiftReserve); upshift only when the higher gear would still have upshiftReserve and land
 * upshiftRpmMargin above minRpm, and only after minDwellS; otherwise downshift to the highest gear with a healthy
 * reserve (or the strongest in-window gear when none has). Downshifts needed for RPM/force are never delayed.
 */
export function chooseGear(dt: Drivetrain, profile: TruckProfile, i: GearChoiceInput): GearChoice {
  const sorted = [...dt.gears].sort((a, b) => a.gear - b.gear);
  const cur = sorted.find((g) => g.gear === i.currentGear) ?? (sorted[sorted.length - 1] as Gear);
  const req = Math.max(0, i.requiredForceN);
  const force = (g: Gear): Tractive => tractiveForce(dt, profile, g, i.speedMps);
  const reserveOk = (g: Gear, r: number): boolean => force(g).forceN >= req * (1 + r);
  const winOk = (g: Gear, margin: number): boolean => {
    const t = force(g);
    if (t.fallback) return true;
    return t.inWindow && (t.rpm >= DRIVETRAIN.minRpm + margin || isLowest(dt, g));
  };
  const upshiftOk = (g: Gear): boolean => {
    if (!winOk(g, DRIVETRAIN.upshiftRpmMargin) || !reserveOk(g, DRIVETRAIN.upshiftReserve)) return false;
    if (!i.postShift) return true;
    const after = tractiveForce(dt, profile, g, i.postShift.speedMps);
    return (after.inWindow || after.fallback) &&
      after.forceN >= i.postShift.requiredForceN * (1 + DRIVETRAIN.downshiftReserve);
  };
  const curT = force(cur);
  const curKeep = (curT.inWindow || curT.fallback) && reserveOk(cur, DRIVETRAIN.downshiftReserve);
  if (curKeep) {
    if (i.dwellS >= DRIVETRAIN.minDwellS) {
      for (let k = sorted.length - 1; k > sorted.indexOf(cur); k--) {
        const g = sorted[k] as Gear;
        if (upshiftOk(g)) {
          return { gear: g, shifted: true };
        }
      }
    }
    return { gear: cur, shifted: false };
  }
  const good = [...sorted].reverse().find((g) => g.gear > cur.gear ? upshiftOk(g) : winOk(g, 0) && reserveOk(g, DRIVETRAIN.upshiftReserve));
  if (good) return { gear: good, shifted: good.gear !== cur.gear };
  const inWin = sorted.filter((g) => winOk(g, 0));
  const pool = inWin.length > 0 ? inWin : sorted;
  const best = pool.reduce((a, b) => (force(b).forceN > force(a).forceN ? b : a));
  // Demand exceeds every gear (hard acceleration): do not hunt. Each shift interrupts torque, so keep the current
  // in-window gear until its dwell has elapsed or it is clearly weaker than the best one.
  if (best.gear !== cur.gear && winOk(cur, 0) && !curT.fallback) {
    if (i.dwellS < DRIVETRAIN.minDwellS || curT.forceN >= HOLD_FORCE_FRACTION * force(best).forceN) {
      return { gear: cur, shifted: false };
    }
  }
  return { gear: best, shifted: best.gear !== cur.gear };
}
