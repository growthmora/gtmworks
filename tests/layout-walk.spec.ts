import { readFileSync } from 'node:fs';
import { test, expect, freshSeed, laneRunAsync as query, laneRowsAsync, type Page } from './fresh-seed';
import type { Browser } from '@playwright/test';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { consoleErrors, measure, measureScrolled, plantFaults, type Layout } from './layout-walk';

// #3701: the layout walk of the layout design (design-reference-layout/NOTES.md, Round 10 §E) over the shell's own
// screens: every place the rail (on a phone the tab bar) and its More menu open, and the states the shell opens over a
// page (the search box empty and searching, Lead's dock, More, You, the Company menu, the folded panel, Settings; on a
// phone the drawer and the tab bar's More), for each of the four roles at 1440 × 900 and 390 × 844, each scrolling part
// of the shell at every screenful of its scroll. Every count (overlaps, out, ellipsis, under 44px on a phone, the page scrolling
// sideways) and the console's errors are 0. The first test plants one of each fault and proves each count goes red.
const company='10000000-0000-0000-0000-000000000001', slug='rs-learning', profile=`co-${company.replaceAll('-','')}`;
const roles=[['Administrator','omar@example.com'],['Manager','manager@example.com'],['Contributor','reviewer@example.com'],['Viewer','viewer@example.com']] as const;
const sizes=[{width:1440,height:900},{width:390,height:844}];
const counts=['overlaps','out','ellipsis','small','sideways'] as const;

let fake:Awaited<ReturnType<typeof laneHermes>>;
// The main Agent, whose page (#3707) is walked tab by tab.
let lead='';
// An Agent on its own profile (#3707 slice 2), since the main Agent shares the Company's: its Memory and Learning tabs draw
// how its memory works, its long-term memory, what it learned and its curator, which a shared profile shows none of.
const scout='a3707000-0000-4000-8000-000000000002', scoutProfile=`ag-${scout.replaceAll('-','')}`;
// Every Role but an Administrator sees an Agent other than the main one once given it.
const givenScout=['20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000004'];
const scoutTabs=['/memory','/learning'];
const agentTabs=['','/tasks','/files','/memory','/routines','/tools','/learning','/log','/settings'];
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 // The Company's main Agent, whose Team chat the app opens on and Lead's dock shows.
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile)
  select 'a3701000-0000-4000-8000-000000000001','${company}',gen_random_uuid(),'Lead',true,'${profile}'
  where not exists(select 1 from public.hermes_agents where company_id='${company}' and is_default);
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
  on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false`);
 lead=(await laneRowsAsync<{id:string}>(`select id from public.hermes_agents where company_id='${company}' and is_default`))[0].id;
 const schema=JSON.parse(readFileSync('tests/engine-schema.json','utf8'));
 fake.settings.configDefaults=schema.defaults; fake.settings.configSchema={fields:schema.schema,category_order:[]};
 fake.settings.profiles.set(scoutProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:'Scout'});
 fake.settings.learnedSkills.set(scoutProfile,new Set(['weekly-report-for-the-board-and-the-team']));
 fake.settings.memory.set(scoutProfile,{memory:['Drafts go to Mona by 4 PM, and the board pack goes out on the last Thursday of the month.'],profile:['Karim prefers short replies.']});
 fake.settings.learnedAt.set(`${scoutProfile}:memory:memory:0`,Date.UTC(2026,11,1,9)/1000);
 await query(`insert into public.agent_profiles(agent_id,company_id) values ('${scout}','${company}') on conflict do nothing;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${scout}','${company}',gen_random_uuid(),'Scout',false,'${scoutProfile}') on conflict do nothing;
  insert into public.member_agent_access(company_id,person_id,agent_id) select '${company}',person,'${scout}' from unnest(array['${givenScout.join("','")}']::uuid[]) person on conflict do nothing`);
});
test.afterAll(async()=>{ await fake?.close(); });

async function opened(browser:Browser,email:string,size:{width:number,height:number}) {
 const context=await browser.newContext({viewport:size,hasTouch:size.width<768});
 const page=await context.newPage();
 await signIn(page,email,`/c/${slug}/chats`);
 return {page,errors:consoleErrors(page),close:()=>context.close()};
}
const chats=async(page:Page)=>{ await page.goto(`/c/${slug}/chats`); await expect(page.locator('.frame-head')).toBeVisible(); };
const say=(layout:Layout)=>counts.flatMap(count=>layout[count].map(found=>`${count}: ${found}`));

test('each count goes red on a planted fault, at both sizes',async({browser})=>{
 for(const size of sizes){
  const {page,errors,close}=await opened(browser,'omar@example.com',size);
  await chats(page);
  expect(say(await measure(page)),`the page is clean before the plant at ${size.width}`).toEqual([]);
  const before=errors.length;
  await page.evaluate(plantFaults);
  const found=await measure(page);
  for(const count of counts){
   // On a computer a small target is no fault (the rule is a finger's); the page's width is said below.
   if(count==='sideways'||count==='small'&&size.width>=768) continue;
   expect(found[count].join('\n'),`${count} at ${size.width}`).toContain('Planted');
  }
  expect(found.sideways).toHaveLength(1);
  expect(errors.slice(before)).toContain('A planted console error');
  await close();
 }
});

// The states the shell opens over the Chats page, each from a fresh page: what opens it, and what shows it opened.
type State={name:string,open:(page:Page)=>Promise<unknown>};
const desktop:State[]=[
 {name:'the search box',open:async page=>{ await page.keyboard.press('ControlOrMeta+k'); await expect(page.getByRole('dialog')).toBeVisible(); }},
 {name:'the search box, searching',open:async page=>{ await page.keyboard.press('ControlOrMeta+k'); await page.getByRole('dialog').getByRole('combobox').fill('a'); await expect(page.getByRole('option').first()).toBeVisible(); }},
 {name:"Lead's dock",open:async page=>{ await page.keyboard.press('ControlOrMeta+j'); await expect(page.locator('.lead-dock')).toBeVisible(); }},
 {name:'More',open:async page=>{ await page.locator('#btn-more').click(); await expect(page.locator('.shell-rail [role="menu"]')).toBeVisible(); }},
 {name:'You',open:async page=>{ await page.locator('#btn-you').click(); await expect(page.locator('.shell-rail [role="menu"]')).toBeVisible(); }},
 {name:'the Company menu',open:async page=>{ await page.locator('.shell-rail').getByRole('button',{name:'Choose company'}).click(); await expect(page.getByRole('menu')).toBeVisible(); }},
 {name:'the panel folded',open:async page=>{ await page.getByRole('button',{name:'Hide the side panel'}).click(); await expect(page.locator('.gw[data-panel="0"]')).toBeVisible(); }},
 {name:'Settings',open:async page=>{ await page.locator('#btn-settings').click(); await expect(page).toHaveURL(/\/settings/); await expect(page.getByRole('dialog')).toBeVisible(); }},
];
const phone:State[]=[
 {name:'the search box',open:async page=>{ await page.locator('.m-top-end').getByRole('button',{name:'Search'}).click(); await expect(page.getByRole('dialog')).toBeVisible(); }},
 {name:'the search box, searching',open:async page=>{ await page.locator('.m-top-end').getByRole('button',{name:'Search'}).click(); await page.getByRole('dialog').getByRole('combobox').fill('a'); await expect(page.getByRole('option').first()).toBeVisible(); }},
 {name:"Lead's dock",open:async page=>{ await page.locator('.m-lead').click(); await expect(page.locator('.lead-dock')).toBeVisible(); }},
 {name:'the drawer',open:async page=>{ await page.locator('.mobile-menu').click(); await expect(page.locator('.sidebar.is-open')).toBeVisible(); }},
 {name:'More',open:async page=>{ await page.locator('#tab-more').click(); await expect(page.locator('.shell-tabbar [role="menu"]')).toBeVisible(); }},
 {name:'Settings',open:async page=>{ await page.locator('.mobile-menu').click(); await page.locator('#drawer-settings').click(); await expect(page).toHaveURL(/\/settings/); await expect(page.getByRole('dialog')).toBeVisible(); }},
];

for(const [role,email] of roles) for(const size of sizes){
 test(`the walk, ${role} at ${size.width}`,async({browser})=>{
  test.setTimeout(240000);
  const {page,errors,close}=await opened(browser,email,size);
  const narrow=size.width<768;
  const found:string[]=[];
  const walk=async(state:string)=>{ for(const line of say(await measureScrolled(page))) found.push(`${state}: ${line}`); };
  await chats(page);
  // Every place the rail (the tab bar) and its More menu open, read from the shell itself, so a place added later is walked.
  const places=narrow?'.shell-tabbar':'.shell-rail';
  const more=narrow?'#tab-more':'#btn-more';
  const shown=await page.locator(`${places} a[href^="/c/"]`).evaluateAll(links=>links.map(link=>link.getAttribute('href')!));
  await page.locator(more).click();
  const fromMore=await page.locator(`${places} [role="menu"] a[href^="/c/"]`).evaluateAll(links=>links.map(link=>link.getAttribute('href')!));
  expect(new Set([...shown,...fromMore]).size,'the places walked').toBeGreaterThan(4);
  // The main Agent's page, each of its nine tabs (#3707), and Settings' Everything the Engine can do, for the Roles that have it.
  const addresses=[...new Set([...shown,...fromMore,...agentTabs.map(tab=>`/c/${slug}/agents/${lead}${tab}`),...scoutTabs.map(tab=>`/c/${slug}/agents/${scout}${tab}`),`/c/${slug}/settings?section=capabilities`])];
  for(const address of addresses){
   await page.goto(address); await expect(page.locator('.frame-head').first()).toBeAttached();
   await walk(address);
  }
  // An Administrator's long-term memory setup, opened on the Agent with its own profile.
  if(role==='Administrator') {
   await page.goto(`/c/${slug}/agents/${scout}/memory`);
   await page.getByRole('radiogroup',{name:'Long-term memory'}).getByRole('radio',{name:/^retaindb/}).click();
   await expect(page.getByRole('form',{name:'Set up retaindb'})).toBeVisible();
   await walk('the long-term memory setup');
  }
  for(const state of narrow?phone:desktop){
   await chats(page);
   await state.open(page);
   await walk(state.name);
  }
  expect(found,`${role} at ${size.width}`).toEqual([]);
  expect(errors,`the console, ${role} at ${size.width}`).toEqual([]);
  await close();
 });
}
