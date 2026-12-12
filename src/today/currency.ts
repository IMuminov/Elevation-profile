// The $ / UZS switch in the live card: which currency the live counters show (kept on this device).
import { FX } from '../config';
import type { FxService } from '../money/fx';
import { h } from '../ui/dom';
import { toast } from '../ui/toast';
import type { Currency } from './counters';

export interface CurrencyChoice {
  current(): Currency;
  /** A new switch (the live card is rebuilt when the load changes); every switch shows the same choice. */
  button(): HTMLButtonElement;
}

export function createCurrencyChoice(fx: Pick<FxService, 'get' | 'refresh'>, onChange: () => void): CurrencyChoice {
  let inUzs = (() => { try { return localStorage.getItem(FX.currencyKey) === 'uzs'; } catch { return false; } })();
  const buttons = new Set<HTMLButtonElement>();
  const apply = (v: boolean): void => {
    inUzs = v;
    for (const b of buttons) {
      if (b.isConnected) b.setAttribute('aria-pressed', String(v));
      else buttons.delete(b);
    }
    onChange();
  };
  return {
    current() {
      const rate = fx.get();
      return inUzs && rate ? { kind: 'uzs', rate } : { kind: 'usd' };
    },
    button() {
      const btn = h('button', { type: 'button', class: 'td-cur', 'data-fkey': 'currency', 'aria-label': '$ UZS: show the money in Uzbek sum', 'aria-pressed': String(inUzs) },
        h('span', { class: 'td-cur-usd', 'aria-hidden': 'true' }, '$'), h('span', { class: 'td-cur-uzs', 'aria-hidden': 'true' }, 'UZS'));
      buttons.add(btn);
      btn.addEventListener('click', () => {
        apply(!inUzs);
        try { localStorage.setItem(FX.currencyKey, inUzs ? 'uzs' : 'usd'); } catch { /* private mode: the choice lasts until reload */ }
        if (inUzs && !fx.get()) {
          void fx.refresh(true).then((r) => {
            if (r) return;
            toast('The dollar to UZS rate could not load. Showing dollars.', { type: 'error' });
            apply(false);
          });
        }
      });
      return btn;
    },
  };
}
