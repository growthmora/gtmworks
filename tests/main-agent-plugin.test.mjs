import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { engineServing } from './engine-records.mjs';
import { companyProfile, publishingRule, toolConfig } from '../lib/agent-toolsets.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { releasePlugin, pluginRevision, readOfferedPlugin, readProfilePluginState } from '../lib/engine/plugin.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';

// gtmworks's plugin (#884; #1056, spec #1054) against the Hermes wire fake: it arrives with the install, mounted where the
// Engine scans its bundled plugins and enabled by the managed configuration, so the Engine loads it for every profile at
// its start. Its toolset is offered to the main Agent's profile alone, and its route (the Owner marks) answers on every
// profile it is loaded for. plugin.yaml names the revision of the plugin's other files, which the Engine reports for what
// it loaded.
const company='10000000-0000-0000-0000-000000000084';
const main=companyProfile(company);
const own='ag-a0000000000000000000000000000084';
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const offered=async(fake,profile)=>(await (await fetch(`${fake.address}/p/${profile}/v1/toolsets`,{headers:{Authorization:'Bearer test-only-key'}})).json())
 .data.filter(toolset=>toolset.enabled).map(toolset=>toolset.name);
const provided=async(fake,profile)=>{
 const config=toolConfig({profile});
 assert.equal((await provideProfile(install(fake),{name:profile,soul:'',config,forbidden:config.agent.disabled_toolsets})).state,'configured');
};
const descriptionOf=async()=>/^description: "(.*)"$/m.exec((await releasePlugin()).find(file=>file.path==='plugin.yaml').data.toString())[1];

test('the install\'s plugin is offered on the main Agent\'s profile alone, at this release\'s revision, and its route answers there', async () => {
 const fake=await engineServing(company);
 try {
  await provided(fake,main);
  await provided(fake,own);
  fake.settings.bundledPlugin=true;
  fake.settings.bundledPluginDescription=await descriptionOf();
  assert.ok((await offered(fake,main)).includes('gtmworks'),'the main Agent is offered the plugin\'s toolset');
  assert.ok(!(await offered(fake,own)).includes('gtmworks'),'another Agent is offered no plugin toolset');
  const connection={...install(fake),profile:main};
  assert.deepEqual(await readOfferedPlugin(connection),{state:'found',offered:true,current:true});
  // The route the plugin mounts is there for every profile it loads on; gtmworks marks the main Agent's sessions only.
  const on=(await companyEngine(company)).on(main);
  assert.equal((await on.plugin.markOwner({session:'conversation-1',person:'owner-1',seconds:60})).state,'marked');
  assert.deepEqual((await on.plugin.ownerSessions()).sessions.map(one=>[one.session,one.person]),[['conversation-1','owner-1']]);
 } finally { await fake.close(); }
});

test('the plugin\'s rule is the one the install checks hold, so a wording change cannot leave them asserting stale text', () => {
 const source=readFileSync('lib/engine/gtmworks-plugin/__init__.py','utf8');
 const block=/RULE = \(([\s\S]*?)\)\n/.exec(source)?.[1]??'';
 const text=[...block.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(found=>JSON.parse(`"${found[1]}"`)).join('');
 assert.equal(text,`## Publishing and spending\n${publishingRule}`,'the plugin\'s RULE and lib/agent-toolsets.mjs publishingRule say the same');
});

test('the install checks read a profile\'s plugin state in one place: no copy, no line, no section, and its soul', async () => {
 const fake=await engineServing(company);
 try {
  await provided(fake,main);
  fake.settings.bundledPlugin=true;
  const state=await readProfilePluginState({...install(fake),profile:main});
  assert.equal(state.state,'found');
  assert.deepEqual([state.copy,state.enabled,state.disabled,state.section,state.soul],['absent',false,false,false,'']);
 } finally { await fake.close(); }
});

test('only the main Agent\'s profile gets the plugin, and its tool is no difference from the fixed set there', async () => {
 const fake=await engineServing(company);
 try {
  await provided(fake,main);
  await provided(fake,own);
  fake.settings.bundledPlugin=true;
  // The tool check reads both profiles and corrects neither: the main Agent's profile may offer its plugin's toolset.
  const writes=()=>fake.settings.managementRequests.filter(request=>request.method==='PUT'&&request.path.startsWith('/api/config')).length;
  const before=writes();
  const calls=[];
  const db={rpc:async(name,args)=>{ calls.push(name); return name==='engine_tools_due'?{data:[{company_id:company,profile:main,subagents:false},{company_id:company,profile:own,subagents:false}],error:null}:{data:null,error:null}; }};
  const {checkAgentTools}=await import('../lib/company-profiles.mjs');
  assert.equal(await checkAgentTools(db,{}),2);
  assert.equal(writes(),before,'a main profile offering the plugin\'s toolset is not corrected');
  assert.deepEqual(calls,['engine_tools_due']);
 } finally { await fake.close(); }
});

test('plugin.yaml states the revision of the plugin\'s other files, which the Engine reports for what it loaded', async () => {
 // A change to any file of the plugin changes its revision; plugin.yaml must then name the new one, or an install could
 // never tell a loaded earlier release from this one.
 const files=await releasePlugin();
 const yaml=files.find(file=>file.path==='plugin.yaml').data.toString();
 assert.match(yaml,new RegExp(`^description: ".* Revision ${pluginRevision(files)}\\."$`,'m'),`plugin.yaml names revision ${pluginRevision(files)}`);
 assert.notEqual(pluginRevision(files.map(file=>file.path==='marks.py'?{...file,data:Buffer.from('# changed')}:file)),pluginRevision(files));
 assert.equal(pluginRevision(files.map(file=>file.path==='plugin.yaml'?{...file,data:Buffer.from('changed')}:file)),pluginRevision(files));
});

test('gtmworks names a mark\'s life of its own, zero included, and leaves the plugin\'s default when it names none', async () => {
 const fake=await engineServing(company);
 try {
  await provided(fake,main);
  fake.settings.bundledPlugin=true;
  const on=(await companyEngine(company)).on(main);
  for(const [seconds,sent] of [[0,0],[60,60],[undefined,undefined]]) {
   await on.plugin.markOwner({session:`life-${seconds}`,person:'owner-1',seconds});
   const body=fake.settings.managementRequests.filter(request=>request.method==='POST'&&request.path.startsWith('/api/plugins/gtmworks/owner-sessions')).at(-1).body;
   assert.equal(body.seconds,sent,`seconds ${seconds}`);
  }
 } finally { await fake.close(); }
});
