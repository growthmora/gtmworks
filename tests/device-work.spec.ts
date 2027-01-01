import { test, expect, freshSeed, laneRunAsync, type Browser, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { chooseDoor } from './doors';
import { laneHermes } from './lane-hermes';
import { openMoreSection, signIn } from './sign-in';

// Work and the day's screens in the Device app (#5792, ADR 0115): the way from one to the next, and what a link, a reload, Back and
// Forward open, said the same by both doors. What each screen does is its own specs' to say, which run through both doors too
// (tests/doors.ts); the start page, sign-in and the switch are tests/device-app.spec.ts's.
const company='10000000-0000-0000-0000-000000000001', at='/c/pq-learning', owner='20000000-0000-0000-0000-000000000001', lead='a5792000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`, doors=['server','device'] as const;
type Door=typeof doors[number];
let fake:Awaited<ReturnType<typeof laneHermes>>, task:string;
test.describe.configure({mode:'default'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo); fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.kanban.makeBoard({slug:'launch',name:'Launch'}); task=fake.settings.kanban.on('launch')!.task({title:'Plan the launch',status:'ready'}).id;
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

/** Every document the window asks the server for, and every one of Next's requests for a part of a page. */
function pagesAsked(page:Page) {
 const asked:string[]=[];
 page.on('request',request=>{ const {pathname}=new URL(request.url());
  if(request.isNavigationRequest()&&request.frame()===page.mainFrame()) asked.push(pathname); else if(request.headers().rsc) asked.push(`part of ${pathname}`); });
 return asked;
}
const drawnBy=(page:Page)=>page.evaluate(()=>document.querySelector('script[src*="/_next/static/device/"]')?'device':performance.getEntriesByType('resource').some(entry=>entry.name.includes('/_next/static/chunks/'))?'server':'device');
const inner=(page:Page)=>page.frameLocator(`iframe[src*="${at}/plan/addon"]`);
const heading=(page:Page,name:string)=>expect(page.getByRole('heading',{level:1,name,exact:true})).toBeVisible({timeout:20000});
const taskOn=(page:Page)=>page.getByRole('article',{name:/Plan the launch/});
const taskWindow=(page:Page)=>page.locator('dialog.cw').getByRole('heading',{name:'Plan the launch'});
const map=(page:Page)=>expect(page.locator('.wb-flow[data-ready]')).toBeVisible({timeout:30000});
const boardDrawn=async(page:Page,board:string)=>{ await expect(inner(page).locator('html')).toHaveAttribute('data-wired','true',{timeout:20000}); await expect(inner(page).locator('main#board')).toHaveAttribute('data-board',board); };
async function ask(page:Page,method:string,path:string,body?:object) {
 const answer=await page.request.fetch(path,{method,headers:{'content-type':'application/json',origin:new URL(page.url()).origin},data:body&&JSON.stringify(body)}), text=await answer.text();
 expect(answer.ok(),`${method} ${path} ${answer.status()} ${text}`).toBe(true); return text?JSON.parse(text):null;
}
const plan=(page:Page,method:string,path:string,body?:object)=>ask(page,method,`${at}/plan/addon/api/${path}`,body);
/** A Plan board with a card, and a Whiteboard. */
async function boards(page:Page) {
 const board=(await plan(page,'POST','boards',{name:'Spring plan',visibility:'company'})).id as string, list=(await plan(page,'POST',`boards/${board}/lists`,{name:'Doing'})).id as string;
 const card=(await plan(page,'POST',`lists/${list}/cards`,{name:'Write the post'})).id as string;
 const whiteboard=(await ask(page,'POST','/api/whiteboards',{company})).id as string, {items}=await ask(page,'GET',`/api/whiteboards/${whiteboard}?company=${company}`);
 await ask(page,'PATCH',`/api/whiteboards/${whiteboard}`,{company,since:0,acts:[{op:'patch',id:items[0].id,set:{data:{title:'Launch map'}}},{op:'put',id:randomUUID(),kind:'topic',parent:items[0].id,rank:1,data:{title:'One'}}]});
 return {board,card,whiteboard};
}
/** Does the same through each door, on a browser of its own, and says what each gave. */
async function throughEach<Said>(browser:Browser,{email='omar@example.com',path='/numbers',width=1440,height=900},act:(page:Page,door:Door)=>Promise<Said>) {
 const said={} as Record<Door,Said>;
 for(const door of doors) {
  const context=await browser.newContext({viewport:{width,height}});
  try { await chooseDoor(context,door); const page=await context.newPage(); page.setDefaultTimeout(20000); await signIn(page,email,at+path); said[door]=await act(page,door); } finally { await context.close(); }
 }
 return said;
}
const address=(page:Page)=>{ const {pathname,search}=new URL(page.url()); return pathname.replace(at,'')+search; };

test('from one screen to the next, by the rail, Work\'s own links and the strip of tabs, no page is asked of the server',async({page,context})=>{
 test.setTimeout(150000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',`${at}/numbers`);
 const {board,card,whiteboard}=await boards(page);
 await chooseDoor(context,'device');
 const asked=pagesAsked(page), rail=page.locator('.shell-rail'), work=page.getByRole('navigation',{name:'Work'});
 await page.goto(`${at}/home`); await expect(page.locator('.home-dashboard')).toBeVisible();
 await rail.getByRole('link',{name:/^Numbers/}).click(); await heading(page,'Numbers');
 await rail.getByRole('link',{name:/^Inbox/}).click(); await heading(page,'Inbox');
 await openMoreSection(page,'log'); await heading(page,'Activity log'); await expect(page.locator('.lgp-body .lg-row').first()).toBeVisible();
 // New task by its key, at the form's own address over the board; closed, the board stays.
 await page.keyboard.press('t'); const form=page.getByRole('dialog',{name:'New task'}); await expect(form).toBeVisible(); expect(address(page)).toContain('/work/new'); await page.keyboard.press('Escape'); await expect(form).toHaveCount(0);
 // Work opens the board viewed last: none yet, so the Plan board's own list.
 await rail.getByRole('link',{name:/^Work/}).click(); await expect(page).toHaveURL(`${at}/plan`);
 await inner(page).locator(`a[href$="b/${board}"]`).first().click(); await boardDrawn(page,board);
 await inner(page).locator(`[data-card="${card}"]`).first().click(); await expect(page).toHaveURL(new RegExp(`/plan/c/${card}`));
 await inner(page).getByRole('dialog').first().press('Escape'); await expect(page).toHaveURL(`${at}/plan/b/${board}`);
 await inner(page).getByRole('link',{name:'Kanban'}).click(); await expect(page).toHaveURL(`${at}/work/kanban?board=default`);
 await page.getByRole('button',{name:/^Boards/}).click(); await page.getByRole('dialog').getByRole('button',{name:/^Launch/}).click();
 await taskOn(page).getByRole('link').first().click(); await expect(taskWindow(page)).toBeVisible();
 // Pressed while the window still closes, a link opens its page (#5885).
 await page.keyboard.press('Escape');
 await work.getByRole('link',{name:'Whiteboards'}).click(); await page.locator(`main a[href$="/work/whiteboards/${whiteboard}"]`).first().click(); await map(page);
 await page.locator(`.chat-tabs [data-tab="plan/b/${board}"] > a`).click(); await boardDrawn(page,board);
 await rail.getByRole('link',{name:/^Numbers/}).click(); await heading(page,'Numbers');
 // Work again, by its own address: the board viewed last.
 await rail.getByRole('link',{name:/^Work/}).click(); await boardDrawn(page,board);
 await page.goBack(); await heading(page,'Numbers'); await page.goForward(); await boardDrawn(page,board);
 expect(await drawnBy(page)).toBe('device');
 expect(asked).toEqual([`${at}/home`]);
});

test('the rail stays as a person moves, the loading frame stands in the page\'s place until its read comes, and a read that was lost is asked for again',async({page,context})=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'manager@example.com',`${at}/numbers`); await chooseDoor(context,'device');
 await page.goto(`${at}/work/kanban`); await expect(page.locator('.board')).toBeVisible();
 const rail=page.locator('.shell-rail'); await rail.evaluate(node=>{ (node as HTMLElement&{kept?:boolean}).kept=true; });
 let release=()=>{}; const held=new Promise<void>(done=>{ release=done; });
 await page.route(url=>url.pathname==='/api/screens/log',async route=>{ await held; await route.continue(); });
 let lost=0; await page.route(url=>url.pathname==='/api/screens/inbox',route=>lost++?route.fallback():route.abort('connectionrefused'));
 try {
  await openMoreSection(page,'log');
  const frame=page.locator('.app-content[aria-busy="true"]'); await expect(frame).toBeVisible(); await expect(frame.getByRole('status')).toHaveText('Opening page');
  await expect(page.locator('.topbar')).toHaveCount(1); await expect(rail).toBeVisible(); await expect(page.locator('.board')).toBeHidden(); await expect(page.locator('.log-page')).toHaveCount(0);
  release();
  await expect(page.locator('.log-page')).toBeVisible(); await expect(frame).toHaveCount(0); await expect(page.locator('.topbar')).toHaveCount(1); await expect(page.locator('.app-content')).toHaveCount(1);
 } finally { release(); }
 await rail.locator('[data-place="inbox"]').click(); await heading(page,'Inbox'); await expect(rail.locator('[aria-current="page"]')).toHaveAttribute('data-place','inbox');
 expect(lost).toBeGreaterThan(1);
 expect(await rail.evaluate(node=>(node as HTMLElement&{kept?:boolean}).kept),'the same rail through every move').toBe(true);
});

// #5885: closing takes the window's step out of the history, which the browser does a moment later. Both presses are made in the page,
// at the moment itself: a test's own press comes too late on a fast machine.
test('a link pressed as a Task\'s window closes opens its page through both doors, and Back comes to the board',async({browser})=>{
 test.setTimeout(150000);
 const walked=await throughEach(browser,{},async page=>{
  const steps:string[]=[];
  for(const moment of ['while it leaves','once it has closed'] as const) {
   await page.goto(`${at}/work/kanban?board=launch`); await taskOn(page).getByRole('link').first().click(); await expect(taskWindow(page)).toBeVisible();
   await page.evaluate(async when=>{
    const dialog=document.querySelector<HTMLDialogElement>('dialog.cw')!, link=document.querySelector<HTMLElement>('.shell-rail [data-place="inbox"]')!;
    const closed=new Promise<void>(done=>new MutationObserver((_,seen)=>{ if(!dialog.open) { seen.disconnect(); done(); } }).observe(dialog,{attributes:true,attributeFilter:['open']}));
    dialog.querySelector('#cw-title')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    if(when==='once it has closed') await closed;
    link.click();
   },moment);
   await heading(page,'Inbox'); await expect(page).not.toHaveURL(/work\/kanban/); steps.push(address(page));
   await page.goBack(); await expect(taskOn(page)).toBeVisible(); await expect(page).not.toHaveURL(/card=/); await expect(taskWindow(page)).toHaveCount(0); steps.push(address(page));
  }
  return steps;
 });
 expect(walked.server).toEqual(walked.device);
 expect(walked.server.slice(0,2)).toEqual(walked.server.slice(2));
});

// #5918: N asks for its page with no link, so nothing but the key itself can be held. Both keys are sent in the page, as the presses above are.
test('N pressed as a Task\'s window closes opens Chats through both doors, and Back comes to the board',async({browser})=>{
 test.setTimeout(150000);
 const walked=await throughEach(browser,{},async page=>{
  const steps:string[]=[];
  for(const moment of ['while it leaves','once it has closed'] as const) {
   await page.goto(`${at}/work/kanban?board=launch`); await taskOn(page).getByRole('link').first().click(); await expect(taskWindow(page)).toBeVisible();
   await page.evaluate(async when=>{
    const dialog=document.querySelector<HTMLDialogElement>('dialog.cw')!, title=dialog.querySelector('#cw-title')!;
    const closed=new Promise<void>(done=>new MutationObserver((_,seen)=>{ if(!dialog.open) { seen.disconnect(); done(); } }).observe(dialog,{attributes:true,attributeFilter:['open']}));
    const press=(on:Element,key:string,code:string)=>on.dispatchEvent(new KeyboardEvent('keydown',{key,code,bubbles:true,cancelable:true}));
    press(title,'Escape','Escape');
    if(when==='once it has closed') await closed;
    press(when==='while it leaves'?title:document.body,'n','KeyN');
   },moment);
   await expect(page).toHaveURL(new RegExp(`${at}/(chat|conversations/)`),{timeout:20000}); await expect(page.getByRole('textbox',{name:'Message'})).toBeFocused({timeout:20000}); steps.push(address(page).split('/')[1]);
   await page.goBack(); await expect(taskOn(page)).toBeVisible(); await expect(page).not.toHaveURL(/card=/); await expect(taskWindow(page)).toHaveCount(0); steps.push(address(page));
  }
  return steps;
 });
 expect(walked.server).toEqual(walked.device);
 expect(walked.server.slice(0,2)).toEqual(walked.server.slice(2));
});

test('opened, loaded again, Back and Forward give the same address, place in a long list and open panel through both doors',async({browser})=>{
 test.setTimeout(240000);
 await laneRunAsync(`insert into public.company_audit(company_id,actor_id,action,knowledge_part,knowledge_cleared,created_at) select '${company}','${owner}','company_knowledge_changed','voice',false,now()-make_interval(mins=>g) from generate_series(1,60) g`);
 const said=await throughEach(browser,{height:480},async page=>{
  const {whiteboard}=await boards(page), steps:unknown[]=[];
  const rows=page.locator('.lgp-body .lg-row');
  const stands=async(what:string)=>steps.push([what,address(page).replace(whiteboard,'w'),await page.locator('dialog.cw').count()]);
  const list=page.locator('.wbl'), down=()=>list.evaluate(one=>Math.round(one.scrollTop));
  // A long list of Whiteboards, further down than its first screen: left by the rail, and come back to.
  for(let made=0;made<24;made++) await ask(page,'POST','/api/whiteboards',{company});
  await page.goto(`${at}/work/whiteboards`); await expect(list.locator('a[href*="/work/whiteboards/"]').nth(20)).toBeVisible();
  await list.hover(); await page.mouse.wheel(0,150); await expect.poll(down).toBe(150);
  await page.locator('.shell-rail').getByRole('link',{name:'Numbers'}).click();
  // Its loading frame has the page's heading already, before the address is the page's.
  await expect(page).toHaveURL(`${at}/numbers`); await heading(page,'Numbers'); await stands('Numbers');
  await page.goBack(); await expect.poll(down).toBe(150); await stands('the Whiteboards by Back');
  await page.goForward(); await heading(page,'Numbers'); await stands('Numbers by Forward');
  // The log, filtered by its address.
  await page.goto(`${at}/log?who=p:${owner}`); await expect(rows.nth(20)).toBeVisible(); await page.reload(); await expect(rows.nth(20)).toBeVisible(); await stands('the log loaded again');
  // A Task over its board, opened by a press.
  await page.goto(`${at}/work/kanban?board=launch`); await taskOn(page).getByRole('link').first().click(); await expect(taskWindow(page)).toBeVisible(); await stands('the Task');
  await page.reload(); await expect(taskWindow(page)).toBeVisible(); await stands('the Task loaded again');
  await page.goBack(); await expect(page.locator('dialog.cw')).toHaveCount(0); await expect(taskOn(page)).toBeVisible(); await stands('its board by Back');
  await page.goForward(); await expect(taskWindow(page)).toBeVisible(); await stands('the Task by Forward');
  await page.goto(`${at}/work/whiteboards/${whiteboard}`); await map(page); await page.reload(); await map(page); await stands('the Whiteboard loaded again');
  await page.goBack(); await expect(taskWindow(page)).toBeVisible(); await stands('the Task from the Whiteboard'); await page.goForward(); await map(page); await stands('the Whiteboard by Forward');
  return steps;
 });
 expect(said.device).toEqual(said.server);
});

for(const [name,open,shown] of [
 ['a Plan card',({card}:{card:string,whiteboard:string,board:string})=>`/plan/c/${card}`,async(page:Page,{board}:{board:string})=>{ await boardDrawn(page,board); await expect(inner(page).getByRole('dialog').filter({hasText:'Write the post'})).toBeVisible(); }],
 ['a Task',()=>`/work/kanban?card=${task}&board=launch`,async(page:Page)=>{ await expect(taskWindow(page)).toBeVisible(); await expect(page.locator('.board').getByText('Plan the launch').first()).toBeAttached(); }],
 ['a Whiteboard',({whiteboard}:{whiteboard:string})=>`/work/whiteboards/${whiteboard}`,async(page:Page)=>{ await map(page); await expect(page.locator('.wb-node').filter({hasText:'Launch map'})).toBeVisible(); }],
] as const) test(`${name} opened by a link of its own opens over its board, signed in on the way`,async({page,browser})=>{
 test.setTimeout(90000);
 await signIn(page,'omar@example.com',`${at}/numbers`);
 const made=await boards(page), link=open(made), context=await browser.newContext({viewport:{width:1440,height:900}});
 try {
  await chooseDoor(context,'device'); const theirs=await context.newPage();
  await signIn(theirs,'omar@example.com',at+link); await shown(theirs,made); expect(address(theirs)).toBe(link); expect(await drawnBy(theirs)).toBe('device');
 } finally { await context.close(); }
});

test('gtmworks, a Company\'s address and Work open where they do today: the Company last in, its Chats, and the board viewed last',async({browser})=>{
 test.setTimeout(120000);
 const said=await throughEach(browser,{},async(page)=>{
  const {board}=await boards(page), opened:string[]=[], landed=async(path:string)=>{ await page.goto(path); await expect(page.locator('[data-workspace]')).toBeVisible(); opened.push(new URL(page.url()).pathname.replace(board,'b').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/,'id')); };
  await landed(`${at}/work`); await landed('/'); await landed(at);
  await page.goto(`${at}/plan/b/${board}`); await boardDrawn(page,board); await landed(`${at}/work`);
  // A Kanban board seen since does not take its place.
  await page.goto(`${at}/work/kanban?board=launch`); await expect(taskOn(page)).toBeVisible(); await landed(`${at}/work`);
  return opened;
 });
 expect(said.device).toEqual(said.server);
 expect(said.device.slice(-2)).toEqual([`${at}/plan/b/b`,`${at}/plan/b/b`]);
});

test('a Guest sees the boards they are on and nothing else of gtmworks, the same through both doors',async({page,browser})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`${at}/numbers`);
 const board=(await plan(page,'POST','boards',{name:'Client plan',visibility:'private'})).id as string, list=(await plan(page,'POST',`boards/${board}/lists`,{name:'Briefs'})).id as string;
 const card=(await plan(page,'POST',`lists/${list}/cards`,{name:'The brief'})).id as string, {board:other}=await boards(page);
 const email='guest-5792@example.com', password='guest-password-5792';
 const {link}=await plan(page,'POST',`boards/${board}/guests`,{email,role:'member'}) as {link:string};
 const guest=await browser.newContext({viewport:{width:1280,height:800}});
 try {
  const joined=await guest.request.post('/join/submit',{form:{code:link.split('#code=')[1],name:'A Guest',email,password,confirm:password,language:'en'},maxRedirects:0});
  expect(joined.status()).toBe(303);
  const seen=async(door:Door)=>{
   await chooseDoor(guest,door); const theirs=await guest.newPage(), said:Record<string,unknown>={};
   await theirs.goto(`${at}/plan/c/${card}`); await boardDrawn(theirs,board);
   await expect(inner(theirs).getByRole('dialog').filter({hasText:'The brief'})).toBeVisible(); expect(await drawnBy(theirs)).toBe(door);
   said.card=[address(theirs),await theirs.locator('.shell-rail,.sidebar').count(),await inner(theirs).locator('.card-name').allTextContents()];
   await theirs.goto(`${at}/plan`); await expect(inner(theirs).getByText('Client plan').first()).toBeVisible();
   said.boards=[address(theirs),await inner(theirs).getByText('Spring plan').count()];
   for(const path of ['/home','/approvals','/work','/work/kanban','/work/whiteboards','/numbers','/log',`/plan/b/${other}`]) {
    await theirs.goto(at+path); const words=async()=>await theirs.locator('h1').allTextContents().then(own=>own.length?own:inner(theirs).locator('h1').allTextContents());
    await expect.poll(async()=>(await words()).length,{message:path}).toBeGreaterThan(0); said[path]=[address(theirs),await words()];
   }
   await theirs.close(); return said;
  };
  const server=await seen('server'); expect(await seen('device')).toEqual(server);
  expect(server['/numbers']).toEqual(['/numbers',['Page not found']]); expect(server.boards).toEqual(['/plan',0]);
 } finally { await guest.close(); }
});

/** Each state of a screen in its turn, given to `picture` as it stands. */
async function states({page,context,browser,clientErrors}:Pick<Parameters<Parameters<typeof test>[2]>[0],'page'|'context'|'browser'|'clientErrors'>,picture:(of:Page,name:string)=>Promise<unknown>) {
 test.setTimeout(150000); clientErrors.expect({source:'error-page',message:/screens\/(numbers|kanban) was answered with status 503/});
 await page.setViewportSize({width:1440,height:900}); await signIn(page,'omar@example.com',`${at}/numbers`); await chooseDoor(context,'device');
 await page.goto(`${at}/log?who=p:20000000-0000-0000-0000-00000000dead`); await expect(page.locator('.lgp-empty')).toBeVisible(); await picture(page,'empty-activity-log');
 // A person no Whiteboard is shown to yet: the others here are each their maker's own.
 const newer=await browser.newContext({viewport:{width:1440,height:900}});
 try {
  await chooseDoor(newer,'device'); const theirs=await newer.newPage(); await signIn(theirs,'manager@example.com',`${at}/work/whiteboards`);
  await expect(theirs.getByText('A whiteboard is a mind map you build together')).toBeVisible(); await picture(theirs,'empty-whiteboards');
 } finally { await newer.close(); }
 let failing=true; await page.route('**/api/screens/numbers?*',route=>failing?route.fulfill({status:503,json:{error:'screenUnread'}}):route.continue());
 await page.goto(`${at}/numbers`); await expect(page.getByRole('heading',{name:'Could not load this page'})).toBeVisible(); await picture(page,'failed-numbers');
 failing=false; await page.getByRole('button',{name:'Try again'}).click(); await heading(page,'Numbers');
 // Refused: a person of the Company alone, at a Company they are not in, and a Whiteboard that is another's own.
 const {whiteboard}=await boards(page), theirs=await browser.newContext({viewport:{width:1440,height:900}});
 try {
  await chooseDoor(theirs,'device'); const other=await theirs.newPage(); await signIn(other,'viewer@example.com',`${at}/work/whiteboards/${whiteboard}`);
  await expect(other.getByRole('heading',{name:'Page not found'})).toBeVisible(); await picture(other,'refused-whiteboard');
  await other.goto('/c/alder/work/kanban'); await expect(other.getByRole('heading',{name:'Page not found'})).toBeVisible();
 } finally { await theirs.close(); }
 await page.setViewportSize({width:390,height:844});
 for(const [path,name] of [['/approvals','inbox'],['/numbers','numbers'],['/log','activity-log'],['/home','home'],['/work/kanban?board=launch','kanban'],['/work/whiteboards','whiteboards'],[`/work/whiteboards/${whiteboard}`,'whiteboard'],['/plan','plan-board']]) {
  await page.goto(at+path); await expect(page.locator('[data-workspace]')).toBeVisible(); await page.waitForLoadState('networkidle');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth),`${name} fits the phone`).toBeLessThanOrEqual(390); await picture(page,`phone-${name}`);
 }
}
test('empty, refused, unread and at 390 px, each screen says so in its place',({page,context,browser,clientErrors})=>states({page,context,browser,clientErrors},async()=>{}));

// Defined only when asked for (DELIVERY_SHOTS=1), as no test is skipped from inside it.
if(process.env.DELIVERY_SHOTS) test('the delivery screenshots',({page,context,browser,clientErrors})=>{
 const pictures='design/compare/5792'; mkdirSync(pictures,{recursive:true});
 return states({page,context,browser,clientErrors},async(of,name)=>{ await of.evaluate(()=>document.fonts.ready); await of.screenshot({path:`${pictures}/${name}.png`,animations:'disabled'}); });
});
