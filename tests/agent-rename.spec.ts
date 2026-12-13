import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { hydrated } from './hydrated';

// #1569: an Agent renamed from its page in Settings. A Manager changes Name and saves with the bar: the Agent's own Engine
// profile keeps its id and shows the new name (gtmworks's plugin, Hermes's own set_profile_display_name), gtmworks's own
// list follows, so after a reload the page, the sidebar, the chat's title, the "+" menu and the "@" list all say the new
// name, and the Activity log has one line naming the Manager, the old name and the new one. A name that is empty, too
// long, like a secret or another Agent's is refused with a message and changes nothing. A Contributor and a Viewer read
// Name as a row, and the server refuses their rename; so does a Manager for an Agent still on the Company's shared profile.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const contributor='20000000-0000-0000-0000-000000000003';
const viewer='20000000-0000-0000-0000-000000000004';
const agent=randomUUID();
const other=randomUUID();
// An Agent still on the Company's shared profile: its rename would rename the Company's profile, so it is never offered.
const sharing=randomUUID();
const profile=`ag-${agent.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.bundledPlugin=true;
 // The Agent the main Agent made, as its make tool names the profile.
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:'FAQ Tuesday'});
 query(`do $$ begin
  update public.people set language='en' where id in ('${manager}','${contributor}','${viewer}');
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${agent}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${agent}','${company}','${randomUUID()}','FAQ Tuesday',false,'${profile}'),
   ('${other}','${company}','${randomUUID()}','Writer',false,'ag-${other.replaceAll('-','')}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-'||replace('${company}','-',''),true)
   on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
  -- Both are shown the Agent, so the Contributor's refusal is their Role's, not an Agent they cannot see.
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${agent}'),('${company}','${contributor}','${agent}'),('${company}','${viewer}','${agent}'),('${company}','${manager}','${other}');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const agentPage=(email:string,page:Page)=>signIn(page,email,`/c/rs-learning/settings?agent=${agent}`);
const nameOf=()=>rows(`select name from public.hermes_agents where id='${agent}'`)[0]?.name;

test('a Manager renames the Agent with the bar: the Engine profile keeps its id, and the page, the sidebar, the chat and the log say the new name',async({page})=>{
 await agentPage('manager@example.com',page);
 const overlay=page.getByRole('dialog',{name:'Settings'});
 const field=overlay.locator('#set-name');
 await hydrated(field);
 await expect(field).toHaveValue('FAQ Tuesday');
 await expect(overlay.locator('#set-name-hint')).toContainText('@faq tuesday');
 await field.fill('Docs Desk');
 // The handle follows the draft.
 await expect(overlay.locator('#set-name-hint')).toContainText('@docs desk');
 const bar=overlay.locator('#dp-savebar');
 await expect(bar).toBeVisible();
 await overlay.getByRole('button',{name:'Save',exact:true}).click();
 await expect(bar).toBeHidden();
 await expect(page.locator('.toast')).toContainText('Saved.');
 expect(fake.settings.profiles.get(profile)?.display_name).toBe('Docs Desk');
 expect(fake.settings.profiles.has(profile),'the profile keeps its id').toBe(true);
 expect(fake.settings.agentRenames).toEqual([{profile,name:'Docs Desk'}]);
 expect(nameOf()).toBe('Docs Desk');
 const logged=rows(`select jsonb_build_object('field',details->>'field','old',details->>'old','new',details->>'new','actor',actor_id,'actor_name',actor_name) as row
  from public.company_log where agent_id='${agent}' and action='agent_setting_changed' and details->>'field'='name'`);
 expect(logged.length,'one line for one rename').toBe(1);
 expect(logged[0].row).toMatchObject({field:'name',old:'FAQ Tuesday',new:'Docs Desk',actor:manager});
 // Reloaded, the page, its heading and the sidebar say the new name.
 await page.reload();
 await hydrated(overlay.locator('#set-name'));
 await expect(overlay.locator('#set-name')).toHaveValue('Docs Desk');
 await expect(overlay.locator('.dp-id__name')).toHaveText('Docs Desk');
 await expect(page.locator('.sidebar .agent-tile:not(.agent-tile--new) .agent-tile__name')).toContainText(['Docs Desk']);
 await expect(page.locator('.sidebar .agent-tile:not(.agent-tile--new) .agent-tile__name')).not.toContainText(['FAQ Tuesday']);
 // The chat's title, the "+" menu and the "@" list offer it by its new name.
 await page.goto(`/c/rs-learning/chat/${agent}`);
 await expect(page.getByRole('heading',{level:2,name:'Docs Desk'})).toBeVisible();
 const plus=page.getByRole('button',{name:/^More: attach/});
 await plus.click();
 await expect(page.getByRole('menuitem',{name:'Docs Desk @Docs Desk'})).toBeVisible();
 await expect(page.getByRole('menuitem',{name:/FAQ Tuesday/})).toHaveCount(0);
 await page.keyboard.press('Escape');
 const box=page.getByRole('textbox',{name:'Message'});
 await box.fill('@docs');
 await expect(page.getByRole('option').filter({hasText:'Docs Desk'})).toHaveCount(1);
 await box.fill('@faq');
 await expect(page.getByRole('option').filter({hasText:'FAQ Tuesday'})).toHaveCount(0);
 // The Activity log reads the line in words: the Manager, the old name and the new one.
 await page.goto('/c/rs-learning/log');
 await expect(page.getByText('changed the name in the settings of Docs Desk').first()).toBeVisible({timeout:20000});
});

test('an empty, too long, secret-like or taken name is refused with its message, and nothing changes',async({page})=>{
 await agentPage('manager@example.com',page);
 const overlay=page.getByRole('dialog',{name:'Settings'});
 const field=overlay.locator('#set-name');
 await hydrated(field);
 for(const [typed,said] of [['  ','Give the Agent a name.'],['writer','Another Agent already has this name. Choose another.'],
  ['password: hunter2hunter2','This name looks like a key or a password. Choose another.']]) {
  await field.fill(typed);
  await overlay.getByRole('button',{name:'Save',exact:true}).click();
  await expect(overlay.locator('#set-save-err')).toHaveText(said);
  await expect(overlay.locator('#dp-savebar')).toBeVisible();
 }
 // The page keeps 64 characters; a longer name sent all the same is refused by the server.
 const long=await page.request.post('/api/agent-page',{data:{company,agent,changes:{name:'x'.repeat(65)}}});
 expect(long.status()).toBe(400);
 expect(await long.json()).toEqual({error:'agentNameTooLong'});
 // A refused name beside a good About saves neither.
 const aboutBefore=fake.settings.profiles.get(profile)?.description;
 const mixed=await page.request.post('/api/agent-page',{data:{company,agent,changes:{about:'New words.',name:'Writer'}}});
 expect(mixed.status()).toBe(409);
 expect(fake.settings.profiles.get(profile)?.description).toBe(aboutBefore);
 expect(fake.settings.profiles.get(profile)?.display_name).toBe('Docs Desk');
 expect(fake.settings.agentRenames).toEqual([{profile,name:'Docs Desk'}]);
 expect(nameOf()).toBe('Docs Desk');
 expect(rows(`select count(*)::int as n from public.company_log where agent_id='${agent}' and details->>'field'='name'`)[0].n).toBe(1);
});

for(const [role,email] of [['Contributor','reviewer@example.com'],['Viewer','viewer@example.com']]) test(`a ${role} reads Name as a row, and the server refuses their rename`,async({page})=>{
 await agentPage(email,page);
 const overlay=page.getByRole('dialog',{name:'Settings'});
 await expect(overlay.locator('#set-name-val')).toHaveText('Docs Desk · @docs desk');
 await expect(overlay.locator('#set-name')).toHaveCount(0);
 const refused=await page.request.post('/api/agent-page',{data:{company,agent,changes:{name:'Mine Now'}}});
 expect(refused.status()).toBe(403);
 expect(await refused.json()).toEqual({error:'agentPageNotAllowed'});
 expect(fake.settings.profiles.get(profile)?.display_name).toBe('Docs Desk');
 expect(nameOf()).toBe('Docs Desk');
});

test('a Manager reads Name as a row for an Agent still on the Company\'s shared profile, whose rename the server refuses',async({page})=>{
 // The shared profile is kept by the Agent on it first (company_profile_keeper); the one after it is not on its own.
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile,created_at) values
   ('${randomUUID()}','${company}','${randomUUID()}','Keeper',false,'co-'||replace('${company}','-',''),'2000-01-01'),
   ('${sharing}','${company}','${randomUUID()}','Old Helper',false,'co-'||replace('${company}','-',''),now());
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${sharing}');
 end $$;`);
 await signIn(page,'manager@example.com',`/c/rs-learning/settings?agent=${sharing}`);
 const overlay=page.getByRole('dialog',{name:'Settings'});
 // About's read, which says whether the profile is the Agent's own, has landed: it too is read-only here.
 await expect(overlay.locator('#set-about')).toBeVisible();
 await expect(overlay.locator('#set-name-val')).toHaveText('Old Helper · @old helper');
 await expect(overlay.locator('#set-name')).toHaveCount(0);
 const refused=await page.request.post('/api/agent-page',{data:{company,agent:sharing,changes:{name:'New Helper'}}});
 expect(refused.status()).toBe(403);
 expect(await refused.json()).toEqual({error:'agentPageNotAllowed'});
 expect(rows(`select name from public.hermes_agents where id='${sharing}'`)[0]?.name).toBe('Old Helper');
});

test('a name saved beside an About the Engine refuses is drawn at once, and the bar says the rest was not saved',async({page})=>{
 await agentPage('manager@example.com',page);
 const overlay=page.getByRole('dialog',{name:'Settings'});
 const field=overlay.locator('#set-name');
 await hydrated(field);
 await hydrated(overlay.locator('#set-desc'));
 const aboutBefore=fake.settings.profiles.get(profile)?.description;
 fake.settings.managedFail=(method,path)=>method!=='GET'&&path.includes(`/api/profiles/${profile}/description`)?500:null;
 try {
  await field.fill('Docs Corner');
  await overlay.locator('#set-desc').fill('Answers the docs questions.');
  await overlay.getByRole('button',{name:'Save',exact:true}).click();
  await expect(overlay.locator('#set-save-err')).toHaveText('The name was saved, but the other changes weren\'t. Try saving them again.');
  // The name is saved everywhere gtmworks draws it; About stays on the bar to save again.
  await expect(overlay.locator('.dp-id__name')).toHaveText('Docs Corner');
  await expect(page.locator('.sidebar .agent-tile:not(.agent-tile--new) .agent-tile__name')).toContainText(['Docs Corner']);
  await expect(overlay.locator('#dp-savebar')).toBeVisible();
  await expect(overlay.locator('#set-desc')).toHaveValue('Answers the docs questions.');
  expect(nameOf()).toBe('Docs Corner');
  expect(fake.settings.profiles.get(profile)?.display_name).toBe('Docs Corner');
  expect(fake.settings.profiles.get(profile)?.description).toBe(aboutBefore);
 } finally { fake.settings.managedFail=null; }
});

// #3139: once a person moved inside Settings opened at their own address, a save reads only the page again (a refresh
// there would load the whole page, app/settings-redraw.ts): the sidebar, drawn by the Company's layout, still draws the
// saved name at once, and the bar's line stays while the page under it is drawn again.
test('after a move inside Settings, a saved name is drawn in the sidebar at once, beside the line for what was not saved',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=agents');
 const overlay=page.getByRole('dialog',{name:'Settings'});
 await hydrated(overlay.locator(`#sov-ag-${agent}`));
 await overlay.locator(`#sov-ag-${agent}`).click();
 await expect(page.locator('[data-settings-moved]')).toBeAttached();
 const field=overlay.locator('#set-name');
 await hydrated(field);
 await hydrated(overlay.locator('#set-desc'));
 fake.settings.managedFail=(method,path)=>method!=='GET'&&path.includes(`/api/profiles/${profile}/description`)?500:null;
 try {
  await field.fill('Docs Room');
  await overlay.locator('#set-desc').fill('Answers the room\'s questions.');
  await overlay.getByRole('button',{name:'Save',exact:true}).click();
  await expect(overlay.locator('#set-save-err')).toHaveText('The name was saved, but the other changes weren\'t. Try saving them again.');
  await expect(overlay.locator('.dp-id__name')).toHaveText('Docs Room');
  await expect(page.locator('.sidebar .agent-tile:not(.agent-tile--new) .agent-tile__name')).toContainText(['Docs Room']);
  // The page under the bar was drawn again, and the line is still there.
  await expect(page).not.toHaveURL(/redrawn=/);
  await expect(overlay.locator('#set-save-err')).toHaveText('The name was saved, but the other changes weren\'t. Try saving them again.');
  expect(nameOf()).toBe('Docs Room');
 } finally { fake.settings.managedFail=null; }
});
