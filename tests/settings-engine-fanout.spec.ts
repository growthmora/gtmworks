import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import type { Request } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { giveSharedSpace } from './shared-space';
import { dropKept } from './drop-kept';
import { pageRequests } from './page-quiet';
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
const query=(sql:string)=>laneRunAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const co=`co-${company.replaceAll('-','')}`;
// The provider's own list of the models it serves the Company's key (lib/served-models.mjs).
let openCode:Server; let openCodeBase='';
const AGENTS=20;
const en=i18n().t;
let fake:Awaited<ReturnType<typeof laneHermes>>;
let lead='';

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 openCode=createServer((request,response)=>{ response.writeHead(200,{'Content-Type':'application/json'}); response.end(JSON.stringify({object:'list',data:[{id:'glm-5.3'},{id:'kimi-k2.5'}]})); });
 await new Promise<void>(done=>openCode.listen(0,'127.0.0.1',()=>done()));
 const address=openCode.address();
 openCodeBase=`http://127.0.0.1:${typeof address==='object'&&address?address.port:0}/zen/go/v1`;
 fake=await laneHermes();
 lead=randomUUID();
 const rows=[{id:lead,name:'Lead',profile:co,main:true},...Array.from({length:AGENTS-1},(_,at)=>{ const id=randomUUID(); return {id,name:`Agent ${at+1}`,profile:`ag-${id.replaceAll('-','')}`,main:false}; })];
 for(const row of rows) fake.settings.profiles.set(row.profile,{soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{},credentials:{},
  display_name:row.name,description:'Works for the team.',description_auto:false,bot_title:'Marketing',env:{OPENCODE_GO_API_KEY:'sk-go-test-fanout-0123456789',OPENCODE_GO_BASE_URL:openCodeBase}});
 // The Company's shared space, as every Company has it (#3109): its profile holds the Company's keys, and the space is recorded.
 await giveSharedSpace(fake,company,{provider:'anthropic',model:'claude-opus-4-6',env:{OPENCODE_GO_API_KEY:'sk-go-test-fanout-0123456789',OPENCODE_GO_BASE_URL:openCodeBase}});
 fake.settings.envRows.push({env:'OPENCODE_GO_API_KEY',provider:'opencode-go',label:'OpenCode Go',primary:true,password:true,category:'provider'});
 fake.settings.providerModels['opencode-go']=['mimo-v2-omni','glm-5.3','kimi-k2.5'];
 fake.settings.revealLimit=true;
 fake.settings.defaultCredentials.anthropic='test-only-claude-oauth';
 // Both sign-ins on the root, as the install keeps them. The sign-ins ask the root's routes and every profile's own in one
 // call wherever they are held (#3274, ADR 0065); the Providers test's last visit takes ChatGPT's off the root (#3264).
 fake.settings.defaultCredentials['openai-codex']='test-only-codex-oauth';
 fake.settings.subscriptionModels.anthropic=['claude-opus-4-6','claude-sonnet-4-6'];
 await query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ${rows.map(row=>`('${row.id}','${company}','${randomUUID()}','${row.name}',${row.main},'${row.profile}')`).join(',')};
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${co}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterEach(()=>{ fake.settings.managedDelay=null; fake.settings.batchedCost=0; });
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
 const appsRead=(url:string)=>{ const at=new URL(url); return at.pathname==='/api/company-apps'&&!at.searchParams.has('kept')&&!at.searchParams.has('test')&&!at.searchParams.has('agent')&&!at.searchParams.has('history'); };
 // Waited for from before the sign-in: the home page can read the list before the sign-in helper returns (#3216's reads
 // share the Engine's answers and land sooner), and a wait begun after that answer would wait for one that never comes.
 const homeApps=page.waitForResponse(response=>appsRead(response.url())&&response.ok(),{timeout:60000});
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await homeApps;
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

// #3216: on production the Providers screen still said «Reading…» 30 and 36 s after its page loaded: the parts with nothing
// to show (the keys, the sign-ins) answered last, behind the reads of parts already shown and behind each other's repeated
// routes. The plugin answers every batch's routes two at a time in its one Python process (profile_reads.py LIMIT), so the
// fake Engine here does too, each route holding its place `batchedCost` ms (a profile's model options took 70 ms there), on
// top of the 150 ms each call to the Engine takes. Two visits a person makes: a cold one, after a save dropped every read
// the web process kept, and one where the models were kept but the keys and the sign-ins were not. Each shows the screen's
// real controls (the connected accounts, the default model, speech-to-text, whether the Agents answer) with no «Reading…»
// within a second of its page drawing, and each part is then read fresh from the Engine; each part's timings are reported.
test('Providers shows its real controls within a second of drawing on a cold visit and on one that kept the models but not the keys or sign-ins',async({page},testInfo)=>{
 test.setTimeout(240000);
 await page.setViewportSize({width:1440,height:900});
 const address='/c/rs-learning/settings?section=models';
 const partReads=await pageRequests(page,url=>url.pathname==='/api/settings-parts');
 // A page left open still reads its parts, one behind another: a read of it sent after the save, or after the count began,
 // was counted as the next page's (#4422). So it ends its reads and is left before either.
 const leave=async()=>{ await partReads.quiet('the page before'); await page.goto('about:blank'); };
 await signIn(page,'omar@example.com',address);
 await expect(page.locator('#md-default-value')).toBeVisible({timeout:60000});
 const reading=page.locator('.sov').getByText(en('settingsPartReading'),{exact:true});
 const checking=page.locator('#md-status [data-state="reading"]');
 const shown=async()=>(await reading.count())===0&&(await checking.count())===0&&await page.locator('#md-providers').isVisible()&&await page.locator('#md-voice-head').isVisible()
  &&!!(await page.locator('#md-default-value').textContent().catch(()=>''))?.trim();
 const parts=['signIns','keys','providers','models','speech'];
 // Each part's fresh read of this document: when it was asked and answered after the page drew, and what the server says it
 // spent (Server-Timing: waiting on the Engine's answers and its own work).
 type Timing={part:string,asked:number,answered:number,status:number,good:boolean,server:string};
 let reads:Timing[]=[]; let drawn=0;
 const partOf=(url:string)=>new URL(url).searchParams.get('part')??'';
 const freshPart=(url:string)=>url.includes('/api/settings-parts?')&&new URL(url).searchParams.get('kept')!=='1'&&parts.includes(partOf(url));
 // `answered` is when its answer's headers came, taken as the browser's network events come, in order: a read asked after
 // another was answered is seen after that answer.
 const started=new Map<Request,number>(); const headed=new Map<Request,number>();
 page.on('request',request=>{ if(freshPart(request.url())) started.set(request,Date.now()); });
 page.on('response',response=>{ if(started.has(response.request())) headed.set(response.request(),Date.now()); });
 page.on('requestfinished',request=>{ const asked=started.get(request); if(asked===undefined) return; void (async()=>{
  const response=await request.response(); const body=await response?.json().catch(()=>null);
  const answered=(headed.get(request)??Date.now())-drawn; const server=(await response?.allHeaders().catch(()=>({})) as Record<string,string>|undefined)?.['server-timing']??'';
  reads.push({part:partOf(request.url()),asked:asked-drawn,answered,status:response?.status()??0,good:response?.status()===200&&!body?.error&&body?.partial!==true,server});
 })(); });
 const visit=async(name:string)=>{
  reads=[]; started.clear(); headed.clear(); fake.settings.batches.length=0;
  await page.goto(address);
  await expect(page.locator('#sov-h')).toBeVisible();
  // Drawn is the document's own load, as the browser stamped it, not when the test got round to looking: the moment the
  // production retest measured from ("Reading for 30,269 ms after load", #2478, #3216).
  drawn=await page.evaluate(()=>{ const [loaded]=performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]; return Math.round(performance.timeOrigin+(loaded?.loadEventStart||performance.now())); });
  // When the real controls were there with nothing left reading, as the page itself saw it at each frame, measured however
  // long it took, so a slow visit reports which part it waited on before it fails.
  const shownAt=await page.waitForFunction(words=>{
   const visible=(selector:string)=>{ const found=document.querySelector(selector); return !!found&&found.getClientRects().length>0; };
   const reading=[...document.querySelectorAll('.sov *')].some(one=>one.childElementCount===0&&one.textContent?.trim()===words);
   const done=!reading&&!document.querySelector('#md-status [data-state="reading"]')&&visible('#md-providers')&&visible('#md-voice-head')&&!!document.querySelector('#md-default-value')?.textContent?.trim();
   return done?Date.now():false;
  },en('settingsPartReading'),{polling:'raf',timeout:60000});
  const at=Number(await shownAt.jsonValue())-drawn;
  expect(await shown(),`${name}: the real controls, with nothing left reading`).toBe(true);
  // Then every part is read fresh from the Engine, each good.
  await expect.poll(()=>parts.filter(part=>!reads.some(read=>read.part===part&&read.good)),{message:`${name}: each part read fresh`,timeout:30000}).toEqual([]);
  // A part asked before the page's heading was seen says so with a negative time.
  const report=`${name}: controls shown ${at} ms after drawing; ${reads.sort((one,other)=>one.answered-other.answered).map(read=>`${read.part} asked ${read.asked} answered ${read.answered} ms (${read.server||'no server timing'})`).join('; ')}`;
  testInfo.annotations.push({type:'timings',description:report}); console.log(report);
  // No route is asked of the Engine twice by the page's parts for one visit: a part takes what another part of the page asked
  // since it was drawn. The routes the parts asked themselves (their Server-Timing) are then no more than the different routes
  // the Engine was asked; the fake Engine also counts what the lane's own worker asks meanwhile, which can only add to those.
  // A revealed key alone is asked again by the part that needs it: it never lands for another read (#3216, a secret, and
  // half of a key and address pair), so each reveal asked again is allowed once more.
  const routes=new Set(fake.settings.batches.flat());
  const reveals=fake.settings.batches.flat().filter(path=>path.startsWith('/api/env/reveal'));
  const revealedAgain=reveals.length-new Set(reveals).size;
  const own=reads.reduce((sum,read)=>sum+Number(/asked (\d+)/.exec(read.server)?.[1]??Infinity),0);
  console.log(`${name}: the parts asked ${own} routes themselves; ${routes.size} different routes asked of the plugin in ${fake.settings.batches.length} calls, ${revealedAgain} reveals asked again`);
  expect.soft(own,`${name}: no route but a reveal asked of the Engine twice by the page's parts`).toBeLessThanOrEqual(routes.size+revealedAgain);
  expect.soft(reads.filter(read=>!read.good),`${name}: no read failed`).toEqual([]);
  expect.soft(at,`${name}: the real controls, with nothing left reading`).toBeGreaterThanOrEqual(0);
  expect.soft(at,`${name}: time after the page drew`).toBeLessThan(1000);
  return reads;
 };
 // Each route holds its place in the plugin 5 ms: this screen's routes are mostly the Engine reading a file (a profile's
 // settings, variables, sign-in state); the one model list it asks, the shared space's, took 70 ms on production. At 15 ms
 // each the hundred-odd routes of a cold visit are 0.75 s of the plugin's own work, two at a time, before any other cost.
 fake.settings.managedDelay=()=>150;
 fake.settings.batchedCost=5;
 // Cold: a save dropped everything the web process kept, so every part has nothing to show and reads the Engine.
 // The sign-ins' calls of a visit: each call that asked a sign-in route, the root's or a profile's own. One call holds the
 // root's status and every profile's own (#3274): a second, after the root's answer, is a round trip the page waits on.
 const signInCalls=()=>fake.settings.batches.filter(batch=>batch.some(path=>path==='/api/providers/oauth'||path.startsWith('/api/providers/oauth?profile=')));
 const oneSignInCall=(name:string)=>{
  const calls=signInCalls();
  expect(calls.length,`${name}: the sign-ins are one call`).toBe(1);
  expect(calls[0]?.filter(path=>path.startsWith('/api/providers/oauth?profile=')).length,`${name}: that call holds every profile's own sign-in`).toBeGreaterThanOrEqual(AGENTS);
 };
 await leave();
 await dropKept(page,company,lead);
 await visit('cold');
 oneSignInCall('cold, both sign-ins on the root');
 // Partly kept: a save dropped everything, then a visit read every part but the keys and the sign-ins (the browser's own
 // requests for them never reached the server), so the models, the Providers' lists and speech are kept and those two
 // are not.
 await leave();
 await dropKept(page,company,lead);
 await page.route(/\/api\/settings-parts\?.*part=(?:keys|signIns)(?:&|$)/,route=>route.abort());
 reads=[]; drawn=Date.now();
 await page.goto(address);
 await expect.poll(()=>['models','providers','speech'].filter(part=>!reads.some(read=>read.part===part&&read.good)),{timeout:30000}).toEqual([]);
 // Left before its two reads are let through again: it asks each of them again on a pause.
 await leave();
 await page.unroute(/\/api\/settings-parts\?.*part=(?:keys|signIns)(?:&|$)/);
 const kept=await visit('models kept, keys and sign-ins not');
 // The parts with nothing to show are read first: the reads behind what the kept parts show are asked once both answered.
 const shownLast=Math.max(...kept.filter(read=>['keys','signIns'].includes(read.part)).map(read=>read.answered));
 expect(kept.filter(read=>['models','providers','speech'].includes(read.part)&&read.asked<shownLast).map(read=>read.part),'no read behind a kept part is asked before the keys and the sign-ins are read').toEqual([]);
 // Claude alone on the root (#3264): the profiles' own sign-ins are then used, and were asked in the same one call (#3274),
 // so the cold visit is timed as the one with both on the root.
 const codex=fake.settings.defaultCredentials['openai-codex'];
 delete fake.settings.defaultCredentials['openai-codex'];
 try {
  await leave();
  await dropKept(page,company,lead);
  await visit('cold, Claude alone on the root');
  oneSignInCall('cold, Claude alone on the root');
 } finally { fake.settings.defaultCredentials['openai-codex']=codex; }
});
