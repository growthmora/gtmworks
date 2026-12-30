import { test, expect, laneRunAsync } from './fresh-seed';
import { createServer, type Server } from 'node:http';
import { updateHostOf } from './lane.mjs';
import { signIn } from './sign-in';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';

// #442: a lane's app is gtmworks 0.0.1 and reads the newest release from its lane's address (scripts/web.sh). This
// spec starts a fake release source there with a newer release that brings one entry: the install owner sees Update
// ready with it, the command and Update now, and Backup in Settings, hides it, and it stays hidden — also as a
// Contributor of another Company (#917); a Manager and an Administrator of another Company who is not the install owner
// see none of it (#917).
const arrived={issue:999999,date:'2026-11-21',en:{title:'Faster boards',body:'The board opens at once, however many cards it holds.'},ar:{title:'Tableaux plus rapides',body:'Le tableau répond tout de suite, avec toutes ses cartes.'}};
const fakeSource=()=>new Promise<Server>(resolve=>{
 const server=createServer((request,response)=>{
  const body=request.url==='/releases?per_page=100&page=1'?[{tag_name:'v9.9.9',published_at:new Date(Date.now()-2*86400000).toISOString()}]
   // The release's closed list and its entries' own files (#1231): this build's, and one more it brings.
   :request.url==='/v9.9.9/lib/whats-new.json'?JSON.parse(readFileSync('lib/whats-new.json','utf8'))
   :request.url==='/git/trees/v9.9.9:lib/whats-new'?{tree:[...readdirSync('lib/whats-new'),`${arrived.issue}.json`].map(path=>({path,type:'blob'}))}
   :request.url===`/v9.9.9/lib/whats-new/${arrived.issue}.json`?arrived:null;
  response.writeHead(body?200:404,{'content-type':'application/json'}).end(JSON.stringify(body));
 });
 server.listen(8643,updateHostOf(),()=>resolve(server));
});

test('the install owner on an older version sees Update ready with what it brings, the command and Update now, and Backup in Settings; a Manager and an Administrator of another Company see none of it',async({page})=>{
 await laneRunAsync(`update public.people set language='en' where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002')`);
 // multi is an Owner of Alder alone, never the install owner.
 await laneRunAsync(`update public.members set role='owner' where company_id='10000000-0000-0000-0000-000000000003' and person_id='20000000-0000-0000-0000-000000000005'`);
 await laneRunAsync(`update public.companies set work_mode='team' where id='10000000-0000-0000-0000-000000000003'`);
 const source=await fakeSource();
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  const item=page.getByRole('button',{name:'Update ready (new)',exact:true});
  await item.click();
  const dialog=page.getByRole('dialog',{name:'Updates'});
  await expect(dialog).toContainText('gtmworks v9.9.9 came out 2 days ago.');
  await expect(dialog).toContainText('Faster boards The board opens at once, however many cards it holds.');
  await expect(dialog.locator('code')).toHaveText('gtmworks update');
  await expect(dialog.getByRole('button',{name:'Copy the command gtmworks update'})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Update now'})).toBeVisible();
  await dialog.getByRole('button',{name:'Hide until the next version'}).click();
  await expect(item).toHaveCount(0);
  // Opened again, the check answers the same version, and it stays hidden.
  const checked=page.waitForResponse(response=>response.url().includes('/api/update'));
  await page.reload();
  expect((await (await checked).json()).update.version).toBe('v9.9.9');
  await expect(page.locator('#btn-more')).toBeVisible();
  await expect(item).toHaveCount(0);
  // Settings › Backup is the install owner's alone (#917).
  await page.goto('/c/pq-learning/settings');
  await expect(page.locator('#sov-nav').getByRole('link',{name:'Backup'})).toBeVisible();

  // The flag alone, whatever their Role in the Company (#917): as a Contributor of Alder the install owner still sees
  // Update ready and Settings › Backup, and the server still answers them.
  await laneRunAsync(`update public.members set role='contributor' where company_id='10000000-0000-0000-0000-000000000003' and person_id='20000000-0000-0000-0000-000000000001'`);
  await page.context().clearCookies();
  await page.evaluate(()=>localStorage.clear());
  await signIn(page,'omar@example.com','/c/alder/settings');
  await expect(page.getByRole('button',{name:'Update ready (new)',exact:true})).toBeVisible();
  await expect(page.locator('#sov-nav').getByRole('link',{name:'Backup'})).toBeVisible();
  expect((await page.request.get('/api/update')).status()).toBe(200);

  await page.context().clearCookies();
  await signIn(page,'manager@example.com','/c/pq-learning/home');
  await expect(page.locator('#btn-more')).toBeVisible();
  await expect(page.getByRole('button',{name:'Update ready (new)',exact:true})).toHaveCount(0);

  // An Administrator of another Company who is not the install owner sees neither, and the server refuses both (#917).
  await page.context().clearCookies();
  await signIn(page,'multi@example.com','/c/alder/settings');
  await expect(page.locator('#sov-nav')).toBeVisible();
  await expect(page.locator('#sov-nav').getByRole('link',{name:'Backup'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Update ready (new)',exact:true})).toHaveCount(0);
  expect((await page.request.get('/api/install-update')).status()).toBe(401);
  expect((await page.request.get('/api/update')).status()).toBe(403);
 } finally { await new Promise(resolve=>source.close(resolve)); }
});

// #3409: an update tells the install owner with a dot on the sidebar item and a toast that leaves; nothing opens by
// itself and nothing takes room from the page. The update's state is written on the row the updater writes, as the host
// would, and the page's clock is the test's, so 8 seconds pass at once and by no machine's speed.
const omar='20000000-0000-0000-0000-000000000001';
const row=(set:string)=>laneRunAsync(`insert into public.install_updates(singleton) values(true) on conflict (singleton) do nothing; update public.install_updates set ${set}, changed_at=now()`);
const toastOf=(page:import('@playwright/test').Page)=>page.locator('.toast');
// A toast is shown for 8 seconds from the first frame drawn after it, then leaves (app/toast.tsx).
// The page reads the update every few seconds while one runs: its clock is moved a quarter second at a time until the toast
// shows, never a minute at once. The clock also flows with real time between the test's steps (paused, the page's own
// reads never ended its update here), and on a busy machine a step takes a second or more, so the page itself notes, on
// that clock, when the toast shown began its 8 seconds, and they are counted from there: a clock moved on before that frame
// was drawn would begin them seven seconds late.
// It notes from before the update starts, so no toast comes before it does.
const noteToasts=(page:import('@playwright/test').Page)=>page.evaluate(eight=>{
  const kept=window as unknown as {toastBegan?:{text:string,at:number|null}}, shown:{text:string,at:number|null}=kept.toastBegan={text:'',at:null};
  new MutationObserver(()=>{ const text=document.querySelector('.toast')?.textContent??''; if(text!==shown.text) { shown.text=text; shown.at=null; } }).observe(document.body,{childList:true,subtree:true,characterData:true});
  const start=window.setTimeout;
  window.setTimeout=((run:TimerHandler,ms?:number,...given:unknown[])=>{ if(ms===eight) shown.at=Date.now(); return start(run,ms,...given); }) as typeof window.setTimeout;
 },8000);
// The look at the toast waits for none: `textContent` waited for one to come, so the clock was never moved (#4772).
const toastShows=async(page:import('@playwright/test').Page,text:string)=>{
 await expect.poll(async()=>{
  const shown=(await toastOf(page).allTextContents()).join(' ');
  if(!shown.includes(text)) await page.clock.runFor(250);
  return shown;
 },{timeout:90000,intervals:[20]}).toContain(text);
};
// The page's first read of the update: what it reads first is no turn (lib/update-progress.mjs, turnOf), so the update
// changes only after it, as it does on a host, never before the page has seen the install idle.
const pageRead=(page:import('@playwright/test').Page)=>page.waitForResponse(response=>new URL(response.url()).pathname==='/api/install-update'&&response.request().method()==='GET');
// The install owner comes back to the tab: the page reads the update at once, as it does then, instead of the minute's beat.
const cameBack=(page:import('@playwright/test').Page)=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
const leavesAfterEight=async(page:import('@playwright/test').Page,text:string)=>{
 let began:number|null=null;
 await expect.poll(async()=>began=await page.evaluate(text=>{ const {toastBegan}=window as unknown as {toastBegan:{text:string,at:number|null}}; return toastBegan.text.includes(text)?toastBegan.at:null; },text),'the toast begins its 8 seconds').not.toBeNull();
 // The clock stands still at the seventh second, so the toast is looked at there however long the look takes.
 await page.clock.pauseAt(began!+7000);
 await expect(toastOf(page)).toContainText(text);
 await page.clock.runFor(1500);
 await page.clock.resume();
 await expect(toastOf(page)).toHaveCount(0);
};

test('after a build with entries not seen, no dialog opens: the item\'s dot says What\'s new, it lists them, and a second visit has no dot',async({page})=>{
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 const shipped=(await (await page.request.get('/api/update')).json()).shipped as {issue:number,en:{title:string}}[];
 // Every entry seen but the newest, as a browser that saw the build before it.
 await page.evaluate(([key,seen])=>localStorage.setItem(key,seen),[`gtmworks.whatsNew.seen:${omar}`,JSON.stringify(shipped.slice(1).map(entry=>entry.issue))]);
 await page.reload();
 const item=page.getByRole('button',{name:'What’s new (new)',exact:true});
 await expect(item).toBeVisible();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await item.click();
 const window=page.getByRole('dialog',{name:'Updates'});
 await expect(window.getByRole('heading',{name:'What’s new'})).toBeVisible();
 await expect(window).toContainText(shipped[0].en.title);
 await window.getByRole('button',{name:'Close'}).click();
 await page.reload();
 await expect(page.locator('#btn-more')).toBeVisible();
 await expect(page.getByRole('button',{name:/^What’s new/})).toHaveCount(0);
 await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('with a Conversation open, an update that starts, runs and ends never moves the composer, and each toast leaves after 8 seconds',async({page})=>{
 test.setTimeout(120000);
 await row(`state='idle', stage=null, recovery=null, reason=null`);
 await page.clock.install();
 // A Conversation of the install owner's with an Agent on its own Engine profile, its session held by the lane's Engine.
 const company='10000000-0000-0000-0000-000000000001';
 const fake=await laneHermes();
 const [agent,connection,conversation]=[randomUUID(),randomUUID(),randomUUID()];
 const profile=`ag-${agent.replaceAll('-','')}`, session=`gtmworks-${conversation}`, at=Math.floor(Date.now()/1000)-60;
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Plan the launch',timestamp:at},{role:'assistant',content:'Done.',timestamp:at+1}]});
 await laneRunAsync(`insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-'||replace('${company}','-',''),true) on conflict (company_id) do nothing;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${agent}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${connection}','Zein',false,'${profile}');
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Zein','${session}')`);
 const firstRead=pageRead(page);
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 const composer=page.getByRole('textbox',{name:'Message'});
 await expect(composer).toBeVisible({timeout:30000});
 const before=await composer.boundingBox();
 await firstRead; await noteToasts(page);
 // An automatic update starts on the host: the page reads it within the minute, or at once when the owner comes back to
 // the tab, and says so in a toast.
 await row(`state='updating', attempt=attempt+1, stage='start', stage_done=1, stage_total=3, stage_unit='engines', stage_at=now(), recovery=null, reason=null`);
 await cameBack(page);
 await toastShows(page,'gtmworks is updating');
 expect(await composer.boundingBox()).toEqual(before);
 await expect(page.getByRole('button',{name:'Updating gtmworks (new)',exact:true})).toBeAttached();
 await leavesAfterEight(page,'gtmworks is updating');
 expect(await composer.boundingBox()).toEqual(before);
 // It ends: one more toast, which leaves too; nothing stays on the page.
 await row(`state='updated', version='v1.4.0', stage=null, stage_done=null, stage_total=null, stage_unit=null`);
 await toastShows(page,'gtmworks was updated');
 await leavesAfterEight(page,'gtmworks was updated');
 expect(await composer.boundingBox()).toEqual(before);
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await row(`state='idle'`);
 await fake.close();
});

test('a failed update: its toast leaves, its dot stays until the window was opened, and the window names the reason',async({page})=>{
 test.setTimeout(120000);
 await row(`state='idle', stage=null, recovery=null, reason=null`);
 await page.clock.install();
 const firstRead=pageRead(page);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await expect(page.locator('#btn-more')).toBeVisible();
 await (await firstRead).finished(); await noteToasts(page);
 await row(`state='updating', attempt=attempt+1, stage='install', stage_done=null, stage_total=null, stage_unit=null, stage_at=now(), recovery=null, reason=null`);
 // Here nobody comes back to the tab: the page's own read, once a minute while idle, is asked as that minute passes on its clock.
 const read=pageRead(page);
 await page.clock.fastForward(60000);
 await read;
 await toastShows(page,'gtmworks is updating');
 // It fails, and stays on its new release's files for the updater to finish (#3411).
 await row(`state='failed', recovery='unconfirmed', reason='unfinished'`);
 await toastShows(page,'The update did not finish');
 await leavesAfterEight(page,'The update did not finish');
 const item=page.getByRole('button',{name:'The update failed (new)',exact:true});
 await expect(item).toBeVisible();
 // A reload keeps the dot: the window was not opened yet.
 await page.reload();
 await expect(item).toBeVisible();
 await item.click();
 const window=page.getByRole('dialog',{name:'Updates'});
 await expect(window.getByRole('alert')).toContainText('It stopped at: Installing.');
 await expect(window.getByRole('alert')).toContainText('The new version is half installed');
 await expect(window.getByRole('alert')).toContainText('it finishes by itself in the next quiet hour');
 await window.getByRole('button',{name:'Close'}).click();
 await expect(item).toHaveCount(0);
 await page.reload();
 // An update that did not finish keeps its item until it does (#3411), and the page that was read again shows it with no dot.
 await expect(page.getByRole('button',{name:'The update failed',exact:true})).toBeVisible();
 await expect(item).toHaveCount(0);
 await row(`state='idle', stage=null, recovery=null, reason=null`);
});
