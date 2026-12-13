import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// #2818: React's server puts a finished part of more than 500 bytes in a hidden segment after the page's first bytes
// (`<div hidden id="S:n">`), and the browser reveals it later: each segment's script marks its part queued, and React's
// reveal ($RV) runs the queue a frame, or up to 300 ms, on. A part told to draw again while it waits (the Agents' Abouts,
// read once every Company page is drawn, or new props from a read beside it) was drawn by the browser while the server's
// copy still waited in its segment: every id of the part twice, as #2564 found on Settings → Models. Here the reveal is held
// until the page's reads have landed and been drawn, so that moment comes on every run, then let go, and every change of
// the document is watched for an id two elements hold at once.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const co=`co-${hex}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=()=>({soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{},credentials:{},env:{ANTHROPIC_API_KEY:'sk-ant-playwright-test-only-0123456789'}});
 await giveSharedSpace(fake,company,profile());
 fake.settings.profiles.set(co,{...profile(),description:'Leads the work.'});
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
  insert into public.member_notes(company_id,person_id,note) values ('${company}','20000000-0000-0000-0000-000000000001','${'Write short, plain sentences. '.repeat(30)}')
   on conflict (company_id,person_id) do update set note=excluded.note;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

declare global { interface Window { __twice?: Record<string,number>; __changes?: number; __reveal?: ()=>boolean } }
// Runs before any script of each document: every batch of changes is read for an id on two elements.
const watchEveryChange=()=>{
 window.__twice={}; window.__changes=0;
 const read=()=>{
  const counts=new Map<string,number>();
  for(const element of document.querySelectorAll('[id]')) if(element.id) counts.set(element.id,(counts.get(element.id)??0)+1);
  for(const [id,count] of counts) if(count>1) window.__twice![id]=Math.max(window.__twice![id]??0,count);
 };
 new MutationObserver(()=>{ window.__changes!++; read(); }).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['id']});
 document.addEventListener('DOMContentLoaded',read);
};
// React's reveal, held: the page's own script assigns `$RV`, and every batch it is called with waits until __reveal().
// __reveal says whether there was a reveal to hold, so a React that names it otherwise fails the test, never passes it unheld.
const holdReveals=()=>{
 let reveal:((batch:unknown[])=>void)|undefined; const queued=new Set<unknown[]>(); let held=true;
 Object.defineProperty(window,'$RV',{configurable:true,set:(value:(batch:unknown[])=>void)=>{ reveal=value; },
  get:()=>reveal&&((batch:unknown[])=>{ if(held) queued.add(batch); else reveal!(batch); })});
 window.__reveal=()=>{ held=false; for(const batch of queued) reveal!(batch); queued.clear(); return reveal!==undefined; };
};
const take=(page:Page)=>page.evaluate(()=>{ const read={twice:window.__twice,changes:window.__changes}; window.__twice={}; window.__changes=0; return read; });
// The page has stopped changing: its count of changes is the same on two reads made a poll apart.
const settled=async(page:Page)=>{ let last=-1; await expect.poll(async()=>{ const now=await page.evaluate(()=>window.__changes??-2); const same=now===last; last=now; return same; },{intervals:[600],timeout:30000}).toBe(true); };
const partRead=(page:Page,part:string)=>page.waitForResponse(response=>{ const url=new URL(response.url()); return url.pathname==='/api/settings-parts'&&url.searchParams.get('part')===part&&!url.searchParams.has('kept'); },{timeout:60000});

// Of the Settings pages, Your account is the one whose part (the note for the Agents) the server sends in a segment of its own
// on every load: the other lazy parts are small enough to be sent in place, and Models has no boundary of its own (#2811).
const path='/c/rs-learning/settings?section=account'; const shown='#ac-h-note';
test('Your account holds each id once while its note waits for its reveal, the Agents\' Abouts landed first',async({page,context})=>{
 test.setTimeout(3*60*1000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 // A first open, whose reads the web process keeps (#2477): the next load is drawn with them.
 await page.goto(path); await expect(page.locator(shown)).toBeVisible({timeout:30000});
 await context.addInitScript(watchEveryChange);
 await context.addInitScript(holdReveals);
 const abouts=partRead(page,'abouts');
 await page.goto(path,{waitUntil:'load'});
 expect((await abouts).ok(),'the Abouts were read').toBe(true);
 // The Abouts have reached the page (Lead's tile in the sidebar names its About), and what the reads brought has been
 // drawn (the page has stopped changing), while the parts still wait in their segments.
 await expect(page.locator('.agent-tile[title="Lead · Leads the work."]'),'the Abouts reached the page').toBeAttached({timeout:30000});
 await settled(page);
 const waiting=await take(page);
 await expect(page.locator('div[hidden][id^="S:"] #ac-h-note'),'the note waits, hidden, for its reveal').toBeAttached();
 expect(await page.evaluate(()=>window.__reveal!()),'React\'s reveal ($RV) was held').toBe(true);
 await expect(page.locator('div[hidden][id^="S:"]'),'every part was revealed').toHaveCount(0);
 await expect(page.locator(shown)).toBeVisible();
 await settled(page);
 expect({waiting:waiting.twice,revealed:(await take(page)).twice},'ids two elements held at one moment').toEqual({waiting:{},revealed:{}});
});
