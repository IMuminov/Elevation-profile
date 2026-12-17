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

const SUM = 'soʻm';
const labelOf = (uzs: boolean): string => uzs ? 'Money in Uzbek sum. Show dollars' : 'Money in dollars. Show Uzbek sum';

export function createCurrencyChoice(fx: Pick<FxService, 'get' | 'refresh'>, onChange: () => void): CurrencyChoice {
  let inUzs = (() => { try { return localStorage.getItem(FX.currencyKey) === 'uzs'; } catch { return false; } })();
  const button = h('button', { type: 'button', class: 'td-cur', 'data-fkey': 'currency' });
  const draw = (): void => {
    button.textContent = inUzs ? SUM : '$';
    button.dataset.cur = inUzs ? 'uzs' : 'usd';
    button.setAttribute('aria-label', labelOf(inUzs));
  };
  const apply = (v: boolean): void => { inUzs = v; draw(); onChange(); };
  draw();
  button.addEventListener('click', () => {
    apply(!inUzs);
    try { localStorage.setItem(FX.currencyKey, inUzs ? 'uzs' : 'usd'); } catch { /* private mode: the choice lasts until reload */ }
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
