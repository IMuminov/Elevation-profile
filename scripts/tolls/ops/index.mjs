// Every toll adapter, in output order. A new operator: add its file here (see docs/TOLLS.md "Writing an adapter").
import newJersey from './new-jersey.mjs';
import ohio from './ohio.mjs';
import pennsylvania from './pennsylvania.mjs';
import nyThruway from './ny-thruway.mjs';
import nysba from './nysba.mjs';
import portAuthority from './port-authority.mjs';

export const ADAPTERS = [ohio, pennsylvania, newJersey, portAuthority, nyThruway, nysba];
