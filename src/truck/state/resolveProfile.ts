import { calibSignature, effectiveProfile } from '../../trip/calibLink';
import { sharedCalibStore, type CalibStore } from '../../trip/calibStore';
import { modelBasis } from '../../trip/tripModel';
import { profileFromSettings, type TruckSettings } from './truckSettings';
import { sharedSettings } from './sharedSettings';

/** All consumers share the same stable prior; calibration never trains on its fitted output. */
export function resolveProfile(settings: TruckSettings, calibration: CalibStore) {
  const { profile: prior, note } = profileFromSettings(settings);
  const effective = effectiveProfile(calibration, prior);
  const source = calibSignature(calibration, prior);
  return {
    prior, effective,
    source: source === 'priors' ? 'prior' as const : 'calibrated' as const,
    signature: `${modelBasis(prior)}|${source}|${effective.massKg}`,
    fallbackReason: note ?? (calibration.get().enabled && source === 'priors' ? 'No eligible calibration for this profile.' : null),
  };
}

export const resolveSharedProfile = () => resolveProfile(sharedSettings().get(), sharedCalibStore());
