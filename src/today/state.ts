// What the Today page shows for the bot's state (logged out, loading, failed, ready). Pure, so it is unit-tested.
import type { LoadsStatus } from '../loads/service';
import type { AttentionItem } from './attention';

export type TodayView = 'login' | 'loading' | 'error' | 'ready';

/**
 * Logged out → 'login' (Today's loads come from the Money page's login); saved loads → 'ready' (a failed later read only
 * warns); a failed first read → 'error'; the bot answered with none → 'ready' (an empty Today); else 'loading'.
 */
export function todayView(st: Pick<LoadsStatus, 'phase' | 'loggedIn' | 'readAt'>, loadCount: number): TodayView {
  if (!st.loggedIn) return 'login';
  if (loadCount > 0) return 'ready';
  if (st.phase === 'error') return 'error';
  return st.phase === 'updated' || st.readAt !== null ? 'ready' : 'loading';
}

/** The toast for a failed read (shown once per visit while Today is open). */
export function failureToast(st: Pick<LoadsStatus, 'text'>, loadCount: number): string {
  return loadCount > 0 ? 'Could not update your loads. Showing what is saved.' : `Could not read your loads. ${st.text}`.trim();
}

/** Where an attention row leads: the load's Trip screen, the pay week whose statement differs, or a source under Weeks → Data. */
export type AttentionTarget = { kind: 'load'; id: string } | { kind: 'week'; monday: string } | { kind: 'data'; item: 'fillups' | 'days' } | null;
export function attentionTarget(it: AttentionItem): AttentionTarget {
  if (it.kind === 'statement') return it.weekKey ? { kind: 'week', monday: it.weekKey } : null;
  if (it.kind === 'fillup-miles') return { kind: 'data', item: 'fillups' };
  if (it.kind === 'no-recording') return { kind: 'data', item: 'days' };
  return it.loadId ? { kind: 'load', id: it.loadId } : null;
}
