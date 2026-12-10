import '../styles/finance.css';
import '../styles/loads.css';
import { createLoadsPage } from './page';

export interface LoadsApp { open(): void; close(): void }

let instance: LoadsApp | null = null;

/** Lazy chunk, shown by the Finance button on GitHub Pages. Hidden when closed, so the map keeps running underneath. */
export function mountLoads(app: HTMLElement): LoadsApp {
  if (instance) return instance;
  const api: LoadsApp = {
    open() { app.classList.add('finance-open'); page.open(); },
    close() { app.classList.remove('finance-open'); page.close(); window.dispatchEvent(new Event('ep:layout')); },
  };
  const page = createLoadsPage({ onClose: () => api.close() });
  app.append(page.el);
  instance = api;
  return api;
}
