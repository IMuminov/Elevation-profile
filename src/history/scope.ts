import { loadAuth, telegramUserId } from '../loads/auth';
import { hashOf } from '../truck/simulation/simulationCache';

export interface Preferences {
  vehicle: string;
  trailer: string;
  enabled: boolean;
  resetAt?: Record<string, number>;
  assignments: Record<string, string>;
  hidden: string[];
  labels: Record<string, string>;
}
export function ownerKey(): string | null {
  const auth = loadAuth();
  if (!auth) return null;
  return auth.kind === 'dev' ? 'device-' + hashOf(auth.value) : telegramUserId(auth);
}
export function preferences(): Preferences {
  const defaults = {
    vehicle: 'Truck 1',
    trailer: 'Dry van',
    enabled: true,
    assignments: {},
    hidden: [],
    labels: {},
  };
  try {
    const p: Preferences = {
      ...defaults,
      ...JSON.parse(localStorage.getItem('history:' + ownerKey()) ?? '{}'),
    };
    return typeof p.vehicle === 'string' &&
      typeof p.trailer === 'string' &&
      typeof p.enabled === 'boolean' &&
      Array.isArray(p.hidden) &&
      p.assignments &&
      p.labels
      ? p
      : defaults;
  } catch {
    return defaults;
  }
}
export function savePreferences(p: Preferences): void {
  const owner = ownerKey();
  if (owner) localStorage.setItem('history:' + owner, JSON.stringify(p));
}
export function historyScope(p = preferences()): string | null {
  const owner = ownerKey();
  if (!owner || !p.enabled) return null;
  return p.vehicle === 'Truck 1' && p.trailer === 'Dry van'
    ? owner
    : JSON.stringify([owner, p.vehicle, p.trailer]);
}
