import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { defaultSidebarView, sidebarView } from '../lib/sidebar.mjs';

// #3426: the person's sidebar view is kept for them on the server, so the same person on a second browser reads the view
// the first one kept. The real route runs with only its I/O replaced (as account-delete.test.mjs does): the database is
// a map of rows by person and Company, as public.sidebar_views keeps them, and each browser is its own request.
const company='c3426000-0000-4000-8000-000000000001';
const other='c3426000-0000-4000-8000-000000000002';
const omar='a3426000-0000-4000-8000-000000000001', sara='a3426000-0000-4000-8000-000000000002', nour='a3426000-0000-4000-8000-000000000003';
const require=createRequire(import.meta.url);
function load(file,imports) {
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 runInNewContext(outputText,{exports,require:name=>imports[name]??require(name.replace(/^@\//,'../')),URL,URLSearchParams,Error,Response,Request,Headers,process});
 return exports;
}

// The server: rows by person and Company; `members` the Companies each person is a Member of; `roles` each person's Role
// there (a Viewer unless named); `failing` an RPC that errs.
function server({members={[omar]:[company]},roles={},failing=null}={}) {
 const rows=new Map(); const calls=[];
 const client=person=>({auth:{getUser:async()=>({data:{user:person?{id:person}:null}})},
  rpc:async(name,args)=>{
   calls.push([name,args]);
   if(failing===name) return {data:null,error:{message:'down'}};
   const member=(members[person]??[]).includes(args.c);
   const key=`${person} ${args.c}`, kept=rows.get(key)??{view:{},revision:0};
   // As public.sidebar_view_kept and public.set_sidebar_view(c, chosen, revision) (#3489): a view with its revision, and
   // a write only over the revision kept now; Reset view empties the view and raises the revision.
   if(name==='sidebar_view_kept') return {data:member?structuredClone(kept):null,error:null};
   assert.equal(name,'set_sidebar_view');
   // The previous release's set_sidebar_view(c, chosen) is gone since the cutover (#3500): every write names a revision.
   assert.ok(Number.isSafeInteger(args.revision),'set_sidebar_view is called with the revision');
   if(!member) return {data:null,error:null};
   if(args.revision!==kept.revision) return {data:{kept:false,...structuredClone(kept)},error:null};
   rows.set(key,{view:structuredClone(args.chosen??{}),revision:kept.revision+1});
   return {data:{kept:true,revision:kept.revision+1},error:null};
  }});
 // One browser: the routes as the signed-in person reaches them, from a page drawn for `drawnFor` (the same person,
 // unless another tab has signed in as someone else since).
 const browser=(person,drawnFor=person)=>{
  const {NextRequest}=require('next/server');
  const route=load('app/api/sidebar/view/route.ts',{
   '@/lib/supabase':{supabase:async()=>client(person)},
   '@/lib/route-permissions.mjs':{
    routePermission:async(db,file,method,asked,who)=>{ assert.equal(file,'app/api/sidebar/view/route.ts'); return (members[who]??[]).includes(asked)?'allowed':'refused'; },
    standingIn:async(db,asked,who)=>(members[who]??[]).includes(asked)?(roles[who]??'viewer'):null,
   },
  });
  // The revision this browser last read or kept, sent with its next save, as app/sidebar-view.tsx does.
  let revision=0;
  const answered=async answer=>{ const body=await answer.json(); if(typeof body.revision==='number') revision=body.revision; return {status:answer.status,body}; };
  return {
   read:async(at=company)=>answered(await route.GET(new NextRequest(`http://app.test/api/sidebar/view?company=${at}&person=${drawnFor}`))),
   keep:async(view,at=company,given={})=>answered(await route.PUT(new NextRequest('http://app.test/api/sidebar/view',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:at,person:drawnFor,view,revision:'sent' in given?given.sent:revision})}))),
  };
 };
 return {browser,rows,calls,roles};
}

test('the view one browser keeps is the view the same person reads on a second browser (#3426)', async () => {
 const {browser}=server();
 const laptop=browser(omar), phone=browser(omar);
 assert.deepEqual((await phone.read()).body,{view:defaultSidebarView,revision:0},'nothing kept yet: the default');
 const chosen={conversations:{sort:'name',group:'agent',rows:'two',unread:true,agents:['lead']},projects:{sort:'manual',order:['ads p1'],agents:[]},
  sections:{order:['conversations','agents','projects','addons','more'],hidden:['more'],folded:['agents']}};
 const kept=await laptop.keep(chosen);
 assert.equal(kept.status,200);
 assert.deepEqual(kept.body.view,sidebarView(chosen));
 const read=await phone.read();
 assert.equal(read.status,200);
 assert.deepEqual(read.body.view,sidebarView(chosen),'the phone shows the laptop\'s view');
 assert.equal(read.body.view.conversations.group,'agent');
 assert.equal(read.body.view.conversations.rows,'two');
 assert.deepEqual(read.body.view.sections.order,['conversations','agents','projects','addons','more']);
});

test('a view is kept whole and only with choices the sidebar knows; Reset view puts the default back (#3426)', async () => {
 const {browser,rows}=server();
 const laptop=browser(omar);
 await laptop.keep({conversations:{sort:'size',group:'agent'},sections:{hidden:['agents','bogus']},extra:'<script>'});
 const stored=rows.get(`${omar} ${company}`).view;
 assert.deepEqual(stored,sidebarView({conversations:{group:'agent'},sections:{hidden:['agents']}}),'unknown choices are dropped before they are kept');
 assert.equal('extra' in stored,false);
 const reset=await laptop.keep(null);
 assert.equal(reset.status,200);
 assert.deepEqual(reset.body.view,defaultSidebarView);
 assert.deepEqual(rows.get(`${omar} ${company}`),{view:{},revision:2},'Reset view keeps nothing of the view, at a new revision');
 assert.deepEqual((await browser(omar).read()).body.view,defaultSidebarView);
});

test('each person keeps their own view, and nobody keeps or reads one in a Company they are not a Member of (#3426)', async () => {
 const {browser,calls}=server({members:{[omar]:[company],[sara]:[company],[nour]:[other]}});
 await browser(omar).keep({conversations:{sort:'name'}});
 assert.deepEqual((await browser(sara).read()).body.view,defaultSidebarView,'another Member has their own view');
 const outsider=browser(nour);
 assert.equal((await outsider.read()).status,404);
 const refused=await outsider.keep({conversations:{sort:'created'}});
 assert.equal(refused.status,404);
 assert.equal(calls.filter(([name,args])=>name==='set_sidebar_view'&&args.c===company).length,1,'the outsider\'s write never reached the database');
 assert.equal((await browser(null).read()).status,401,'signed out');
 assert.equal((await browser(omar).keep({},'not-a-company')).status,400);
});

test('a read or a save the database cannot answer says so, and the sidebar keeps what it shows (#3426)', async () => {
 assert.deepEqual((await server({failing:'sidebar_view_kept'}).browser(omar).read()),{status:503,body:{error:'sidebarUnavailable'}});
 assert.deepEqual((await server({failing:'set_sidebar_view'}).browser(omar).keep({})),{status:503,body:{error:'sidebarViewNotSaved'}});
});

test('a page drawn for one person keeps and reads nothing once another has signed in, so it never changes their view (#3426)', async () => {
 const {browser,rows,calls}=server({members:{[omar]:[company],[sara]:[company]}});
 await browser(sara).keep({conversations:{sort:'name'}});
 // Omar's tab, left open after Sara signed in in another: its save and its Reset view are refused, and Sara's view stays.
 const stale=browser(sara,omar);
 assert.deepEqual(await stale.keep({conversations:{sort:'created'}}),{status:409,body:{error:'readerChanged'}});
 assert.deepEqual(await stale.keep(null),{status:409,body:{error:'readerChanged'}});
 assert.deepEqual(await stale.read(),{status:409,body:{error:'readerChanged'}});
 assert.equal(rows.get(`${sara} ${company}`).view.conversations.sort,'name');
 assert.equal(calls.filter(([name])=>name==='set_sidebar_view').length,1,'only Sara\'s own save reached the database');
 // A request that names no person is refused too.
 assert.equal((await browser(sara,null).keep({})).status,400);
});

test('two browsers of one person never put back each other\'s older choices: a save over an older revision is answered the view kept now (#3489)', async () => {
 const {browser,rows}=server();
 const laptop=browser(omar), phone=browser(omar);
 await laptop.read(); await phone.read();
 // The laptop keeps a change first.
 const first=await laptop.keep(sidebarView({conversations:{sort:'name'}}));
 assert.deepEqual(first,{status:200,body:{view:sidebarView({conversations:{sort:'name'}}),revision:1}});
 // The phone, from the view it read before, keeps a different change: refused, and told the laptop's view.
 const stale=await phone.keep(sidebarView({conversations:{group:'agent'}}));
 assert.deepEqual(stale,{status:409,body:{error:'sidebarViewChanged',view:sidebarView({conversations:{sort:'name'}}),revision:1}});
 assert.deepEqual(rows.get(`${omar} ${company}`).view,sidebarView({conversations:{sort:'name'}}),'the laptop\'s change stays');
 // It makes its change again on that view and keeps both together.
 const both=await phone.keep({...stale.body.view,conversations:{...stale.body.view.conversations,group:'agent'}});
 assert.equal(both.status,200);
 assert.deepEqual(rows.get(`${omar} ${company}`),{view:sidebarView({conversations:{sort:'name',group:'agent'}}),revision:2});
 // A Reset view from the laptop's older revision is refused the same way, and one the laptop then sends again is kept.
 const reset=await laptop.keep(null);
 assert.equal(reset.status,409);
 assert.deepEqual(await laptop.keep(null),{status:200,body:{view:defaultSidebarView,revision:3}});
 // The phone, which read before the reset, cannot bring its view back.
 assert.equal((await phone.keep(sidebarView({conversations:{sort:'created'}}))).status,409);
 assert.deepEqual(rows.get(`${omar} ${company}`).view,{});
});

test('an Administrator keeps the People filter and Group by Person; a non-Administrator is read and saved without them (#3904)', async () => {
 const roles = {};
 const { browser, rows } = server({ members: { [omar]: [company], [sara]: [company] }, roles });
 roles[omar] = 'owner';
 const chosen = { conversations: { group: 'person', everyone: true, people: ['mona'] } };
 const kept = await browser(omar).keep(chosen);
 assert.equal(kept.status, 200);
 assert.deepEqual(kept.body.view.conversations, sidebarView(chosen, { admin: true }).conversations);
 // Sara was an Administrator when she kept the choice, and is not one now: what she reads drops it.
 const hers = browser(sara);
 roles[sara] = 'owner';
 assert.equal((await hers.keep(chosen)).status, 200);
 assert.deepEqual(rows.get(`${sara} ${company}`).view.conversations, sidebarView(chosen, { admin: true }).conversations);
 roles[sara] = 'manager';
 assert.deepEqual((await hers.read()).body, { view: defaultSidebarView, revision: 1 });
 // A save made while she is not an Administrator keeps no person choice either.
 const saved = await hers.keep(chosen);
 assert.equal(saved.status, 200);
 assert.deepEqual(saved.body.view.conversations, defaultSidebarView.conversations);
 assert.deepEqual(rows.get(`${sara} ${company}`).view.conversations, defaultSidebarView.conversations);
});

test('a save names the revision it was built on; a page of the previous release, which names none, is refused since the cutover (#3489, #3500)', async () => {
 const {browser,calls,rows}=server();
 for(const sent of [-1,1.5,'1',null]) assert.deepEqual(await browser(omar).keep({},company,{sent}),{status:400,body:{error:'sidebarInvalid'}},String(sent));
 assert.equal(calls.length,0);
 await browser(omar).keep({conversations:{sort:'name'}});
 // A tab left open over the update sends no revision: its save is refused before the database, and the view kept stays.
 const earlier=await browser(omar).keep({conversations:{group:'agent'}},company,{sent:undefined});
 assert.deepEqual(earlier,{status:400,body:{error:'sidebarInvalid'}});
 assert.deepEqual(rows.get(`${omar} ${company}`),{view:sidebarView({conversations:{sort:'name'}}),revision:1});
 assert.equal(calls.length,1,'only the save with its revision reached the database');
 assert.equal((await browser(nour).keep({},company,{sent:undefined})).status,400,'not a Member: refused all the same');
});

test('a stored view keeps Group by label and the labels filter with the rest (#3908)', async () => {
 const {browser,rows}=server();
 const chosen={conversations:{group:'label',labels:['l1']}};
 const kept=await browser(omar).keep(chosen);
 assert.equal(kept.status,200);
 assert.deepEqual(kept.body.view.conversations,sidebarView(chosen).conversations);
 assert.deepEqual(rows.get(`${omar} ${company}`).view.conversations,sidebarView(chosen).conversations);
});

test('a stored view keeps saved views, and a non-Administrator reads and saves them without People choices (#3911)', async () => {
 const roles = {};
 const { browser, rows } = server({ members: { [omar]: [company], [sara]: [company] }, roles });
 roles[omar] = 'owner';
 const chosen = { conversations: { sort: 'activity', group: 'day', rows: 'one' }, saved: [
  { id: 'v1', name: 'Clients', conversations: { sort: 'name', group: 'label', then: 'status', rows: 'two', unread: true, agents: ['lead'], everyone: true, people: ['mona'], labels: ['client'] } },
 ] };
 const kept = await browser(omar).keep(chosen);
 assert.equal(kept.status, 200);
 assert.deepEqual(kept.body.view.saved, sidebarView(chosen, { admin: true }).saved);
 assert.deepEqual(rows.get(`${omar} ${company}`).view.saved, sidebarView(chosen, { admin: true }).saved);
 roles[sara] = 'owner';
 const saraBrowser = browser(sara);
 assert.equal((await saraBrowser.keep(chosen)).status, 200);
 roles[sara] = 'manager';
 assert.deepEqual((await saraBrowser.read()).body.view.saved, sidebarView(chosen, { admin: false }).saved, 'a demoted Administrator reads the saved view without People choices');
 const saved = await saraBrowser.keep(chosen);
 assert.equal(saved.status, 200);
 assert.deepEqual(saved.body.view.saved[0].conversations, sidebarView(chosen, { admin: false }).saved[0].conversations);
});

test('a stored view keeps Then by and the folded inner groups; a non-Administrator reads Then by Person or a match dropped (#3910)', async () => {
 const {browser,rows}=server();
 const chosen={conversations:{group:'agent',then:'day',folded:['agent:lead>today','agent:ads>today']}};
 const kept=await browser(omar).keep(chosen);
 assert.equal(kept.status,200);
 assert.deepEqual(kept.body.view.conversations,sidebarView(chosen).conversations);
 assert.deepEqual(rows.get(`${omar} ${company}`).view.conversations,sidebarView(chosen).conversations);
 assert.deepEqual((await browser(omar).read()).body.view.conversations,sidebarView(chosen).conversations,'the phone reads Then by and its folds');
 const readPerson=sidebarView({conversations:{group:'status',then:'person'}});
 assert.equal(readPerson.conversations.then,'none','a non-Administrator reads Then by Person dropped');
 const readDemoted=sidebarView({conversations:{group:'person',then:'status'}});
 assert.deepEqual([readDemoted.conversations.group,readDemoted.conversations.then],['status','none'],'a demoted Group by Person drops Then by status with it');
});
