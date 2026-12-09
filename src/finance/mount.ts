import '../styles/finance.css';
import type { Store } from '../state/store';
import type { TruckApp } from '../truck/ui/mount';
import { useFinanceSource } from './api';
import { createBotApi, loadBotConnection, saveBotConnection, type BotConnection } from './botSource';
import { createDemoApi } from './demo';
import { createFinancePage, type FinanceMode, type FinancePage } from './ui/page';

export interface FinanceApp { open(): void; close(): void }

let instance: FinanceApp | null = null;

/**
 * Lazy chunk. The page is only hidden when closed, so the map, active route and Truck page keep running underneath.
 * Modes: 'live' (owner hostname, Finance API), 'bot' (reads the Telegram bot's stored data), 'preview' (sample data).
 */
export function mountFinance(app: HTMLElement, store: Store, getTruck: () => Promise<TruckApp>, initial: FinanceMode): FinanceApp {
  if (instance) return instance;
  let page: FinancePage | null = null;
  let isOpen = false;
  const build = (mode: FinanceMode, conn: BotConnection | null = loadBotConnection()): void => {
    page?.close();
    page?.el.remove();
    if (mode === 'bot' && conn) useFinanceSource(createBotApi(conn));
    else if (mode !== 'live') { mode = 'preview'; useFinanceSource(createDemoApi()); }
    page = createFinancePage({
      store, getTruck, mode, botUrl: conn?.url ?? null, onClose: () => api.close(),
      onConnect: (c) => { saveBotConnection(c); build('bot', c); },
      onDisconnect: () => { saveBotConnection(null); build('preview', null); },
    });
    app.append(page.el);
    if (isOpen) page.open();
  };
  const api: FinanceApp = {
    open() { isOpen = true; app.classList.add('finance-open'); page?.open(); },
    close() { isOpen = false; app.classList.remove('finance-open'); page?.close(); window.dispatchEvent(new Event('ep:layout')); },
  };
  build(initial);
  instance = api;
  return api;
}
