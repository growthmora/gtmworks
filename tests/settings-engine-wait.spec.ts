import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { isEngineRead } from './fake-hermes.mjs';
import { doorOf } from './doors';
import { signIn } from './sign-in';
import { dropKept } from './drop-kept';
import { serverLogOf } from './lane.mjs';
import { i18n } from '../lib/i18n.mjs';
import { engineDeadline } from '../lib/engine/transport.mjs';

// Settings never waits on the Engine (#898, ADR 0030). The fake Engine holds every management read until the test lets
// it go (#971), once the page has drawn and says what it reads, and never longer than a second short of a call's own
// deadline (lib/engine/transport.mjs): a fixed four-second hold let a loaded machine push a read past that deadline, and
// the page then rightly said it could not read. Each Settings page draws what gtmworks stores with a first byte under
// half a second and within that second-short mark, while its Engine reads are held; each part the Engine backs says it
// is being read, and fills in when its read lands. One page never has more than four Engine reads open at once.
const company='10000000-0000-0000-0000-000000000001';
const co=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
// A page that waited for its Engine read to fail at the deadline would draw after this; one that waited for the read
// itself would not draw while it is held. No read is held past it either.
const drawnWithin=engineDeadline-1000;
const en=i18n().t;
let fake:Awaited<ReturnType<typeof laneHermes>>;
let holding:ReturnType<typeof holdReads>|undefined;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(co,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},
  display_name:'Lead',description:'Runs the team.',description_auto:false,bot_title:'Marketing lead'});
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${co}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterEach(()=>{ fake.settings.managedDelay=null; holding?.release(); });
test.afterAll(async()=>{ await fake?.close(); });

// The page's own request: when its first byte left the server, in ms from the request's start, and when the last load
// began. A page that waits on the held Engine sends no first byte while the read is held, so the quickest load is the
// page's own: the other lanes' load can slow one load past half a second, and never makes a page that waits on the Engine
// pass (#971). The page is loaded again while its first byte was slow, for at most half a minute. `beforeLoad` runs before each
// load, the page before it settled: a load left behind keeps its Engine reads held on the server (the route reads on when
// the browser leaves), and one answered at last past `drawnWithin` was kept by the web process, so a later load drew
// that part from it with no "Reading…" line (#1565: Learning, on two runs of 2026-12-13). A save before each load makes
// every read begun before it one that is never kept (lib/settings-part-kept.mjs `keepRead`).
async function firstByte(page:Page,address:string,beforeLoad:()=>Promise<void>) {
 let quickest=Infinity, began=Date.now();
 await expect.poll(async()=>{
  await settled(page);
  await beforeLoad();
  began=Date.now();
  const response=await page.goto(address);
  expect(response?.ok(),address).toBe(true);
  const timing=response!.request().timing();
  quickest=Math.min(quickest,timing.responseStart-timing.requestStart);
  return quickest;
 },{message:`${address}: a first byte within half a second`,timeout:30000,intervals:[0]}).toBeLessThan(500);
 return {ms:quickest,began};
}
// The page a load leaves has started and ended no request for half a second (#1565): a page that has just drawn starts
// its own reads as it wakes (the board, the update check, an Agent's presence and parts), each checked for its sign-in on
// the server, and a load sent among them is drawn beside them, two to five times slower on a loaded runner. A person does
// not open a page again a tenth of a second after it drew. A read the Engine holds stays open and is no activity.
const lastActivity=new WeakMap<Page,{at:number}>();
async function settled(page:Page) {
 if(!lastActivity.has(page)) {
  const seen={at:Date.now()}; lastActivity.set(page,seen);
  const active=()=>{ seen.at=Date.now(); };
  page.on('request',active); page.on('requestfinished',active); page.on('requestfailed',active);
 }
 const seen=lastActivity.get(page)!;
 await expect.poll(()=>Date.now()-seen.at,{timeout:15000,intervals:[50]}).toBeGreaterThanOrEqual(500);
}
// Every management read held until `release` (#971), and never past `drawnWithin` from when it reached the Engine, as a
// slow Engine answers at last: a page that waits for it still misses the budget, and the reads of the loads before the
// measured one do not pile up on the server. The limit is a deadline the runtime keeps (`AbortSignal.timeout`), not a
// wait of the test's. A read after the release answers at once. `count` is how many reads the hold has taken. `aside`
// runs work whose own Engine reads are not held (a save that drops what the web process kept); reads held already stay held.
// A read is a GET, or the one call gtmworks's plugin answers many reads in (#2478), a POST: Learning reads its Skills and
// learning graph that way alone, so a hold of GETs never held it, and its read landed before its "Reading…" line was
// looked for (#1565, two runs of 2026-12-13; #3216 found the same).
function holdReads() {
 let release=()=>{};
 const gate=new Promise<void>(resolve=>{ release=resolve; });
 const held={count:0,release:()=>release(),aside:async(work:()=>Promise<void>)=>{
  fake.settings.managedDelay=null;
  try { await work(); } finally { fake.settings.managedDelay=hold; }
 }};
 const hold=(method:string,path:string)=>{
  if(!isEngineRead({method,path})) return null;
  held.count++;
  const answeredAtLast=new Promise<void>(answer=>{ AbortSignal.timeout(drawnWithin).addEventListener('abort',()=>answer()); });
  return Promise.race([gate,answeredAtLast]);
 };
 fake.settings.managedDelay=hold;
 return held;
}
// The most Engine-backed reads of Settings open at once in one page load: a load drops what the page before it left open.
function countOpen(page:Page) {
 const open=new Set<unknown>(); const seen={most:0};
 const part=(url:string)=>(url.includes('/api/settings-parts?')&&!url.endsWith('&kept=1'))||/\/api\/company-apps\?.*test=/.test(url)||/\/api\/(voice-settings|agent-memory|agent-advanced-settings)\?/.test(url);
 page.on('framenavigated',frame=>{ if(frame===page.mainFrame()) open.clear(); });
 page.on('request',request=>{ if(part(request.url())) { open.add(request); seen.most=Math.max(seen.most,open.size); } });
 const done=(request:unknown)=>{ open.delete(request); };
 page.on('requestfinished',done); page.on('requestfailed',done);
 return seen;
}

// The pages the router asked the server to draw (an RSC request: a prefetch or a navigation), by path and sorted
// parameters. A page opened asks for nothing to draw itself again: an Agent's page focused its own tab, whose link
// prepared that same page, and every open drew it twice on the server (#1565).
const addressOf=(url:string)=>{ const at=new URL(url,'http://x'); at.searchParams.delete('_rsc'); at.searchParams.sort(); return `${at.pathname}?${at.searchParams}`; };
function pagesAsked(page:Page) {
 const asked:string[]=[];
 page.on('request',request=>{ if(request.headers()['rsc']==='1') asked.push(addressOf(request.url())); });
 return asked;
}

// Each page, what gtmworks stores that it draws at once, and what fills in once the Engine answers.
const pages:{name:string,address:string,stored:(page:Page)=>ReturnType<Page['locator']>,filled:(page:Page)=>ReturnType<Page['locator']>}[]=[
 {name:'an Agent\'s page',address:`/c/pq-learning/agents/${lead}/settings`,stored:page=>page.locator('#set-name-val'),filled:page=>page.locator('#set-desc')},
 // An Agent's Advanced settings (#1211): the search box and the left-out line are the frame, the settings fill in.
 {name:'an Agent\'s Advanced settings',address:`/c/pq-learning/agents/${lead}/settings?view=advanced`,stored:page=>page.locator('#adv-q'),filled:page=>page.locator('.adv-cat').or(page.locator('#adv-none'))},
 {name:'Company',address:'/c/pq-learning/settings?section=company',stored:page=>page.locator('#co-name'),filled:page=>page.locator('#co-tools')},
 {name:'Models',address:'/c/pq-learning/settings?section=models',stored:page=>page.locator('#sov-h'),filled:page=>page.locator('#md-voice-head')},
 {name:'Usage',address:'/c/pq-learning/settings?section=usage',stored:page=>page.locator('#use-p-7'),filled:page=>page.locator('.sov .panel-empty',{hasText:en('usageNone')}).or(page.locator('.use-kpis'))},
 {name:'Learning',address:'/c/pq-learning/settings?section=learning',stored:page=>page.locator('#sov-h'),filled:page=>page.locator('section[aria-labelledby="ln-h-rules"]')},
 {name:'Routines',address:'/c/pq-learning/settings?section=routines',stored:page=>page.locator('#sov-h'),filled:page=>page.locator('#sov-h')},
 {name:'Company knowledge',address:'/c/pq-learning/settings?section=knowledge',stored:page=>page.locator('#know-tab-voice'),filled:page=>page.locator('#know-h')},
 {name:'Apps',address:'/c/pq-learning/settings?section=apps',stored:page=>page.locator('#sov-h'),filled:page=>page.locator('#apps-q')},
];

test('with every management read held until the page has drawn, each Settings page draws at once and fills in when the Engine answers',async({page})=>{
 test.setTimeout(240000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=account');
 // Each page is drawn once before it is measured, the Engine answering (#1565): a lane's server and browser draw a page
 // slower the first time, and in CI's 20-run repeat 17 of 18 misses were a lane's first test, the first draw of an
 // Agent's page, while every later repeat passed. A page that waits on the Engine draws at once here and still misses
 // the budget below, where the Engine is held. The Engine answers here, so a part may already have taken the place of
 // what gtmworks stores (an Owner's Agent name becomes its own field once About is read): either shows the page drawn.
 for(const each of pages) { await page.goto(each.address); await expect(each.stored(page).or(each.filled(page)).first(),`${each.name}: drawn before it is measured`).toBeVisible(); }
 const open=countOpen(page);
 const asked=pagesAsked(page);
 const reading=page.locator('.sov, .ag-page').getByText(en('settingsPartReading'),{exact:true});
 for(const each of pages) {
  // A save written to the Engine drops what the web process kept of this Company's parts (#2477, lib/settings-part-kept.mjs),
  // so each load below reads its parts from the Engine again, as a first open does: before every load, not once, so no
  // read a load before it left held is kept and drawn by it (#1565).
  const hold=holding=holdReads();
  const {ms,began}=await firstByte(page,each.address,()=>hold.aside(()=>dropKept(page,company,lead)));
  expect(ms,`${each.name}: first byte`).toBeLessThan(500);
  await expect(each.stored(page),`${each.name}: what gtmworks stores`).toBeVisible();
  expect(Date.now()-began,`${each.name}: drawn without the Engine`).toBeLessThan(drawnWithin);
  // A part's read reaches the Engine after the page has drawn and asked for it; an app's test is not a read (a POST).
  if(each.name!=='Company'&&each.name!=='Apps') await expect.poll(()=>hold.count,`${each.name}: an Engine read held`).toBeGreaterThan(0);
  // Each part the Engine backs says it is being read, and takes its line's place once its read lands.
  if(each.name!=='Company') await expect(reading.first(),`${each.name}: reading`).toBeVisible();
  hold.release();
  await expect(reading,`${each.name}: filled in`).toHaveCount(0,{timeout:60000});
  await expect(each.filled(page).first()).toBeVisible();
  expect(asked.filter(address=>address===addressOf(each.address)),`${each.name}: drawn once`).toEqual([]);
 }
 expect(open.most,'Engine reads open at once on one page').toBeLessThanOrEqual(4);
 expect(open.most).toBeGreaterThan(0);
});

test('an open of Settings › Agents writes its settings_opened line, and the old Agent address opens its page whose About fills in',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 // Only the lines this open writes: the log already holds the opens of the test before.
 const from=(await readFile(serverLogOf(),'utf8').catch(()=>'')).length;
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=agents');
 await expect(page.getByRole('main',{name:'Settings'}).getByRole('heading',{name:'Agents',exact:true})).toBeVisible();
 const lines=async()=>(await readFile(serverLogOf(),'utf8').catch(()=>'')).slice(from).split('\n').filter(entry=>entry.includes('"settings_opened"')&&entry.includes(company))
  .map(entry=>JSON.parse(entry.slice(entry.indexOf('{'))) as {section:string,render:string,ms:Record<string,number>});
 // The line is the server's own page's: the Device app opens none (docs/production-logs.md).
 if(await doorOf(page.context())==='server') await expect.poll(async()=>(await lines()).some(entry=>entry.section==='agents'&&entry.render==='open'&&entry.ms.firstByte>=0&&entry.ms.done>=entry.ms.firstByte),{timeout:10000}).toBe(true);
 await page.goto(`/c/pq-learning/settings?agent=${lead}`);
 await expect(page).toHaveURL(`/c/pq-learning/agents/${lead}/settings`);
 await expect(page.locator('#set-desc')).toHaveValue('Runs the team.',{timeout:20000});
});
