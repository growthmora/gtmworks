import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { engineServingWithTaskWindow as engineServing } from './engine-records.mjs';
import { cardChannels, estimateCard, reassignCard, reclaimCard, restartCard, setCardChannel, terminateCardRun, triageCard } from '../lib/company-card-recovery.mjs';
import { isEngineRead } from './fake-hermes.mjs';
import { providerRefuses } from './task-window-fake.mjs';

// Spec #2118 (#2159): a Member who may write specifies or decomposes a Task in Triage, reclaims or reassigns one, ends a
// running Run and turns the Engine's notification toggles on and off, each the Engine's own act on its Kanban board, with
// the person's name where the Engine takes one and one line in the Activity log for a reclaim, a reassign and a terminate.
// A Viewer is refused by each route before the Engine is asked. The Engine here is the wire fake shaped as the pinned
// release answers (plugins/kanban/dashboard/plugin_api.py, v0.23.0).
const require=createRequire(import.meta.url);
const {NextRequest}=require('next/server');
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
const omar='20000000-0000-0000-0000-000000000001';

// The person's own session: the Agents they see, their Role, their name, gtmworks's row beside a Task, and the Activity
// log's function, whose calls are kept (`logs`); `logFails` makes it answer an error.
function reader({role='owner',logFails=false}={}) {
 const logs=/** @type {any[]} */([]); const rows=/** @type {any[]} */([]);
 const db={logs,rows,auth:{getUser:async()=>({data:{user:{id:omar}}})},rpc:async(name,args)=>{
  if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
  if(name==='company_app_agents') return {data:agents,error:null};
  if(name==='log_board_task') { logs.push(args); return logFails?{data:null,error:{message:'down'}}:{data:null,error:null}; }
  return {data:null,error:{message:`unexpected ${name}`}};
 },from:table=>{
  if(table==='people') { const who={select:()=>who,eq:()=>who,maybeSingle:async()=>({data:{name:'Omar Abdo'},error:null})}; return who; }
  if(table==='members') { const member={select:()=>member,eq:()=>member,is:()=>member,maybeSingle:async()=>({data:role?{role}:null,error:null})}; return member; }
  assert.equal(table,'kanban_cards');
  const chain={select:()=>chain,eq:()=>chain,then:(done,failed)=>Promise.resolve({data:[],error:null}).then(done,failed)};
  return chain;
 }};
 return db;
}
const ask=(_db,card)=>({company,person:omar,card});
// The Engine names the board on every path (#2162): the route is the path, the board its query.
const pathOf=request=>new URL(String(request.path),'http://engine').pathname;
const writes=fake=>fake.settings.managementRequests.filter(request=>!isEngineRead(request)&&String(request.path).startsWith('/api/plugins/kanban')).map(request=>`${request.method} ${new URL(request.path,'http://m').pathname.replace('/api/plugins/kanban','')}`);

test('Specify and Decompose call the Engine on a Task in Triage with the person\'s name as author, and only there', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const db=reader();
  const rough=kanban.task({title:'Do launch things',status:'triage'}).id;
  kanban.aux.specify={title:'Plan the December launch'};
  assert.deepEqual(await triageCard(db,{...ask(db,rough),act:'specify'}),{state:'done',title:'Plan the December launch',children:0});
  const task=kanban.tasks.find(row=>row.id===rough);
  assert.deepEqual([task.status,task.title],['todo','Plan the December launch']);
  const specify=fake.settings.managementRequests.find(request=>pathOf(request).endsWith('/specify'));
  assert.deepEqual(specify.body,{author:'Omar Abdo'});
  assert.equal(new URL(String(specify.path),'http://engine').searchParams.get('board'),'default');
  assert.equal(kanban.comments.at(-1).author,'Omar Abdo');
  // A Task no longer in Triage is not asked of the Engine.
  const before=writes(fake).length;
  assert.deepEqual(await triageCard(db,{...ask(db,rough),act:'specify'}),{state:'notTriage'});
  assert.equal(writes(fake).length,before);
  // Decompose breaks one up into children, the person's name as author.
  const big=kanban.task({title:'Launch the course',status:'triage'}).id;
  kanban.aux.decompose={children:['Write the emails','Design the ads']};
  assert.deepEqual(await triageCard(db,{...ask(db,big),act:'decompose'}),{state:'done',title:null,children:2});
  assert.equal(fake.settings.managementRequests.filter(request=>pathOf(request).endsWith('/decompose')).at(-1).body.author,'Omar Abdo');
  assert.equal(kanban.links.filter(link=>link.parent_id===big).length,2);
  // A model that does not answer well is not an HTTP error: the Task stays in Triage and the Engine's reason is returned.
  const again=kanban.task({title:'Another idea',status:'triage'}).id;
  kanban.aux.specify={ok:false,reason:'the model gave no plan'};
  assert.deepEqual(await triageCard(db,{...ask(db,again),act:'specify'}),{state:'declined',reason:'the model gave no plan'});
  assert.equal(kanban.tasks.find(row=>row.id===again).status,'triage');
  // A Task of an Agent hidden from the reader is missing.
  const hidden=kanban.task({title:'Seo ideas',status:'triage',assignee:profileOf(seo)}).id;
  assert.deepEqual(await triageCard(db,{...ask(db,hidden),act:'decompose'}),{state:'missing'});
 } finally { await fake.close(); }
});

test('a Task on another board is acted on there: every Engine call names its board (#2162)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const db=reader();
  kanban.makeBoard({slug:'second',name:'Second'});
  const second=kanban.on('second');
  const idea=second.task({title:'Idea on the second board',status:'triage'}).id;
  // Asked of the default board, the Task is not there; asked of its own board, the Engine specifies it there.
  assert.equal((await triageCard(db,{...ask(db,idea),act:'specify'})).state,'missing');
  assert.equal(fake.settings.managementRequests.some(request=>pathOf(request).endsWith('/specify')),false);
  kanban.aux.specify={title:'Plan the second board'};
  assert.deepEqual(await triageCard(db,{...ask(db,idea),act:'specify',board:'second'}),{state:'done',title:'Plan the second board',children:0});
  assert.deepEqual([second.tasks.find(row=>row.id===idea).status,kanban.tasks.some(row=>row.id===idea)],['todo',false]);
  const sent=fake.settings.managementRequests.filter(request=>pathOf(request).endsWith('/specify'));
  assert.deepEqual(sent.map(request=>new URL(String(request.path),'http://engine').searchParams.get('board')),['second']);
 } finally { await fake.close(); }
});

test('a Task reclaimed, reassigned, started again or whose Run is ended on another board is logged with that board (#5283)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const db=reader();
  kanban.makeBoard({slug:'second',name:'Second'});
  const second=kanban.on('second');
  const running=()=>{ const id=second.task({title:'December ads',status:'running',assignee:profileOf(ads),claim_lock:'host:1'}).id; return {id,run:second.run(id,{profile:profileOf(ads)})}; };
  const [taken,given,again,ended]=[running(),running(),running(),running()]; const on={board:'second'};
  assert.equal((await reclaimCard(db,{...ask(db,taken.id),...on},{store:db})).state,'reclaimed');
  assert.equal((await reassignCard(db,{...ask(db,given.id),...on,agent:ads,reclaimFirst:true},{store:db})).state,'reassigned');
  assert.equal((await restartCard(db,{...ask(db,again.id),...on,note:'Shorter'},{store:db})).state,'restarted');
  assert.equal((await terminateCardRun(db,{...ask(db,ended.id),...on,run:ended.run.id},{store:db})).state,'terminated');
  assert.deepEqual(db.logs.map(row=>[row.act,row.task,row.board]),[['task_reclaimed',taken.id,'second'],['task_reassigned',given.id,'second'],
   ['task_reclaimed',again.id,'second'],['run_terminated',ended.id,'second']]);
 } finally { await fake.close(); }
});

test('Reclaim takes a running Task back on the Engine and writes one Activity log line under the person', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const db=reader();
  const stuck=kanban.task({title:'December ads',status:'running',assignee:profileOf(ads),claim_lock:'host:1'}).id;
  kanban.run(stuck,{profile:profileOf(ads)});
  assert.deepEqual(await reclaimCard(db,ask(db,stuck),{store:db}),{state:'reclaimed',logged:true});
  const task=kanban.tasks.find(row=>row.id===stuck);
  assert.deepEqual([task.status,task.claim_lock],['ready',null]);
  assert.match(fake.settings.managementRequests.find(request=>pathOf(request).endsWith('/reclaim')).body.reason,/Omar Abdo/);
  assert.equal(db.logs.length,1);
  assert.deepEqual([db.logs[0].person,db.logs[0].c,db.logs[0].act,db.logs[0].agent,db.logs[0].task,db.logs[0].title],[omar,company,'task_reclaimed',ads,stuck,'December ads']);
  assert.match(db.logs[0].change,/^[0-9a-f-]{36}$/);
  // A Task nobody holds has nothing to reclaim: nothing is logged.
  assert.deepEqual(await reclaimCard(db,ask(db,stuck),{store:db}),{state:'idle'});
  assert.equal(db.logs.length,1);
  // A Task of an Agent hidden from the reader is missing, and nothing of it changes.
  const hidden=kanban.task({title:'Seo keywords',status:'running',assignee:profileOf(seo),claim_lock:'host:2'}).id;
  assert.deepEqual(await reclaimCard(db,ask(db,hidden),{store:db}),{state:'missing'});
  assert.equal(kanban.tasks.find(row=>row.id===hidden).status,'running');
 } finally { await fake.close(); }
});

test('Reassign gives a Task to an Agent the person sees, reclaiming first only when asked, and logs it', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const db=reader();
  const stuck=kanban.task({title:'December ads',status:'running',assignee:companyProfile,claim_lock:'host:1'}).id;
  kanban.run(stuck,{profile:companyProfile});
  // Still running with no reclaim: the Engine refuses and nothing changes or is logged.
  const refused=await reassignCard(db,{...ask(db,stuck),agent:ads,reclaimFirst:false},{store:db});
  assert.equal(refused.state,'refused');
  assert.equal(kanban.tasks.find(row=>row.id===stuck).assignee,companyProfile);
  assert.equal(db.logs.length,0);
  // With the reclaim it goes to the Agent, the Engine told the person's name.
  assert.deepEqual(await reassignCard(db,{...ask(db,stuck),agent:ads,reclaimFirst:true},{store:db}),{state:'reassigned',logged:true});
  assert.equal(kanban.tasks.find(row=>row.id===stuck).assignee,profileOf(ads));
  const sent=fake.settings.managementRequests.find(request=>pathOf(request).endsWith('/reassign')&&request.body.reclaim_first===true);
  assert.deepEqual([sent.body.profile,sent.body.reason],[profileOf(ads),'Reassigned by Omar Abdo']);
  assert.deepEqual([db.logs[0].act,db.logs[0].agent,db.logs[0].task],['task_reassigned',ads,stuck]);
  // An Agent the person does not see is no one to give a Task to; so is anything that is not an Agent's id.
  assert.deepEqual(await reassignCard(db,{...ask(db,stuck),agent:seo,reclaimFirst:false},{store:db}),{state:'assigneeInvalid'});
  assert.deepEqual(await reassignCard(db,{...ask(db,stuck),agent:'lead',reclaimFirst:false},{store:db}),{state:'invalid'});
  // An id sent in capitals is the same Agent: the database writes lower case, and the log names the lower-case id (#2159 review).
  assert.deepEqual(await reassignCard(db,{...ask(db,stuck),agent:ads.toUpperCase(),reclaimFirst:true},{store:db}),{state:'reassigned',logged:true});
  assert.equal(db.logs[1].agent,ads);
  assert.equal(db.logs.length,2);
  // One the provider just refused starts at once with the other Agent (#5395).
  const held=kanban.task({title:'Gift card page',status:'running',assignee:companyProfile}).id; providerRefuses(kanban,held,'HTTP 402: Insufficient credits.');
  assert.equal((await reassignCard(db,{...ask(db,held),agent:ads,reclaimFirst:false},{store:db})).state,'reassigned');
  assert.equal(kanban.tasks.find(row=>row.id===held).status,'running');
 } finally { await fake.close(); }
});

test('Terminate ends one open Run of the Task through the Engine, and a Run that ended or is another Task\'s is not ended', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const db=reader();
  const id=kanban.task({title:'December ads',status:'running',assignee:profileOf(ads),claim_lock:'host:1'}).id;
  const old=kanban.run(id,{profile:profileOf(ads),status:'done',outcome:'completed',ended_at:5});
  const open=kanban.run(id,{profile:profileOf(ads)});
  const other=kanban.task({title:'Other',status:'running',assignee:profileOf(ads),claim_lock:'host:3'}).id;
  const otherRun=kanban.run(other,{profile:profileOf(ads)});
  assert.deepEqual(await terminateCardRun(db,{...ask(db,id),run:old.id},{store:db}),{state:'ended'});
  assert.deepEqual(await terminateCardRun(db,{...ask(db,id),run:otherRun.id},{store:db}),{state:'missing'});
  assert.deepEqual(await terminateCardRun(db,{...ask(db,id),run:'1'},{store:db}),{state:'invalid'});
  assert.equal(writes(fake).filter(line=>line.includes('/terminate')).length,0,'the Engine is asked for none of them');
  assert.deepEqual(await terminateCardRun(db,{...ask(db,id),run:open.id},{store:db}),{state:'terminated',logged:true});
  assert.equal(kanban.runs.find(row=>row.id===open.id).outcome,'reclaimed');
  assert.match(fake.settings.managementRequests.find(request=>pathOf(request).endsWith(`/runs/${open.id}/terminate`)).body.reason,/Omar Abdo/);
  assert.deepEqual([db.logs[0].act,db.logs[0].agent,db.logs[0].task,db.logs[0].title],['run_terminated',ads,id,'December ads']);
  // Ended now, so ending it again is the Engine's 409, said as ended.
  assert.deepEqual(await terminateCardRun(db,{...ask(db,id),run:open.id},{store:db}),{state:'ended'});
 } finally { await fake.close(); }
});

test('an act the Activity log could not keep is still done, and says so', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const db=reader({logFails:true});
  const id=kanban.task({title:'December ads',status:'running',assignee:profileOf(ads),claim_lock:'host:1'}).id;
  kanban.run(id,{profile:profileOf(ads)});
  assert.deepEqual(await reclaimCard(db,ask(db,id),{store:db}),{state:'reclaimed',logged:false});
  assert.equal(kanban.tasks.find(row=>row.id===id).status,'ready');
  assert.equal(db.logs.length,3,'tried again twice');
  assert.equal(new Set(db.logs.map(line=>line.change)).size,1,'every try names the one change, so a retry writes one row');
 } finally { await fake.close(); }
});

test('the notification toggles list only the platforms the Engine has connected, and each subscribes or unsubscribes the Task', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const db=reader();
  const id=kanban.task({title:'December ads',status:'ready',assignee:profileOf(ads)}).id;
  // None connected: no toggles.
  assert.deepEqual(await cardChannels(db,ask(db,id)),{state:'found',channels:[]});
  kanban.homeChannels=[{platform:'telegram',chat_id:'-100123',thread_id:'',name:'Marketing room'},{platform:'slack',chat_id:'C0ABC',thread_id:'',name:'Home'}];
  const read=await cardChannels(db,ask(db,id));
  assert.deepEqual(read,{state:'found',channels:[{platform:'telegram',name:'Marketing room',subscribed:false},{platform:'slack',name:'Home',subscribed:false}]});
  assert.ok(!JSON.stringify(read).includes('-100123'),'a chat id never leaves');
  assert.deepEqual(await setCardChannel(db,{...ask(db,id),platform:'telegram',on:true}),{state:'set'});
  assert.deepEqual((await cardChannels(db,ask(db,id))).channels.map(channel=>[channel.platform,channel.subscribed]),[['telegram',true],['slack',false]]);
  assert.ok(kanban.subscribed.get('telegram').has(id),'the Engine holds the subscription');
  assert.deepEqual(await setCardChannel(db,{...ask(db,id),platform:'telegram',on:false}),{state:'set'});
  assert.ok(!kanban.subscribed.get('telegram').has(id));
  // A platform with no home channel is not offered and is refused if asked.
  assert.deepEqual(await setCardChannel(db,{...ask(db,id),platform:'discord',on:true}),{state:'noHome'});
  assert.deepEqual(await setCardChannel(db,{...ask(db,id),platform:'../x',on:true}),{state:'invalid'});
  assert.deepEqual(await setCardChannel(db,{...ask(db,id),platform:'slack',on:'yes'}),{state:'invalid'});
  // A Task of an Agent hidden from the reader has none.
  const hidden=kanban.task({title:'Seo keywords',status:'ready',assignee:profileOf(seo)}).id;
  assert.deepEqual(await cardChannels(db,ask(db,hidden)),{state:'missing'});
  assert.deepEqual(await setCardChannel(db,{...ask(db,hidden),platform:'slack',on:true}),{state:'missing'});
 } finally { await fake.close(); }
});

// Each route runs for real with its database and board read replaced: a Viewer is refused before the Engine is asked, a
// Contributor is let through, and a person who is no Member finds nothing.
function loadRoute(file,db) {
 const imports={
  'next/server':require('next/server'),
  '@/lib/supabase':{supabase:async()=>db},
  // The Task act's Activity row is the server's own write (#3357): the route's server client is the same double.
  '@/lib/company-engine.mjs':{serviceDb:()=>db},
  '@/lib/app-origin.mjs':{crossSiteWrite:()=>false},
  '@/lib/company-board.mjs':{readCompanyBoard:async()=>({state:'missing',cards:[],main:null,lines:[]})},
 };
 const loadAt=url=>{
  const exports={};
  const {outputText}=ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
  const resolve=name=>{
   if(name in imports) return imports[name];
   if(name.startsWith('@/')) { const real=name.slice(2); return real.endsWith('.mjs')?require(`../${real}`):loadAt(new URL(`../${real}`,import.meta.url)); }
   if(name.startsWith('.')) {
    const target=new URL(name,url);
    const found=/\.(ts|tsx|mjs|js)$/.test(target.pathname)?target:new URL(`${target.href}.ts`);
    return found.pathname.endsWith('.mjs')?require(fileURLToPath(found)):loadAt(found);
   }
   return require(name);
  };
  runInNewContext(outputText,{exports,require:resolve,URL,URLSearchParams,Error,Response,Request,Headers,process});
  return exports;
 };
 return loadAt(new URL(`../${file}`,import.meta.url));
}
const post=(route,path,body)=>route.POST(new NextRequest(`http://app.test${path}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));

test('a Viewer is refused by each route before the Engine is asked, a Contributor is let through, and a stranger finds nothing', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const stuck=kanban.task({title:'December ads',status:'running',assignee:profileOf(ads),claim_lock:'host:1'}).id;
  const run=kanban.run(stuck,{profile:profileOf(ads)});
  const rough=kanban.task({title:'Do launch things',status:'triage',assignee:profileOf(ads)}).id;
  kanban.homeChannels=[{platform:'telegram',chat_id:'-1',thread_id:'',name:'Home'}];
  const requests=[
   ['triage',{action:'specify',card:rough}],['triage',{action:'decompose',card:rough}],
   ['recover',{action:'reclaim',card:stuck}],['recover',{action:'reassign',card:stuck,agent:lead,reclaimFirst:true}],['recover',{action:'terminate',card:stuck,run:run.id}],
   ['notify',{card:stuck,platform:'telegram',on:true}],
  ];
  for(const [role,status] of [['viewer',403],[null,404]]) {
   const db=reader({role});
   for(const [route,body] of requests) {
    const response=await post(loadRoute(`app/api/board/card/${route}/route.ts`,db),`/api/board/card/${route}`,{company,...body});
    assert.equal(response.status,status,`${role??'a stranger'}: ${route} ${body.action??'toggle'}`);
   }
   const listed=await loadRoute('app/api/board/card/notify/route.ts',db).GET(new NextRequest(`http://app.test/api/board/card/notify?company=${company}&card=${stuck}`));
   assert.equal(listed.status,status,`${role??'a stranger'}: the toggles are not listed`);
   assert.equal(db.logs.length,0);
  }
  assert.deepEqual(writes(fake),[],'the Engine was asked for none of them');
  assert.equal(kanban.tasks.find(row=>row.id===stuck).status,'running');
  // A Contributor does each.
  const db=reader({role:'contributor'});
  const sent=async(route,body)=>{ const response=await post(loadRoute(`app/api/board/card/${route}/route.ts`,db),`/api/board/card/${route}`,{company,...body}); return [response.status,await response.json()]; };
  assert.deepEqual(await sent('triage',{action:'specify',card:rough}),[200,{done:true,title:null,children:0}]);
  assert.deepEqual(await sent('recover',{action:'terminate',card:stuck,run:run.id}),[200,{done:'terminated',logged:true}]);
  assert.deepEqual((await sent('recover',{action:'reclaim',card:stuck}))[0],409,'a Task nobody holds has nothing to reclaim');
  assert.deepEqual(await sent('recover',{action:'reassign',card:stuck,agent:lead,reclaimFirst:false}),[200,{done:'reassigned',logged:true}]);
  assert.deepEqual(await sent('notify',{card:stuck,platform:'telegram',on:true}),[200,{set:true}]);
  assert.deepEqual((await sent('recover',{action:'bogus',card:stuck}))[0],400);
 } finally { await fake.close(); }
});

test('an estimate is the Engine\'s guess for a title or for a Task, and one that failed never says the Engine\'s reason (#4908)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const db=reader(); const who={company,person:omar};
  const guess={state:'estimated',tokens:42000,size:'M',why:'Three ads, one image each.'};
  assert.deepEqual(await estimateCard(db,{...who,title:'December ad copy',description:'Three ads'}),guess);
  const card=kanban.task({title:'December ad copy',status:'ready'}).id;
  assert.deepEqual(await estimateCard(db,{...who,card}),guess);
  const asked=fake.settings.managementRequests.filter(request=>pathOf(request).endsWith('/estimate'));
  assert.deepEqual(asked.map(request=>[pathOf(request),request.body]),[['/api/plugins/kanban/estimate',{title:'December ad copy',body:'Three ads'}],[`/api/plugins/kanban/tasks/${card}/estimate`,{}]]);
  kanban.aux.estimate={ok:false,reason:'LLM error: AuthenticationError'};
  assert.deepEqual(await estimateCard(db,{...who,card}),{state:'declined'});
  assert.deepEqual(await estimateCard(db,{...who,title:'  '}),{state:'invalid'});
  const hidden=kanban.task({title:'Seo keywords',status:'ready',assignee:profileOf(seo)}).id;
  assert.deepEqual(await estimateCard(db,{...who,card:hidden}),{state:'missing'});
 } finally { await fake.close(); }
});

test('a running Task takes a note and starts again with it in one act, and a step that fails says where it stopped (#4908)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const running=title=>{ const id=kanban.task({title,status:'running',assignee:profileOf(ads),claim_lock:`host:${title}`}).id; kanban.run(id,{profile:profileOf(ads)}); return id; };
  const act=(db,card,note='Use the new logo')=>restartCard(db,{company,person:omar,card,note},{store:db});
  const db=reader(); const id=running('December ads');
  assert.deepEqual(await act(db,id),{state:'restarted',logged:true});
  const task=kanban.tasks.find(row=>row.id===id);
  assert.equal(task.status,'running','the tick asked for started it again');
  assert.deepEqual(kanban.runs.filter(run=>run.task_id===id).map(run=>run.outcome),['reclaimed',null]);
  assert.ok(kanban.prompts.at(-1).prompt.includes('Use the new logo'));
  assert.deepEqual(db.logs.map(row=>row.act),['task_reclaimed']);
  // The note is not posted: nothing else is asked, and the person still has it.
  const first=running('Weekly report');
  fake.settings.managedFail=(method,path)=>method==='POST'&&path.includes('/comments')?500:null;
  assert.deepEqual(await act(reader(),first),{state:'halfway',at:'note'});
  assert.equal(kanban.tasks.find(row=>row.id===first).status,'running');
  // The note is posted and the Run could not be stopped: it stays on the Task.
  fake.settings.managedFail=(method,path)=>method==='POST'&&path.includes('/reclaim')?500:null;
  assert.deepEqual(await act(reader(),first),{state:'halfway',at:'stop'});
  assert.equal(kanban.comments.filter(comment=>comment.task_id===first).length,1);
  // Its Agent finished it while the note was on its way: the finished work is not started again.
  const ended=running('Price list');
  fake.settings.managedFail=(method,path)=>{ if(method==='POST'&&path.includes('/reclaim')) { Object.assign(kanban.tasks.find(row=>row.id===ended),{status:'done',claim_lock:null,current_run_id:null}); for(const run of kanban.runs) if(run.task_id===ended) Object.assign(run,{outcome:'completed',ended_at:1}); } return null; };
  assert.deepEqual(await act(reader(),ended),{state:'halfway',at:'start'});
  assert.equal(kanban.tasks.find(row=>row.id===ended).status,'done');
  fake.settings.managedFail=null;
  const idle=kanban.task({title:'Not started',status:'todo'}).id;
  assert.deepEqual(await act(reader(),idle),{state:'idle'});
  assert.deepEqual(await act(reader(),first,'  '),{state:'invalid'});
 } finally { await fake.close(); }
});
