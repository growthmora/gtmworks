import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { appOrigin } from './lane.mjs';
import { openNavigation, signIn } from './sign-in';
import type { Locator } from '@playwright/test';

// #3426: a person arranges the sidebar their own way, and the arrangement follows them to every device. The
// Conversations' view options sort, group and filter the list, Pinned on top in every view, and a filter that hides
// rows says so in the head with one press to clear it; the Projects' sort by name and by hand (by the keyboard and by
// dragging) and filter by Agent; Customize hides a section and reorders them by the keyboard and by dragging; a folded
// section stays folded. The view is kept on the server: a reload and a second browser show the same, and Reset view
// puts the default back. Every wait is on what the page shows.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const lead='a3426000-0000-0000-0000-000000000001';
const mira='a3426000-0000-0000-0000-000000000002';
const main=`co-${company.replaceAll('-','')}`;
const miraProfile=`ag-${mira.replaceAll('-','')}`;
const chatId=(n:number)=>`c3426000-0000-0000-0000-${String(n).padStart(12,'0')}`;
// The Owner's Conversations: [title, Agent, hours ago, read, pinned]. Bravo and Delta are unread; Echo is pinned.
const chats=[['Charlie plan','lead',1,true,false],['Alpha notes','mira',2,true,false],['Bravo draft','lead',3,false,false],['Delta copy','mira',4,false,false],['Echo brief','lead',5,true,true]] as const;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const one of [main,miraProfile]) fake.settings.profiles.set(one,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 const made=randomUUID().slice(0,8);
 await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${main}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${mira}','${company}','${randomUUID()}','Mira',false,'${miraProfile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${main}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
 for(const [index,[title,agent,hours,read,pinned]] of chats.entries()) {
  const n=index+1; const id=agent==='lead'?lead:mira; const profile=agent==='lead'?main:miraProfile;
  await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,read_at,pinned_at) values ('${chatId(n)}','${company}','${omar}','${id}','${agent==='lead'?'Lead':'Mira'}','session-${made}-${n}',now()-interval '${hours} hours',${read?'now()':'null'},${pinned?'now()':'null'})`);
  fake.settings.sessions.set(`session-${made}-${n}`,{profile,messages:[{role:'user',content:title,timestamp:Math.floor(Date.now()/1000)-hours*3600}]});
 }
 fake.settings.chat.projects.clear();
 const work=`/opt/data/work/${miraProfile}`;
 fake.settings.files.set(work,[{name:'launch',isFolder:true},{name:'brief',isFolder:true}]);
 for(const folder of ['launch','brief']) fake.settings.files.set(`${work}/${folder}`,[]);
});
test.afterAll(async()=>{ await fake.close(); });

const sidebar=(page:Page)=>page.locator('.sidebar');
// The Conversations' rows in the order shown, and the groups they are under.
const rowsShown=(page:Page)=>page.locator('#sb-conversations .thread-row .od-truncate').allInnerTexts();
const groupsShown=(page:Page)=>page.locator('#sb-conversations .thread-group').evaluateAll(list=>list.map(one=>one.getAttribute('data-group')));
// The sections in the order the sidebar draws them.
const sectionsShown=(page:Page)=>page.locator('.sidebar .sb-scroll').evaluate(nav=>[...nav.querySelectorAll('#lbl-agents, #lbl-projects, #lbl-conversations, .sb-addons')].map(one=>one.id||'addons'));
const conversationsMenu=(page:Page)=>page.getByRole('menu',{name:'View options for Conversations'});
// A view menu opens whole inside the sidebar, which clips what reaches past its sides.
async function insideSidebar(page:Page,menu:Locator) {
 const [box,side]=await Promise.all([menu.boundingBox(),page.locator('.sidebar .sb-scroll').boundingBox()]);
 expect(box&&side&&box.x>=side.x&&box.x+box.width<=side.x+side.width,`${JSON.stringify(box)} inside ${JSON.stringify(side)}`).toBe(true);
}
async function openConversationsMenu(page:Page) {
 const button=sidebar(page).getByRole('button',{name:'View options for Conversations'});
 await button.click();
 await expect(conversationsMenu(page)).toBeVisible();
 await insideSidebar(page,conversationsMenu(page));
 return conversationsMenu(page);
}
async function signedIn(page:Page) {
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await openNavigation(page);
 await expect(sidebar(page).getByRole('link',{name:'Echo brief'})).toBeVisible({timeout:20000});
}
// One press of a key toward an item, until the item has the focus: true once it has it.
async function pressUntilFocused(page:Page,item:Locator,key:string) {
 if(await item.evaluate(element=>element===document.activeElement)) return true;
 await page.keyboard.press(key); return false;
}
const projectRow=(page:Page,name:string)=>page.locator('.prj-row').filter({hasText:name});

test('Sort, Group and Filter change the Conversations as named, Pinned stays on top, and a filter says so in the head', async ({ page }) => {
 await signedIn(page);
 await expect.poll(()=>groupsShown(page)).toEqual(expect.arrayContaining(['pinned']));
 expect((await groupsShown(page))[0]).toBe('pinned');
 const menu=await openConversationsMenu(page);
 // A choice is a radio item, a filter a checkbox item; each changes the list at once and leaves the menu open.
 await expect(menu.getByRole('menuitemradio',{name:'Last activity'})).toHaveAttribute('aria-checked','true');
 await expect(menu.getByRole('menuitemradio',{name:'By status'})).toHaveAttribute('aria-checked','true');
 await menu.getByRole('group',{name:'Group'}).getByRole('menuitemradio',{name:'None',exact:true}).click();
 await menu.getByRole('menuitemradio',{name:'Name'}).click();
 await expect.poll(()=>rowsShown(page)).toEqual(['Echo brief','Alpha notes','Bravo draft','Charlie plan','Delta copy']);
 expect(await groupsShown(page)).toEqual(['pinned','all']);
 await menu.getByRole('menuitemradio',{name:'By Agent'}).click();
 await expect.poll(()=>groupsShown(page)).toEqual(['pinned',`agent:${lead}`,`agent:${mira}`]);
 await expect(page.locator('#sb-conversations .thread-head .sb-label')).toHaveText(['Pinned','Lead','Mira']);
 expect(await rowsShown(page)).toEqual(['Echo brief','Bravo draft','Charlie plan','Alpha notes','Delta copy']);
 // Unread only: the two unread ones; the head says three are hidden, and the unread count still counts both.
 await menu.getByRole('menuitemcheckbox',{name:'Unread only'}).click();
 await expect(menu.getByRole('menuitemcheckbox',{name:'Unread only'})).toHaveAttribute('aria-checked','true');
 await expect.poll(()=>rowsShown(page)).toEqual(['Bravo draft','Delta copy']);
 await page.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 await expect(sidebar(page).getByRole('button',{name:'View options for Conversations'})).toBeFocused();
 const filterOn=sidebar(page).getByRole('button',{name:'Filtered · 3 hidden. Clear the filter'});
 await expect(filterOn).toBeVisible();
 await expect(sidebar(page).locator('.lhead .lcount')).toHaveAttribute('title','2 unread');
 // One Agent: Mira's, whether read or not; the pinned one is Lead's and goes too.
 await filterOn.click();
 await expect(filterOn).toHaveCount(0);
 await expect.poll(()=>rowsShown(page)).toHaveLength(5);
 const again=await openConversationsMenu(page);
 await again.getByRole('menuitemcheckbox',{name:'Mira'}).click();
 await expect.poll(()=>rowsShown(page)).toEqual(['Alpha notes','Delta copy']);
 await again.getByRole('menuitemradio',{name:'Last activity'}).click();
 await expect.poll(()=>rowsShown(page)).toEqual(['Alpha notes','Delta copy']);
 await again.getByRole('menuitemcheckbox',{name:'Mira'}).click();
 await again.getByRole('menuitemradio',{name:'Created'}).click();
 await expect.poll(()=>rowsShown(page)).toEqual(['Echo brief','Charlie plan','Bravo draft','Alpha notes','Delta copy']);
 await page.keyboard.press('Escape');
});

test('Projects sort by name and by hand, by the keyboard and by dragging, and filter by Agent', async ({ page }) => {
 await signedIn(page);
 for(const folder of ['launch','brief']) {
  const answer=await page.request.post('/api/projects',{data:{company,agent:mira,act:'make',folder}});
  expect(answer.ok()).toBe(true);
 }
 await page.reload(); await openNavigation(page);
 await expect(projectRow(page,'brief')).toBeVisible({timeout:20000});
 const button=sidebar(page).getByRole('button',{name:'View options for Projects'});
 await button.click();
 const menu=page.getByRole('menu',{name:'View options for Projects'});
 await expect(menu).toBeVisible();
 await insideSidebar(page,menu);
 await menu.getByRole('menuitemradio',{name:'Name'}).click();
 const names=()=>page.locator('.prj-list > li.prj .prj-item__n').allInnerTexts();
 await expect.poll(names).toEqual(['brief','launch']);
 await menu.getByRole('menuitemradio',{name:/By hand/}).click();
 await page.keyboard.press('Escape');
 // By the keyboard: launch's ⋯ opens on Enter, the arrows reach Move up, Enter moves it, and the move is said.
 await projectRow(page,'launch').getByRole('button',{name:'More: launch'}).focus();
 await page.keyboard.press('Enter');
 const moveUp=page.getByRole('menuitem',{name:'Move up'});
 await expect(moveUp).toBeVisible();
 await expect.poll(()=>pressUntilFocused(page,moveUp,'ArrowDown'),{intervals:[50],timeout:15000}).toBe(true);
 await page.keyboard.press('Enter');
 await expect.poll(names).toEqual(['launch','brief']);
 await expect(sidebar(page).getByRole('status').filter({hasText:'launch moved to place 1 of 2'})).toHaveCount(1);
 // By dragging: brief onto launch's place.
 await projectRow(page,'brief').dragTo(projectRow(page,'launch'));
 await expect.poll(names).toEqual(['brief','launch']);
 // Filter by Agent: Lead has no project, so both are hidden and the head says so.
 await button.click();
 await menu.getByRole('menuitemcheckbox',{name:'Lead'}).click();
 await page.keyboard.press('Escape');
 await expect(sidebar(page).getByText('No project matches the filter.')).toBeVisible();
 await sidebar(page).getByRole('button',{name:'Filtered · 2 hidden. Clear the filter'}).click();
 await expect.poll(names).toEqual(['brief','launch']);
});

test('sections are hidden, reordered by the keyboard and by dragging, and folded; a reload and a second browser show the same view; Reset view brings back the default', async ({ page, browser }) => {
 await signedIn(page);
 const menu=await openConversationsMenu(page);
 await menu.getByRole('menuitemradio',{name:'By Agent'}).click();
 await menu.getByRole('menuitem',{name:'Customize the sidebar…'}).click();
 const dialog=page.getByRole('dialog',{name:'Customize the sidebar'});
 await expect(dialog).toBeVisible();
 await dialog.getByRole('checkbox',{name:'Show Agents'}).uncheck();
 await expect(sidebar(page).locator('#lbl-agents')).toHaveCount(0);
 // By the keyboard: Move up takes the focus by Tab and moves on Enter and Space.
 const moveUp=dialog.getByRole('button',{name:'Move Conversations up'});
 await expect.poll(()=>pressUntilFocused(page,moveUp,'Tab'),{intervals:[50],timeout:15000}).toBe(true);
 await page.keyboard.press('Enter');
 await expect(dialog.getByRole('status').filter({hasText:'Conversations moved to place 3 of 4'})).toHaveCount(1);
 await moveUp.focus();
 await page.keyboard.press('Space');
 await expect.poll(()=>sectionsShown(page)).toEqual(['addons','lbl-conversations','lbl-projects']);
 // Dragging Projects' row onto Add-ons' puts it there.
 await dialog.locator('.sbc-row[data-section="projects"]').dragTo(dialog.locator('.sbc-row[data-section="addons"]'));
 await expect.poll(()=>dialog.locator('.sbc-row').evaluateAll(list=>list.map(one=>one.getAttribute('data-section')))).toEqual(['projects','addons','conversations','agents','more']);
 // More and Conversations both open this window: hiding More leaves Conversations' checkbox held.
 await dialog.getByRole('checkbox',{name:'Show More'}).uncheck();
 await expect(page.locator('.shell-rail').getByRole('button',{name:'More sections'})).toHaveCount(0);
 await expect(dialog.getByRole('checkbox',{name:'Show Conversations'})).toHaveAttribute('aria-disabled','true');
 await dialog.getByRole('button',{name:'Done'}).click();
 await expect(dialog).toHaveCount(0);
 // Closed, the focus is back on the button whose menu opened it.
 await expect(sidebar(page).getByRole('button',{name:'View options for Conversations'})).toBeFocused();
 // Projects folds under its chevron.
 const fold=sidebar(page).getByRole('button',{name:'Projects section'});
 await fold.click();
 await expect(fold).toHaveAttribute('aria-expanded','false');
 await expect(sidebar(page).locator('#sb-projects')).toHaveCount(0);
 const kept=async(shown:Page)=>{
  await expect.poll(()=>sectionsShown(shown)).toEqual(['lbl-projects','addons','lbl-conversations']);
  await expect(sidebar(shown).getByRole('button',{name:'Projects section'})).toHaveAttribute('aria-expanded','false');
  await expect(sidebar(shown).locator('#sb-projects')).toHaveCount(0);
  await expect(shown.locator('.shell-rail').getByRole('button',{name:'More sections'})).toHaveCount(0);
  await expect.poll(()=>groupsShown(shown)).toEqual(['pinned',`agent:${lead}`,`agent:${mira}`]);
 };
 // The save is the server's before the page is read again.
 await expect.poll(async()=>(await laneRowsAsync<{view:{sections?:{folded?:string[]}}}>(`select view from public.sidebar_views where person_id='${omar}' and company_id='${company}'`))[0]?.view?.sections?.folded).toEqual(['projects']);
 await page.reload(); await openNavigation(page);
 await kept(page);
 const other=await browser.newContext({baseURL:appOrigin});
 try {
  const phone=await other.newPage();
  await signedIn(phone);
  await kept(phone);
 } finally { await other.close(); }
 // Reset view, from the Conversations' menu, puts every choice back.
 const again=await openConversationsMenu(page);
 await again.getByRole('menuitem',{name:'Reset view'}).click();
 await expect.poll(()=>sectionsShown(page)).toEqual(['addons','lbl-agents','lbl-projects','lbl-conversations']);
 await expect(page.locator('.shell-rail').getByRole('button',{name:'More sections'})).toBeVisible();
 await expect(sidebar(page).getByRole('button',{name:'Projects section'})).toHaveAttribute('aria-expanded','true');
 await expect.poll(()=>groupsShown(page)).not.toContain(`agent:${lead}`);
 await expect.poll(async()=>(await laneRowsAsync<{view:unknown}>(`select view from public.sidebar_views where person_id='${omar}'`)).map(row=>row.view)).toEqual([{}]);
 // Customize from the rail's More (#3701): Conversations hidden still count what is unread, for the page's title; Escape closes the window
 // and gives the focus back to More.
 await expect(page).toHaveTitle(/^\(2\) /);
 const more=page.locator('.shell-rail').getByRole('button',{name:'More sections'});
 await more.click();
 await page.getByRole('menu',{name:'More sections'}).getByRole('menuitem',{name:'Customize the sidebar'}).click();
 await expect(dialog).toBeVisible();
 await dialog.getByRole('checkbox',{name:'Show Conversations'}).uncheck();
 await expect(sidebar(page).locator('#lbl-conversations')).toBeHidden();
 await expect(page).toHaveTitle(/^\(2\) /);
 await page.keyboard.press('Escape');
 await expect(dialog).toHaveCount(0);
 await expect(more).toBeFocused();
 await expect.poll(async()=>(await laneRowsAsync<{view:{sections?:{hidden?:string[]}}}>(`select view from public.sidebar_views where person_id='${omar}' and company_id='${company}'`))[0]?.view?.sections?.hidden).toEqual(['conversations']);
 await page.reload(); await openNavigation(page);
 await expect(page).toHaveTitle(/^\(2\) /);
 // Each tab names its page (#5418), the count still in front: a chat by its title, a part of Settings by its name.
 await page.goto(`/c/rs-learning/conversations/${chatId(1)}`);
 await expect(page).toHaveTitle('(2) Charlie plan · \u2068RS Learning\u2069 · gtmworks');
 await page.goto('/c/rs-learning/settings?section=members');
 await expect(page).toHaveTitle('(2) Members · \u2068RS Learning\u2069 · gtmworks');
 // Inbox's own panel stands in the list's place, and the count stays in the tab (#5463).
 await page.goto('/c/rs-learning/approvals');
 await expect(page).toHaveTitle(/^\(2\) .* · \u2068RS Learning\u2069 · gtmworks$/);
});
