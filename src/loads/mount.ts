import '../styles/finance.css';
import '../styles/loads.css';
import type { Fillup } from '../fuel/fillups';
import type { Load } from './api';
import { createLoadsPage, type LoadsDeps } from './page';

export interface LoadsApp { open(): void; close(): void; loads(): Promise<Load[]>; fillups(): Promise<Fillup[]> }

let instance: LoadsApp | null = null;

/** Lazy chunk for the Loads tab. Only hidden when another tab is shown, so the map keeps running underneath. */
export function mountLoads(app: HTMLElement, deps: LoadsDeps): LoadsApp {
  if (instance) return instance;
  const api: LoadsApp = {
    open() { page.open(); },
    close() { page.close(); },
    loads: () => page.ready(),
    fillups: () => page.fillups(),
  };
  const page = createLoadsPage(deps);
  app.append(page.el);
  instance = api;
  return api;
}
