// Every toll adapter, in output order. A new operator: add its file here (see docs/TOLLS.md "Writing an adapter").
import newJersey from './new-jersey.mjs';
import ohio from './ohio.mjs';
import pennsylvania from './pennsylvania.mjs';
import nyThruway from './ny-thruway.mjs';
import nysba from './nysba.mjs';
import illinois from './illinois.mjs';
import indiana from './indiana.mjs';
import chicagoSkyway from './chicago-skyway.mjs';
import portAuthority from './port-authority.mjs';
import mta from './mta.mjs';

export const ADAPTERS = [ohio, pennsylvania, newJersey, portAuthority, mta, nyThruway, nysba, chicagoSkyway, illinois, indiana];
