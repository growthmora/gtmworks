import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { pinned } from './fake-hermes-plugins.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { installAgentPlugin, readAgentPlugins, removeAgentPlugin, switchAgentPlugin } from '../lib/engine/agent-plugins.mjs';
import { installCompanyAgentPlugin, readAgentPluginsOf, removeCompanyAgentPlugin, switchCompanyAgentPlugin } from '../lib/company-agent-plugins.mjs';
import { pluginsOffered } from '../lib/engine/agent-plugin-offers.mjs';

// An Agent's plugins from Hermes's own catalogue (#4564, ADR 0087): an Administrator installs one, and it stays only once both
// processes of the Engine that run an Agent's Turns run it. docs/engine-probes/agent-plugins.md is the pinned Engine's record.
const company='10000000-0000-0000-0000-000000000001';
const [lead,writer,helper]=['3a000000-0000-0000-0000-000000000011','3a000000-0000-0000-0000-000000000021','3a000000-0000-0000-0000-000000000041'];
const profile=`ag-${writer.replaceAll('-','')}`; const key='sk-typed-in-the-box';
const rows=[{agent:lead,name:'Lead',profile:companyProfile(company),main:true,own:true},{agent:writer,name:'Writer',profile,main:false,own:true},
 // An Agent still on the Company's profile shares it with Lead: a plugin for it alone cannot be installed.
 {agent:helper,name:'Helper',profile:companyProfile(company),main:false,own:false}];
const connection=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile,key:fake.settings.key});
async function serving() {
 const fake=await engineServing(company);
 for(const name of [companyProfile(company),profile]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 for(const [name,one] of Object.entries({
  stamp:{title:'Stamp',description:'Stamps papers.',tools:['stamp'],keys:[{name:'STAMP_KEY'}]},
  broken:{title:'Broken',description:'Breaks.',breaks:'no such part'},
  slow:{title:'Slow',description:'Is given up.',lapses:true},
  silent:{title:'Silent',description:'Stops the Engine.',silent:true},
  payer:{title:'Payer',description:'Pays.',kept:'pays'}, packed:{title:'Packed',description:'Needs a part.',kept:'failed',said:'The Python packages it needs could not be put on the Engine.'},
  leak:{title:'Leak',description:'Leaks.',scan:{status:'failed',summary:'a.py:1: odd'}},
 })) fake.settings.pluginCatalogue.set(name,one);
 return fake;
}
// The database as the signed-in person reaches it: is_company_owner answers `owner`, and every log row is kept.
function session({owner=true,failLog=false}={}) {
 const logs=[];
 const db={rpc:async(name,args)=>{
  if(name==='is_company_owner') return {data:owner,error:null};
  if(name==='company_engine_target') return {data:[{profile:companyProfile(args.c)}],error:null};
  if(name==='company_app_agents') return {data:rows,error:null};
  if(name==='log_agent_plugin') { if(failLog) return {data:null,error:{code:'XX000'}}; logs.push([args.agent,args.act,args.plugin]); return {data:null,error:null}; }
  return {data:null,error:{message:`unexpected ${name}`}};
 }};
 return {db,logs};
}
const states=async fake=>(await readAgentPlugins(connection(fake))).plugins.map(({name,on,why})=>[name,on,why]);

test('a plugin stays only once both processes of the Engine run it, then and a moment later',async()=>{
 const fake=await serving();
 try {
  assert.deepEqual(await installAgentPlugin(connection(fake),{name:'stamp',commit:pinned,keys:{STAMP_KEY:key}}),{state:'on'});
  assert.deepEqual(fake.settings.pluginActs.slice(2).map(({act,where})=>`${where} ${act}`).sort(),['gateway settle','gateway standing','management install','management keep','management settle','management standing']);
  assert.deepEqual(fake.settings.pluginKeys.get(profile),{STAMP_KEY:key});
  assert.deepEqual(await states(fake),[['stamp',true,'']]);
  assert.deepEqual(await installAgentPlugin(connection(fake),{name:'stamp',commit:pinned}),{state:'exists'});
  assert.deepEqual(await switchAgentPlugin(connection(fake),{name:'stamp',on:false}),{state:'off'}); assert.deepEqual(await states(fake),[['stamp',false,'']]);
  assert.deepEqual(await switchAgentPlugin(connection(fake),{name:'stamp',on:true}),{state:'on'});
  assert.deepEqual(await removeAgentPlugin(connection(fake),{name:'stamp'}),{state:'removed'}); assert.deepEqual(await states(fake),[]);
 } finally { await fake.close(); }
});

test('one that does not run, or that stops the Engine from answering, is switched off again with why',async()=>{
 const fake=await serving();
 try {
  assert.deepEqual(await installAgentPlugin(connection(fake),{name:'broken',commit:pinned}),{state:'off',why:'no such part'});
  assert.deepEqual(await installAgentPlugin(connection(fake),{name:'silent',commit:pinned}),{state:'off',why:'The Engine stopped answering.'});
  assert.deepEqual(await states(fake),[['broken',false,''],['silent',false,'']]);
  assert.deepEqual(await installAgentPlugin(connection(fake),{name:'broken',commit:pinned}),{state:'heldOff'},'a second box pressed after it was switched off does not say it is installed');
  // Switched on again by hand, it is proved again.
  assert.deepEqual(await switchAgentPlugin(connection(fake),{name:'broken',on:true}),{state:'off',why:'no such part'});
 } finally { await fake.close(); }
});

test('one an earlier press left on trial is proved by the next, and one the Engine gave up first is not said to run',async()=>{
 const fake=await serving();
 try {
  fake.settings.agentPlugins.set(profile,new Map([['stamp',{on:true,trying:true}],['broken',{on:true,trying:true}]]));
  assert.equal((await readAgentPlugins(connection(fake))).plugins.find(one=>one.name==='stamp').trying,true);
  assert.deepEqual(await installAgentPlugin(connection(fake),{name:'stamp',commit:pinned}),{state:'on'});
  assert.deepEqual(await installAgentPlugin(connection(fake),{name:'broken',commit:pinned}),{state:'off',why:'no such part'});
  assert.deepEqual(await installAgentPlugin(connection(fake),{name:'stamp',commit:pinned}),{state:'exists'});
  // The Engine's own clock ended the trial before the word that keeps it.
  const {db,logs}=session();
  assert.deepEqual(await installCompanyAgentPlugin(db,{company,agent:writer,plugin:'slow',commit:pinned}),{state:'off',why:'It took too long to start.',logged:true});
  assert.deepEqual(logs.map(([,...row])=>row),[['installed','slow'],['stopped','slow']]);
 } finally { await fake.close(); }
});

test('what the Engine keeps out is not installed, whoever asks, and says why',async()=>{
 const fake=await serving();
 try {
  for(const [name,commit,why,keys] of [['payer',pinned,'pays'],['leak',pinned,'dangerous'],['nowhere',pinned,'unknown'],['stamp','b'.repeat(40),'moved'],['stamp',pinned,'keys',{OPENAI_API_KEY:'x'}]]) {
   const made=await installAgentPlugin(connection(fake),{name,commit,keys}); assert.deepEqual([made.state,made.why],['kept',why],name);
  }
  assert.equal((await installAgentPlugin(connection(fake),{name:'packed',commit:pinned})).said,'The Python packages it needs could not be put on the Engine.');
  for(const wrong of [{name:'../stamp',commit:pinned},{name:'stamp',commit:'main'}]) assert.deepEqual(await installAgentPlugin(connection(fake),wrong),{state:'failed'});
  assert.deepEqual(await installAgentPlugin({...connection(fake),profile:'default'},{name:'stamp',commit:pinned}),{state:'failed'},'never the Engine\'s root profile');
  assert.deepEqual(await states(fake),[]);
 } finally { await fake.close(); }
});

test('an Engine whose plugin has no such route yet is older, and one that is away is unreachable',async()=>{
 const fake=await serving();
 try {
  fake.settings.earlierPlugin={revision:'0'.repeat(12),lacks:['GET /agent-plugins','POST /agent-plugins','POST /gtmworks/agent-plugins']};
  assert.equal((await readAgentPlugins(connection(fake))).state,'older');
  assert.equal((await installAgentPlugin(connection(fake),{name:'stamp',commit:pinned})).state,'older');
 } finally { await fake.close(); }
 assert.equal((await readAgentPlugins(connection(fake))).state,'unreachable');
});

test('an Administrator alone installs, switches and removes, each act a row, and a plugin switched off by itself is one more',async()=>{
 const fake=await serving();
 try {
  const {db,logs}=session(); const on={company,agent:writer};
  assert.deepEqual(await installCompanyAgentPlugin(db,{...on,plugin:'stamp',commit:pinned,keys:{STAMP_KEY:key}}),{state:'on',logged:true});
  assert.deepEqual(await installCompanyAgentPlugin(db,{...on,plugin:'broken',commit:pinned}),{state:'off',why:'no such part',logged:true});
  assert.equal((await switchCompanyAgentPlugin(db,{...on,plugin:'stamp',on:false})).state,'off');
  assert.equal((await switchCompanyAgentPlugin(db,{...on,plugin:'stamp',on:true})).state,'on');
  assert.equal((await removeCompanyAgentPlugin(db,{...on,plugin:'stamp'})).state,'removed');
  assert.equal((await installCompanyAgentPlugin(db,{...on,plugin:'payer',commit:pinned})).why,'pays');
  assert.deepEqual(logs,[['installed','stamp'],['installed','broken'],['stopped','broken'],['off','stamp'],['on','stamp'],['removed','stamp']].map(row=>[writer,...row]),'nothing is logged of one that was refused');
  const before=fake.settings.pluginActs.length; const member=session({owner:false});
  for(const act of [installCompanyAgentPlugin(member.db,{...on,plugin:'stamp',commit:pinned}),switchCompanyAgentPlugin(member.db,{...on,plugin:'broken',on:true}),removeCompanyAgentPlugin(member.db,{...on,plugin:'broken'})]) assert.deepEqual(await act,{state:'notAllowed'});
  assert.equal(fake.settings.pluginActs.length,before,'the Engine is not asked for a person who is no Administrator'); assert.deepEqual(member.logs,[]);
  assert.deepEqual((await readAgentPluginsOf(member.db,on)).plugins?.map(one=>one.name),['broken'],'a Member who sees the Agent reads which it has');
  assert.equal((await installCompanyAgentPlugin(db,{company,agent:helper,plugin:'stamp',commit:pinned})).state,'notOwn');
  assert.equal((await installCompanyAgentPlugin(db,{company,agent:'3a000000-0000-0000-0000-0000000000ff',plugin:'stamp',commit:pinned})).state,'missing');
  assert.equal((await removeCompanyAgentPlugin(session({failLog:true}).db,{...on,plugin:'broken'})).logged,false,'a row the log did not take leaves the act made, and says so');
 } finally { await fake.close(); }
});

test('a key goes to the Engine once and is in no answer and no log, and one that is no key is refused',async()=>{
 const fake=await serving(); const said=[]; const real={log:console.log,error:console.error,warn:console.warn};
 try {
  for(const how of ['log','error','warn']) console[how]=(...words)=>{ said.push(words.join(' ')); };
  const {db}=session({failLog:true});
  const made=await installCompanyAgentPlugin(db,{company,agent:writer,plugin:'stamp',commit:pinned,keys:{STAMP_KEY:key}});
  const refused=await installCompanyAgentPlugin(db,{company,agent:writer,plugin:'packed',commit:pinned,keys:{STAMP_KEY:key}});
  assert.ok(!JSON.stringify([made,refused,await readAgentPluginsOf(db,{company,agent:writer}),said]).includes(key));
  assert.ok(said.some(line=>line.includes('not logged')));
  for(const keys of [{'STAMP KEY':'x'},{STAMP_KEY:1},{STAMP_KEY:'a\nB=c'},['x'],null]) assert.equal((await installCompanyAgentPlugin(db,{company,agent:writer,plugin:'broken',commit:pinned,keys})).state,'invalid');
 } finally { Object.assign(console,real); await fake.close(); }
});

test('an offer is read from the Engine\'s card alone: a name or a commit that is none, and an address that is no page, are left out',()=>{
 const row={kind:'plugin',action:'install',name:'stamp',display:'Stamp',description:'Stamps.',maintainer:'someone',tier:'verified',sha:pinned,tools:['stamp',7],skills:[],servers:[],
  scan:{status:'warnings',summary:'a.py:1: odd'},keys:[{name:'STAMP_KEY',says:'',url:'https://example.com/keys',set:false},{name:'B',url:'javascript:alert(1)'},{name:'not a key'}],state:'pending'};
 const [one]=pluginsOffered({op_id:'op-1',targets:[row]});
 assert.deepEqual([one.id,one.name,one.tier,one.commit,one.tools,one.check,one.installed],['stamp','Stamp','verified',pinned,['stamp'],{status:'warnings',found:['a.py:1: odd']},false]);
 assert.deepEqual(one.keys.map(({name,url})=>[name,url]),[['STAMP_KEY','https://example.com/keys'],['B','']]);
 assert.deepEqual(pluginsOffered({targets:[{...row,name:'../x'},{...row,kind:'skill'},null]}),[]);
 assert.equal(pluginsOffered({targets:[{...row,sha:'main'}]})[0].commit,'');
 assert.equal(pluginsOffered({targets:[{...row,state:'failed',hint:'broken'}]})[0].why,'broken');
});
