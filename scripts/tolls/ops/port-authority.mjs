// Port Authority of New York and New Jersey crossings. Holland Tunnel is on record (pending) so a NJ-bound approach
// is recognised as "No charge". Part T1-D verifies and prices the PANYNJ crossings here.
const FHWA_T1 = 'https://www.fhwa.dot.gov/policyinformation/tollpage/t1part1_table1.cfm';

function build(ctx) {
  return [
    {
      id: 'holland-tunnel',
      name: 'Holland Tunnel',
      operator: 'Port Authority of New York and New Jersey',
      states: ['NJ', 'NY'],
      fhwaIds: [124],
      kind: 'point',
      status: 'pending',
      roads: ['Holland Tunnel', 'NJ 139', 'Route 139'],
      // FHWA T-1: one-way collection, eastbound (New York-bound). Trucks over 12 ft 6 in are not allowed.
      points: [{ id: 'nj-portal', name: 'Holland Tunnel (New York-bound)', at: [-74.0341, 40.7279], bearing: 90 }],
      notes: ['Toll collected New York-bound only (FHWA T-1). Truck tariff not yet verified.'],
      sources: [{ title: 'FHWA Toll Facilities in the United States, Table T-1', url: FHWA_T1 }],
      verified: ctx.today,
      versions: [],
    },
  ];
}

export default {
  id: 'port-authority',
  operator: 'Port Authority of New York and New Jersey',
  region: 'northeast',
  fhwaIds: [124],
  sources: [],
  versions: () => [],
  classes: null,
  build,
  fixtures: [],
};
