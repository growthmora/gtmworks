import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { faultsIn, measure } from './layout-walk';

// #4171: every chat's head has a visible button for the Agent's details panel, the Team chat has the same panel, and the
// wide layout keeps the choice on the device in a cookie the server reads, so a reload paints the panel as the person left it.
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
 {name:'a private Conversation',path:`/c/rs-learning/conversations/${conversation}`},
 {name:'a new chat',path:`/c/rs-learning/chat/${mona}`},
 {name:'the Team chat',path:`/c/rs-learning/team/${mona}`},
];
const details=(page:Page,name='Mona')=>page.getByRole('complementary',{name:`Details: ${name}`,exact:true});
const headButton=(page:Page,name:'Show details'|'Hide details')=>page.locator('.chat__top').getByRole('button',{name,exact:true});
const serverHtml=async(page:Page)=>await (await page.request.get(page.url())).text();
const asideTag=(html:string)=>html.match(/<aside[^>]*id="details"[^>]*>/)?.[0]??'';

test('at 1440 px each of the three chats opens with the panel, and the visible button closes and opens it',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',chats()[0].path);
 for(const [index,chat] of chats().entries()) {
  if(index>0) {
   await page.evaluate(()=>{ document.cookie='gw-details=; max-age=0; path=/'; });
   await page.goto(chat.path);
  }
  const panel=details(page);
  await expect(panel,`${chat.name}: starts open`).toBeVisible({timeout:20000});
  const hide=headButton(page,'Hide details');
  await expect(hide,`${chat.name}: hide button`).toBeVisible();
  await expect(hide).toHaveAttribute('aria-expanded','true');
  await expect(hide).toHaveAttribute('aria-controls','details');
  await expect(hide).toHaveAttribute('title','Hide details');
  const mirror=await hide.locator('[data-icon="panel"]').evaluate(element=>getComputedStyle(element).transform);
  expect(mirror,`${chat.name}: the panel icon is mirrored`).toBe('matrix(-1, 0, 0, 1, 0, 0)');
  await hide.click();
  await expect(panel,`${chat.name}: closed`).not.toBeVisible();
  const show=headButton(page,'Show details');
  await expect(show,`${chat.name}: the button stays in view`).toBeVisible();
  await expect(show).toHaveAttribute('aria-expanded','false');
  await show.click();
  await expect(panel,`${chat.name}: open again`).toBeVisible();
 }
});

test('at 1440 px the wide choice is kept across reloads and another Agent\'s chat, with the server\'s first paint right',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 const panel=details(page);
 await expect(panel).toBeVisible({timeout:20000});
 await headButton(page,'Hide details').click();
 await expect(panel).not.toBeVisible();
 expect(await page.evaluate(()=>document.cookie)).toContain('gw-details=0');
 const closed=asideTag(await serverHtml(page));
 expect(closed,`the closed panel is hidden in the server's HTML`).toContain('hidden');
 await page.reload();
 await expect(details(page),`still closed after reload`).not.toBeVisible();
 await expect(headButton(page,'Show details')).toBeVisible();
 // Another Agent's chat keeps the same choice.
 await page.goto(`/c/rs-learning/chat/${nour}`);
 const other=details(page,'Nour');
 await expect(other,`another Agent's chat stays closed`).not.toBeVisible({timeout:20000});
 await headButton(page,'Show details').click();
 await expect(other).toBeVisible();
 expect(await page.evaluate(()=>document.cookie)).toContain('gw-details=1');
 const open=asideTag(await serverHtml(page));
 expect(open,`the open panel is not hidden in the server's HTML`).not.toContain('hidden');
 await page.reload();
 await expect(details(page,'Nour'),`still open after reload`).toBeVisible({timeout:20000});
});

for(const [width,height] of [[900,900],[390,844]] as const) test(`at ${width} px the panel starts closed, opens over the chat, and Escape and Close give the focus back to the button`,async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width,height});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 const panel=details(page);
 await expect(panel).not.toBeVisible();
 const toggle=headButton(page,'Show details');
 await expect(toggle).toBeVisible();
 if(width<768) {
  const box=(await toggle.boundingBox())!;
  expect(Math.round(box.width)).toBeGreaterThanOrEqual(44);
  expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
 }
 await toggle.click();
 await expect(panel).toBeVisible();
 await expect(panel).toHaveClass(/\bis-open\b/);
 await page.keyboard.press('Escape');
 await expect(panel).not.toBeVisible();
 await expect(toggle).toBeFocused();
 await toggle.click();
 await expect(panel).toBeVisible();
 await panel.getByRole('button',{name:'Close details',exact:true}).click();
 await expect(panel).not.toBeVisible();
 await expect(toggle).toBeFocused();
 // Opening it over the chat left the kept wide choice alone.
 expect(await page.evaluate(()=>document.cookie)).not.toContain('gw-details=0');
});

test('at 1440 px the wide choice holds in a chat opened before it was made, reached again without a reload',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${mona}`);
 await expect(details(page)).toBeVisible({timeout:20000});
 const tile=(name:string)=>page.locator('.sidebar .agent-tile').filter({hasText:name});
 await tile('Nour').click();
 await expect(details(page,'Nour')).toBeVisible({timeout:20000});
 await headButton(page,'Hide details').click();
 await expect(details(page,'Nour')).not.toBeVisible();
 // The browser still holds Mona's chat as the server drew it with the panel open (next.config: staleTimes).
 await tile('Mona').click();
 await expect(page).toHaveURL(new RegExp(`/team/${mona}$`));
 await expect(page.locator('.chat .head-pill')).toHaveAccessibleName(/Mona/);
 await expect(headButton(page,'Show details')).toBeVisible();
 await expect(details(page)).not.toBeVisible();
});

test('the Team chat panel shows a Member and a Viewer none of another person\'s private Conversations or files, and a Viewer gets no control their Role lacks',async({browser})=>{
 test.setTimeout(180000);
 const memberContext=await browser.newContext({viewport:{width:1440,height:900}});
 const member=await memberContext.newPage();
 await signIn(member,'manager@example.com',`/c/rs-learning/team/${mona}`);
 const memberPanel=details(member);
 await expect(memberPanel).toBeVisible({timeout:30000});
 const memberConvos=memberPanel.getByRole('region',{name:'Conversations'});
 await expect(memberConvos).not.toHaveAttribute('aria-busy','true',{timeout:20000});
 await expect(memberConvos.locator(`[data-conversation="${conversation}"]`)).toHaveCount(0);
 await expect(memberConvos.locator(`a[href="/c/rs-learning/conversations/${conversation}"]`)).toHaveCount(0);
 await memberPanel.getByRole('tab',{name:'Files',exact:true}).click();
 await expect(memberPanel.locator('#dp-files-h')).toContainText('Files 0');
 await expect(memberPanel.locator(`a[href*="/conversations/${conversation}/"]`)).toHaveCount(0);

 const viewerContext=await browser.newContext({viewport:{width:1440,height:900}});
 const viewer=await viewerContext.newPage();
 await signIn(viewer,'viewer@example.com',`/c/rs-learning/team/${mona}`);
 const viewerPanel=details(viewer);
 await expect(viewerPanel).toBeVisible({timeout:30000});
 const viewerConvos=viewerPanel.getByRole('region',{name:'Conversations'});
 await expect(viewerConvos).not.toHaveAttribute('aria-busy','true',{timeout:20000});
 await expect(viewerConvos.locator(`[data-conversation="${conversation}"]`)).toHaveCount(0);
 await expect(viewerPanel.locator('#dp-routines').getByRole('button',{name:/Add|Try writing|Run/})).toHaveCount(0);
 await expect(viewerPanel.locator('.rt-add')).toHaveCount(0);
 await expect(viewerPanel.getByRole('button',{name:/Wake/i})).toHaveCount(0);
 await expect(viewerPanel.locator('button:not([role="tab"])')).toHaveCount(1);
 await expect(viewerPanel.getByRole('button',{name:'Close details',exact:true})).toBeVisible();
 await expect(viewerPanel.locator('input,select,textarea,[role="switch"]')).toHaveCount(0);
 await viewerPanel.getByRole('tab',{name:'Files',exact:true}).click();
 await expect(viewerPanel.locator('#dp-files-h')).toContainText('Files 0');
 await expect(viewer.locator('.composer')).toHaveCount(0);
 await memberContext.close(); await viewerContext.close();
});

for(const width of [390,900,1440]) test(`the chat head with the details button and a long title passes the layout walk at ${width} px`,async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width,height:width===390?844:900});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${longConversation}`);
 await expect(page.locator('.chat__top .head-pill__title')).toHaveText(longTitle);
 await expect(page.locator('.chat__top #btn-details')).toBeVisible();
 const layout=await measure(page,'.chat__top');
 expect(faultsIn(layout),`the chat head at ${width}`).toEqual([]);
 // The new chat's and the Team chat's heads hold the same button and title beside what is their own.
 for(const chat of chats().slice(1)) {
  await page.goto(chat.path);
  await expect(page.locator('.chat__top #btn-details')).toBeVisible();
  expect(faultsIn(await measure(page,'.chat__top')),`${chat.name}: its head at ${width}`).toEqual([]);
 }
});
