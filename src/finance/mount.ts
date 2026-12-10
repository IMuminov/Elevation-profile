import '../styles/finance.css';
import type { Store } from '../state/store';
import type { TruckApp } from '../truck/ui/mount';
import { createFinancePage, type FinancePage } from './ui/page';

export interface FinanceApp { open(): void; close(): void }

let instance: FinanceApp | null = null;

/**
 * Lazy chunk. The page is only hidden when closed, so the map, active route and Truck page keep running underneath.
 * Only on the owner hostname, where the Finance API is.
 */
export function mountFinance(app: HTMLElement, store: Store, getTruck: () => Promise<TruckApp>): FinanceApp {
  if (instance) return instance;
  let page: FinancePage | null = null;
  let isOpen = false;
  const build = (): void => {
    page = createFinancePage({ store, getTruck, onClose: () => api.close() });
    app.append(page.el);
    if (isOpen) page.open();
  };
  const api: FinanceApp = {
    open() { isOpen = true; app.classList.add('finance-open'); page?.open(); },
    close() { isOpen = false; app.classList.remove('finance-open'); page?.close(); window.dispatchEvent(new Event('ep:layout')); },
  };
  build();
  instance = api;
  return api;
}
