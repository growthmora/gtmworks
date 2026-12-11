import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { dropKept } from './drop-kept';

// #2564: every Settings part's section is in the document once at every moment of a load (at every task boundary: a duplicate
// gone within the task that made it is no moment any locator or person can read). #2554's check reads the page
// once at a test's end, so a second `section#md-jobs` that comes and goes during a load (#2504's `specs` run) is not
// seen by it. This watches every change to the document, from its first byte, for an id two elements hold at once, on a
// load, a reload and a client navigation to the part, the page slowed fourfold on every other round (a loaded lane).
// The runs that found none, and on which builds, are written on #2564.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const space=`cs-${hex}`; const co=`co-${hex}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=()=>({soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{},credentials:{},env:{ANTHROPIC_API_KEY:'sk-ant-playwright-test-only-0123456789'}});
 fake.settings.profiles.set(space,profile());
 fake.settings.profiles.set(co,profile());
 fake.settings.providerModels.anthropic=['claude-opus-4-6','claude-sonnet-4-6'];
 const auxiliary=Object.fromEntries(['vision','title_generation'].flatMap(job=>['provider','model','base_url','api_key'].map(part=>[`auxiliary.${job}.${part}`,
  {type:'string',description:`Auxiliary → ${job==='vision'?'Vision':'Title Generation'} → ${part==='base_url'?'Base Url':part==='api_key'?'Api Key':part[0].toUpperCase()+part.slice(1)}`,category:'auxiliary'}])));
 fake.settings.configSchema={fields:auxiliary,category_order:[]};
 fake.settings.configDefaults={auxiliary:Object.fromEntries(['vision','title_generation'].map(job=>[job,{provider:'auto',model:'',base_url:'',api_key:''}]))};
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
  insert into public.company_shared_spaces(company_id,folder) values ('${company}','/opt/data/profiles/${space}/skills') on conflict do nothing;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

declare global { interface Window { __twice?: Record<string,number>; __changes?: number; __where?: Record<string,string[]> } }
// Runs before any script of each document (a reload and a client navigation included). Every batch of changes is read for
// an id on two elements, in the document and in each shadow-free subtree; the largest count seen is kept per id.
const watchEveryChange=()=>{
 window.__twice={}; window.__changes=0; window.__where={};
 // Where each holder of a twice-held id sits: its chain of parents, `hidden` marked, so a failure names the second copy.
 const chain=(element:Element)=>{ const parts:string[]=[]; for(let at:Element|null=element;at&&parts.length<7;at=at.parentElement) parts.push(`${at.tagName.toLowerCase()}${at.id?'#'+at.id:''}${at.hasAttribute('hidden')?'[hidden]':''}`); return parts.join(' < '); };
 const read=()=>{
  const holders=new Map<string,Element[]>();
  for(const element of document.querySelectorAll('[id]')) if(element.id) holders.set(element.id,[...(holders.get(element.id)??[]),element]);
  for(const [id,found] of holders) if(found.length>1) { window.__twice![id]=Math.max(window.__twice![id]??0,found.length); window.__where![id]??=found.map(chain); }
 };
 new MutationObserver(()=>{ window.__changes!++; read(); }).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['id']});
 document.addEventListener('readystatechange',read); document.addEventListener('DOMContentLoaded',read); window.addEventListener('load',read);
};
const watched=(page:Page)=>page.evaluate(()=>({twice:window.__twice,changes:window.__changes,where:window.__where}));
// What was watched since the last take, which then starts again: a change is counted once, and a duplicate names its step.
const take=(page:Page)=>page.evaluate(()=>{ const read={twice:window.__twice,changes:window.__changes,where:window.__where}; window.__twice={}; window.__changes=0; window.__where={}; return read; });
// The page has stopped changing: its count of changes is the same on two reads made a poll apart.
const settled=async(page:Page)=>{ let last=-1; await expect.poll(async()=>{ const now=(await watched(page)).changes??-2; const same=now===last; last=now; return same; },{intervals:[600],timeout:30000}).toBe(true); };

const rounds=3;
const section=(page:Page)=>page.locator('section[aria-labelledby="md-h-jobs"]');
test('Settings → Models holds each id once at every change of its load, a reload and a client navigation included',async({page,context})=>{
 test.setTimeout(10*60*1000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await dropKept(page,company,lead);
 await context.addInitScript(watchEveryChange);
 const cdp=await context.newCDPSession(page);
 const seen:Record<string,string>={}; let changes=0;
 const record=async(how:string)=>{ const read=await take(page); changes+=read.changes??0; for(const [id,count] of Object.entries(read.twice??{})) seen[`${how}: ${id}`]=`${count} holders: ${(read.where?.[id]??[]).join('  ||  ')}`; };
 try {
 for(let n=0;n<rounds;n++) {
  // A slowed page (four times) is what a loaded lane is; the second round of loads is on the page's own speed.
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:n%2===0?6:1});
  await page.goto('/c/rs-learning/settings?section=models',{waitUntil:'commit'});
  await expect(section(page)).toBeVisible({timeout:30000});
  await settled(page);
  await record(`load ${n}`);
  await page.reload({waitUntil:'commit'});
  await expect(section(page)).toBeVisible({timeout:30000});
  await settled(page);
  await record(`reload ${n}`);
  await page.locator('#sov-nav-account').click(); await expect(page).toHaveURL(/section=account/);
  await page.locator('#sov-nav-models').click(); await expect(page).toHaveURL(/section=models/);
  await expect(section(page)).toBeVisible({timeout:30000});
  await settled(page);
  await record(`navigation ${n}`);
 }
 } finally { await cdp.send('Emulation.setCPUThrottlingRate',{rate:1}); }
 // The watcher sees a duplicate that goes away a task later: a second element with the page's own id, added and removed.
 await record('before controls');
 await page.evaluate(()=>{ const copy=document.createElement('div'); copy.id='md-jobs'; document.body.append(copy); setTimeout(()=>copy.remove(),0); });
 await expect.poll(async()=>(await watched(page)).twice?.['md-jobs'],{message:'the watcher names a duplicate that was gone a task later'}).toBe(2);
 // What it cannot see is a duplicate gone within the task that made it, which no person or locator can see either.
 await take(page);
 await page.evaluate(()=>{ const copy=document.createElement('div'); copy.id='md-jobs'; document.body.append(copy); copy.remove(); });
 expect((await take(page)).twice,'a duplicate gone within its own task is not a moment of the page').toEqual({});
 expect(seen,'ids two elements held at one moment').toEqual({});
 expect(changes,'the watcher saw the page change').toBeGreaterThan(100);
});

// #2564's cause: React's server puts a finished part of more than 500 bytes in a hidden segment after the page's first
// bytes, and the browser reveals it later: each segment's script marks its part queued and React's reveal ($RV) runs the
// queue a frame, or up to 300 ms, on. A part told to draw again while queued (its own read landing, or the Agents' Abouts
// every Company page reads) was drawn by the browser while the server's copy still waited in its segment: every section
// twice. Here the reveal is held until the browser's reads of the page have landed and been drawn, so that moment happens
// on every run, and then let go.
declare global { interface Window { __reveal?: ()=>boolean } }
const holdReveals=()=>{
 let reveal:((batch:unknown[])=>void)|undefined; const queued=new Set<unknown[]>(); let held=true;
 Object.defineProperty(window,'$RV',{configurable:true,set:(value:(batch:unknown[])=>void)=>{ reveal=value; },
  get:()=>reveal&&((batch:unknown[])=>{ if(held) queued.add(batch); else reveal!(batch); })});
 // Whether React's reveal was there to hold: a React that names it otherwise fails the test, never passes it unheld.
 window.__reveal=()=>{ held=false; for(const batch of queued) reveal!(batch); queued.clear(); return reveal!==undefined; };
};
test('Settings → Models holds each id once while its parts wait for their reveal, its reads and the Agents\' Abouts landed first',async({page,context})=>{
 test.setTimeout(3*60*1000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 // A first open, whose reads the web process keeps (#2477): the next load is drawn with them, its parts in full.
 const read=(part:string)=>page.waitForResponse(response=>{ const url=new URL(response.url()); return url.pathname==='/api/settings-parts'&&url.searchParams.get('part')===part&&!url.searchParams.has('kept'); },{timeout:60000});
 const first=Promise.all([read('models'),read('speech')]);
 await page.goto('/c/rs-learning/settings?section=models');
 await first;
 await context.addInitScript(watchEveryChange);
 await context.addInitScript(holdReveals);
 const landed=Promise.all([read('models'),read('speech'),read('abouts')]);
 await page.goto('/c/rs-learning/settings?section=models',{waitUntil:'load'});
 await landed;
 // What the reads brought has been drawn (the page has stopped changing), and the parts still wait, queued, in their hidden segments.
 await settled(page);
 await expect(page.locator('div[hidden][id^="S:"] > section').first(),'a part waits, hidden, for its reveal').toBeAttached();
 const waiting=await take(page);
 expect(await page.evaluate(()=>window.__reveal!()),'React\'s reveal ($RV) was held').toBe(true);
 await expect(page.locator('div[hidden][id^="S:"]'),'every part was revealed').toHaveCount(0);
 await expect(section(page)).toBeVisible();
 await settled(page);
 expect({waiting:waiting.twice,revealed:(await take(page)).twice},'ids two elements held at one moment').toEqual({waiting:{},revealed:{}});
});
