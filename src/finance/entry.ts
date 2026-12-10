// The Finance button. On the owner hostname the Finance API is here ('live'); everywhere else (GitHub Pages) the button
// shows the loads saved by the Telegram load-board bot ('loads', src/loads).
import { financeApi } from './api';

let available: Promise<boolean> | null = null;
export const financeAvailable = (): Promise<boolean> => (available ??= financeApi.available());

export async function resolveFinanceEntry(): Promise<'live' | 'loads'> {
  return (await financeAvailable()) ? 'live' : 'loads';
}
