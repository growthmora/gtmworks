import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withNoEngine, engineServing } from './engine-records.mjs';
import { readCompanySignIns } from '../lib/company-sign-in.mjs';
import { readWorkSandbox } from '../lib/engine/files.mjs';

// A Company whose Engine is not running (#387): its Settings read one plain state (noEngine).
const company='10000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`;
const hermesOf=fake=>({address:fake.address,managementAddress:fake.managementAddress,key:'test-only-key'});

// The signed-in person's session, as the sign-in read asks it.
const database={rpc:async name=>name==='company_engine_target'?{data:[{profile,profiles:[profile]}],error:null}:{data:null,error:{message:'unexpected'}}};

test('a Company with no Engine reads as noEngine, and an Engine that is made but did not answer reads as unknown', async () => {
 const fake=await engineServing(company);
 try {
  // No Engine record (engineOf answered null) is the one state that says the Engine is not there.
  assert.deepEqual(await withNoEngine(company,()=>readCompanySignIns(database,{company})),{profile:null,profiles:null,signIns:null,noEngine:true});
  // #2610: an Engine that is up but slow or failing answers no sign-in: its sign-ins are unknown, the Company's profiles
  // are named, and nothing says the Engine is not running or that the install owner can start it.
  fake.settings.managementStatus=500;
  assert.deepEqual(await readCompanySignIns(database,{company}),{profile,profiles:[profile],signIns:null});
 } finally { await fake.close(); }
});

// #3006: an Engine that is made but stopped refuses every connection; that, and only that, is an Engine not running
// (#387), and its sign-ins read as noEngine. Started again, the same read finds its sign-ins with no restart of gtmworks.
test('an Engine that refuses the connection reads as noEngine, and reads its sign-ins once it is started again', async () => {
 const fake=await engineServing(company);
 try {
  await fake.stop();
  assert.deepEqual(await readCompanySignIns(database,{company}),{profile:null,profiles:null,signIns:null,noEngine:true});
  await fake.start();
  const read=await readCompanySignIns(database,{company});
  assert.equal(read.noEngine,undefined);
  assert.equal(read.profile,profile);
  assert.ok(read.signIns);
 } finally { await fake.close(); }
});

// #398: the Company's work sandbox is a second container its Engine reaches over ssh. One read of the Engine's own ssh
// workspace names whether it is there, and it answers the same way again once the container runs again, with no restart.
test('a work sandbox that is not running reads as one state, and reads as running again once it answers', async () => {
 const fake=await engineServing(company);
 try {
  fake.settings.sandboxDown=true;
  assert.deepEqual(await readWorkSandbox(hermesOf(fake)),{state:'notRunning'});
  fake.settings.sandboxDown=false;
  assert.deepEqual(await readWorkSandbox(hermesOf(fake)),{state:'running'});
  // The Engine itself not answering is that other state, never "the sandbox is not running".
  fake.settings.managementStatus=500;
  assert.deepEqual(await readWorkSandbox(hermesOf(fake)),{state:'unreachable'});
  assert.deepEqual(await readWorkSandbox(null),{state:'unreachable'});
 } finally { await fake.close(); }
});
