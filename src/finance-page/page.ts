import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { createTitledPage } from '../ui/titledPage';

export interface FinancePageDeps {
  showSettings(): void;
}

/** The Finance page (money: Week · Month · Costs). Part 1 ships the empty shell; Part 3 fills it. Not `src/finance/`: that is the legacy Finance API mode. */
export function mountFinancePage(app: HTMLElement, deps: FinancePageDeps): { open(): void; close(): void } {
  const gear = h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': 'Settings', onclick: deps.showSettings }, icon('settings', 22));
  const page = createTitledPage({ page: 'finance', title: 'Finance', actions: [gear] });
  page.content.append(h('p', { class: 'ns-note' }, 'Coming next: your week, your month and your costs, in one place.'));
  app.append(page.el);
  return page;
}
