// Sample data for the public site before the bot is connected: a made-up bot state run through the same model as the
// real one, so the preview shows exactly how bot data will look. In memory only; nothing is sent or saved.
import { botModel, type BotState } from './botModel';
import { addDays, createMemoryApi, iso } from './memory';

const mmddyyyy = (isoDate: string): string => { const [y, m, d] = isoDate.split('-'); return `${m}-${d}-${y} 14:00`; };

export function sampleBotState(today: string): BotState {
  const start = addDays(today, -3);
  return {
    settings: { mpg: 8.5, fuel: 4.3, share: 12, rate: 0.09, dep: 250, cap: 2500, paid: 750,
      fixed: [['Insurance', 350, 1], ['Trailer rental', 300, 1], ['Truck rental (leasing)', 1250, 1], ['ELD, IFTA, other', 115, 0]] },
    week: { days: 7, depositOn: true, loads: [
      { loadNo: 'S-1051', broker: 'Sample Broker C', miles: 820, rate: 2100, from: '30301', to: '75201', pu: mmddyyyy(start), del: mmddyyyy(addDays(start, 1)) },
      { loadNo: 'S-1052', broker: 'Sample Broker B', miles: 800, rate: null, from: '75201', to: '80266', pu: mmddyyyy(addDays(start, 2)), del: mmddyyyy(addDays(start, 3)) },
    ] },
    history: [
      { date: addDays(start, -15), loads: 3, miles: 2050, gross: 5150, net: 1102.4 },
      { date: addDays(start, -8), loads: 2, miles: 1610, gross: 4300, net: 845.15 },
      { date: addDays(start, -1), loads: 3, miles: 1820, gross: 4900, net: 1210.55 },
    ],
  };
}

export function createDemoApi(today = iso(new Date())) {
  const model = botModel(sampleBotState(today), today);
  return createMemoryApi(async () => model);
}
