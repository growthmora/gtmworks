import { test, expect, freshSeed } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { dropKept } from './drop-kept';
import { serverLogOf } from './lane.mjs';

// #2498 (ADR 0030 point 4, #2477): Settings › Apps shows the list the web process last read of the Company's apps at
// once, whatever its age, and reads the Engine again behind it; each read of the list writes a settings_part_read line
// (part apps). The Engine's read is held here by a promise the test settles, never by a time a loaded runner can stretch.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const profile=`co-${hex}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;
// A server as gtmworks leaves it after a sign-in: installed, its read tools and its way back written.
const installed=(key:string)=>({url:`https://mcp.${key}.example/mcp`,auth:'oauth',enabled:true});
// The cards Settings, Apps draws on the seeded install, as the first run of this file counted them (the Connect apps sheet in settings-apps.spec.ts counts 37).
const listed=38;
const cards=(page:import('@playwright/test').Page)=>page.locator('.sov .app-card');
const canva=(page:import('@playwright/test').Page)=>cards(page).filter({has:page.getByRole('heading',{name:'Canva',exact:true})}).locator('.app__state');

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.bundledPlugin=true;
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead','General',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  update public.people set language='en' where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002');
 end $$;`);
});
test.afterEach(()=>{ fake.settings.managedDelay=null; });
test.afterAll(async()=>{ await fake?.close(); });

// Every read and write the Engine's management listener gets waits for `release()`; `held()` counts the ones that came. An
// app's own test (POST .../test) is never held: the web process keeps its queue of tests shut for 40 s after one it sent
// got no answer in 10 s (lib/engine/apps.mjs, `appTestTimes.probe`), and that queue outlives this file, so a test held here
// would starve the first test of the next file that runs in the same lane.
function holdEngine() {
 let release=()=>{}; const gate=new Promise<void>(resolve=>{ release=resolve; }); let held=0;
 fake.settings.managedDelay=(method,path)=>{ if(method==='POST'&&/^\/api\/mcp\/servers\/[^/]+\/test(\?|$)/.test(path)) return null; held++; return gate; };
 return {release:()=>{ release(); fake.settings.managedDelay=null; },held:()=>held};
}
// The web process's answer to the browser's first ask for the list (`&kept=1`): asked for before the page is opened.
const keptAnswer=(page:import('@playwright/test').Page)=>page.waitForResponse(response=>response.url().includes('/api/company-apps')&&response.url().includes('kept=1')).then(response=>response.json() as Promise<{kept:boolean}>);
const linesSince=async(from:number)=>(await readFile(serverLogOf(),'utf8').catch(()=>'')).slice(from).split('\n').filter(entry=>entry.includes('"settings_part_read"')&&entry.includes('"part":"apps"')&&entry.includes(company))
 .map(entry=>JSON.parse(entry.slice(entry.indexOf('{'))) as {ms:number,profiles:number,source:string});

test('Apps opened a second time after a reload shows the list the web process kept while the Engine\'s read is held, then the new read, and each read writes its line',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 const from=(await readFile(serverLogOf(),'utf8').catch(()=>'')).length;
 // The first open reads the Engine: the list shows each app, Canva not connected.
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=apps');
 await expect(cards(page)).toHaveCount(listed,{timeout:30000});
 await expect(page.locator('.sov .app__state',{hasText:'Checking…'})).toHaveCount(0,{timeout:30000});
 await expect(canva(page)).toHaveText('Not connected');
 // The Engine now has Canva on; the page is opened again while every Engine call waits.
 fake.settings.profiles.get(profile)!.config.mcp_servers={canva:installed('canva')};
 const engine=holdEngine();
 await page.reload();
 await expect(page.locator('#sov-h')).toBeVisible();
 // What the web process kept is drawn at once, with nothing of the Engine's answered: Canva is still as it was read.
 await expect(cards(page)).toHaveCount(listed,{timeout:5000});
 await expect(canva(page)).toHaveText('Not connected');
 await expect.poll(()=>engine.held(),'the Engine\'s own read was asked for and is held').toBeGreaterThan(0);
 expect(await canva(page).innerText(),'the held read has not replaced it').toBe('Not connected');
 // The Engine answers: the new read replaces what was kept.
 engine.release();
 await expect(canva(page)).not.toHaveText('Not connected',{timeout:60000});
 await expect.poll(async()=>{ const read=await linesSince(from); return [read.some(entry=>entry.source==='kept'),read.filter(entry=>entry.source==='engine').length>=2]; },{timeout:30000}).toEqual([true,true]);
 const read=await linesSince(from);
 const kept=read.find(entry=>entry.source==='kept')!;
 expect(kept.ms,'a kept read answers at once').toBeLessThan(1000);
 expect(kept.profiles,'it says how many profiles the read it keeps opened').toBeGreaterThan(0);
 expect(read.filter(entry=>entry.source==='engine').every(entry=>entry.profiles>0),'an Engine read counts its profiles').toBe(true);
});

test('a write to the Company\'s Engine drops the kept list, so the next open waits for the Engine\'s read',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=apps');
 await expect(cards(page)).toHaveCount(listed,{timeout:30000});
 await expect(page.locator('.sov .app__state',{hasText:'Checking…'})).toHaveCount(0,{timeout:30000});
 // Opened again with nothing written: shown at once while the Engine is held.
 const first=holdEngine();
 await page.reload();
 await expect(cards(page)).toHaveCount(listed,{timeout:5000});
 first.release();
 await expect(page.locator('.sov .app__state',{hasText:'Checking…'})).toHaveCount(0,{timeout:30000});
 // A save written to the Engine drops it.
 await dropKept(page,company,lead);
 const second=holdEngine();
 const answer=keptAnswer(page);
 await page.reload();
 await expect(page.locator('#sov-h')).toBeVisible();
 expect((await answer).kept,'the web process kept nothing after the write').toBe(false);
 await expect.poll(()=>second.held(),'the Engine\'s read is asked for').toBeGreaterThan(0);
 await expect(cards(page),'no kept list is drawn after a write').toHaveCount(0);
 second.release();
 await expect(cards(page)).toHaveCount(listed,{timeout:60000});
});

test('a reader is never given a list kept for another reader, nor for a view of the Agents they no longer have',async({browser,page})=>{
 test.setTimeout(150000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=apps');
 await expect(cards(page)).toHaveCount(listed,{timeout:30000});
 await expect(page.locator('.sov .app__state',{hasText:'Checking…'})).toHaveCount(0,{timeout:30000});
 // A Manager, who sees the Agents the Administrator does not, reads while the Engine is held: nothing of the Administrator's
 // list is drawn, and the kept list is asked for and answered as there being none.
 const context=await browser.newContext(); const manager=await context.newPage();
 try {
  await manager.setViewportSize({width:1440,height:900});
  // The Manager's first page is this one: nothing they were shown has been read yet, so anything kept would be the Administrator's.
  const engine=holdEngine();
  const answer=keptAnswer(manager);
  await signIn(manager,'manager@example.com','/c/rs-learning/settings?section=apps');
  expect((await answer).kept,'the web process kept nothing for this reader').toBe(false);
  await expect.poll(()=>engine.held(),'the Engine\'s read is asked for').toBeGreaterThan(0);
  await expect(cards(manager)).toHaveCount(0);
  engine.release();
  await expect(cards(manager)).toHaveCount(listed,{timeout:60000});
 } finally { await context.close(); }
 // The Administrator's own view of the Agents changes (a second Agent on the Company's profile): the list kept for the
 // view before is not drawn.
 query(`insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${randomUUID()}','${company}','${randomUUID()}','Second','General',false,'${profile}')`);
 const engine=holdEngine();
 const answer=keptAnswer(page);
 await page.reload();
 await expect(page.locator('#sov-h')).toBeVisible();
 expect((await answer).kept,'nothing is kept for this view of the Agents').toBe(false);
 await expect.poll(()=>engine.held(),'the Engine\'s read is asked for').toBeGreaterThan(0);
 await expect(cards(page),'a list kept for another view of the Agents is not drawn').toHaveCount(0);
 engine.release();
 await expect(cards(page)).toHaveCount(listed,{timeout:60000});
});
