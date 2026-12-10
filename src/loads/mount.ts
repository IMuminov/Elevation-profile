import '../styles/finance.css';
import '../styles/loads.css';
import { createLoadsPage } from './page';

export interface LoadsApp { open(): void; close(): void }

let instance: LoadsApp | null = null;

/** Lazy chunk for the Loads tab. Only hidden when another tab is shown, so the map keeps running underneath. */
export function mountLoads(app: HTMLElement): LoadsApp {
  if (instance) return instance;
  const api: LoadsApp = {
    open() { page.open(); },
    close() { page.close(); },
  };
  const page = createLoadsPage();
  app.append(page.el);
  instance = api;
  return api;
}
