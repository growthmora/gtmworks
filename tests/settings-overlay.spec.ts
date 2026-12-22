import { test, expect, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { signIn, openNavigation } from './sign-in';
import { laneHermes } from './lane-hermes';
import { tabUntil } from './keyboard';

// Settings (#26), a page of the frame since #3812: opened from the rail's gear (#3418), one address per state,
// the company's real Agents (the main one first), and the Owner's agent controls checked again on the server.
const company='10000000-0000-0000-0000-000000000003';
const owner='20000000-0000-0000-0000-000000000001';
// The sections in their groups (#612): Company, Agents and Engine, then Backups, Your account and About on their own.
// Backup and the Hermes dashboard's row are the Owner's alone (#33, #869), and so are the Add-ons (#1367).
// The seeded Administrator is the install owner, so the Engine dashboard's row is theirs too (#915).
const dashboardRow='Engine logs and system (advanced)';
// The tools' keys are an Administrator's alone (#1132).
const toolKeysRow='Tools\' keys';
const sections=[
 'Company', 'Members', 'Company knowledge', 'Business lines', 'Add-ons', 'Agents', 'Learning', 'Routines', 'Apps', 'Providers', 'Voice',
 toolKeysRow, 'Usage', 'Everything the Engine can do', dashboardRow, 'Backups', 'Your profile', 'Your account', 'Your voice', 'About',
];
const staffSections=sections.filter(section=>section!=='Backups'&&section!=='Add-ons'&&section!==dashboardRow&&section!==toolKeysRow);

test('the rail\'s gear opens Settings as a page of the frame, Escape stays on it, and Back returns to the board',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 await openNavigation(page);
 const settings=page.locator('.shell-rail #btn-settings');
 await expect(settings).toBeVisible();
 await settings.click();
 const overlay=page.getByRole('main',{name:'Settings'});
 await expect(overlay).toBeVisible();
 await expect(page).toHaveURL(/\/c\/rs-learning\/settings$/);
 // The rail marks Settings as the place shown (#3812).
 await expect(settings).toHaveAttribute('aria-current','page');
 await expect(page.locator('.frame-head .page-title')).toHaveText('Settings');
 await expect(overlay.getByRole('heading',{name:'Company',exact:true})).toBeVisible();
 await expect(overlay.locator('.sov-nav .sb-item')).toHaveText(sections);
 await expect(overlay.locator('#sov-nav-company')).toHaveAttribute('aria-current','page');
 await overlay.locator('#sov-nav-account').click();
 await expect(page).toHaveURL(/\?section=account$/);
 await expect(overlay.getByRole('heading',{name:'Your account',exact:true})).toBeVisible();
 // The Backup section is the Owner's read-only page (#33): what the archive holds and leaves out, and the commands.
 await overlay.locator('#sov-nav-backup').click();
 await expect(overlay.getByRole('heading',{name:'Backups',exact:true})).toBeVisible();
 await expect(overlay.getByRole('heading',{name:'What a backup holds'})).toBeVisible();
 // The reference's Settings page never leaves on Escape (design-reference-layout: app/r5-pages.js).
 await page.keyboard.press('Escape');
 await expect(page).toHaveURL(/\?section=backup$/);
 await expect(overlay).toBeVisible();
 // A section replaces the one before it in the history, so Back returns to the page Settings were opened from.
 await page.goBack();
 await expect(page).toHaveURL(/\/c\/rs-learning\/work\/kanban$/);
 await expect(overlay).toHaveCount(0);
});

// #3812 (design-reference-layout, spec #3698 story 29): Settings are a page of the frame, not a dialog over a page. At
// 1440 × 900 the rail and the top bar stay in reach, no context panel is drawn, the page head names Settings at 64,40 and
// the page fills the rest; at 390 × 844 the page sits between the phone's head and its tab bar. A rail place leaves them.
for(const [width,height] of [[1440,900],[390,844]] as const) test(`${width}: Settings are a page of the frame, with the rail and top bar in reach and no context panel`,async({page})=>{
 await page.setViewportSize({width,height});
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=members');
 const overlay=page.getByRole('main',{name:'Settings'});
 await expect(overlay.getByRole('heading',{name:'Members',exact:true})).toBeVisible();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.locator('[inert]')).toHaveCount(0);
 const head=(await page.locator('.frame-head').boundingBox())!, box=(await overlay.boundingBox())!;
 if(width===1440) {
  await expect(page.locator('#sidebar')).toBeHidden();
  expect([head.x,head.y,head.height]).toEqual([64,40,44]);
  expect(head.x+head.width).toBe(1440);
  expect(box).toEqual({x:64,y:84,width:1376,height:816});
  // The section list is the reference's 220 px, at the left of the page's one column.
  expect((await overlay.locator('.sov-side').boundingBox())!.width).toBe(220);
 } else {
  // A phone's top bar (#3840) says the page's title; under it the 44px head row holds Back, and the open section fills
  // the page between that head and the tab bar (#3950).
  const top=(await page.locator('.m-top').boundingBox())!, tabs=(await page.locator('.shell-tabbar').boundingBox())!;
  await expect(page.locator('.m-top .m-title')).toHaveText('Settings');
  await expect(page.getByRole('link', { name: 'All settings' })).toBeVisible();
  expect([box.x,box.width]).toEqual([0,390]);
  expect(head.y).toBe(top.y+top.height);
  expect(head.height).toBe(44);
  expect(box.y).toBe(head.y+head.height);
  expect(box.y+box.height).toBe(tabs.y);
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 // The rail (on a phone, the tab bar) is in reach: its Chats leaves Settings for the chats.
 await page.locator(width===1440?'.shell-rail [data-place="chats"]':'.shell-tabbar [data-place="chats"]').click();
 await expect(page).not.toHaveURL(/\/settings/);
 await expect(overlay).toHaveCount(0);
});

// #612: a session that ran out while the board stayed open. Settings opened over it go to sign in, and back to Settings.
test('Settings opened over a page after the session ran out go to sign in, then back to Settings',async({page,context})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 await openNavigation(page);
 const settings=page.locator('.shell-rail #btn-settings');
 await expect(settings).toBeVisible();
 await context.clearCookies();
 await settings.click();
 await expect(page).toHaveURL(/\/sign-in\?next=%2Fc%2Frs-learning%2Fsettings$/);
 await page.getByLabel('Email',{exact:true}).fill('omar@example.com');
 await page.getByLabel('Password',{exact:true}).fill('local-seed-password');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/settings$/);
 await expect(page.getByRole('main',{name:'Settings'})).toBeVisible();
});

// #612: on a phone the gear sits in the navigation drawer's foot (#3701: a phone has no rail); Settings open as the page.
// Moving between sections keeps the one page, the focus on the section just chosen, and nothing wider than the screen.
test('on a phone the drawer\'s gear opens the Settings page, and a section keeps the focus on the one chosen',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 // openNavigation waits for the phone's drawer; the gear is pressed once the drawer is open and hydrated.
 await openNavigation(page);
 const settings=page.locator('.drawer-foot').getByRole('link',{name:'Settings',exact:true});
 await expect(settings).toBeVisible();
 await settings.click();
 const overlay=page.getByRole('main',{name:'Settings'});
 await expect(overlay).toBeVisible();
 await expect(page).toHaveURL(/\/c\/rs-learning\/settings$/);
 // The drawer closed with the move, and the page behind it is in reach again.
 await expect(page.locator('#sidebar')).not.toHaveClass(/is-open/);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
 await overlay.locator('#sov-nav-agents').click();
 await expect(page).toHaveURL(/\?section=agents$/);
 await expect(page.locator('.sov-root')).toHaveCount(1);
 await expect(overlay.getByRole('heading',{name:'Agents',exact:true})).toBeVisible();
 await expect(page.getByRole('link',{name:'All settings'})).toBeVisible();
});

// #3950 (design-reference-layout: app/r5-pages.js S.settings and A.stBackNav): on a phone Settings shows its list, then
// a section with Back; Back returns to the list with the focus on that section's link, and again leaves Settings. A
// draft holds Back first.
test('on a phone a section has Back to the list, Back again leaves Settings, and a draft holds Back',async({page})=>{
 const rs='10000000-0000-0000-0000-000000000001';
 const agent=randomUUID(), profile=`ag-${agent.replaceAll('-','')}`;
 await laneRunAsync(`do $$ begin
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','co-${rs.replaceAll('-','')}',true) on conflict (company_id) do nothing;
  insert into public.agent_profiles(agent_id,company_id) values ('${agent}','${rs}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${rs}','${randomUUID()}','Phone agent',false,'${profile}');
 end $$;`);
 const fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:'Phone agent',description:'Runs the phone.',description_auto:false});
 try {
  await page.setViewportSize({width:390,height:844});
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await page.goto('/c/rs-learning/settings?section=members');
  const overlay=page.getByRole('main',{name:'Settings'});
  await expect(overlay.locator('.sov-side')).toBeHidden();
  const back=page.getByRole('link',{name:'All settings'});
  await expect(back).toBeVisible();
  const box=(await back.boundingBox())!;
  expect([box.width,box.height]).toEqual([44,44]);
  await back.click();
  await expect(page).toHaveURL(/\/c\/rs-learning\/settings$/);
  await expect(overlay.locator('.sov-side')).toBeVisible();
  await expect(overlay.locator('#sov-find')).toBeVisible();
  await expect(overlay.locator('#sov-nav-members')).toBeFocused();
  expect(await overlay.locator('#sov-nav').evaluate(node=>getComputedStyle(node).flexDirection)).toBe('column');
  await expect(overlay.locator('#sov-nav-l-company')).toBeVisible();
  // The way in is the section's own address, so the browser's Back returns to the list too.
  await overlay.locator('#sov-nav-members').click();
  await expect(page).toHaveURL(/\?section=members$/);
  await expect(overlay.getByRole('heading',{name:'Members',exact:true})).toBeVisible();
  await expect(overlay.locator('.sov-side')).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/c\/rs-learning\/settings$/);
  await expect(overlay.locator('.sov-side')).toBeVisible();
  await expect(overlay.locator('#sov-nav-members')).toBeFocused();
  // The list's Back leaves Settings.
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await expect(page).not.toHaveURL(/\/c\/rs-learning\/settings/);
  await expect(overlay).toHaveCount(0);
  // An unsaved Agent draft holds its back link: the page stays, the toast says so and Save takes the focus.
  await page.goto(`/c/rs-learning/settings?agent=${agent}`);
  await expect(page).toHaveURL(`/c/rs-learning/agents/${agent}/settings`);
  const agentMain=page.getByRole('main');
  const field=agentMain.locator('#set-desc');
  await expect(field).toHaveValue('Runs the phone.');
  await field.fill('Unsaved phone change.');
  await expect(agentMain.locator('#dp-savebar')).toBeVisible();
  await page.locator('.ag-back').click();
  await expect(page).toHaveURL(new RegExp(`/c/rs-learning/agents/${agent}/settings$`));
  await expect(page.locator('.toast')).toContainText('Save or discard your changes first');
  await expect(agentMain.getByRole('button',{name:'Save',exact:true})).toBeFocused();
 } finally {
  await fake.close();
  await laneRunAsync(`do $$ begin delete from public.hermes_agents where id='${agent}'; delete from public.company_profiles where company_id='${rs}'; end $$;`);
 }
});

// #342: the bundled Hermes is the only Hermes. No Settings section, menu entry or address connects another one.
test('Settings offer no way to connect an outside Hermes, in any section, the sidebar or the old address',async({page})=>{
 await laneRunAsync(`update public.people set language='en' where id='${owner}'`);
 await signIn(page,'omar@example.com','/c/rs-learning/settings');
 const overlay=page.getByRole('main',{name:'Settings'});
 await expect(overlay.locator('.sov-nav .sb-item')).toHaveText(sections);
 // Each section is drawn before the next click (#630): its row marked current, so no click lands on a page being
 // replaced. Engine logs and system is a Settings section since #3707, and its own page links to the Engine dashboard.
 for(const item of await overlay.locator('.sov-nav .sb-item').all()) {
  const name=(await item.textContent())!.trim();
  await item.click();
  await expect(item).toHaveAttribute('aria-current','page');
  await expect(item).toHaveText(name);
  await expect(overlay.getByLabel(/Hermes address|Engine address|API key/i)).toHaveCount(0);
  await expect(overlay.getByRole('button',{name:/^Connect (a )?Hermes|^Attach agent$/i})).toHaveCount(0);
 }
 await page.goto('/c/rs-learning/home');
 await openNavigation(page);
 await expect(page.locator('.sidebar').getByRole('link',{name:/Agent keys|Hermes connection/i})).toHaveCount(0);
 expect((await page.goto('/c/rs-learning/settings/agents'))?.status()).toBe(404);
 expect((await page.request.post('/api/hermes-connections',{data:{company:'10000000-0000-0000-0000-000000000001',intent:'save'}})).status()).toBe(404);
});

test('the keyboard alone opens Settings from the gear, moves between sections and stays on Escape',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 await openNavigation(page);
 const settings=page.locator('.shell-rail #btn-settings');
 // The gear is a link reached by the keyboard (#3418); Enter follows it.
 await settings.focus();
 await expect(settings).toBeFocused();
 await page.keyboard.press('Enter');
 const overlay=page.getByRole('main',{name:'Settings'});
 await expect(overlay).toBeVisible();
 await expect(page).toHaveURL(/\/c\/rs-learning\/settings$/);
 await expect(overlay.locator('.sov-nav .sb-item')).toHaveText(sections);
 // A page keeps the focus where the move left it (the rail's gear, #3812); Tab walks on through the frame into the page,
 // past Find a setting (#613), and reaches the sections in the order the server draws them.
 const agents=overlay.locator('#sov-nav-agents');
 await tabUntil(page,()=>agents.evaluate(node=>node===document.activeElement),'Agents in the Settings menu');
 await expect(agents).toBeFocused();
 await expect.poll(()=>page.evaluate(()=>[...document.querySelectorAll('.sov-nav .sb-item')].indexOf(document.activeElement as Element))).toBe(5);
 await page.keyboard.press('Enter');
 await expect(page).toHaveURL(/\/c\/rs-learning\/settings\?section=agents$/);
 await expect(overlay.getByRole('heading',{name:'Agents',exact:true})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page).toHaveURL(/\/c\/rs-learning\/settings\?section=agents$/);
 await expect(overlay).toBeVisible();
});

test('the Owner sees the company’s real Agents, main first, and cannot move or remove the main one',async({page})=>{
 // One Agent per connection in a company: two connections.
 const [first,second,lead,ads]=[randomUUID(),randomUUID(),randomUUID(),randomUUID()];
 const adsProfile=`ag-${ads.replaceAll('-','')}`;
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${company}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${first}','Lead',true,'co-${company.replaceAll('-','')}'),('${ads}','${company}','${second}','Ads',false,'${adsProfile}');
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values (gen_random_uuid(),'${company}','20000000-0000-0000-0000-000000000001','${ads}','Ads');
 end $$;`);
 // The Company's Engine, holding Ads's profile: removing Ads deletes it there first (#1099).
 const fake=await laneHermes();
 fake.settings.profiles.set(adsProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:'Ads',description:'Ads agent',description_auto:false});
 try {
  await signIn(page,'omar@example.com','/c/aleem/home');
  await page.goto('/c/aleem/settings?section=agents');
  const overlay=page.getByRole('main');
  const rows=overlay.locator('.sov-ag');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Lead');
  await expect(rows.nth(0)).toContainText('Main');
  await expect(rows.nth(1)).toContainText('Ads agent');
  await rows.nth(1).click();
  await expect(page).toHaveURL(`/c/aleem/agents/${ads}/settings`);
  // Name is changed with the bar on an Agent's own profile once the Engine is read, as About is (#1569); with the Engine's
  // About unread here it is a row. Role is the reference's read-only row: the Engine writes none (#161).
  await expect(overlay.locator('#set-name-val')).toHaveText('Ads · @ads');
  await expect(overlay.locator('#set-name')).toHaveCount(0);
  await expect(overlay.locator('#set-role-val')).toHaveText('Ads agent');
  // The Memory tab (#193) is a real tab with its own address; with no Engine profile to read it says so.
  await overlay.locator('#agt-memory').click();
  await expect(page).toHaveURL(`/c/aleem/agents/${ads}/memory`);
  await expect(overlay.locator('#agt-memory')).toHaveAttribute('aria-selected','true');
  await expect(overlay.locator('#agp')).toContainText(/What Ads remembers|Its memory can’t be read right now/);
  await overlay.locator('#agt-settings').click();
  await expect(page).toHaveURL(`/c/aleem/agents/${ads}/settings`);
  // The main mark is the Company's own Agent: there is no control that moves it, and another Agent can be removed.
  await expect(overlay.locator('#set-make-main')).toHaveCount(0);
  await expect(overlay.locator('#danger-delete')).toHaveCount(1);
  await page.goto('/c/aleem/settings?section=agents');
  await rows.nth(0).click();
  await expect(page).toHaveURL(`/c/aleem/agents/${lead}/settings`);
  await expect(overlay.locator('#set-main')).toContainText('The company’s own agent, on its own profile. It can’t be changed or removed.');
  await expect(overlay.locator('#set-make-main, #danger-delete')).toHaveCount(0);
  await overlay.locator('#set-g-advanced').click();
  await expect(overlay.locator('#danger-delete')).toHaveCount(0);
  await expect(overlay.getByText('The main agent is the company’s own agent. It can’t be removed.',{exact:true})).toBeVisible();
  // The database refuses it too, and the Company's own Agent stays main.
  const refused=await page.request.post('/api/hermes-agents',{data:{company,agent:lead}});
  expect(refused.status()).toBe(409); expect((await refused.json()).error).toBe('hermesMainAgent');
  expect(await laneRowsAsync(`select is_default from public.hermes_agents where id='${lead}'`)).toEqual([{is_default:true}]);
  // Removing another Agent works from its page, for good (#1099): the confirmation names what goes. With the Engine
  // refusing, nothing is removed and the person is told why; once it answers, the profile goes in the Engine first, then
  // the Agent and every Conversation with it.
  await page.goto('/c/aleem/settings?section=agents');
  await rows.nth(1).click();
  await expect(page).toHaveURL(`/c/aleem/agents/${ads}/settings`);
  await overlay.locator('#set-g-advanced').click();
  await expect(overlay.getByText('There’s no undo. Its memory, Skills, Routines, keys and every chat with it go for good.',{exact:true})).toBeVisible();
  await overlay.locator('#danger-delete').click();
  await expect(overlay.getByText('This deletes Ads for good: its memory, Skills, Routines and keys in the Engine, and every chat with it. The activity log and tasks keep its name and face.',{exact:true})).toBeVisible();
  await overlay.locator('#del-confirm').fill('Ads');
  fake.settings.managedFail=(method,path)=>method==='DELETE'&&path.startsWith('/api/profiles/')?500:null;
  await overlay.locator('#del-go').click();
  await expect(overlay.getByRole('alert').filter({hasText:'The Engine didn’t answer, so nothing was deleted. Try again when it’s back.'})).toBeVisible();
  expect(await laneRowsAsync(`select (select count(*)::int from public.hermes_agents where id='${ads}') as agent,(select count(*)::int from public.conversations where agent_id='${ads}') as chats`)).toEqual([{agent:1,chats:1}]);
  expect(fake.settings.profiles.has(adsProfile)).toBe(true);
  fake.settings.managedFail=null;
  await overlay.locator('#del-go').click();
  await expect(page).toHaveURL('/c/aleem/agents');
  await expect(page.getByRole('main').getByRole('list',{name:'Agents'}).getByRole('link',{name:/^Lead/})).toBeVisible();
  await expect(page.getByRole('main').getByRole('list',{name:'Agents'}).getByRole('link',{name:/^Ads/})).toHaveCount(0);
  expect(fake.settings.profiles.has(adsProfile)).toBe(false);
  expect(await laneRowsAsync(`select count(*)::int as chats from public.conversations where company_id='${company}' and (agent_id='${ads}' or kept_agent_id='${ads}')`)).toEqual([{chats:0}]);
 } finally {
  await fake.close();
  await laneRunAsync(`do $$ begin delete from public.conversations where company_id='${company}' and (agent_id='${ads}' or kept_agent_id='${ads}'); delete from public.hermes_agents where id in ('${lead}','${ads}'); end $$;`);
 }
});

test('the Owner renames the Company from Settings; other Roles read the name and the server refuses them',async({page,browser})=>{
 const name=async ()=>(await laneRowsAsync(`select name from public.companies where id='${company}'`))[0].name as string;
 const original=await name(), renamed=`Aleem Studio ${Date.now()}`;
 try {
  await signIn(page,'omar@example.com','/c/aleem/home');
  await page.goto('/c/aleem/settings?section=company');
  const overlay=page.getByRole('main',{name:'Settings'});
  const field=overlay.locator('#co-name');
  await expect(field).toHaveValue(original);
  const save=overlay.getByRole('button',{name:'Save',exact:true});
  await expect(save).toBeDisabled(); // nothing changed yet
  await field.fill('   ');
  await expect(save).toBeDisabled();
  await field.fill(`  ${renamed}  `);
  await save.click();
  // The rail's Company button beside Settings (#3812) names the Company anew once the page has been read again; the toast
  // says it, and no inline line does.
  await expect(page.locator('.shell-rail').getByRole('button',{name:'Choose company'})).toHaveAttribute('title',renamed);
  await expect(page.locator('.toast')).toHaveText(`The company is now called ${renamed}`);
  await expect(overlay.locator('#co-name-status')).toHaveCount(0);
  expect(await name()).toBe(renamed);
  await expect(field).toHaveValue(renamed);
  // The Company keeps its address.
  await expect(page).toHaveURL(/\/c\/aleem\/settings\?section=company$/);
  // The Activity log shows who renamed it, the old name and the new one.
  await page.goto('/c/aleem/log');
  const row=page.locator('.lgp-body .lg-row').filter({hasText:'renamed the company'}).filter({hasText:renamed}).first();
  await expect(row.locator('.lg-name')).toHaveText('عمر');
  await expect(row.locator('.lg-val--old')).toHaveText(original);
  await expect(row.locator('.lg-change .lg-val').last()).toHaveText(renamed);

  // A Contributor of the same Company sees the name as text, and the server refuses their rename.
  const other=await browser.newContext(); const contributor=await other.newPage();
  try {
   await signIn(contributor,'multi@example.com','/c/aleem/home');
   await contributor.goto('/c/aleem/settings?section=company');
   const theirs=contributor.getByRole('main',{name:'Settings'});
   await expect(theirs.locator('.ro-text')).toHaveText(renamed);
   await expect(theirs.locator('#co-name')).toHaveCount(0);
   const refused=await contributor.request.post('/api/company-name',{data:{company,name:'Taken over'}});
   expect(refused.status()).toBe(403);
   expect(await refused.json()).toEqual({error:'companyRenameNotAllowed'});
  } finally { await other.close(); }
  expect(await name()).toBe(renamed);
 } finally {
  await laneRunAsync(`update public.companies set name='${original.replaceAll("'","''")}' where id='${company}'`);
 }
});

test('a Manager and a Viewer cannot rename their Company, on the page or on the server',async({page})=>{
 const rs='10000000-0000-0000-0000-000000000001';
 const name=async ()=>(await laneRowsAsync(`select name from public.companies where id='${rs}'`))[0].name as string;
 const original=await name();
 for(const email of ['manager@example.com','viewer@example.com']) {
  await page.context().clearCookies();
  await signIn(page,email,'/c/rs-learning/home');
  if(email==='manager@example.com') {
   await page.goto('/c/rs-learning/settings?section=company');
   const overlay=page.getByRole('main',{name:'Settings'});
   await expect(overlay.locator('.ro-text').first()).toHaveText(original);
   await expect(overlay.locator('#co-name')).toHaveCount(0);
  }
  const refused=await page.request.post('/api/company-name',{data:{company:rs,name:`Renamed by ${email}`}});
  expect(refused.status()).toBe(403);
 }
 expect(await name()).toBe(original);
});

test('a Viewer sees only the Members, the Business lines, the Agents and their account, read only, and no Owner controls',async({page})=>{
 await signIn(page,'viewer@example.com','/c/rs-learning/home');
 await page.goto('/c/rs-learning/settings?section=company');
 const overlay=page.getByRole('main',{name:'Settings'});
 await expect(overlay.locator('.sov-nav .sb-item')).toHaveText(['Members','Business lines','Agents','Your profile','Your account','About']);
 // Asking for the Company section falls back to the Viewer's first one, the Agents (#1157), and says so above it (#3402).
 await expect(overlay.getByRole('heading',{name:'Agents',exact:true})).toBeVisible();
 await expect(overlay.locator('#sov-refused')).toHaveText('Company isn’t open to your Role, so Settings opened this page instead.');
 // Read only is said in the page's top bar (#3812).
 await expect(page.locator('.frame-head .sov-ro')).toHaveText('Read only');
 await expect(overlay.locator('#set-make-main, #danger-delete')).toHaveCount(0);
 // Numbers' way to Apps lands nowhere silent either: the address names Apps (#3402).
 for(const [section,name] of [['usage','Usage'],['backup','Backups'],['models','Providers'],['apps','Apps']]) {
  await page.goto(`/c/rs-learning/settings?section=${section}`);
  await expect(overlay.getByRole('heading',{name:'Agents',exact:true})).toBeVisible();
  await expect(overlay.locator('#sov-refused')).toHaveText(`${name} isn’t open to your Role, so Settings opened this page instead.`);
 }
 // A section the Viewer has names nothing.
 await page.goto('/c/rs-learning/settings?section=members');
 await expect(overlay.getByRole('heading',{name:'Members',exact:true})).toBeVisible();
 await expect(overlay.locator('#sov-refused')).toHaveCount(0);
});

// What each Role is shown in Settings (#26), over a main Agent and one other in RS Learning. Every selector of a surface
// is checked for every Role: on screen when the Role's row names it, absent otherwise. A Viewer's Company sections are
// the Members, read only with no change log (#1351, #3995), and the Business lines (#1157).
const rsLearning='10000000-0000-0000-0000-000000000001';
const surfaces={
 company:['#co-name','.ro-text','.ro-note:not(.sov-warn)'],
 members:['.ro-note:not(.sov-warn)','.sov-ta table','.inv-sec .inv-open','[aria-labelledby=co-h-mem] .panel-row','[aria-labelledby=co-h-log] .panel-row'],
 agents:['a[href$="/chat?new=agent"]','.ro-note'],
 agent:['#danger-pause','#danger-delete','.ro-note','.ag-head-btn'],
};
const roleViews=[
 {role:'Owner',email:'omar@example.com',sections,readOnly:false,company:['#co-name'],members:['.sov-ta table','.inv-sec .inv-open','[aria-labelledby=co-h-log] .panel-row'],agents:['a[href$="/chat?new=agent"]'],agent:['#danger-pause','#danger-delete','.ag-head-btn']},
 {role:'Manager',email:'manager@example.com',sections:staffSections,readOnly:false,company:['.ro-text'],members:['.sov-ta table','[aria-labelledby=co-h-log] .panel-row'],agents:[],agent:['.ag-head-btn']},
 {role:'Contributor',email:'reviewer@example.com',sections:staffSections.filter(section=>section!=='Usage'&&section!=='Voice'),readOnly:true,company:['.ro-text','.ro-note:not(.sov-warn)'],members:['.ro-note:not(.sov-warn)','[aria-labelledby=co-h-mem] .panel-row','[aria-labelledby=co-h-log] .panel-row'],agents:['.ro-note'],agent:['.ro-note','.ag-head-btn']},
 {role:'Viewer',email:'viewer@example.com',sections:['Members','Business lines','Agents','Your profile','Your account','About'],readOnly:true,company:null,members:['.ro-note:not(.sov-warn)','[aria-labelledby=co-h-mem] .panel-row'],agents:['.ro-note'],agent:['.ro-note']},
];

for(const view of roleViews) test(`${view.role}: Settings shows only what the Role allows, and only an Owner removes another Agent`,async({page})=>{
 const [first,second,lead,ads]=[randomUUID(),randomUUID(),randomUUID(),randomUUID()];
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${rsLearning}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${rsLearning}','${first}','Lead',true,'co-${rsLearning.replaceAll('-','')}'),('${ads}','${rsLearning}','${second}','Ads',false,'ag-${ads.replaceAll('-','')}');
 end $$;`);
 // Ads is shown to every Member (#15), so each Role reads both Agents and the difference is only what it may do.
 await laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) select company_id,person_id,'${ads}' from public.members where company_id='${rsLearning}' and removed_at is null and role<>'owner'`);
 const main=async ()=>(await laneRowsAsync<{id:string}>(`select id from public.hermes_agents where company_id='${rsLearning}' and is_default`)).map(row=>row.id);
 try {
  await signIn(page,view.email,'/c/rs-learning/home');
  const overlay=page.getByRole('main');
  // Called once the surface is drawn, so an absent selector is read from the finished page.
  const shows=async(surface:keyof typeof surfaces,named:string[])=>{
   for(const selector of surfaces[surface]) {
    const found=overlay.locator(selector), why=`${view.role} ${surface}: ${selector}`;
    if(named.includes(selector)) await expect(found.first(),why).toBeVisible(); else await expect(found,why).toHaveCount(0);
   }
  };
  await page.goto('/c/rs-learning/settings?section=company');
  await expect(overlay.locator('.sov-nav .sb-item')).toHaveText(view.sections);
  await expect(overlay.getByRole('heading',{name:view.company?'Company':'Agents',exact:true})).toBeVisible();
  await expect(page.locator('.frame-head .sov-ro').filter({hasText:'Read only'})).toHaveCount(view.readOnly?1:0);
  if(view.company) await shows('company',view.company);
  if(view.members) {
   await page.goto('/c/rs-learning/settings?section=members');
   await expect(overlay.getByRole('heading',{name:'Members',exact:true})).toBeVisible();
   await shows('members',view.members);
  }
  await page.goto('/c/rs-learning/settings?section=agents');
  await expect(overlay.locator('.sov-ag')).toHaveCount(2);
  await shows('agents',view.agents);
  await page.goto(`/c/rs-learning/agents/${ads}/settings`);
  // Name is a field for a Manager and up only once the Engine says the profile is the Agent's own (#1569,
  // agent-rename.spec.ts); no Engine answers here, so every Role reads it as a row, as it reads About.
  await expect(overlay.locator('#set-name-val')).toHaveText('Ads · @ads');
  await expect(overlay.locator('#set-name')).toHaveCount(0);
  // Pause and Delete are in Advanced, closed until opened (#615).
  await expect(overlay.locator('#set-advanced')).not.toHaveAttribute('open');
  await overlay.locator('#set-g-advanced').click();
  await shows('agent',view.agent);
  // The pinned Engine has no paused state for a profile, so Pause stays "Soon" and opens nothing (#177); force, as Playwright waits on aria-disabled.
  // Delete's confirm is drawn after the click on Pause, so a confirm Pause opened would be drawn by then too.
  if(view.agent.includes('#danger-pause')) {
   const pause=overlay.locator('#danger-pause');
   await expect(pause).toHaveAttribute('aria-disabled','true');
   await expect(pause).toHaveAttribute('title','Soon');
   await pause.click({force:true});
   await overlay.locator('#danger-delete').click();
   await expect(overlay.getByRole('group',{name:'Delete Ads'})).toBeVisible();
   await expect(overlay.locator('.danger-confirm')).toHaveCount(1);
   await expect(pause).not.toHaveAttribute('aria-expanded','true');
   await overlay.locator('#danger-delete').click();
   await expect(overlay.locator('.danger-confirm')).toHaveCount(0);
  }
  // The same request from every Role: the server checks the Role again, whatever the page offered, and the Company's
  // own Agent stays main.
  // The Owner's removal asks the Company's Engine first (#1099), which holds no profile for Ads here: removed all the same.
  const fake=await laneHermes();
  const answer=await page.request.post('/api/hermes-agents',{data:{company:rsLearning,agent:ads}}).finally(()=>fake.close());
  expect(answer.status()).toBe(view.role==='Owner'?200:403);
  expect(await main()).toEqual([lead]);
 } finally {
  await laneRunAsync(`delete from public.hermes_agents where id in ('${lead}','${ads}')`);
 }
});

// #950, #953: the Owner makes an Invite link from the Team table without leaving the page; a Manager reads the pending
// row and has no way to make one, and the Person who joins becomes an ordinary Member row.
test('the Owner makes an Invite link from the Team table, a Manager reads the pending row, and the Person becomes a Member row when they join',async({page,browser})=>{
 const label=`Team Person ${Date.now()}`, email=`team-person-${Date.now()}@example.com`;
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=members');
 const overlay=page.getByRole('main',{name:'Settings'});
 const address=page.url();
 await overlay.getByRole('button',{name:'Make an invite link'}).click();
 await expect(overlay.locator('#lnk-label')).toBeFocused();
 await overlay.locator('#lnk-label').fill(label);
 await overlay.locator('#lnk-role').selectOption('viewer');
 await overlay.getByRole('button',{name:'Make the link'}).click();
 const field=overlay.getByLabel(`Invite link for ${label}`);
 await expect(field).toHaveValue(/\/join#code=[a-f0-9]{64}$/);
 const link=await field.inputValue();
 await overlay.locator('section[aria-labelledby="lnk-h"]').getByRole('button',{name:'Done'}).click();
 const pending=overlay.locator('.ta-table tbody tr').filter({hasText:label});
 await expect(pending.locator('.ta-role')).toContainText('Viewer');
 await expect(pending.locator('.ta-pending')).toHaveText('Invite link');
 expect(page.url()).toBe(address);

 // A Manager reads the pending row and has no way to make a link of their own.
 const other=await browser.newContext(); const manager=await other.newPage();
 try {
  await signIn(manager,'manager@example.com','/c/rs-learning/settings?section=members');
  const theirs=manager.getByRole('main',{name:'Settings'});
  // A pending Invite link is the Administrator’s alone (#951); a Manager reads neither its row nor a way to make one.
  await expect(theirs.locator('.ta-table tbody tr').filter({hasText:label})).toHaveCount(0);
  await expect(theirs.getByRole('button',{name:'Make an invite link'})).toHaveCount(0);
 } finally { await other.close(); }

 // The Person opens the link in a browser of their own and joins.
 const fresh=await browser.newContext(); const person=await fresh.newPage();
 await person.goto(link);
 await person.getByLabel('Your name').fill('Team Person');
 await person.getByLabel('Email').fill(email);
 await person.getByLabel('Password',{exact:true}).fill('team-person-password');
 await person.getByLabel('Confirm password').fill('team-person-password');
 await person.getByRole('button',{name:'Join and sign in'}).click();
 await expect(person).toHaveURL(/\/c\/rs-learning\/(?:chat|team\/[0-9a-f-]{36})$/);
 await fresh.close();

 await page.goto('/c/rs-learning/settings?section=members');
 const joined=page.getByRole('main',{name:'Settings'}).locator('.ta-table tbody tr').filter({hasText:'Team Person'});
 await expect(joined.locator('.ta-role')).toHaveText('Viewer');
 await expect(joined.locator('.ta-pending')).toHaveCount(0);
});

// ADR 0018: Agent levels are gone. In place of the level choice the Company section says in one line what every Agent
// can use, and offers nothing to pick.
test('Company settings say what every agent can use and offer no level choice',async({page})=>{
 await laneRunAsync(`update public.people set language='en' where id='${owner}'`);
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/settings');
  const overlay=page.getByRole('main',{name:'Settings'});
  const line=overlay.locator('section[aria-labelledby="co-h-tools"]');
  await expect(line.locator('#co-h-tools')).toHaveText('What every agent can use');
  await expect(line).toContainText('Every agent of the company works in its work sandbox with a terminal, files and code.');
  await expect(line).toContainText('Anything published or spent through gtmworks still waits for a person’s approval.');
  // What they are is the section's help behind its "i" (#614); no level, policy or switch of any kind is left where the
  // level choice was.
  await expect(line.locator('input,select,button:not(.info__btn),[role=radio],[role=combobox],[role=slider]')).toHaveCount(0);
  await expect(overlay.getByLabel(/level/i)).toHaveCount(0);

 } finally { await laneRunAsync(`update public.people set language='en' where id='${owner}'`); }
});

// #169: a Viewer may do none of what raises these toasts, so their screens raise none, and the routes that would answer a
// permitted Member refuse them before any change is made.
test('a Viewer raises none of the toasts, on the screens or through the routes',async({page})=>{
 const rs='10000000-0000-0000-0000-000000000001';
 await signIn(page,'viewer@example.com','/c/rs-learning/home');
 for(const path of ['/c/rs-learning/settings?section=company','/c/rs-learning/settings?section=knowledge','/c/rs-learning/settings?section=apps','/c/rs-learning/settings?section=agents','/c/rs-learning/approvals']) {
  await page.goto(path);
  await expect(page.locator('.toast')).toHaveCount(0);
 }
 // The same requests a permitted Member sends are refused for the Viewer, and no toast follows them.
 expect((await page.request.post('/api/company-name',{data:{company:rs,name:'Taken over'}})).status()).toBe(403);
 const madeToast=await page.request.post('/api/agent-toast',{data:{company:rs,agent:'10000000-0000-0000-0000-000000000099'}});
 expect(madeToast.status()).toBe(200);
 expect(await madeToast.json()).toEqual({shown:false});
 await page.goto('/c/rs-learning/settings?section=knowledge');
 await expect(page.locator('.toast')).toHaveCount(0);
});

// Finding a setting by name (#613), through the app as the server draws each Role's Settings.
test('the Owner finds a setting by name with /, opens it with an empty search, and a name nothing has says so until cleared',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=account');
 const overlay=page.getByRole('main',{name:'Settings'});
 const find=overlay.getByRole('searchbox',{name:'Find a setting'});
 const shown=overlay.locator('.sov-nav .sb-item');
 await expect(shown).toHaveText(sections);
 // A key pressed before the page has hydrated does nothing, so it is pressed again until the search takes the focus.
 await expect(async()=>{ await page.locator('.frame-head .page-title').click(); await page.keyboard.press('/'); await expect(find).toBeFocused({timeout:2000}); }).toPass({timeout:30000});
 await expect(find).toHaveValue('');
 await page.keyboard.type('back');
 await expect(shown).toHaveText(['Backups']);
 await page.keyboard.press('Enter');
 await expect(page).toHaveURL(/\/c\/rs-learning\/settings\?section=backup$/);
 await expect(overlay.locator('#sov-nav-backup')).toHaveAttribute('aria-current','page');
 // The section opened starts with an empty search and every section listed.
 await expect(find).toHaveValue('');
 await expect(shown).toHaveText(sections);
 await find.fill('nothing like this');
 await expect(overlay.locator('.sov-find__none')).toHaveText(/No setting matches “nothing like this”\./);
 await expect(shown).toHaveCount(0);
 await overlay.getByRole('button',{name:'Clear search'}).click();
 await expect(shown).toHaveText(sections);
 // A slash typed in a field of the page stays in that field.
 await overlay.locator('#sov-nav-account').click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/settings\?section=account$/);
 const note=overlay.locator('#ac-note');
 await note.click();
 await page.keyboard.type('a/b');
 await expect(note).toBeFocused();
 await expect(note).toHaveValue(/a\/b$/);
 await expect(find).toHaveValue('');
});

test('a Viewer finds their sections by name and never one the Role may not open',async({page})=>{
 await signIn(page,'viewer@example.com','/c/rs-learning/settings?section=account');
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 const overlay=page.getByRole('main',{name:'Settings'});
 const find=overlay.getByRole('searchbox',{name:'Find a setting'});
 const shown=overlay.locator('.sov-nav .sb-item');
 await expect(shown).toHaveText(['Members','Business lines','Agents','Your profile','Your account','About']);
 await expect(async()=>{ await page.locator('.frame-head .page-title').click(); await page.keyboard.press('/'); await expect(find).toBeFocused({timeout:2000}); }).toPass({timeout:30000});
 await page.keyboard.type('agen');
 await expect(shown).toHaveText(['Agents']);
 await page.keyboard.press('Enter');
 await expect(page).toHaveURL(/\/c\/rs-learning\/settings\?section=agents$/);
 for(const hidden of ['Usage','Backups','Apps','Company knowledge']) {
  await find.fill(hidden);
  await expect(overlay.locator('.sov-find__none')).toHaveText(new RegExp(`No setting matches “${hidden}”\\.`));
  await expect(shown).toHaveCount(0);
 }
 await overlay.getByRole('button',{name:'Clear search'}).click();
 await expect(shown).toHaveText(['Members','Business lines','Agents','Your profile','Your account','About']);
});

// #3963's review: the Company description is a multi-line box (app/shell/details.css .set-textarea), not the one-line
// input's 34px it took through a spread of props whose only class was `set-input`, at a desk and on a phone.
test('the Company description is a multi-line box at 1440 and at 390',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 for(const width of [1440,390]) {
  await page.setViewportSize({width,height:width===390?844:900});
  await page.goto('/c/rs-learning/settings?section=company');
  const box=page.getByRole('main',{name:'Settings'}).getByLabel('Description',{exact:true});
  await expect(box).toBeVisible();
  expect((await box.boundingBox())?.height??0,`at ${width}`).toBeGreaterThanOrEqual(88);
 }
});
