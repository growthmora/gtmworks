import test from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, engineRecord } from './engine-records.mjs';
import { keepCompanyAlerts } from '../lib/company-alerts.mjs';

// #4440: an App that lost its connection, a Routine whose last run failed and a request from outside that an Agent did not
// finish raise the alert of #4438. The Engine is the wire fake, whose answer has the shape docs/engine-probes/work-faults
// reads on the real one; the database is a stand-in that keeps open alerts, what was handled and when an account's alert
// ended as supabase/tests/company_alerts.sql proves the real functions do. A pass is the worker's, once a minute.
const company='10000000-0000-0000-0000-0000000004c0';
const lead='30000000-0000-0000-0000-0000000004c1', writer='30000000-0000-0000-0000-0000000004c2';
const one='1'.repeat(32), two='2'.repeat(32);
const profileOf=agent=>`ag-${agent.replaceAll('-','')}`;
const failedRequest=(id,more={})=>({id,webhook:'leads',state:'failed',cause:'other',at:null,providers:[],...more});
const seconds=()=>Date.now()/1000;

async function setUp(t,{ai_on=true}={}) {
 const fake=await engineServing(company); const {settings}=fake;
 t.after(()=>{ engineRecord(company,null); return fake.close(); });
 const agents=[{id:lead,name:'Lead',profile:profileOf(lead)},{id:writer,name:'Writer',profile:profileOf(writer)}];
 for(const {profile} of agents) {
  settings.profiles.set(profile,{provider:'openai-codex',model:'gpt-5',env:{},config:{model:{provider:'openai-codex',default:'gpt-5'}},credentials:{}});
  settings.workFaults.set(profile,{apps:[],requests:[]});
 }
 settings.profiles.set(`cs-${company.replaceAll('-','')}`,{provider:'',model:'',env:{},config:{model:{}},credentials:{}});
 const account=(id,more={})=>({id,label:'someone@example.com',auth_type:'oauth',source:'manual:device_code',priority:0,access_token:'secret-token',...more});
 settings.defaultPool['openai-codex']=[account('main')];
 const db={agents,ai_on,accounts:[],open:[],told:{},handled:new Set(),written:[],made:0,rpc:async(name,args)=>{
  if(name==='company_alerts_work') return {data:[{company_id:company,ai_on:db.ai_on,agents:db.agents,accounts:db.accounts,alerts:db.open.map(({kind,subject,reason,names})=>({kind,subject,reason,names})),accounts_told:db.told}],error:null};
  db.written.push(args); const raised=[];
  for(const row of db.open.filter(row=>row.kind===args.k&&args.over.includes(row.subject))) { db.open.splice(db.open.indexOf(row),1); if(args.k==='ai_account') db.told[row.subject]=new Date().toISOString(); }
  for(const fault of args.faults) {
   const held=db.open.find(row=>row.kind===args.k&&row.subject===fault.subject);
   if(held) Object.assign(held,fault); else if(!db.handled.has(fault.subject)) { db.open.push({id:++db.made,kind:args.k,...fault}); raised.push(db.made); }
  }
  return {data:raised,error:null};
 }};
 const memory=new Map();
 /** Two passes: what was found is raised, and what is over is ended. */
 const pass=async()=>{ await keepCompanyAlerts(db,{memory}); await keepCompanyAlerts(db,{memory}); return db.open.map(row=>[row.kind,row.subject,row.reason,...row.names]); };
 const held=agent=>settings.workFaults.get(profileOf(agent));
 const jobs=[];
 settings.cron.set(profileOf(lead),jobs);
 const job=(id,more={})=>{ const made={id,name:`Routine ${id}`,prompt:'Write it.',schedule:{kind:'cron',expr:'0 5 * * *',display:'0 5 * * *'},enabled:true,state:'scheduled',deliver:'local',
  last_status:'ok',last_error:null,last_run_at:new Date().toISOString(),next_run_at:null,profile:profileOf(lead),...more}; jobs.push(made); return made; };
 return {settings,db,pass,held,job,jobs,account,memory};
}

test('an App that lost its connection is one alert for every Agent on it, and is over when it is back everywhere', async t => {
 const {db,pass,held,settings,memory}=await setUp(t);
 const alert=[['app','notion','disconnected','Notion']];
 held(lead).apps=[{app:'notion',state:'connected'}]; held(writer).apps=[{app:'notion',state:'waiting'},{app:'never-signed-in',state:'waiting'},{app:'starting',state:'unknown'}];
 assert.deepEqual(await pass(),[],'an App nobody signed in to is none that was lost');
 held(lead).apps=[{app:'notion',state:'down'}];
 assert.equal(await keepCompanyAlerts(db,{memory}),0,'seen once: Hermes is connecting it again');
 assert.equal(await keepCompanyAlerts(db,{memory}),1,'the next minute it is told');
 held(writer).apps=[{app:'notion',state:'down'}];
 assert.deepEqual(await pass(),alert,'however many Agents it is down for');
 // Unread, unknown or starting again says nothing of whether it is back.
 held(lead).apps=[{app:'notion',state:'connected'}]; held(writer).apps=null; assert.deepEqual(await pass(),alert);
 held(writer).apps=[{app:'notion',state:'unknown'}]; assert.deepEqual(await pass(),alert);
 settings.workFaultsGone=true; assert.deepEqual(await pass(),alert,'nor does an Engine that does not answer'); settings.workFaultsGone=false;
 held(writer).apps=[{app:'notion',state:'connected'}]; assert.deepEqual(await pass(),[]);
 held(writer).apps=[{app:'notion',state:'down'}]; await pass(); assert.equal(db.open[0].id,2,'the same fault later is a new alert');
 held(lead).apps=[]; held(writer).apps=[]; assert.deepEqual(await pass(),[],'switched off or removed, nothing is lost');
});

test('a Routine that failed is told until its next good run, or until it is paused or deleted', async t => {
 const {settings,pass,held,job,jobs}=await setUp(t);
 const failed={last_status:'error',last_error:'private words of the run'};
 const [a,b,c]=[job('aaaa01'),job('bbbb02'),job('cccc03')];
 const alert=id=>['routine',`${lead}/${id}`,'failed',`Routine ${id}`,'Lead'];
 // Late, paused by a person, stopped by a person, never run, and one that found nothing new: none is a failure.
 job('dddd04',{next_run_at:'2020-01-01T00:00:00Z'}); job('dddd05',{...failed,enabled:false,state:'paused'}); job('dddd06',{last_status:'cancelled'}); job('dddd07',{last_status:null,last_run_at:null});
 assert.deepEqual(await pass(),[]);
 for(const one of [a,b,c]) Object.assign(one,failed);
 assert.deepEqual(await pass(),[alert('aaaa01'),alert('bbbb02'),alert('cccc03')]);
 assert.deepEqual(await pass(),[alert('aaaa01'),alert('bbbb02'),alert('cccc03')],'and no second one while it fails again');
 settings.workFaults.set(profileOf(lead),{routines:null}); a.last_status='ok'; assert.equal((await pass()).length,3,'unread, nothing ends');
 settings.workFaults.set(profileOf(lead),{});
 a.last_status='cancelled'; assert.equal((await pass()).length,3,'a run stopped by a person is no good run');
 a.last_status='ok'; Object.assign(b,{enabled:false,state:'paused'}); jobs.splice(jobs.indexOf(c),1);
 assert.deepEqual(await pass(),[]);
 // A one-time Routine that failed runs no more and is still told; its Agent switched off runs none.
 Object.assign(a,{...failed,enabled:false,state:'completed',schedule:{kind:'once',run_at:'2027-01-01T00:00:00Z'}});
 assert.deepEqual(await pass(),[alert('aaaa01')]);
 held(lead).served=false; assert.deepEqual(await pass(),[]);
});

test('a Routine the Engine paused by itself is told, and one whose result could not be sent', async t => {
 const {db,pass,job}=await setUp(t);
 const paused={last_status:'error',enabled:false,state:'paused'};
 job('aaaa01',{...paused,paused_reason:'Auto-paused by scheduler: Cron job has nothing to run.'});
 job('bbbb02',{last_status:'delivery_failed'});
 job('cccc03',{...paused,paused_reason:'Waiting for the new list'});
 // Each says which it was, for the bell's and the phone's words.
 const told=[['routine',`${lead}/aaaa01`,'stopped'],['routine',`${lead}/bbbb02`,'unsent']];
 assert.deepEqual((await pass()).map(row=>row.slice(0,3)),told);
 // An alert raised as `failed` before these two reasons takes its own, and stays the one alert: nothing is raised again.
 for(const row of db.open) row.reason='failed';
 const ids=db.open.map(row=>row.id);
 assert.deepEqual((await pass()).map(row=>row.slice(0,3)),told);
 assert.deepEqual(db.open.map(row=>row.id),ids);
});

test('a Routine whose run failed is told though its next look at an App found nothing new', async t => {
 const {settings,db,pass,job}=await setUp(t);
 job('aaaa01',{script:'gtmworks-look-aaaa01.py'});
 settings.looks.set('aaaa01',{job:'aaaa01',source:'odoo',kind:'crm.lead',name:'Lead',filter:null,where:null,looked_at:seconds(),outcome:'nothing',saved:1,ran_at:seconds()-60,ran_as:'failed'});
 db.told={'openai-codex':new Date().toISOString()};
 assert.deepEqual(await pass(),[],'why it failed is no longer known, and an account\'s alert covers it');
 db.told={'openai-codex':new Date(Date.now()-86400000).toISOString()};
 assert.deepEqual((await pass()).map(row=>row.slice(0,2)),[['routine',`${lead}/aaaa01`]]);
 const look=settings.looks.get('aaaa01'); settings.looks.delete('aaaa01');
 assert.equal((await pass()).length,1,'what its looks found was not read, which ends nothing');
 settings.looks.set('aaaa01',look); look.ran_as='completed'; assert.deepEqual(await pass(),[]);
});

test('a Routine whose run a person stopped raises no alert, before its next look at an App or after it', async t => {
 const {settings,pass,job}=await setUp(t);
 const stopped=job('aaaa01',{script:'gtmworks-look-aaaa01.py',last_status:'cancelled'});
 settings.looks.set('aaaa01',{job:'aaaa01',source:'odoo',kind:'crm.lead',name:'Lead',filter:null,where:null,looked_at:seconds(),outcome:'new',saved:1,ran_at:seconds()-60,ran_as:'cancelled'});
 assert.deepEqual(await pass(),[]);
 stopped.last_status='ok'; settings.looks.get('aaaa01').outcome='nothing';
 assert.deepEqual(await pass(),[],'the look found nothing new after it');
});

test('a request from outside that failed is told until it succeeds, or an Administrator marks it handled', async t => {
 const {settings,db,pass,held}=await setUp(t);
 const alert=id=>['request',`${lead}/leads/${id}`,'failed','leads','Lead'];
 held(lead).requests=[failedRequest(one),failedRequest(two)];
 assert.deepEqual(await pass(),[alert(one),alert(two)]); await pass();
 assert.deepEqual(settings.workAsked.at(-1)[profileOf(lead)],[one,two],'the Engine is asked after the open ones');
 held(lead).requests=[failedRequest(one,{state:'going'})];
 assert.deepEqual(await pass(),[alert(one),alert(two)],'one made again, or too old for the Engine to tell of, has not succeeded');
 held(lead).requests=null; assert.equal((await pass()).length,2);
 held(lead).requests=[failedRequest(one,{state:'done'}),failedRequest(two)]; assert.deepEqual(await pass(),[alert(two)]);
 db.handled.add(db.open.pop().subject); assert.deepEqual(await pass(),[],'handled, it is not told again');
 held(lead).requests=[failedRequest('3'.repeat(32))]; await pass(); db.agents.shift();
 assert.deepEqual(await pass(),[],'an Agent that is gone has no page to open');
});

test('an AI account that stopped is the one alert, not one for each Routine and request it broke', async t => {
 const {settings,db,pass,held,job,account}=await setUp(t);
 const broke=()=>({cause:'account',at:seconds(),providers:['openai-codex']});
 const [a,b]=[job('aaaa01'),job('bbbb02')];
 const stop=()=>{ settings.defaultPool['openai-codex']=[account('main',{last_status:'exhausted'})]; };
 stop(); for(const one of [a,b]) one.last_status='error';
 held(lead).causes={aaaa01:broke(),bbbb02:broke()}; held(lead).requests=[failedRequest(one,broke()),failedRequest(two,broke())];
 const only=[['ai_account','openai-codex','quota','ChatGPT']];
 assert.deepEqual(await pass(),only);
 // A failure of another cause, and one on another provider, is still told beside it.
 held(lead).causes.bbbb02={...broke(),providers:['custom']}; held(lead).requests=[failedRequest(one,broke()),failedRequest(two)];
 assert.deepEqual((await pass()).slice(1).map(row=>row[1]),[`${lead}/bbbb02`,`${lead}/leads/${two}`]);
 b.last_status='ok'; held(lead).requests=[failedRequest(one,broke())];
 settings.poolFail=true; assert.equal((await pass()).length,2,'accounts unread: the request still open is kept, the account\'s too'); settings.poolFail=false;
 db.open=db.open.filter(row=>row.kind==='ai_account');
 // The account works again: what it broke before was told by its alert, and is not raised now.
 settings.defaultPool['openai-codex']=[account('main')]; assert.deepEqual(await pass(),[]); assert.deepEqual(await pass(),[]);
 // It fails for a moment weeks later, too short for an alert of its own: then the Routine's is the only word of it.
 db.told['openai-codex']=new Date(Date.now()-20*86400000).toISOString();
 assert.deepEqual((await pass()).map(row=>row[0]),['routine','request']);
 // Every account switched off by a person raises no alert, so what fails then is told itself.
 db.open.length=0; db.told={}; db.accounts=[{provider:'openai-codex',account:'main',enabled:false,name:null}]; stop();
 assert.deepEqual((await pass()).map(row=>row[0]),['routine','request']); db.accounts=[];
 assert.deepEqual((await pass()).map(row=>row[0]),['routine','request','ai_account'],'and one already told is ended by its own good run alone');
});

test('with accounts that could not be read a failure of theirs waits, and with AI off nothing new is told', async t => {
 const {settings,db,pass,held,job}=await setUp(t);
 job('aaaa01',{last_status:'error'}); held(lead).causes={aaaa01:{cause:'account',at:seconds(),providers:['openai-codex']}}; held(lead).requests=[failedRequest(one)];
 settings.poolFail=true; assert.deepEqual((await pass()).map(row=>row[0]),['request'],'another\'s cause does not wait');
 settings.poolFail=false; db.ai_on=false;
 held(lead).apps=[{app:'notion',state:'down'}];
 assert.deepEqual((await pass()).map(row=>row[0]),['request'],'what was told before stays');
 db.ai_on=true; assert.deepEqual((await pass()).map(row=>row[0]).sort(),['app','request','routine']);
 assert.doesNotMatch(JSON.stringify(db.written),/private words|secret-token|someone@example\.com/);
});

test('a Routine that starts after others and whose run a person stopped raises no alert when its next fire stays asleep', async t => {
 const {settings,pass,job}=await setUp(t);
 const plan=job('aaaa02',{script:'gtmworks-after-aaaa02.py'});
 const starts={job:'aaaa02',slept:true,ran_at:seconds()-60,ran_as:'cancelled',sources:[]}; settings.starts.set('aaaa02',starts);
 assert.deepEqual(await pass(),[]);
 starts.ran_as='failed'; assert.deepEqual((await pass()).map(row=>row.slice(0,2)),[['routine',`${lead}/aaaa02`]],'one that failed is told');
 settings.starts.delete('aaaa02'); assert.equal((await pass()).length,1,'what it starts after was not read, which ends nothing');
 settings.starts.set('aaaa02',starts); starts.ran_as='completed'; assert.deepEqual(await pass(),[]);
 plan.last_status='cancelled'; assert.deepEqual(await pass(),[]);
});
