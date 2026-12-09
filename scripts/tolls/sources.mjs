// Official sources for the toll tariff build. Every rate the app shows comes from one of these documents.
// Refresh: `node scripts/tolls/build.mjs --refresh` (see docs/TOLLS.md).
export const PA = {
  operator: 'Pennsylvania Turnpike Commission',
  calculator: 'https://www.paturnpike.com/toll-calculator',
  versions: [
    {
      id: '2026',
      from: '2026-01-04T00:00:00-05:00',
      to: '2027-01-03T12:00:00-05:00',
      ezpass:
        'https://files.paturnpike.com/production/docs/default-source/resources/tolls/toll-schedule-2026/2026-e-zpass-11-20-rev.pdf?sfvrsn=f79492f8_3',
      plate:
        'https://files.paturnpike.com/production/docs/default-source/resources/tolls/toll-schedule-2026/2026-toll-by-plate-(tbp)-11-20-rev2.pdf?sfvrsn=2bbbe95a_0',
    },
    {
      id: '2027',
      from: '2027-01-03T12:00:00-05:00',
      to: null,
      ezpass:
        'https://files.paturnpike.com/production/docs/default-source/resources/tolls/toll-schedule-2027/2027-e-zpass.pdf?sfvrsn=76a5f4fc_4',
      plate:
        'https://files.paturnpike.com/production/docs/default-source/resources/tolls/toll-schedule-2027/2027-toll-by-plate.pdf?sfvrsn=78ef8e68_4',
    },
  ],
};

export const OH = {
  operator: 'Ohio Turnpike and Infrastructure Commission',
  calculator: 'https://www.ohioturnpike.org/travelers/toll-information/toll-rate-calculator',
  calculatorJs: 'https://www.ohioturnpike.org/js/rate_calculator_2026_combined.js',
  schedule:
    'https://www.ohioturnpike.org/docs/default-source/schedule-of-tolls/new-toll-system/2026-schedule-of-tolls---new-toll-system.pdf?sfvrsn=fc30f2c4_2',
  from: '2026-01-01T00:00:00-05:00',
  to: '2027-01-01T00:00:00-05:00',
  /** Later years are parsed from the official schedule-of-tolls PDFs (published through 2028 on the 2024–2028 page). */
  scheduleIndex: 'https://www.ohioturnpike.org/schedule-of-tolls-(2024-2028)',
  later: [
    {
      id: '2027',
      from: '2027-01-01T00:00:00-05:00',
      to: '2028-01-01T00:00:00-05:00',
      pdf: 'https://www.ohioturnpike.org/docs/default-source/schedule-of-tolls/new-toll-system/2027-schedule-of-tolls---new-toll-system.pdf?sfvrsn=ec30f2c4_2',
    },
    {
      id: '2028',
      from: '2028-01-01T00:00:00-05:00',
      to: '2029-01-01T00:00:00-05:00',
      pdf: 'https://www.ohioturnpike.org/docs/default-source/schedule-of-tolls/new-toll-system/2028-schedule-of-tolls---new-toll-system.pdf?sfvrsn=e030f2c4_2',
    },
  ],
};

export const NJ = {
  operator: 'New Jersey Turnpike Authority',
  calculator: 'https://www.njta.gov/travel-resources/toll-calculator/',
  interchanges: 'https://www.njta.gov/wp-json/njta/v1/partials?slug=map/mode/toll-calculator',
  classes: {
    2: 'https://www.njta.gov/document/2026-turnpike-class-2-2-axle-trucks/',
    3: 'https://www.njta.gov/document/2026-turnpike-class-3-3-axle-trucks/',
    4: 'https://www.njta.gov/document/2026-turnpike-class-4-4-axle-trucks/',
    5: 'https://www.njta.gov/document/2026-turnpike-class-5-5-axle-trucks/',
    6: 'https://www.njta.gov/document/2026-turnpike-class-6-6-axle-trucks/',
  },
  from: '2026-01-01T00:00:00-05:00',
  to: '2027-01-01T00:00:00-05:00',
};

export const FHWA = {
  title: 'FHWA Toll Facilities in the United States, Table T-1',
  tables: [1, 2, 3, 4].map((n) => `https://www.fhwa.dot.gov/policyinformation/tollpage/t1part1_table${n}.cfm`),
};

/** Routing service used once, at build time, to trace the Ohio Turnpike centreline (interchanges are placed by milepost). */
export const OH_CENTERLINE = {
  url: 'https://valhalla1.openstreetmap.de/route',
  from: [-84.8065, 41.6935],
  to: [-80.4946171, 40.9039627],
  paBorderLon: -80.519,
  paBorderMilepost: 241.2,
};
