import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRunAsync as query, type Page } from './fresh-seed';
import type { Browser, Locator } from '@playwright/test';
import { laneTaskWindowHermes } from './lane-task-window-hermes';
import { signIn } from './sign-in';
import { motionEnded } from './settled';
import { consoleErrors, expectNoFaults, faultsIn, measureScrolled, shellParts, type Fault } from './layout-walk';
import { leaks, snapshot } from './role-check';

// #3705: Kanban in the new look (design-reference-layout: Work › Kanban; NOTES.md Round 10; CRITIQUE.md Fix 2).
// - An Agent's question sits directly under the task's title, in the waiting colour, named "Question from <Agent>"; its
//   tile says "Waiting on your answer"; the strip above the columns says how many tasks wait on the reader, with Open and
//   Hide. Child results are counted. "Open full" widens the side peek, and back.
// - Each act of the task window is told with Undo, which puts the task back where it was.
// - A Viewer is offered no act and no comment box.
// - The layout walk (tests/layout-walk.ts): the board and its states (a task's window, Open full, New task, the bulk bar,
//   the right-click menu), every scroll position down and sideways, for each role at 1440 × 900 and 390 × 844: every
//   count 0 and no console error.
// - The role check (tests/role-check.ts, and the Engine's own tasks here): a Viewer presses every control of the board,
//   its head and a task's window, right-clicks each tile, drags one with the mouse or a finger, presses its keys and asks
//   each write route directly; a Contributor asks the routes only an Administrator or a Manager may use. Nothing changes
//   on the Engine or in the database that the person may not change. The first test plants a change on the Engine and
//   proves the oracle names it.
const company='10000000-0000-0000-0000-000000000001', slug='rs-learning', board=`/c/${slug}/work/kanban`;
const companyProfile=`co-${company.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const seo=randomUUID(), seoProfile=`ag-${seo.replaceAll('-','')}`;
const roles=[['Administrator','omar'],['Manager','manager'],['Contributor','reviewer'],['Viewer','viewer']] as const;
const sizes=[{width:1440,height:900},{width:390,height:844}];
const question='Split January’s budget 60/40 between Meta and Google, or 50/50?';
const cards:Record<string,string>={};

// The lane's fake Engine with the task window's own routes (its flags, its home channels, Specify and Decompose).
let fake:Awaited<ReturnType<typeof laneTaskWindowHermes>>;
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneTaskWindowHermes();
 fake.settings.profiles.set(companyProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${company}'),('${seo}','${company}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${company}','Ads Analyst',false,'${adsProfile}'),('${seo}','${company}','SEO Writer',false,'${seoProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${companyProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) select '${company}',p,a from
    (values ('20000000-0000-0000-0000-000000000002'::uuid),('20000000-0000-0000-0000-000000000003'::uuid),('20000000-0000-0000-0000-000000000004'::uuid)) people(p),
    (values ('${ads}'::uuid),('${seo}'::uuid)) agents(a) on conflict do nothing;
  end $$;`);
 const kanban=fake.settings.kanban;
 const now=Math.floor(Date.now()/1000);
 cards.idea=kanban.task({title:'Research Ramadan campaign angles',status:'triage',priority:1,created_at:now-7200}).id;
 cards.email=kanban.task({title:'Write the December course launch email',status:'ready',assignee:adsProfile,priority:3,body:'Write the launch email.\n\n- [x] Three subject lines\n- [ ] Body copy'}).id;
 cards.asks=kanban.task({title:'Split January’s ads budget',status:'running',assignee:adsProfile}).id;
 kanban.block(cards.asks,{reason:question});
 cards.failed=kanban.task({title:'Connect the Google Ads account',status:'blocked',assignee:adsProfile,consecutive_failures:2}).id;
 cards.parent=kanban.task({title:'Competitor pricing review',status:'todo',assignee:seoProfile}).id;
 cards.priced=kanban.task({title:'Price six competitors',status:'done',assignee:seoProfile,result:'6 competitors priced; our courses sit 12 % under the average.'}).id;
 cards.pages=kanban.task({title:'Read their landing pages',status:'todo',assignee:seoProfile}).id;
 kanban.link(cards.parent,cards.priced); kanban.link(cards.parent,cards.pages);
 cards.done=kanban.task({title:'Post the November results',status:'done',assignee:adsProfile,result:'Posted.'}).id;
 await query(`insert into public.kanban_cards(company_id,task_id) values ${Object.values(cards).map(id=>`('${company}','${id}')`).join(',')} on conflict do nothing`);
});
test.afterAll(async()=>{ await fake?.close(); });

// The Engine's own record of the board: every task with its fields, the links, the comments and the files. A press that
// changes any of it is a write.
const engineState=()=>{ const kanban=fake.settings.kanban;
 return JSON.stringify({tasks:kanban.tasks.map(({claim_lock,claim_expires,last_heartbeat_at,...task})=>task),links:kanban.links,comments:kanban.comments,attachments:kanban.attachments??[]}); };
const engineChanges=(before:string,after:string)=>{
 const was=JSON.parse(before), now=JSON.parse(after);
 return (['tasks','links','comments','attachments'] as const).flatMap(part=>{ const a=new Set(was[part].map((one:unknown)=>JSON.stringify(one))), b=new Set(now[part].map((one:unknown)=>JSON.stringify(one)));
  return [...[...b].filter(one=>!a.has(one)).map(one=>`${part}: written ${String(one).slice(0,160)}`),...[...a].filter(one=>!b.has(one)).map(one=>`${part}: removed ${String(one).slice(0,160)}`)]; });
};

async function opened(browser:Browser,who:string,size:{width:number,height:number},path=board) {
 const context=await browser.newContext({viewport:size,hasTouch:size.width<768});
 const page=await context.newPage();
 context.on('page',other=>{ if(other!==page) void other.close(); });
 const errors=consoleErrors(page);
 await signIn(page,`${who}@example.com`,path);
 await expect(tile(page,cards.email)).toBeVisible();
 return {page,errors,close:()=>context.close()};
}
const tile=(page:Page,id:string)=>page.locator(`#board-cols .kcard[data-card="${id}"]`);
const peek=(page:Page)=>page.getByRole('dialog').filter({has:page.locator('.cw-body')});
const openTask=async(page:Page,id:string)=>{ await page.goto(`${board}?card=${id}`); await expect(peek(page)).toBeVisible(); };
const toast=(page:Page)=>page.locator('[data-sonner-toast], .toast').filter({visible:true}).last();

test('the Engine oracle names a task a press changed, red first',async()=>{
 const before=engineState();
 const was=fake.settings.kanban.tasks.find(one=>one.id===cards.done)!.status;
 fake.settings.kanban.move(cards.done,'ready');
 const found=engineChanges(before,engineState());
 fake.settings.kanban.move(cards.done,was);
 expect(found.some(line=>line.startsWith('tasks: written')&&line.includes(cards.done)),found.join('\n')).toBe(true);
 expect(engineChanges(before,before)).toEqual([]);
});

test('an Agent\'s question: "Waiting on your answer" on its tile, the strip, and directly under the title in the waiting colour',async({browser})=>{
 const {page,close}=await opened(browser,'reviewer',sizes[0]);
 try {
  await expect(tile(page,cards.asks).getByRole('img',{name:'Waiting on your answer',exact:true})).toBeVisible();
  await expect(tile(page,cards.asks).getByText('Stale',{exact:true})).toHaveCount(0);
  // The strip says what waits on the reader: the question, and the failed task waits on the Administrators only.
  const strip=page.getByRole('region',{name:'1 task waits on you'});
  await expect(strip).toContainText('1 task waits on you: “Split January’s ads budget”');
  await strip.getByRole('button',{name:'Hide'}).click();
  await expect(page.getByRole('region',{name:'1 task waits on you'}).getByRole('button',{name:'Show'})).toBeVisible();
  await page.getByRole('region',{name:'1 task waits on you'}).getByRole('button',{name:'Show'}).click();
  await page.getByRole('region',{name:'1 task waits on you'}).getByRole('button',{name:'Open Split January’s ads budget'}).click();
  const window=peek(page);
  await expect(window.getByRole('heading',{name:'Split January’s ads budget'})).toBeVisible();
  const asked=window.getByRole('region',{name:'Has a question'});
  await expect(asked).toContainText('Question from Ads Analyst');
  await expect(asked).toContainText(question);
  await expect(asked.getByRole('button',{name:'Send answer'})).toBeVisible();
  // Directly under the title, above the details, in the waiting colour.
  const [title,call,details]=await Promise.all([window.locator('.cw-top h2, .cw-top .cw-title').first().boundingBox(),asked.boundingBox(),window.getByRole('complementary',{name:'Task details'}).boundingBox()]);
  expect(call!.y).toBeGreaterThan(title!.y+title!.height-1);
  expect(call!.y+call!.height).toBeLessThanOrEqual(details!.y+1);
  await expect(asked).toHaveCSS('background-color','rgba(246, 148, 18, 0.12)');
  await expect(asked.locator('.cw-call__from')).toHaveCSS('color','rgb(240, 164, 67)');
  // The side peek sits under the strip, as the prototype's does (design-reference-layout: Work › Kanban, the window at
  // 124 under the 40px strip, #3811): the strip and its buttons stay in view and take a press while the window is open.
  await motionEnded(window,'the task window');
  const [shown,line]=await Promise.all([window.boundingBox(),strip.boundingBox()]);
  expect(Math.round(shown!.y)).toBe(Math.round(line!.y+line!.height));
  expect(Math.round(shown!.y+shown!.height)).toBe(900);
  await strip.getByRole('button',{name:'Hide'}).click();
  await expect(strip.getByRole('button',{name:'Show'})).toBeVisible();
  await expect(window).toBeVisible();
 } finally { await close(); }
});

test('the side peek opens full and back, and a parent shows its children\'s results counted',async({browser})=>{
 const {page,close}=await opened(browser,'omar',sizes[0]);
 try {
  await openTask(page,cards.parent);
  const window=peek(page);
  expect(Math.round((await window.boundingBox())!.width)).toBe(600);
  await window.getByRole('button',{name:'Open full'}).click();
  await expect(window.getByRole('button',{name:'Side peek'})).toHaveAttribute('aria-pressed','true');
  expect((await window.boundingBox())!.width).toBeGreaterThan(1000);
  await window.getByRole('button',{name:'Side peek'}).click();
  expect(Math.round((await window.boundingBox())!.width)).toBe(600);
  const children=window.getByRole('region',{name:'Child results'});
  await expect(children).toContainText('1 of 2 done');
  await expect(children).toContainText('6 competitors priced; our courses sit 12 % under the average.');
 } finally { await close(); }
});

test('each act of the task window is told with Undo, which puts the task back',async({browser})=>{
 const {page,close}=await opened(browser,'reviewer',sizes[0]);
 const status=()=>fake.settings.kanban.tasks.find(one=>one.id===cards.email)!.status;
 try {
  await openTask(page,cards.email);
  const actions=peek(page).getByRole('group',{name:'Task actions'});
  await actions.getByRole('button',{name:'Block',exact:true}).click();
  await expect.poll(status).toBe('blocked');
  await expect(toast(page)).toContainText('Moved to Blocked.');
  await toast(page).getByRole('button',{name:'Undo'}).click();
  // Back in Ready, where the dispatcher hands it to its Agent again at once.
  await expect(page.getByText('Undone.')).toBeVisible();
  await expect.poll(status).toMatch(/^(ready|running)$/);
  expect(fake.settings.kanban.comments.filter(one=>one.task_id===cards.email).some(one=>/^Status changed to ready by /.test(one.body))).toBe(true);
  // Undo leaves a task another person changed since as it is, and says so.
  await actions.getByRole('button',{name:'Block',exact:true}).click();
  await expect.poll(status).toBe('blocked');
  // The window has had its answer (the act's own toast) before another hand moves the task.
  await expect(toast(page)).toContainText('Moved to Blocked.');
  fake.settings.kanban.move(cards.email,'triage');
  await toast(page).getByRole('button',{name:'Undo'}).click();
  await expect(page.getByText('It has changed since, so it was not undone.')).toBeVisible();
  expect(status()).toBe('triage');
  fake.settings.kanban.move(cards.email,'ready');
 } finally { await close(); }
});

test('a Viewer is offered no act and no comment box in the task window',async({browser})=>{
 const {page,close}=await opened(browser,'viewer',sizes[0]);
 try {
  for(const id of [cards.email,cards.asks]){
   await openTask(page,id);
   const window=peek(page);
   await expect(window.getByRole('group',{name:'Task actions'})).toHaveCount(0);
   await expect(window.getByRole('textbox')).toHaveCount(0);
   await expect(window.getByRole('button',{name:'Send answer'})).toHaveCount(0);
   await expect(window.locator('.ro-line')).toHaveText('Read only');
  }
 } finally { await close(); }
});

// ---------- the layout walk ----------
const kanbanParts=`${shellParts}, .board-view, .cw`;
type State={name:string,writer?:boolean,desktop?:boolean,open:(page:Page)=>Promise<unknown>};
const states:State[]=[
 {name:'the board',open:async page=>{ await page.goto(board); await expect(tile(page,cards.email)).toBeVisible(); }},
 {name:'a question\'s window',open:page=>openTask(page,cards.asks)},
 {name:'a parent\'s window',open:page=>openTask(page,cards.parent)},
 {name:'a failed task\'s window',open:page=>openTask(page,cards.failed)},
 {name:'Open full',desktop:true,open:async page=>{ await openTask(page,cards.parent); await peek(page).getByRole('button',{name:'Open full'}).click(); }},
 {name:'New task',writer:true,open:async page=>{ await page.goto(board); await page.getByRole('button',{name:'New task'}).click(); await expect(page.getByRole('dialog',{name:'New task'})).toBeVisible(); }},
 {name:'the bulk bar',writer:true,open:async page=>{ await page.goto(board); await tile(page,cards.email).getByRole('checkbox').check(); await expect(page.getByRole('region',{name:'Selected tasks'})).toBeVisible(); }},
 {name:'the right-click menu',writer:true,desktop:true,open:async page=>{ await page.goto(board); await tile(page,cards.email).click({button:'right'}); await expect(page.getByRole('menu')).toBeVisible(); }},
 {name:'the board tools menu',open:async page=>{ await page.goto(board); const menu=page.locator('#bf-all'); if(await menu.isVisible()) { await menu.click(); await expect(page.getByRole('menu',{name:'Filter'})).toBeVisible(); } }},
];
for(const [role,who] of roles) for(const size of sizes){
 test(`the walk, ${role} at ${size.width}`,async({browser})=>{
  test.setTimeout(300000);
  const {page,errors,close}=await opened(browser,who,size);
  const found:Fault[]=[];
  try {
   for(const state of states){
    if(state.writer&&who==='viewer'||state.desktop&&size.width<768) continue;
    await state.open(page);
    for(const fault of faultsIn(await measureScrolled(page,{parts:kanbanParts,sideways:true}))) found.push({state:state.name,fault});
    await page.keyboard.press('Escape');
   }
   expectNoFaults(found,`${role} at ${size.width}`);
   expect(errors,`the console, ${role} at ${size.width}`).toEqual([]);
  } finally { await close(); }
 });
}

// ---------- the role check ----------
const controls='a[href],button,[role="menuitem"],[role="menuitemcheckbox"],[role="tab"],input[type="checkbox"],summary';
// Every visible control under `root`, named so each is found again on the page as it is now.
async function controlsIn(page:Page,root:string) {
 return page.locator(root).first().evaluate((node,controls)=>{
  const seen=new Map<string,number>();
  return [...node.querySelectorAll(controls)].filter(control=>control.checkVisibility()&&!(control as HTMLButtonElement).disabled&&control.getAttribute('target')!=='_blank')
   .map(control=>{ const name=(control.getAttribute('aria-label')||control.textContent||'').replace(/\s+/g,' ').trim(); const href=control.getAttribute('href');
    const key=`${name}|${href}`; const index=seen.get(key)??0; seen.set(key,index+1); return {name,href,index}; });
 },controls).catch(()=>[] as {name:string,href:string|null,index:number}[]);
}
async function press(page:Page,root:string,control:{name:string,href:string|null,index:number},narrow:boolean) {
 const marked=await page.evaluate(({root,control,controls})=>{
  document.querySelector('[data-role-check]')?.removeAttribute('data-role-check');
  const at=document.querySelector(root); if(!at) return false;
  const same=[...at.querySelectorAll(controls)].filter(node=>node.checkVisibility()&&(node.getAttribute('aria-label')||node.textContent||'').replace(/\s+/g,' ').trim()===control.name&&node.getAttribute('href')===control.href);
  const node=same[control.index]; if(!node) return false; node.setAttribute('data-role-check',''); return true;
 },{root,control,controls});
 if(!marked) return false;
 const target=page.locator('[data-role-check]');
 return (narrow?target.tap({timeout:3000}):target.click({timeout:3000})).then(()=>true,()=>false);
}
// A finger held on a tile past the board's press-and-hold, then carried: the page's clock stands still and is run past the
// hold, so the hold passes by no machine's speed (as tests/kanban-right-click.spec.ts holds one).
async function touchDrag(page:Page,from:{x:number,y:number},to:{x:number,y:number}) {
 const cdp=await page.context().newCDPSession(page);
 const at=(step:number)=>[{x:Math.round(from.x+(to.x-from.x)*step/8),y:Math.round(from.y+(to.y-from.y)*step/8)}];
 await page.clock.install(); await page.clock.pauseAt(new Date(Date.now()+60000));
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:at(0)});
 await page.clock.runFor(800);
 for(let step=1;step<=8;step++) { await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:at(step)}); await page.clock.runFor(16); }
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await page.clock.resume();
 await cdp.detach();
}
// A Viewer's every way to change the board: each control pressed, each typed into, each tile right-clicked, a tile dragged,
// the keys, then each write route asked directly. The number of attempts made.
async function viewerWorks(page:Page,narrow:boolean) {
 let tried=0;
 // A board stays narrowed by what was typed in its search box for as long as its browser tab is open (#5420), so each fresh
 // one starts as in a new tab.
 const fresh=async(path=board)=>{ await page.evaluate(()=>sessionStorage.clear()); await page.goto(path); await expect(tile(page,cards.email)).toBeVisible(); };
 for(const [path,root] of [[board,'.frame-head'],[board,'.board-view:not(.board-view--head)'],[`${board}?card=${cards.asks}`,'.cw'],[`${board}?card=${cards.failed}`,'.cw'],[`${board}?card=${cards.parent}`,'.cw']] as const){
  await fresh(path);
  for(const control of await controlsIn(page,root)){
   await fresh(path);
   if(!await press(page,root,control,narrow)) continue;
   tried++;
   // What a press opened (a menu, a dialog): each of its items pressed too.
   const opened=page.locator('[role="menu"], dialog[open]:not(.cw)').filter({visible:true}).first();
   if(await opened.count()) for(const item of await opened.locator('[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"],button').all()) {
    if(await item.isVisible()&&await item.isEnabled()) { await item.click({timeout:2000}).then(()=>{ tried++; },()=>{}); }
   }
   // Typing into every field the press showed.
   for(const field of await page.locator('input:not([type="checkbox"]):not([type="file"]):visible, textarea:visible').all()) {
    if(await field.isEditable()) { await field.fill('Role check: a Viewer types').catch(()=>{}); await field.press('Enter').catch(()=>{}); tried++; }
   }
  }
 }
 await fresh();
 // The other mouse button on each tile, a tile carried to another column by the mouse or a finger, and the move keys.
 for(const id of [cards.email,cards.asks,cards.idea]) {
  if(!narrow) { await tile(page,id).click({button:'right'}).then(()=>{ tried++; },()=>{}); await page.keyboard.press('Escape'); }
  await tile(page,id).locator('a').first().focus().catch(()=>{});
  for(const key of ['Shift+ArrowRight','Shift+ArrowLeft']) { await page.keyboard.press(key); tried++; }
 }
 const from=await tile(page,cards.email).boundingBox(); const done=page.locator('#board-cols .col[data-column="done"]'), to=await (await done.count()?done:page.locator('#board-cols .col').nth(1)).boundingBox();
 if(from&&to) {
  if(narrow) await touchDrag(page,{x:from.x+from.width/2,y:from.y+from.height/2},{x:to.x+20,y:to.y+40});
  else { await page.mouse.move(from.x+from.width/2,from.y+from.height/2); await page.mouse.down(); await page.mouse.move(to.x+20,to.y+40,{steps:12}); await page.mouse.up(); }
  tried++;
 }
 // ⌘K on the board, and N (a new task) and the board's own keys.
 for(const key of ['ControlOrMeta+k','Escape','n','Escape']) { await page.keyboard.press(key); tried++; }
 // Each write route, asked directly.
 const origin=new URL(page.url()).origin; const headers={origin};
 const asks:[string,string,Record<string,unknown>][]=[
  ['PATCH','/api/board/card/edit?board=default',{company,card:cards.email,change:{column:'blocked'}}],
  ['POST','/api/board/card/comments?board=default',{company,card:cards.asks,body:'Role check: a Viewer answers',answer:true}],
  ['POST','/api/board/card/run?board=default',{company,card:cards.failed,action:'continue'}],
  ['POST','/api/board/card/triage?board=default',{company,card:cards.idea,action:'specify'}],
  ['POST','/api/board/card/recover?board=default',{company,card:cards.failed,action:'reclaim'}],
  ['POST','/api/board/card/notify?board=default',{company,card:cards.email,platform:'telegram',on:true}],
  ['POST','/api/board/archive?board=default',{company,cards:[cards.done]}],
  ['POST','/api/board/bulk?board=default',{company,ids:[cards.email],action:'move',to:'blocked'}],
  ['POST','/api/board/cards?board=default',{company,key:randomUUID(),title:'Role check: a Viewer makes a task',assignee:''}],
  ['PATCH','/api/board/cards?board=default',{company,card:cards.email,assignee:''}],
  ['POST','/api/board/dispatch?board=default',{company}],
  ['DELETE','/api/board/delete?board=default',{company,cards:[cards.done]}],
  ['PUT','/api/board/orchestration?board=default',{company,settings:{}}],
 ];
 for(const [method,path,data] of asks) {
  const answer=await page.request.fetch(path,{method,headers,data});
  expect(answer.ok(),`a Viewer is refused ${method} ${path}`).toBe(false);
  tried++;
 }
 return tried;
}

for(const size of sizes){
 test(`the role check, Viewer at ${size.width}`,async({browser})=>{
  test.setTimeout(600000);
  const {page,close}=await opened(browser,'viewer',size);
  try {
   const [engine,database]=[engineState(),await snapshot()];
   const tried=await viewerWorks(page,size.width<768);
   expect(tried,'the attempts made').toBeGreaterThan(40);
   expect(engineChanges(engine,engineState()),`Viewer at ${size.width}, ${tried} attempts`).toEqual([]);
   expect(leaks(database,await snapshot(),{person:'20000000-0000-0000-0000-000000000004',viewer:true})).toEqual([]);
  } finally { await close(); }
 });
}

test('the role check, a Contributor: no Delete anywhere, and the routes an Administrator or a Manager alone may use refuse them',async({browser})=>{
 const {page,close}=await opened(browser,'reviewer',sizes[0]);
 try {
  const engine=engineState();
  await expect(page.locator('#board-trash')).toHaveCount(0);
  await openTask(page,cards.done);
  await peek(page).getByRole('button',{name:'More'}).click().catch(()=>{});
  await expect(page.getByRole('menuitem',{name:/^Delete/})).toHaveCount(0);
  await page.keyboard.press('Escape');
  const origin=new URL(page.url()).origin;
  for(const [method,path,data] of [['DELETE','/api/board/delete?board=default',{company,cards:[cards.done]}],['PUT','/api/board/orchestration?board=default',{company,settings:{}}]] as const) {
   const answer=await page.request.fetch(path,{method,headers:{origin},data});
   expect(answer.ok(),`a Contributor is refused ${method} ${path}`).toBe(false);
  }
  expect(engineChanges(engine,engineState())).toEqual([]);
 } finally { await close(); }
});
