import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dashboardRefusal, refusals } from '../lib/engine-dashboard-refusals.mjs';

// #2499: gtmworks's batch of the Engine's read routes can reveal a provider's key (profile_reads.py REVEALED), so the
// Owner's dashboard refuses it as it refuses showing a key: only gtmworks's server asks it.
test('the dashboard refuses gtmworks\'s batch of reads as it refuses showing a key, however its path is written',()=>{
 for(const path of ['/api/plugins/gtmworks/reads','/api/plugins/gtmworks/reads?profile=default','/api/plugins/gtmworks/reads/','//api//plugins/gtmworks/reads','/api/plugins/gtmworks/./reads','/api/plugins/GTMWORKS/reads','/api/plugins/gtmworks/%72eads','/api/plugins/x/../gtmworks/reads']) {
  assert.equal(dashboardRefusal('POST',path),refusals.keyShown,path);
 }
 assert.equal(dashboardRefusal('POST','/api/env/reveal'),refusals.keyShown,'the direct reveal stays refused');
 assert.equal(dashboardRefusal('GET','/api/env'),null,'the rest of the dashboard stays open');
});
