import '../styles/finance.css';
import type { Store } from '../state/store';
import type { TruckApp } from '../truck/ui/mount';
import { useFinanceSource } from './api';
import { createDemoApi } from './demo';
import { createFinancePage } from './ui/page';

export interface FinanceApp { open(): void; close(): void }

let instance: FinanceApp | null = null;

/** Lazy chunk. The page is only hidden when closed, so the map, active route and Truck page keep running underneath. */
export function mountFinance(app: HTMLElement, store: Store, getTruck: () => Promise<TruckApp>, preview = false): FinanceApp {
  if (instance) return instance;
  if (preview) useFinanceSource(createDemoApi());
  const page = createFinancePage({ store, getTruck, preview, onClose: () => api.close() });
  app.append(page.el);
  const api: FinanceApp = {
    open() { app.classList.add('finance-open'); page.open(); },
    close() { app.classList.remove('finance-open'); page.close(); window.dispatchEvent(new Event('ep:layout')); },
  };
  instance = api;
  return api;
}
