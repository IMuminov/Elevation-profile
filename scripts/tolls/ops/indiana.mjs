// Indiana Toll Road (FHWA 78), ITR Concession Company. A ticket road (charged by entry and exit interchange).
// MANUAL SOURCE (plan §6.3): the operator's site answers scripted requests with HTTP 403 (bot challenge), so the
// owner saves the official rate page in a normal browser:
//   open   https://www.indianatollroad.org/toll-calculator/rates/
//   save   as "Webpage, HTML only" (or print to PDF) to  .cache/tolls/indiana/rates.html  (or rates.pdf)
// The tables list Class 1–7 through and partial trips for cash and E-ZPass (ETC); the 5-axle tractor-trailer is
// Class 5. ITRCC may raise rates every Dec 31 and Jun 30 (lease amendment approved 2026-04-14, reported by the
// Indiana Capital Chronicle), so the saved page must be the one in force: note its "effective" date.
// Not written yet: the parser needs the saved file to see its layout (handoff note in docs/TOLLS_RUNBOOK.md).
const URL = 'https://www.indianatollroad.org/toll-calculator/rates/';

function build(ctx) {
  ctx.manual('indiana', 'rates.html', URL); // throws ManualSourceMissing → "MANUAL indiana: download … to …"
  throw new Error('indiana: rates.html is present but the parser is not written yet (see the T1-B handoff note)');
}

export default {
  id: 'indiana',
  operator: 'ITR Concession Company LLC (Indiana Toll Road)',
  region: 'midwest',
  fhwaIds: [78],
  sources: [], // the only source is manual: the monthly watch cannot download it
  versions: () => [],
  classes: null,
  build,
  fixtures: [],
};
