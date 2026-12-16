import { loadAuth, telegramUserId } from '../loads/auth';

/** Only unambiguous account identities enable persisted predictions. Device-token accounts are not attributed
 * until the application can supply a stable, non-secret owner ID. */
export function historyScope(): string | null {
  const auth = loadAuth();
  return auth ? telegramUserId(auth) : null;
}
