// Parts QA, QA-2 and QA-3: the toll panel prices the nationwide corridor fixtures (tests/fixtures/valhalla-qa.json, recorded
// 2026-12-15; tests/fixtures/valhalla-qa2.json, Tier 2, recorded 2026-12-16). All network is mocked; the tariffs are the app's own public/tolls files. Totals as summed by hand from
// the official schedules (docs/TOLLS.md "Corridor check"; tests/unit/tollQaCorridors.test.ts, tollQa2Corridors.test.ts).
import { expect, test, type Page } from '@playwright/test';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { fixture, mockMapNetwork, showMode, waitForProfile } from './helpers';

const cors = { 'access-control-allow-origin': '*' };
type Recorded = Record<string, TruckTrip & { locations: Array<{ lat: number; lon: number }> }>;
const trips: Record<string, Recorded> = {
  'valhalla-qa.json': (JSON.parse(fixture('valhalla-qa.json')) as { trips: Recorded }).trips,
  'valhalla-qa2.json': (JSON.parse(fixture('valhalla-qa2.json')) as { trips: Recorded }).trips,
  'valhalla-qa3.json': (JSON.parse(fixture('valhalla-qa3.json')) as { trips: Recorded }).trips,
};

// rates depend on the time of entry: leave Wednesday 2026-12-16 at 10:00 Eastern, as the unit test does
test.use({ timezoneId: 'America/New_York' });
test.skip(({ isMobile }) => isMobile, 'the toll figures are checked once, in the desktop project');

const CORRIDORS: Array<{ key: string; name: string; total: string; payment?: string; file?: string; unidentified?: number }> = [
  { key: 'nj-chicago', name: 'New Jersey → Chicago', total: '≈ $222' },
  { key: 'boston-nyc', name: 'Boston → New York', total: '$13' },
  { key: 'nyc-dc', name: 'New York → Washington', total: '$79' },
  { key: 'philly-pittsburgh', name: 'Philadelphia → Pittsburgh', total: '$156' },
  // I-94 / I-65 are free; central Indiana lies inside the midwest region since T2-F (RiverLink, Mackinac), so verified
  { key: 'chicago-indy', name: 'Chicago → Indianapolis', total: 'No tolls' },
  // the Kansas Turnpike by plate: $53.86 since it went cashless in September 2026 (tests/unit/tollQaCorridors.test.ts;
  // this line still had the 2022 cash chart's $37, which only applies to a trip before that)
  { key: 'kc-wichita', name: 'Kansas City → Wichita', total: '$54', payment: 'cash' },
  { key: 'okc-tulsa', name: 'Oklahoma City → Tulsa', total: '$44' },
  // Part QA-2 (Tier 2)
  { file: 'valhalla-qa2.json', key: 'dallas-houston', name: 'Dallas → Houston', total: 'No tolls' },
  { file: 'valhalla-qa2.json', key: 'plano-port-houston', name: 'Plano → Port Houston', total: '$17' },
  // via Skyline Plaza on SH 130 (the router keeps to I-35 otherwise)
  { file: 'valhalla-qa2.json', key: 'austin-sanantonio-sh130', name: 'Georgetown → San Antonio', total: '$104' },
  { file: 'valhalla-qa2.json', key: 'miami-orlando', name: 'Miami → Orlando', total: '$44' },
  { file: 'valhalla-qa2.json', key: 'oakland-sf', name: 'Oakland → San Francisco', total: '$31' },
  // the High Rise Bridge express-lane flag (trucks banned from the lane): "No charge" since QA-3's lane rule
  { file: 'valhalla-qa2.json', key: 'norfolk-richmond', name: 'Norfolk → Richmond', total: 'No tolls' },
  { file: 'valhalla-qa2.json', key: 'norfolk-portsmouth', name: 'Norfolk → Portsmouth', total: '$7' },
  // Part QA-3: two stops on the ICC still make one trip (3 → 19)
  { file: 'valhalla-qa3.json', key: 'icc-gaithersburg-laurel', name: 'Gaithersburg → Laurel', total: '≈ $16' },
];

async function mockCorridor(page: Page, trip: TruckTrip): Promise<void> {
  await mockMapNetwork(page);
  // every truck request (standard and toll-avoiding) gets the recorded route; the app drops the duplicate
  await page.route('**/valhalla1.openstreetmap.de/**', (r) => r.fulfill({ json: { trip }, headers: cors }));
  // a leg over the router's limit is split along an OSRM guide first: the recorded route's own line
  const guide = parseTrip(trip);
  await page.route('**/router.project-osrm.org/**', (r) =>
    r.fulfill({
      json: { code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: guide.coordinates }, distance: guide.distance, duration: guide.duration, legs: [] }] },
      headers: cors,
    }),
  );
  await page.route('**/gis1.dot.illinois.gov/**', (r) => r.fulfill({ status: 204, headers: cors }));
  await page.addInitScript(() => localStorage.setItem('ep:safety-ack', '1'));
}

for (const c of CORRIDORS) {
  test(`toll corridor: ${c.name} shows ${c.total}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.clock.install({ time: new Date('2026-12-15T15:00:00Z') });
    const trip = trips[c.file ?? 'valhalla-qa.json']![c.key]!;
    await mockCorridor(page, trip);
    await page.goto('/?map&debug');
    await page.waitForFunction(() => !!window.__store);
    const [a, b] = [trip.locations[0]!, trip.locations[trip.locations.length - 1]!];
    const vias = trip.locations.slice(1, -1);
    await page.evaluate(
      ([a, b, vias, name]) => {
        const s = window.__store!;
        const start = { id: 'a', lngLat: [a.lon, a.lat] as [number, number], label: name.split(' → ')[0]! };
        const end = { id: 'b', lngLat: [b.lon, b.lat] as [number, number], label: name.split(' → ')[1]! };
        const via = vias.map((v, i) => ({ id: `v${i}`, lngLat: [v.lon, v.lat] as [number, number], label: `Via ${i + 1}` }));
        s.set({ slots: { start, via, end }, waypoints: [start, ...via, end] });
      },
      [a, b, vias, c.name] as const,
    );
    await waitForProfile(page, 60_000);
    await showMode(page, 'route');
    const card = page.locator('.route-card');
    // the selected route's "Tolls on this route" row, priced
    const tolls = card.locator('.rc-rows .rc-row-tolls');
    await expect(tolls.locator('.ns-row-sub')).not.toHaveText('Pricing…', { timeout: 15_000 });
    const leave = card.getByLabel('Leave', { exact: true });
    await leave.fill('2026-12-16T10:00');
    await leave.dispatchEvent('change');
    // the payment is with the truck's settings, opened from the same card
    await card.getByRole('button', { name: /Truck, payment and fuel/ }).click();
    const settings = page.getByRole('dialog', { name: 'Truck, payment and fuel' });
    if (c.payment) await settings.getByLabel('Payment').selectOption(c.payment);
    await settings.getByRole('button', { name: 'Close' }).click();
    if (c.total === 'No tolls') await expect(tolls.locator('.ns-row-sub')).toHaveText('No tolls');
    else await expect(tolls.locator('.ns-row-v1')).toHaveText(c.total);
    // each charge is listed under "Tolls on this route"; nothing on the corridor is left unidentified (except where
    // the unit test explains it)
    await card.getByRole('button', { name: /Tolls on this route/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Tolls on this route' });
    await expect(sheet.locator('.toll-details')).toBeVisible();
    // (a free corridor can still list a stretch at "No charge", so only priced corridors must list something)
    if (c.total !== 'No tolls') expect(await sheet.locator('.toll-charge').count()).toBeGreaterThan(0);
    await expect(sheet.locator('.toll-charge.toll-unidentified')).toHaveCount(c.unidentified ?? 0);
  });
}
