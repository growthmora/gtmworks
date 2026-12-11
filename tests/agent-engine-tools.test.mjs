import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { engineServing } from './engine-records.mjs';
import { readAgentToolsets } from '../lib/agent-engine-tools.mjs';
import { readProfileToolsets } from '../lib/engine/toolsets.mjs';
import { companyProfile, everyAgentGets, noAgentGets } from '../lib/agent-toolsets.mjs';
import { messages } from '../lib/i18n.mjs';

// #2514: an Agent's page in Settings says the Engine's own tools it runs with, On first and then Off, read from the pinned
// Engine's `GET /api/tools/toolsets?profile=` and kept nowhere: a view, so a read writes nothing to the Engine and the
// database holds no copy (no table, no column: supabase/schema.sql is unchanged by it). A failed read is its own state, never a guess, and an Agent the person does not see
// reads as not found.
// The toolsets the fake Engine lists, in its order (tests/fake-hermes.mjs).
const configurable=['web','browser','terminal','file','code_execution','vision','video','image_gen','video_gen','x_search','tts','skills','todo','kanban','memory','session_search','connections','clarify','delegation','cronjob','computer_use'];
const company='10000000-0000-0000-0000-000000000001';
const [lead,helper]=['3b200000-0000-0000-0000-000000000011','3b200000-0000-0000-0000-000000000021'];
const helperProfile='ag-3b200000000000000000000000000021';
const rows=[
 {agent:lead,name:'Lead',connection:'f2000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:true,own:true},
 {agent:helper,name:'Helper',connection:'f2000000-0000-0000-0000-000000000011',profile:helperProfile,main:false,own:true},
];
function reader(fake,{agents=rows}={}) {
 process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
 return {rpc:async(name,args)=>{
  if(name==='company_engine_target') return {data:[{profile:companyProfile(args.c)}],error:null};
  if(name==='company_app_agents') return {data:agents,error:null};
  return {data:null,error:{message:'unexpected'}};
 }};
}
const profileOn=(fake,name,config={})=>fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config,credentials:{}});
const serve=async()=>{ const fake=await engineServing(company); profileOn(fake,companyProfile(company)); profileOn(fake,helperProfile,{ mcp_servers:{ads:{url:'https://ads.example.com/mcp'}}}); return fake; };

test('an Agent\'s toolsets are the Engine\'s list for its own profile: On first, then Off, each in the Engine\'s order, with its own words', async () => {
 const fake=await serve();
 try {
  const read=await readAgentToolsets(reader(fake),{company,agent:helper});
  assert.equal(read?.state,'found');
  const names=read.toolsets.map(toolset=>toolset.name);
  const on=read.toolsets.filter(toolset=>toolset.enabled).map(toolset=>toolset.name);
  assert.deepEqual(on,configurable.filter(name=>everyAgentGets.includes(name)),'what the install gives every Agent, in the Engine\'s order');
  assert.deepEqual(names.slice(0,on.length),on,'every On toolset comes before every Off one');
  assert.deepEqual(read.toolsets.slice(on.length).map(toolset=>toolset.name),configurable.filter(name=>!on.includes(name)),'the Off ones follow in the Engine\'s order');
  assert.ok(['browser','tts'].every(name=>noAgentGets.includes(name)&&!on.includes(name)&&names.includes(name)),'a tool no Agent gets is listed, Off');
  const web=read.toolsets.find(toolset=>toolset.name==='web');
  assert.deepEqual(Object.keys(web).sort(),['description','enabled','label','name'],'only what the page draws');
  assert.ok(web.label&&web.description,'the Engine\'s label and description');
  // The Engine lists the Agent's App as `mcp-ads`; the Apps group draws it, from the states Connect apps computes.
  assert.ok(!names.some(name=>name.startsWith('mcp-')));
 } finally { await fake.close(); }
});

test('reading changes nothing: no write reaches the Engine, and an Agent the person does not see, or a bad id, reads as nothing', async () => {
 const fake=await serve();
 try {
  const db=reader(fake);
  await readAgentToolsets(db,{company,agent:helper});
  assert.deepEqual(fake.settings.managementRequests.filter(request=>request.method!=='GET'),[],'a view: no write');
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/tools/toolsets?profile=${helperProfile}`),'the one route, for the Agent\'s own profile');
  assert.equal(await readAgentToolsets(reader(fake,{agents:[rows[0]]}),{company,agent:helper}),null,'an Agent the person does not see');
  assert.equal(await readAgentToolsets(db,{company,agent:'not-an-id'}),null);
  assert.equal(await readAgentToolsets(db,{company:'nope',agent:helper}),null);
 } finally { await fake.close(); }
});

test('a read the Engine fails says so as its own state, with no list, and the next read is the Engine\'s again', async () => {
 const fake=await serve();
 try {
  const db=reader(fake);
  fake.settings.toolsetsFail.add(helperProfile);
  assert.deepEqual(await readAgentToolsets(db,{company,agent:helper}),{state:'unreachable',toolsets:null});
  assert.equal((await readAgentToolsets(db,{company,agent:lead})).state,'found','another Agent\'s read is its own');
  fake.settings.toolsetsFail.delete(helperProfile);
  assert.equal((await readAgentToolsets(db,{company,agent:helper})).state,'found');
 } finally { await fake.close(); }
});

test('a profile the Engine does not hold, a refused key and an answer that is no list are each a state, never a guess', async () => {
 const fake=await serve();
 try {
  const connection=profile=>({address:fake.address,managementAddress:fake.managementAddress,key:'test-only-key',profile});
  assert.equal((await readProfileToolsets(connection('ag-9999'))).state,'failed','the Engine\'s 404 for a profile it lacks');
  assert.equal((await readProfileToolsets({...connection(helperProfile),key:'wrong'})).state,'refused');
  assert.equal((await readProfileToolsets(connection('NOT A PROFILE'))).state,'failed');
  fake.settings.toolsetsFail.add(helperProfile);
  assert.equal((await readProfileToolsets(connection(helperProfile))).toolsets,null);
 } finally { await fake.close(); }
});

test('every new word is in both languages, and Tools\' old "Soon" line is gone from the Agent\'s page', () => {
 assert.ok(!/SoonSec\b/.test(readFileSync(new URL('../app/settings-overlay.tsx',import.meta.url),'utf8')),'Tools is no longer a placeholder');
 for(const key of ['settingsAgentAppsNote','settingsAgentAppsNone','settingsAgentToolsNote','settingsAgentToolsUnread','settingsAgentToolsNone','settingsAgentToolOn','settingsAgentToolOff']) {
  assert.ok(messages.en[key]&&messages.ar[key],`${key} has English and Egyptian Arabic words`);
 }
});
