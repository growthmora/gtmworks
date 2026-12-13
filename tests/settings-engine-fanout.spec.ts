import { test, expect, freshSeed } from './fresh-seed';
import type { Request } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { giveSharedSpace } from './shared-space';
import { i18n } from '../lib/i18n.mjs';

// Settings shows every section's Engine-backed parts within a second of its page, however many Agents the Company has
// (#2478). The Company has 20 Agents, each with its own profile in the Engine, and every call to the Engine takes 150 ms.
// A part used to read each Agent's profile with several calls, a few at a time: on the production install 19 Agents made
// Models 17 s and Apps 18 s. gtmworks's plugin answers every profile's reads in one call (gtmworks-plugin/profile_reads.py),
// so a part is one call, and each section has no "Reading…" left one second after its page has drawn, with each of its
// reads answered, none in an error (#2521).
// The Company has its shared space recorded, as every Company does (#3109): its parts are then good reads the web process
// keeps, so a visit draws them at once with the last good read and reads the Engine again behind it, one part at a time
// (ADR 0030). Nothing is left to read for a person then; each read behind still answers, none in an error, each within a
// second of its own ask.
// The Engine holds what production's does (#2478, the reading after the one call, 23 s on Providers): every profile holds
// the Company's OpenCode Go key, whose served list is read from the provider with the key the Engine reveals, and the
// Engine's reveal route admits five reveals per 30 seconds, as v0.23.0's does.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const co=`co-${company.replaceAll('-','')}`;
// The provider's own list of the models it serves the Company's key (lib/served-models.mjs).
let openCode:Server; let openCodeBase='';
const AGENTS=20;
const en=i18n('en').t;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 openCode=createServer((request,response)=>{ response.writeHead(200,{'Content-Type':'application/json'}); response.end(JSON.stringify({object:'list',data:[{id:'glm-5.3'},{id:'kimi-k2.5'}]})); });
 await new Promise<void>(done=>openCode.listen(0,'127.0.0.1',()=>done()));
 const address=openCode.address();
 openCodeBase=`http://127.0.0.1:${typeof address==='object'&&address?address.port:0}/zen/go/v1`;
 fake=await laneHermes();
 const lead=randomUUID();
 const rows=[{id:lead,name:'Lead',profile:co,main:true},...Array.from({length:AGENTS-1},(_,at)=>{ const id=randomUUID(); return {id,name:`Agent ${at+1}`,profile:`ag-${id.replaceAll('-','')}`,main:false}; })];
 for(const row of rows) fake.settings.profiles.set(row.profile,{soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{},credentials:{},
  display_name:row.name,description:'Works for the team.',description_auto:false,bot_title:'Marketing',env:{OPENCODE_GO_API_KEY:'sk-go-test-fanout-0123456789',OPENCODE_GO_BASE_URL:openCodeBase}});
 // The Company's shared space, as every Company has it (#3109): its profile holds the Company's keys, and the space is recorded.
 await giveSharedSpace(fake,company,{provider:'anthropic',model:'claude-opus-4-6',env:{OPENCODE_GO_API_KEY:'sk-go-test-fanout-0123456789',OPENCODE_GO_BASE_URL:openCodeBase}});
 fake.settings.envRows.push({env:'OPENCODE_GO_API_KEY',provider:'opencode-go',label:'OpenCode Go',primary:true,password:true,category:'provider'});
 fake.settings.providerModels['opencode-go']=['mimo-v2-omni','glm-5.3','kimi-k2.5'];
 fake.settings.revealLimit=true;
 fake.settings.defaultCredentials.anthropic='test-only-claude-oauth';
 fake.settings.subscriptionModels.anthropic=['claude-opus-4-6','claude-sonnet-4-6'];
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ${rows.map(row=>`('${row.id}','${company}','${randomUUID()}','${row.name}',${row.main},'${row.profile}')`).join(',')};
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${co}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterEach(()=>{ fake.settings.managedDelay=null; });
test.afterAll(async()=>{ await fake?.close(); await new Promise(done=>openCode?.close(done)); });

// Each section, what gtmworks stores that it draws at once, and what fills in from the Engine.
const sections:{name:string,address:string,stored:string,filled:string}[]=[
 {name:'Models',address:'/c/rs-learning/settings?section=models',stored:'#sov-h',filled:'#md-voice-head'},
 {name:'Apps',address:'/c/rs-learning/settings?section=apps',stored:'#sov-h',filled:'#apps-q'},
 {name:'Company',address:'/c/rs-learning/settings?section=company',stored:'#co-name',filled:'#co-tools'},
 {name:'Learning',address:'/c/rs-learning/settings?section=learning',stored:'#sov-h',filled:'section[aria-labelledby="ln-h-rules"]'},
 {name:'Routines',address:'/c/rs-learning/settings?section=routines',stored:'#sov-h',filled:'#sov-h'},
 {name:'Company knowledge',address:'/c/rs-learning/settings?section=knowledge',stored:'#know-tab-voice',filled:'#know-h'},
];

// The Company's apps are read on every page (the Shell's button counts them), but on Settings › Providers nothing shows
// them (#3228): with the list kept by the web process, its read of the Engine waits behind the parts that show nothing, so
// the plugin, which answers a batch's routes two at a time, is never handed the list's 21 routes before the keys and the
// sign-ins a person is waiting on. It runs first: the web process then keeps the list (read on the home page) and no part
// of Providers, whose Agents no reader has read before.
test('on Settings › Providers with only the apps list kept, its read of the Engine is asked after the keys and the sign-ins are read',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const appsRead=(url:string)=>{ const at=new URL(url); return at.pathname==='/api/company-apps'&&!at.searchParams.has('kept')&&!at.searchParams.has('test')&&!at.searchParams.has('agent')&&!at.searchParams.has('history'); };
 await page.waitForResponse(response=>appsRead(response.url())&&response.ok(),{timeout:60000});
 fake.settings.managedDelay=()=>150;
 const events:string[]=[];
 const partRead=(url:string)=>{ const at=new URL(url); return at.pathname==='/api/settings-parts'&&!at.searchParams.has('kept')?at.searchParams.get('part'):null; };
 page.on('request',request=>{ if(appsRead(request.url())) events.push('apps asked'); });
 page.on('requestfinished',request=>{ const part=partRead(request.url()); if(part==='keys'||part==='signIns') events.push(`${part} read`); });
 const keptApps=page.waitForResponse(response=>{ const at=new URL(response.url()); return at.pathname==='/api/company-apps'&&at.searchParams.get('kept')==='1'; });
 await page.goto('/c/rs-learning/settings?section=models');
 expect((await (await keptApps).json()).kept,'the web process kept the list from the home page').toBe(true);
 await expect.poll(()=>events.includes('apps asked'),{message:'the list is still read, behind the parts',timeout:30000}).toBe(true);
 const at=events.indexOf('apps asked');
 expect(events.slice(0,at).sort(),`nothing of the apps is asked of the Engine before the keys and the sign-ins are read: ${events.join(', ')}`).toEqual(['keys read','signIns read']);
});

test(`with every Engine call taking 150 ms, each Settings section of a Company of ${AGENTS} Agents has nothing left to read a second after its page drew`,async({page})=>{
 test.setTimeout(240000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=account');
 const reading=page.locator('.sov').getByText(en('settingsPartReading'),{exact:true});
 // A part that shows nothing while it reads (the work sandbox's note) has no "Reading…" to wait for: its request is what is
 // waited for. Every Engine-backed read of a section goes to one of these routes.
 const partRoute=/\/api\/(?:settings-parts|company-apps|voice-settings)(?:\?|$)/;
 // Counted per document (#3109): a request the page before asked, answered or failed is no read of this one.
 const pending=new Map<Request,number>(); let asked=0; let moved=Date.now();
 // A read that ended in an error also takes "Reading…" away, fast: done is a read that succeeded (#2521). A part's answer
 // is a read when its status is 200, it is not `partial` (an Engine call inside it did not answer), and no `state` in its
 // data, the part's own or an Agent's row (Routines' "unread Agent rows"), is an unread one; the other two routes answer 200
 // without an `error`. The page's first ask (`kept=1`) reads no Engine: it is no read.
 let failed:string[]=[]; let succeeded=0; let slow:string[]=[];
 // What a part showed before its Engine read (ADR 0030, #2477): a part the page drew with the web process's last good read
 // asks no `kept=1` first, and one whose `kept=1` answered a read shows it at once; either reads the Engine behind what it
 // shows, one read at a time so a slow Engine listener is not handed every part at once. A person waits only on the parts
 // that show nothing yet: their `kept=1` answered nothing kept, or a route that keeps nothing (voice-settings).
 let probed=new Set<string>(); let shown=new Set<string>();
 const partOf=(url:string)=>{ const at=new URL(url); at.searchParams.delete('kept'); return at.pathname+at.search; };
 const keptAsk=(url:string)=>new URL(url).searchParams.get('kept')==='1';
 const behind=(request:Request)=>{
  const url=request.url(); if(keptAsk(url)) return false;
  const part=partOf(url);
  return shown.has(part)||!probed.has(part)&&/\/api\/(?:settings-parts|company-apps)\?/.test(url);
 };
 const unread=['failed','unreachable','timedOut','refused'];
 const unreadIn=(value:unknown,depth=0):string|null=>{
  if(!value||typeof value!=='object'||depth>6) return null;
  const state=(value as {state?:unknown}).state;
  if(typeof state==='string'&&unread.includes(state)) return state;
  for(const inner of Object.values(value)) { const found=unreadIn(inner,depth+1); if(found) return found; }
  return null;
 };
 const judge=async(request:Request,began:number)=>{
  const where=request.url().replace(/^[a-z]+:\/\/[^/]+/,'');
  const kept=keptAsk(request.url());
  try {
   const response=await request.response();
   const body=response?await response.json().catch(()=>null):null;
   if(!pending.has(request)) return;
   // The page's first ask (`kept=1`) is what the web process kept, no read of the Engine: it never counts as a read done,
   // so a kept display cannot stand in for the fresh read behind it. Nothing kept (`{kept:false}`) is its one answer that
   // is no part; any other is still judged as a whole answer, and the part then shows it.
   if(kept&&body?.kept===false) return;
   if(kept&&response?.status()===200&&!body?.error) shown.add(partOf(request.url()));
   const state=unreadIn(body?.data??(body?.error?null:body));
   // The Apps route answers 200 with `{apps:null}` (or `{tools:null}`) when its read failed: a list, empty or not, is the read.
   const list=body&&!('data' in body)&&('apps' in body||'tools' in body)?body.apps??body.tools:[];
   if(response?.status()!==200||body?.error||body?.partial===true||state||!Array.isArray(list)) failed.push(`${where}: ${response?.status()} ${body?.error??(body?.partial?'partial':state??'no list')}`);
   else if(!kept) {
    succeeded++;
    // Each part is one call to the Engine whatever the Company's size (#2478): its own read answers well within a second,
    // however long it waited its turn behind the others.
    const took=Date.now()-began; if(took>=1000) slow.push(`${where}: ${took} ms`);
   }
  } catch { failed.push(`${where}: no answer`); }
  finally { pending.delete(request); moved=Date.now(); }
 };
 page.on('framenavigated',frame=>{ if(frame===page.mainFrame()) { pending.clear(); asked=0; failed=[]; succeeded=0; slow=[]; probed=new Set(); shown=new Set(); moved=Date.now(); } });
 page.on('request',request=>{
  if(!partRoute.test(request.url())) return;
  pending.set(request,Date.now()); asked++; moved=Date.now();
  if(keptAsk(request.url())) probed.add(partOf(request.url()));
 });
 page.on('requestfinished',request=>{ const began=pending.get(request); if(began!==undefined) void judge(request,began); });
 page.on('requestfailed',request=>{ if(pending.has(request)) { failed.push(`${request.url()}: ${request.failure()?.errorText}`); pending.delete(request); moved=Date.now(); } });
 // Each section is drawn once first, with the Engine at its own speed: a lane's server draws a page slower the first time.
 for(const each of sections) { await page.goto(each.address); await expect(page.locator(each.filled).first(),`${each.name}: drawn once before it is measured`).toBeVisible({timeout:60000}); }
 fake.settings.managedDelay=()=>150;
 for(const each of sections) {
  await page.goto(each.address);
  await expect(page.locator(each.stored).first(),`${each.name}: what gtmworks stores`).toBeVisible();
  const drawn=Date.now();
  // Done for a person is: its parts have asked, every "Reading…" is gone and every read of a part that showed nothing has
  // answered; a part showing a read is read again behind it.
  const waited=()=>[...pending.keys()].filter(request=>!behind(request)).length;
  await expect.poll(async()=>asked>0?(await reading.count())+waited():1,{message:`${each.name}: nothing left to read 1 s after the page drew`,timeout:1000,intervals:[50]}).toBe(0);
  expect(Date.now()-drawn,`${each.name}: time after the page drew`).toBeLessThan(1000);
  // Then every read behind what the parts show answers too: nothing left open, and nothing new asked for half a second (the
  // queue asks the next read the moment one answers).
  await expect.poll(()=>pending.size===0&&Date.now()-moved>=500,{message:`${each.name}: every read behind what the parts show answered`,timeout:15000,intervals:[100]}).toBe(true);
  // Read one at a time, the reads behind still all answer within three seconds of the page (Models' five took 1.35 s here,
  // #3109): a part that went back to one call per Agent would take seconds on its own.
  expect(moved-drawn,`${each.name}: every read behind answered within 3 s of the page drawing`).toBeLessThan(3000);
  // Every read that was asked ended in an answer, none in an error: a fast failed read is no read done.
  expect(failed,`${each.name}: every read succeeded`).toEqual([]);
  expect(succeeded,`${each.name}: a read succeeded`).toBeGreaterThan(0);
  expect(slow,`${each.name}: each read answered within a second of its ask`).toEqual([]);
  await expect(page.locator(each.filled).first()).toBeVisible();
 }
});
