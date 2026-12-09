# Phase T04 — Engine, transmission and vehicle dynamics

Spec sections: §3 (RPM tables), §7, and the drivetrain bullets of §13. Read NOTES.md first and reuse the T03 physics
modules (no duplicate formulas).

## Steps
1. `engineModel.ts`: an explicitly approximate DD15-like torque curve (configurable points with a documented source or
   "approximate"), RPM bounds, P_available = min(rated, torque(rpm)·ω), and hp = lb-ft·rpm/5252.
2. `transmissionModel.ts`: effective overall ratios for 12th and 11th from the observed coefficients (wheel RPM =
   mph·rev/mi/60). Lower gears come from an explicitly approximate ratio set, with a power-limited fallback marked
   reduced fidelity. Gear selection uses required force, reserve, RPM window, hysteresis, minimum dwell and shift delay.
3. `vehicleDynamics.ts`: a step function (state: speed, gear, shift timer) → acceleration from tractive minus
   resistance force, achievable-power limiting, braking demand on descents (no regeneration, no claim of safe
   descent), and launch that is safe at low speed (no division by zero).
4. Tests: 65 and 70 mph in 12th, and 60 and 70 mph in 11th, reproduce the reported RPM within rounding; the 75 mph
   observation is flagged as an outlier and not fitted; RPM stays within bounds; no gear hunting on a constant grade;
   downshift on a steep climb; missing-ratio fallback; sustainable speed drops on +4/+6 % (power limited); transient
   deceleration is handled.

Gate: RPM and sustainable-speed tests pass, and `npm run check` is green.
