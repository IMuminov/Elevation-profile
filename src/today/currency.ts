// The currency button in Today's top bar, next to Settings: one tap switches the live counters between US dollars and
// Uzbek sum (kept on this device). It shows the currency in use; it is hidden while no live money is on the page.
import { FX } from '../config';
import type { FxService } from '../money/fx';
import { h } from '../ui/dom';
import { toast } from '../ui/toast';
import type { Currency } from './counters';

export interface CurrencyChoice {
  current(): Currency;
  /** The one button (the page puts it in its top bar). */
  readonly button: HTMLButtonElement;
}

/** The event that keeps every currency button of the app in step. */
const SYNC = 'ep:currency';

// the name starts with what the button shows ("$ UZS")
const labelOf = (uzs: boolean): string => uzs ? '$ UZS: money in Uzbek sum. Show dollars' : '$ UZS: money in dollars. Show Uzbek sum';

export function createCurrencyChoice(fx: Pick<FxService, 'get' | 'refresh'>, onChange: () => void): CurrencyChoice {
  let inUzs = (() => { try { return localStorage.getItem(FX.currencyKey) === 'uzs'; } catch { return false; } })();
  // "$ | UZS": the one in use on a white pill (design "Calm with a terrain line", owner 2026-12-17)
  const usd = h('span', { class: 'td-cur-seg' }, '$'), uzs = h('span', { class: 'td-cur-seg' }, 'UZS');
  const button = h('button', { type: 'button', class: 'td-cur', 'data-fkey': 'currency' }, h('span', { class: 'td-cur-pill' }, usd, uzs));
  const draw = (): void => {
    usd.dataset.on = String(!inUzs); uzs.dataset.on = String(inUzs);
    button.setAttribute('aria-pressed', String(inUzs));
    button.dataset.cur = inUzs ? 'uzs' : 'usd';
    button.setAttribute('aria-label', labelOf(inUzs));
  };
  const apply = (v: boolean): void => { inUzs = v; draw(); onChange(); };
  draw();
  // Today and Weeks each have the button: a tap on one switches the other too
  window.addEventListener(SYNC, (e) => { const v = (e as CustomEvent<boolean>).detail; if (v !== inUzs) apply(v); });
  button.addEventListener('click', () => {
    apply(!inUzs);
    try { localStorage.setItem(FX.currencyKey, inUzs ? 'uzs' : 'usd'); } catch { /* private mode: the choice lasts until reload */ }
    window.dispatchEvent(new CustomEvent<boolean>(SYNC, { detail: inUzs }));
    if (inUzs && !fx.get()) {
      void fx.refresh(true).then((r) => {
        if (r) return;
        toast('The dollar to sum rate could not load. Showing dollars.', { type: 'error' });
        apply(false);
      });
    }
  });
  return {
    button,
    current() {
      const rate = fx.get();
      return inUzs && rate ? { kind: 'uzs', rate } : { kind: 'usd' };
    },
  };
}
