import { describe, expect, it } from 'vitest';
import { parseAdams } from '../../scripts/tolls/ops/adams-avenue.mjs';
import { parseCommercial } from '../../scripts/tolls/ops/alabama.mjs';

// Text of the official pages, read 2026-12-16 (montgomeryexpressway.com/toll-rates; aaptoll.com).
const AL = `<h3>Commercial Vehicles</h3><table><tr><th>Axles</th><th>Rate</th></tr>
<tr><td>2</td><td>$4.00</td></tr><tr><td>3</td><td>$4.75</td></tr><tr><td>4</td><td>$5.50</td></tr>
<tr><td>5</td><td>$6.25</td></tr><tr><td>6</td><td>$7.00</td></tr>
<tr><td>More than 6</td><td>$7.00 + $0.75 for each additional axle</td></tr></table>`;
const UT = '<p>REGULAR VEHICLE $2.00 Per crossing for two-axle vehicle +$1.00 per additional axle</p>';

describe('T2-F3 Alabama and Adams Avenue pages', () => {
  it('Alabama commercial table → cents for 2..7 axles', () => {
    expect(parseCommercial(AL)).toEqual([400, 475, 550, 625, 700, 775]);
  });
  it('Alabama: a changed "More than 6" row fails the build', () => {
    expect(() => parseCommercial(AL.replace('$7.00 +', '$8.00 +'))).toThrow(/More than 6/);
  });
  it('Adams Avenue: base + per additional axle', () => {
    expect(parseAdams(UT)).toEqual([200, 300, 400, 500, 600, 700]);
  });
  it('Adams Avenue: changed wording fails the build', () => {
    expect(() => parseAdams('<p>Pricing</p>')).toThrow(/changed/);
  });
});
