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
import congestionReliefZone from './congestion-relief-zone.mjs';
import gardenStateParkway from './garden-state-parkway.mjs';
import atlanticCityExpressway from './atlantic-city-expressway.mjs';
import maineTurnpike from './maine-turnpike.mjs';
import massdotBoston from './massdot-boston.mjs';
import massdotPike from './massdot-pike.mjs';
import nhTurnpikes from './nh-turnpikes.mjs';
import ritba from './ritba.mjs';
import drjtbc from './drjtbc.mjs';
import drpa from './drpa.mjs';
import bcbc from './bcbc.mjs';
import drba from './drba.mjs';
import mdta from './mdta.mjs';
import deldot from './deldot.mjs';
import cbbt from './cbbt.mjs';
import wvTurnpike from './wv-turnpike.mjs';

export const ADAPTERS = [ohio, pennsylvania, newJersey, gardenStateParkway, atlanticCityExpressway, drjtbc, drpa, bcbc, drba, deldot, mdta, cbbt, portAuthority, mta, congestionReliefZone, nyThruway, nysba, massdotBoston, massdotPike, nhTurnpikes, ritba, maineTurnpike, chicagoSkyway, illinois, indiana, wvTurnpike];
