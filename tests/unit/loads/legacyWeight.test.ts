import { expect, it } from 'vitest';
import { loadGrossLb } from '../../../src/loads/fuelRecord';
import { parseSettings } from '../../../src/truck/state/truckSettings';

it('prefers gross scale measurements and preserves rejected legacy inputs', () => {
  expect(loadGrossLb({ weight: '24000', scaleLbs: 64000 })).toEqual({ lb: 64000, assumed: false });
  const raw = { weightLb: 55000, cruiseMph: 70, typicalMpg: 'bad', flatReference: true };
  const migrated = parseSettings(raw);
  expect(migrated.flatMeasurement).toBeNull();
  expect(parseSettings(migrated).rejectedReference).toMatchObject({ typicalMpg: 'bad' });
});
