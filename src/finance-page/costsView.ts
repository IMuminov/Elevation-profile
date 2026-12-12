// Money → Costs: the fixed weekly costs, the owner's own weekly rows, and the per-mile and per-load costs.
import { LOADS_UI, TRIP } from '../config';
import { FIXED_KEYS, FIXED_LABEL, isMileageRow, weeklyFixedTotal, type CostStore, type FixedKey } from '../money/costs';
import { usdCents, usdWhole } from '../money/summary';
import type { MileageRate } from '../money/settled';
import { h } from '../ui/dom';
import { hero } from '../ui/hero';
import { infoRow } from '../ui/infoSheet';
import { row, rowGroup } from '../ui/listRow';
import { openFormSheet } from './formSheet';

const newId = (): string => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** A row that opens a sheet; the row is the sheet's opener (focus returns to it). */
function sheetRow(o: Parameters<typeof row>[0], open: (opener: HTMLElement) => void): HTMLElement {
  const r: HTMLElement = row({ ...o, onClick: () => open(r) });
  return r;
}

/** `mileage`: the carrier's truck mileage rate from the newest statement, when there is one. */
export function costsView(store: CostStore, mileage: MileageRate | null = null): HTMLElement {
  const c = store.get();
  const total = weeklyFixedTotal(c, mileage !== null);
  const amountField = (label: string, value: number | null, hint: string) =>
    ({ id: 'amount', label, kind: 'usd' as const, value: value ? String(value) : '', hint });

  const fixedRow = (k: FixedKey) => sheetRow(
    { title: FIXED_LABEL[k], value: c.fixedWeekly[k] ? usdWhole(c.fixedWeekly[k]) : 'Add' },
    (opener) => openFormSheet({
      title: FIXED_LABEL[k], opener, fields: [amountField('Dollars per week', c.fixedWeekly[k], 'Counted for every day of the week.')],
      onSubmit: (v) => store.set({ ...c, fixedWeekly: { ...c.fixedWeekly, [k]: typeof v.amount === 'number' ? v.amount : 0 } }),
    }));
  const customRow = (x: { id: string; name: string; usdPerWeek: number }) => sheetRow(
    { title: x.name, value: usdWhole(x.usdPerWeek), subtitle: mileage && isMileageRow(x) ? 'not counted: charged per mile below' : undefined },
    (opener) => openFormSheet({
      title: x.name, opener,
      fields: [{ id: 'name', label: 'Name', kind: 'text', value: x.name, required: true }, amountField('Dollars per week', x.usdPerWeek, '')],
      onSubmit: (v) => store.set({ ...c, customWeekly: c.customWeekly.map((y) => (y.id === x.id ? { ...y, name: String(v.name), usdPerWeek: Number(v.amount ?? 0) } : y)) }),
      remove: { label: 'Remove this cost', onRemove: () => store.set({ ...c, customWeekly: c.customWeekly.filter((y) => y.id !== x.id) }) },
    }));
  const addRow = sheetRow({ title: 'Add a weekly cost', icon: 'plus' }, (opener) => openFormSheet({
    title: 'Add a weekly cost', opener, submitLabel: 'Add',
    fields: [{ id: 'name', label: 'Name', kind: 'text', required: true, hint: 'For example: ELD subscription' }, { id: 'amount', label: 'Dollars per week', kind: 'usd', required: true }],
    onSubmit: (v) => store.set({ ...c, customWeekly: [...c.customWeekly, { id: newId(), name: String(v.name), usdPerWeek: Number(v.amount ?? 0) }] }),
  }));

  const maint = sheetRow(
    { title: 'Maintenance reserve', subtitle: 'every mile driven', value: c.maintPerMile ? `${usdCents(c.maintPerMile)}/mi` : 'Add' },
    (opener) => openFormSheet({
      title: 'Maintenance reserve', opener, fields: [amountField('Dollars per mile', c.maintPerMile, 'Tires, oil, repairs: set aside per mile.')],
      onSubmit: (v) => store.set({ ...c, maintPerMile: typeof v.amount === 'number' ? v.amount : 0 }),
    }));
  const cut = row({ title: 'Company cut', subtitle: 'taken from every load', value: `${LOADS_UI.companyCutPercent}%` });
  const truckMileage = mileage ? row({ title: 'Truck mileage', subtitle: `every mile driven · from settlement ${mileage.settlementId}`, value: `${usdCents(mileage.perMi)}/mi` }) : null;
  const def = sheetRow(
    { title: 'DEF price', subtitle: c.defPerGal === null ? 'assumed until you enter it' : undefined, value: `${usdCents(c.defPerGal ?? TRIP.costs.defPerGalAssumed)}/gal` },
    (opener) => openFormSheet({
      title: 'DEF price', opener, fields: [amountField('Dollars per gallon', c.defPerGal, 'Leave empty to use the assumed price.')],
      onSubmit: (v) => store.set({ ...c, defPerGal: typeof v.amount === 'number' ? v.amount : null }),
    }));

  return h('div', { class: 'ns-costs' },
    hero({ caption: 'Fixed costs per week', value: usdWhole(total), sub: `${usdWhole(total / TRIP.costs.daysPerWeek)} a day` }),
    rowGroup([...FIXED_KEYS.map(fixedRow), ...c.customWeekly.map(customRow), addRow], { heading: 'Every week' }),
    rowGroup([maint, ...(truckMileage ? [truckMileage] : []), cut, def], { heading: 'Per mile and per load', note: 'Tolls are entered on each load. Everything here is saved on this device.' }),
    rowGroup([infoRow([`Weekly costs count in full for a past week and for the days so far this week. DEF is assumed at ${Math.round(TRIP.costs.defShareOfDiesel * 100)} % of the diesel gallons until you enter its price. Fixed costs entered here are shared over the days of the week, so the cost per mile is not complete until you enter them.`], 'How costs are counted')]));
}

/** The "Add a cost" sheet (Money's + button): a one-off cost on a date (today by default). */
export function openAddCost(costs: CostStore, opener: HTMLElement, today: string): void {
  openFormSheet({
    title: 'Add a cost', opener, submitLabel: 'Add',
    fields: [
      { id: 'name', label: 'What was it', kind: 'text', required: true, hint: 'For example: Tire repair, Lumper fee' },
      { id: 'amount', label: 'Amount ($)', kind: 'usd', required: true },
      { id: 'date', label: 'Date', kind: 'date', value: today },
    ],
    onSubmit: (v) => {
      const c = costs.get();
      costs.set({ ...c, oneOffs: [...c.oneOffs, { id: `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: String(v.name), usd: Number(v.amount ?? 0), date: String(v.date) }] });
    },
  });
}
