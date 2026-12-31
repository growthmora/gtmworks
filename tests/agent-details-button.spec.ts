import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { chooseDoor, doorOf } from './doors';
import { signIn } from './sign-in';
import { faultsIn, measure } from './layout-walk';

// #4548: one fixed button at the end of the top bar shows and hides the Agent's details panel, in one place in all three
// chats with the panel open or closed, and the face of the Agent whose chat is open is a second way in. A phone, which has no
// top bar, has the button in the chat's head. #4171: the wide layout keeps the choice on the device in a cookie the server
// reads, so a reload paints the panel as the person left it.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const mona='a4171000-0000-4000-8000-000000000001';
const nour='a4171000-0000-4000-8000-000000000002';
const conversation='c4171000-0000-4000-8000-000000000001';
const longConversation='c4171000-0000-4000-8000-000000000002';
const longTitle='A long conversation title that has to stay beside the details button without being clipped';
const monaProfile=`co-${company.replaceAll('-','')}`;
const nourProfile=`ag-${nour.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const profile of [monaProfile,nourProfile]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${monaProfile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${nour}','${company}',true) on conflict do nothing;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${mona}','${company}',gen_random_uuid(),'Mona',true,'${monaProfile}'),
   ('${nour}','${company}',gen_random_uuid(),'Nour',false,'${nourProfile}');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${omar}','${nour}') on conflict do nothing;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values
   ('${conversation}','${company}','${omar}','${mona}','Mona'),
   ('${longConversation}','${company}','${omar}','${mona}','${longTitle.replaceAll("'","''")}');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

type Chat={name:string,path:string};
const chats=():Chat[]=>[
 {name:'a private Conversation',path:`/c/pq-learning/conversations/${conversation}`},
 {name:'a new chat',path:`/c/pq-learning/chat/${mona}`},
 {name:'the Team chat',path:`/c/pq-learning/team/${mona}`},
];
const details=(page:Page,name='Mona')=>page.getByRole('complementary',{name:`Details: ${name}`,exact:true});
const button=(page:Page,name:'Show details'|'Hide details')=>page.locator('.shell-top').getByRole('button',{name,exact:true});
const headButton=(page:Page)=>page.locator('.chat__top').getByRole('button',{name:'Show details',exact:true});
const face=(page:Page,name:string)=>page.locator('.astrip').getByRole('button',{name:new RegExp(`^${name} · `)});
const lit=(page:Page)=>page.locator('#btn-details').evaluate(element=>getComputedStyle(element).backgroundColor!=='rgba(0, 0, 0, 0)');
const serverHtml=async(page:Page)=>await (await page.request.get(page.url())).text();
const asideTag=(html:string)=>html.match(/<aside[^>]*id="details"[^>]*>/)?.[0]??'';

test('at 1440 px the last button of the top bar hides the panel in each of the three chats, and the same press on the same point brings it back',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',chats()[0].path);
 let place:Awaited<ReturnType<ReturnType<typeof button>['boundingBox']>>=null;
 for(const [index,chat] of chats().entries()) {
  if(index>0) await page.goto(chat.path);
  const panel=details(page);
  await expect(panel,`${chat.name}: starts open`).toBeVisible({timeout:20000});
  const hide=button(page,'Hide details');
  await expect(hide,`${chat.name}: hide button`).toHaveAttribute('aria-pressed','true');
  await expect(hide).toHaveAttribute('aria-controls','details');
  await expect(hide).toHaveAttribute('title','Hide details');
  await expect(page.locator('.shell-top button').filter({visible:true}).last()).toHaveId('btn-details');
  await expect(page.locator('#btn-details')).toHaveCount(1);
  // Neither the chat's head nor the panel has a second control for it, and the title still is one.
  await expect(page.locator('.chat__top .dp-toggle')).toBeHidden();
  await expect(page.locator('#details .dp-close')).toBeHidden();
  const box=(await hide.boundingBox())!; place??=box;
  expect(box,`${chat.name}: the button's place`).toEqual(place);
  await expect(hide).toBeWired();
  const point=[box.x+box.width/2,box.y+box.height/2] as const;
  await page.mouse.click(...point);
  await expect(panel,`${chat.name}: hidden`).not.toBeVisible();
  const show=button(page,'Show details');
  await expect(show).toHaveAttribute('aria-pressed','false');
  expect(await show.boundingBox(),`${chat.name}: its place with the panel hidden`).toEqual(place);
  await page.mouse.click(...point);
  await expect(panel,`${chat.name}: back`).toBeVisible();
  const title=page.locator('.chat__top button.head-pill');
  await title.click();
  await expect(panel,`${chat.name}: hidden from the title`).not.toBeVisible();
  await title.click();
  await expect(panel).toBeVisible();
  // From the keyboard.
  await button(page,'Hide details').focus();
  await page.keyboard.press('Enter');
  await expect(panel).not.toBeVisible();
  await page.keyboard.press('Space');
  await expect(panel).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(chat.path);
 }
 await page.goto('/c/pq-learning/home');
 await expect(page.locator('.shell-top')).toBeVisible();
 await expect(page.locator('#btn-details')).toHaveCount(0);
});

test('at 1440 px the face of the Agent whose chat is open shows and hides its panel in each of the three chats, and any other face opens its card',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',chats()[0].path);
 for(const [index,chat] of chats().entries()) {
  if(index>0) await page.goto(chat.path);
  const panel=details(page); const own=face(page,'Mona');
  await expect(panel).toBeVisible({timeout:20000});
  await expect(own,chat.name).toHaveAttribute('aria-current','page');
  await expect(own).toHaveAttribute('aria-controls','details');
  await expect(own).toHaveAttribute('aria-expanded','true');
  await own.click();
  await expect(panel,`${chat.name}: hidden`).not.toBeVisible();
  await expect(own).toHaveAttribute('aria-expanded','false');
  await expect(button(page,'Show details')).toBeVisible();
  await own.click();
  await expect(panel,`${chat.name}: back`).toBeVisible();
  await expect(page.locator('.astrip-card')).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe(chat.path);
  // What the card offers for another Agent is on this one's panel or its chat's head, one press away.
  await expect(panel.getByRole('link',{name:'Open its page',exact:true})).toHaveAttribute('href',`/c/pq-learning/agents/${mona}`);
  await expect(panel.getByRole('heading',{name:'Agent’s screen'})).toBeVisible();
  if(chat.name!=='a new chat') await expect(page.locator('.convo').getByRole('link',{name:'New private conversation with Mona',exact:true})).toHaveCount(1);
 }
 await expect(face(page,'Nour')).not.toHaveAttribute('aria-current');
 await face(page,'Nour').click();
 await expect(page.getByRole('dialog',{name:'Nour',exact:true})).toBeVisible();
 await page.goto('/c/pq-learning/home');
 await face(page,'Mona').click();
 await expect(page.getByRole('dialog',{name:'Mona',exact:true})).toBeVisible();
});

test('at 1440 px the wide choice is kept across reloads and another Agent\'s chat, with the server\'s first paint right',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 const panel=details(page);
 await expect(panel).toBeVisible({timeout:20000});
 await button(page,'Hide details').click();
 await expect(panel).not.toBeVisible();
 expect(await page.evaluate(()=>document.cookie)).toContain('gw-details=0');
 // The Device app has no HTML of the server's: what it draws first is the reload below.
 const fromServer=await doorOf(page.context())==='server';
 if(fromServer) expect(asideTag(await serverHtml(page)),`the closed panel is hidden in the server's HTML`).toContain('hidden');
 await page.reload();
 await expect(details(page),`still closed after reload`).not.toBeVisible();
 await expect(button(page,'Show details')).toBeVisible();
 // Another Agent's chat keeps the same choice.
 await page.goto(`/c/pq-learning/chat/${nour}`);
 const other=details(page,'Nour');
 await expect(other,`another Agent's chat stays closed`).not.toBeVisible({timeout:20000});
 await button(page,'Show details').click();
 await expect(other).toBeVisible();
 expect(await page.evaluate(()=>document.cookie)).toContain('gw-details=1');
 if(fromServer) expect(asideTag(await serverHtml(page)),`the open panel is not hidden in the server's HTML`).not.toContain('hidden');
 await page.reload();
 await expect(details(page,'Nour'),`still open after reload`).toBeVisible({timeout:20000});
});

// The server draws the top bar before it knows the page under it: with no code running, what it drew is already right. So this is
// the server's door's alone, as the Device app is code.
test('the first paint shows the button as the panel is, with a chat\'s head and never without one',async({page,browser,baseURL})=>{
 test.setTimeout(180000);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 const storageState=await page.context().storageState();
 for(const [width,kept] of [[1440,'1'],[1440,'0'],[900,'1'],[390,'1']] as const) {
  const context=await browser.newContext({baseURL,storageState,javaScriptEnabled:false,viewport:{width,height:900}});
  await context.addCookies([{name:'gw-details',value:kept,url:baseURL!}]); await chooseDoor(context,'server');
  const drawn=await context.newPage();
  for(const chat of chats()) {
   await drawn.goto(chat.path);
   const where=`${chat.name} at ${width}, kept ${kept}`;
   await expect(drawn.locator('.chat__top'),where).toBeVisible();
   await expect(drawn.locator('.chat__top .dp-toggle'),where).toBeVisible({visible:width<768});
   await expect(drawn.locator('#btn-details'),where).toBeVisible({visible:width>=768});
   await expect(drawn.locator('#details'),where).toBeVisible({visible:width>=1024&&kept==='1'});
   await expect(drawn.locator('#details .dp-close'),where).toBeHidden();
   if(width>=768) expect(await lit(drawn),`${where}: lit`).toBe(width>=1024&&kept==='1');
  }
  await context.close();
 }
});

for(const [width,height] of [[900,900],[390,844]] as const) test(`at ${width} px the panel starts closed, opens over the chat, and Escape, a press outside and Close give the focus back to the button`,async({page})=>{
 test.setTimeout(180000);
 await page.setViewportSize({width,height});
 await signIn(page,'omar@example.com',chats()[0].path);
 const panel=details(page);
 for(const [index,chat] of chats().entries()) {
  if(index>0) await page.goto(chat.path);
  // A phone has no top bar, so its button is in the chat's head.
  const toggle=width<768?headButton(page):page.locator('#btn-details');
  await expect(toggle,chat.name).toBeVisible();
  await expect(panel,`${chat.name}: starts closed`).not.toBeVisible();
  await expect(page.locator('#btn-details')).toBeVisible({visible:width>=768});
  await expect(toggle).toBeWired();
  const box=(await toggle.boundingBox())!;
  if(width<768) expect(Math.round(Math.min(box.width,box.height))).toBeGreaterThanOrEqual(44);
  // Each time by a press on the same point: hidden, the panel comes back from where it was opened.
  const open=async()=>{
   await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
   await expect(panel,`${chat.name}: opened`).toBeVisible();
   await expect(panel).toHaveClass(/\bis-open\b/);
  };
  const closed=async(by:string)=>{
   await expect(panel,`${chat.name}: ${by}`).not.toBeVisible();
   await expect(toggle,`${chat.name}: ${by}`).toBeFocused();
   expect(await toggle.boundingBox(),`${chat.name}: the button's place`).toEqual(box);
  };
  await open();
  await page.keyboard.press('Escape');
  await closed('Escape');
  await open();
  await page.mouse.click(20,height/2);
  await closed('a press outside');
  await open();
  const close=panel.getByRole('button',{name:'Close details',exact:true});
  if(width<768) { const {width:wide,height:high}=(await close.boundingBox())!; expect(Math.min(wide,high)).toBeGreaterThanOrEqual(44); }
  await close.click();
  await closed('Close');
  // The Agent's face is the other opener, and gets the focus back too.
  if(width>=768) {
   await face(page,'Mona').click();
   await expect(panel).toBeVisible();
   await page.keyboard.press('Escape');
   await expect(panel).not.toBeVisible();
   await expect(face(page,'Mona')).toBeFocused();
  }
 }
 // Opening it over the chat left the kept wide choice alone.
 expect(await page.evaluate(()=>document.cookie)).not.toContain('gw-details=0');
});

test('at 1440 px the wide choice holds in a chat opened before it was made, reached again without a reload',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${mona}`);
 await expect(details(page)).toBeVisible({timeout:20000});
 const tile=(name:string)=>page.locator('.sidebar .agent-tile').filter({hasText:name});
 await tile('Nour').click();
 await expect(details(page,'Nour')).toBeVisible({timeout:20000});
 await button(page,'Hide details').click();
 await expect(details(page,'Nour')).not.toBeVisible();
 // The browser still holds Mona's chat as the server drew it with the panel open (next.config: staleTimes).
 await tile('Mona').click();
 await expect(page).toHaveURL(new RegExp(`/team/${mona}$`));
 await expect(page.locator('.chat .head-pill')).toHaveAccessibleName(/Mona/);
 await expect(button(page,'Show details')).toBeVisible();
 await expect(details(page)).not.toBeVisible();
});

test('the Team chat panel shows a Member and a Viewer none of another person\'s private Conversations or files, and a Viewer gets no control their Role lacks',async({browser})=>{
 test.setTimeout(180000);
 const memberContext=await browser.newContext({viewport:{width:1440,height:900}});
 const member=await memberContext.newPage();
 await signIn(member,'manager@example.com',`/c/pq-learning/team/${mona}`);
 const memberPanel=details(member);
 await expect(memberPanel).toBeVisible({timeout:30000});
 const memberConvos=memberPanel.getByRole('region',{name:'Conversations'});
 await expect(memberConvos).not.toHaveAttribute('aria-busy','true',{timeout:20000});
 await expect(memberConvos.locator(`[data-conversation="${conversation}"]`)).toHaveCount(0);
 await expect(memberConvos.locator(`a[href="/c/pq-learning/conversations/${conversation}"]`)).toHaveCount(0);
 await memberPanel.getByRole('tab',{name:'Files',exact:true}).click();
 await expect(memberPanel.locator('#dp-files-h')).toContainText('Files 0');
 await expect(memberPanel.locator(`a[href*="/conversations/${conversation}/"]`)).toHaveCount(0);

 const viewerContext=await browser.newContext({viewport:{width:1440,height:900}});
 const viewer=await viewerContext.newPage();
 await signIn(viewer,'viewer@example.com',`/c/pq-learning/team/${mona}`);
 const viewerPanel=details(viewer);
 await expect(viewerPanel).toBeVisible({timeout:30000});
 const viewerConvos=viewerPanel.getByRole('region',{name:'Conversations'});
 await expect(viewerConvos).not.toHaveAttribute('aria-busy','true',{timeout:20000});
 await expect(viewerConvos.locator(`[data-conversation="${conversation}"]`)).toHaveCount(0);
 await expect(viewerPanel.locator('#dp-routines').getByRole('button',{name:/Add|Try writing|Run/})).toHaveCount(0);
 await expect(viewerPanel.locator('.rt-add')).toHaveCount(0);
 await expect(viewerPanel.getByRole('button',{name:/Wake/i})).toHaveCount(0);
 await expect(viewerPanel.locator('button:not([role="tab"])').filter({visible:true})).toHaveCount(0);
 await expect(viewerPanel.getByRole('link',{name:'New private conversation with Mona',exact:true})).toHaveCount(0);
 await expect(viewerPanel.locator('input,select,textarea,[role="switch"]')).toHaveCount(0);
 await viewerPanel.getByRole('tab',{name:'Files',exact:true}).click();
 await expect(viewerPanel.locator('#dp-files-h')).toContainText('Files 0');
 await expect(viewer.locator('.composer')).toHaveCount(0);
 await memberContext.close(); await viewerContext.close();
});

for(const width of [390,900,1440]) test(`the chat head with a long title passes the layout walk at ${width} px, and has the details button on a phone alone`,async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width,height:width===390?844:900});
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${longConversation}`);
 await expect(page.locator('.chat__top .head-pill__title')).toHaveText(longTitle);
 await expect(page.locator('.chat__top .dp-toggle')).toBeVisible({visible:width===390});
 expect(faultsIn(await measure(page,'.chat__top')),`the chat head at ${width}`).toEqual([]);
 // The new chat's and the Team chat's heads hold their title beside what is their own.
 for(const chat of chats().slice(1)) {
  await page.goto(chat.path);
  await expect(page.locator('.chat__top .dp-toggle')).toBeVisible({visible:width===390});
  expect(faultsIn(await measure(page,'.chat__top')),`${chat.name}: its head at ${width}`).toEqual([]);
 }
});

test('the top bar holds the button beside Lead\'s dock, the notes and the bell from 768 to 1920 px, and each still works',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${longConversation}`);
 await expect(page.locator('#btn-details')).toBeWired();
 const bar=page.locator('.shell-top');
 for(const width of [768,900,1024,1366,1440,1920]) {
  await page.setViewportSize({width,height:900});
  await expect(page.locator('#btn-details')).toHaveAttribute('aria-pressed',String(width>=1024));
  expect(await bar.evaluate(element=>element.scrollWidth-element.clientWidth),`the top bar at ${width}`).toBe(0);
  const box=(await page.locator('#btn-details').boundingBox())!;
  expect(box.x+box.width,`the button's end at ${width}`).toBe(width-16);
  expect(faultsIn(await measure(page,'.shell-top')),`the top bar at ${width}`).toEqual([]);
 }
 const place=await page.locator('#btn-details').boundingBox();
 await page.keyboard.press('Control+j');
 await expect(page.locator('.lead-dock')).toBeVisible();
 expect(await page.locator('#btn-details').boundingBox()).toEqual(place);
 await button(page,'Hide details').click();
 await expect(details(page)).not.toBeVisible();
 await page.keyboard.press('Control+j');
 await expect(page.locator('.lead-dock')).toHaveCount(0);
 await bar.locator('.top-notes button').click();
 await expect(bar.locator('.top-notes button')).toHaveAttribute('aria-pressed','true');
 await page.keyboard.press('Escape');
 await bar.locator('.bell-btn').click();
 await expect(bar.locator('.bell-btn')).toHaveAttribute('aria-expanded','true');
});
