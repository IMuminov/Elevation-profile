import '../styles/finance.css';
import type { Store } from '../state/store';
import type { TruckApp } from '../truck/ui/mount';
import { createFinancePage } from './ui/page';

export interface FinanceApp { open(): void; close(): void }

let instance: FinanceApp | null = null;

/** Lazy chunk. The page is only hidden when closed, so the map, active route and Truck page keep running underneath. */
export function mountFinance(app: HTMLElement, store: Store, getTruck: () => Promise<TruckApp>): FinanceApp {
  if (instance) return instance;
  const page = createFinancePage({ store, getTruck, onClose: () => api.close() });
  app.append(page.el);
  const api: FinanceApp = {
    open() { app.classList.add('finance-open'); page.open(); },
    close() { app.classList.remove('finance-open'); page.close(); window.dispatchEvent(new Event('ep:layout')); },
  };
  instance = api;
  return api;
}
