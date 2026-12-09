import { test, expect, freshSeed, laneRows, type Page } from './fresh-seed';
import type { Route } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { laneEngineRecords } from './spec-engine-records';
import { lane, workdirOf } from './lane.mjs';
import { signIn } from './sign-in';
import { keepKanbanCards } from '../lib/kanban-card-rows.mjs';
import { upkeepSchedule } from '../lib/upkeep-schedule.mjs';
import { lockedSkills } from '../lib/shared-skills.mjs';
import { businessLinesSkill } from '../lib/business-lines-skill.mjs';

// Spec #2118 (#2157): New Task with every field Hermes's create form asks. A Member who may write presses "+" on a
// column, and makes a Task with a title, an Agent or none, a priority, skills, a workspace and its path, a parent Task,
// and goal mode with a turn limit; in Triage the Agent is the specifier. Each field reaches the Engine's own task as
// Hermes's form sends it (kanban/dashboard dist/index.js InlineCreate), the Business line is one of the Company's Skills'
// lines, and the made Task shows them in its window. The Engine decides the status: `triage` from Triage, `ready`
// otherwise, `todo` behind an open parent. gtmworks keeps who made the Task and writes its one Activity log row under
// their name. An Owner, a Manager and a Contributor make Tasks; a Viewer has no "+" and is refused on the server, and no
// Task is made. The fake Engine learns only the routes this ticket calls, shaped as the pinned release answers them.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rs='10000000-0000-0000-0000-000000000001', aleem='10000000-0000-0000-0000-000000000003';
const rsProfile=`co-${rs.replaceAll('-','')}`;
const space=`cs-${rs.replaceAll('-','')}`;
const ads=randomUUID(), hidden=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`, hiddenProfile=`ag-${hidden.replaceAll('-','')}`;
const [owner,manager]=['20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002'];
const lines=[{slug:'rs-learning',name:'RS Learning',description:'The online platform.'}];
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 laneEngineRecords();
 fake=await laneHermes();
 query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${rs}'),('${hidden}','${rs}');
   insert into public.hermes_agents(id,company_id,name,speciality,is_default,profile) values
    ('${ads}','${rs}','Ads','Runs the ads.',false,'${adsProfile}'),
    ('${hidden}','${rs}','Hidden','The reader never sees it.',false,'${hiddenProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','${rsProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) select company_id,person_id,'${ads}' from public.members where company_id='${rs}' and removed_at is null and role not in ('owner','viewer');
  end $$;`);
 fake.settings.profiles.set(rsProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.profiles.set(space,{soul:'',provider:'auto',model:'',key:null,config:{},credentials:{}});
 fake.settings.skills.set(space,new Map(lockedSkills.map(({name,content})=>[name,content])));
 fake.settings.skills.get(space)!.set('business-lines',businessLinesSkill(lines));
});
test.afterAll(async()=>{ await fake?.close(); });

const board=(page:Page)=>page.locator('#board-cols');
const column=(page:Page,name:string)=>board(page).locator(`.col[data-column="${name}"]`);
const task=(title:string)=>fake.settings.kanban.tasks.find(found=>found.title===title);
const row=(id:string)=>laneRows(`select made_by from public.kanban_cards where company_id='${rs}' and task_id='${id}'`)[0];
const kanbanWrites=()=>fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/plugins/kanban')&&request.method!=='GET');
const make=(page:Page,body:Record<string,unknown>)=>page.request.post('/api/board/cards',{data:{company:rs,key:randomUUID(),title:'A task',assignee:'',...body}});
const openForm=(page:Page,columnKey:string,columnLabel:string)=>column(page,columnKey).getByRole('button',{name:`Create task in ${columnLabel}`}).click();

// The Engine's own task holds exactly what Hermes's form sent, field by field.
test('an Owner\'s "+" on Triage makes a triage Task with every field Hermes asks, its parent linked, and its window shows them',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 await expect(board(page).locator('.col__name')).toHaveCount(8);
 const parent=fake.settings.kanban.task({title:'The Ramadan plan',status:'ready'}).id;
 await openForm(page,'triage','Triage');
 const dialog=page.getByRole('dialog',{name:'New task — Triage'});
 // In Triage the Agent field is the specifier, as on Hermes.
 await expect(dialog.getByRole('button',{name:'Specifier: No one yet'})).toBeVisible();
 await dialog.getByLabel('Title').fill('December ad copy');
 await dialog.getByRole('button',{name:'Specifier: No one yet'}).click();
 await dialog.getByRole('menuitemradio',{name:'Ads'}).click();
 await expect(dialog.getByRole('button',{name:'Specifier: Ads'})).toBeVisible();
 await dialog.getByLabel('Priority').fill('3');
 await dialog.getByLabel(/^Skills/).fill('translation, github-code-review');
 await dialog.getByLabel('Workspace').selectOption('worktree');
 await dialog.getByLabel('Path').fill('/srv/repo');
 await dialog.getByLabel(/^Parent task/).selectOption(parent);
 await dialog.getByRole('checkbox',{name:'Goal mode'}).check();
 await dialog.getByLabel('max turns (default 20)').fill('12');
 await dialog.getByRole('button',{name:'Business line: Whole company'}).click();
 await dialog.getByRole('menuitemradio',{name:'RS Learning'}).click();
 await mkdir('test-results/screenshots',{recursive:true});
 for(const width of [1440,390]) { await page.setViewportSize({width,height:900}); await page.screenshot({path:`test-results/screenshots/new-task-${width}.png`}); }
 await page.setViewportSize({width:1440,height:900});
 await dialog.getByRole('button',{name:'Add task'}).click();
 await expect(dialog).toHaveCount(0);
 const made=task('December ad copy')!;
 expect([made.status,made.assignee,made.priority,made.skills,made.workspace_kind,made.workspace_path,made.goal_mode,made.goal_max_turns,made.tenant])
  .toEqual(['triage',adsProfile,3,['translation','github-code-review'],'worktree','/srv/repo',true,12,'rs-learning']);
 expect(fake.settings.kanban.links.filter(link=>link.child_id===made.id)).toEqual([{parent_id:parent,child_id:made.id}]);
 // The Task's window reads them all back from the Engine.
 await page.goto(`/c/rs-learning/work/kanban?card=${made.id}`);
 const details=page.getByRole('dialog').getByRole('complementary',{name:'Task details'});
 await expect(details.locator('.cwp').filter({hasText:'Priority'})).toContainText('3');
 await expect(details.locator('.cwp').filter({hasText:'Workspace'})).toContainText('Git worktree: /srv/repo');
 await expect(details.locator('.cwp').filter({hasText:'Skills'})).toContainText('translation, github-code-review');
 await expect(details.locator('.cwp').filter({hasText:'Goal mode'})).toContainText('on (max 12 turns)');
 await expect(details.locator('.cwp').filter({hasText:'Business line'})).toContainText('RS Learning');
 await expect(details.getByRole('link',{name:/The Ramadan plan/})).toBeVisible();
 // gtmworks kept who made it, under their name, and wrote one Activity log row saying what and where.
 expect(row(made.id)).toEqual({made_by:owner});
 await page.goto('/c/rs-learning/log');
 const logged=page.locator('.lgp-body .lg-row').filter({hasText:'created the task'}).filter({hasText:'December ad copy'});
 await expect(logged.locator('.lg-name')).toHaveText('Omar Abdo');
 await expect(logged.locator('.lg-change')).toHaveText('Triage');
});

// Hermes's form is on every column, and the Engine decides where a Task goes from it: triage from Triage, ready from
// every other column (todo behind an open parent), as its POST /tasks does (kanban_db_graph.initial_task_state).
test('"+" is on every column, and a Task made from Ready lands in Ready, worked by nobody',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 await expect(board(page).locator('.col__name')).toHaveCount(8);
 for(const [key,label] of [['triage','Triage'],['todo','Todo'],['scheduled','Scheduled'],['ready','Ready'],['running','Running'],['blocked','Blocked'],['review','Review'],['done','Done']])
  await expect(column(page,key).getByRole('button',{name:`Create task in ${label}`})).toBeVisible();
 await openForm(page,'ready','Ready');
 const dialog=page.getByRole('dialog',{name:'New task — Ready'});
 await expect(dialog.getByRole('button',{name:'Agent: No one yet'})).toBeVisible();
 await dialog.getByLabel('Title').fill('Ideas for Ramadan');
 await dialog.getByLabel('Title').press('Enter');
 await expect(dialog).toHaveCount(0);
 await expect(column(page,'ready').getByRole('article',{name:/^Ideas for Ramadan/})).toBeVisible();
 const made=task('Ideas for Ramadan')!;
 fake.settings.kanban.dispatch();
 expect([made.assignee,made.status]).toEqual([null,'ready']);
});

test('the Agent menu offers only the Agents the maker sees, and none of the Company\'s people',async({page,browser})=>{
 await signIn(page,'reviewer@example.com','/c/rs-learning/work/kanban');
 await openForm(page,'ready','Ready');
 const dialog=page.getByRole('dialog',{name:'New task — Ready'});
 await dialog.getByRole('button',{name:'Agent: No one yet'}).click();
 const items=await dialog.getByRole('menuitemradio').allInnerTexts();
 expect(items).toEqual(['Lead','Ads','No one yet']);
 await dialog.getByRole('menuitemradio',{name:'Ads'}).click();
 await dialog.getByLabel('Title').fill('Shoot the reel at the office');
 await dialog.getByRole('button',{name:'Add task'}).click();
 await expect(dialog).toHaveCount(0);
 expect(task('Shoot the reel at the office')?.assignee).toBe(adsProfile);
 // The Owner sees the Agent the reader never does; the reader's own form never named it.
 const context=await browser.newContext();
 try {
  const ownerPage=await context.newPage();
  await signIn(ownerPage,'omar@example.com','/c/rs-learning/work/kanban');
  await ownerPage.getByRole('button',{name:'New task'}).click();
  await ownerPage.getByRole('dialog',{name:'New task'}).getByRole('button',{name:'Agent: No one yet'}).click();
  const ownerItems=await ownerPage.getByRole('dialog',{name:'New task'}).getByRole('menuitemradio').allInnerTexts();
  expect(ownerItems).toContain('Hidden');
 } finally { await context.close(); }
});

// The Business line is chosen from the Company's Skills, never typed; a line gone meanwhile is refused on the server.
test('the Business line offers only the Company\'s lines, and a line that is gone is refused',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 await openForm(page,'ready','Ready');
 const dialog=page.getByRole('dialog',{name:'New task — Ready'});
 await expect(dialog.getByRole('button',{name:'Business line: Whole company'})).toBeVisible();
 await dialog.getByRole('button',{name:'Business line: Whole company'}).click();
 await expect(dialog.getByRole('menu',{name:'Business line'}).getByRole('menuitemradio')).toHaveText(['RS Learning','Whole company']);
 await page.keyboard.press('Escape');
 const refused=await make(page,{title:'Not a line',line:'Spring launch'});
 expect(refused.status()).toBe(400);
 expect(task('Not a line')).toBeUndefined();
});

test('a Viewer has no "+" and is refused the write on the server, with nothing made on the Engine; another Company is not found',async({page})=>{
 await signIn(page,'viewer@example.com','/c/rs-learning/work/kanban');
 await expect(board(page).locator('.col__name')).toHaveCount(8);
 for(const [key,label] of [['triage','Triage'],['ready','Ready'],['done','Done']])
  await expect(column(page,key).getByRole('button',{name:`Create task in ${label}`})).toHaveCount(0);
 expect(await page.getByRole('button',{name:'New task'}).count()).toBe(0);
 const before=kanbanWrites().length;
 expect((await make(page,{title:'A Viewer\'s task'})).status()).toBe(403);
 expect((await page.request.get(`/api/board/cards?company=${rs}`)).status()).toBe(403);
 expect((await page.request.post('/api/board/cards',{data:{company:aleem,key:randomUUID(),title:'Not mine'}})).status()).toBe(404);
 expect(kanbanWrites().length).toBe(before);
 expect(task('A Viewer\'s task')).toBeUndefined();
});

// The form opened by its address is drawn only by the page's script: no server answer holds it, and the button cannot be
// pressed before then (#1251). What is typed at once is kept.
test('New task cannot be opened or typed in before the page is ready, and what is typed at once is kept',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/work/kanban');
 await expect(board(page).locator('.col__name')).toHaveCount(8);
 const held:Route[]=[]; let holding=true;
 await page.route(/\/_next\/static\/.*\.js(\?|$)/,route=>{ if(holding) held.push(route); else void route.continue(); });
 await page.goto('/c/rs-learning/work/new',{waitUntil:'domcontentloaded'});
 await expect(board(page)).toHaveCount(1);
 await expect(board(page).locator('.col__name')).toHaveCount(0);
 await expect(page.locator('#nc-t, #nc-pri, #nc-skills')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'New task'})).toBeDisabled();
 holding=false; for(const route of held.splice(0)) await route.continue();
 await expect(board(page).locator('.col__name')).toHaveCount(8);
 const dialog=page.getByRole('dialog',{name:'New task'});
 await dialog.getByLabel('Title').fill('Typed before the page was ready');
 await dialog.getByLabel('Priority').fill('2');
 await dialog.getByLabel(/^Skills/).fill('translation');
 await dialog.getByRole('button',{name:'Add task'}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/work\/kanban$/);
 await expect(column(page,'ready').getByRole('article',{name:/^Typed before the page was ready/})).toBeVisible();
 const made=task('Typed before the page was ready')!;
 expect([made.priority,made.skills,made.status]).toEqual([2,['translation'],'ready']);
 expect(row(made.id)).toEqual({made_by:manager});
});

test('a Manager makes a Task for nobody: it waits in Ready, worked by nobody',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/work/kanban');
 await openForm(page,'ready','Ready');
 const dialog=page.getByRole('dialog',{name:'New task — Ready'});
 await dialog.getByLabel('Title').fill('Ramadan offers for the course');
 await dialog.getByRole('button',{name:'Add task'}).click();
 await expect(dialog).toHaveCount(0);
 const made=task('Ramadan offers for the course')!;
 expect([made.assignee,made.status]).toEqual([null,'ready']);
 expect(row(made.id)).toEqual({made_by:manager});
 fake.settings.kanban.dispatch();
 expect(task('Ramadan offers for the course')?.status).toBe('ready');
});

test('giving a Task to an Agent removes a Member from its row and starts the Agent; a running Task keeps its Agent',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 const made=await make(page,{title:'Meta campaign for the course'});
 expect(made.status()).toBe(200);
 const id=(await made.json()).made as string;
 const toMember=await page.request.patch('/api/board/cards',{data:{company:rs,card:id,assignee:`member:${manager}`}});
 expect(toMember.status()).toBe(200);
 expect(laneRows(`select assignee from public.kanban_cards where company_id='${rs}' and task_id='${id}'`)[0]?.assignee).toBe(manager);
 const toAgent=await page.request.patch('/api/board/cards',{data:{company:rs,card:id,assignee:`agent:${ads}`}});
 expect(toAgent.status()).toBe(200);
 expect([task('Meta campaign for the course')?.assignee,task('Meta campaign for the course')?.status]).toEqual([adsProfile,'running']);
 expect(laneRows(`select assignee from public.kanban_cards where company_id='${rs}' and task_id='${id}'`)[0]?.assignee).toBeNull();
 const busy=await page.request.patch('/api/board/cards',{data:{company:rs,card:id,assignee:`member:${manager}`}});
 expect(busy.status()).toBe(409);
 expect(task('Meta campaign for the course')?.assignee).toBe(adsProfile);
 // An Agent's Task not yet started, given to a Member: the Engine has no Agent on it, and no tick claims it.
 const waiting=fake.settings.kanban.task({title:'Google Ads numbers for October',status:'ready',assignee:adsProfile});
 const waitingToMember=await page.request.patch('/api/board/cards',{data:{company:rs,card:waiting.id,assignee:`member:${manager}`}});
 expect(waitingToMember.status()).toBe(200);
 expect(waiting.assignee).toBeNull();
 expect(laneRows(`select assignee from public.kanban_cards where company_id='${rs}' and task_id='${waiting.id}'`)[0]?.assignee).toBe(manager);
 fake.settings.kanban.dispatch();
 expect(waiting.status).toBe('ready');
 // A Member is no Task's Assignee on creation, nor on its way in through a handcrafted request.
 expect((await make(page,{title:'A Member\'s Task',assignee:`member:${manager}`})).status()).toBe(400);
 expect((await page.request.patch('/api/board/cards',{data:{company:rs,card:id,assignee:`member:${randomUUID()}`}})).status()).toBe(400);
});

// The lane's own worker runs the drift check on its own clock, a pass every five minutes (worker/index.mjs), and one that
// landed while the Task was gone forgot the row before this test's own pass did (#1593). Here the Engine refuses the
// worker the read the check makes, so the worker forgets nothing while this test runs: 403, a refusal, which pauses none
// of its other upkeep of this Engine as an unreachable answer would. The pass below, from this test's own process, is
// told apart by a header of its own.
const passHeader='x-spec-drift-pass';
test('a row whose task is gone from the Engine stays through a page read and is forgotten by the slow drift check',async({page})=>{
 fake.settings.managedFail=(method,path,headers)=>method==='GET'&&path.startsWith('/api/plugins/kanban/board?include_archived=')&&!headers[passHeader]?403:null;
 const realFetch=globalThis.fetch;
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
  const made=await make(page,{title:'Old webinar campaign'});
  const id=(await made.json()).made as string;
  // Gone from the Engine (its own dashboard deleted it), not archived.
  fake.settings.kanban.tasks.splice(fake.settings.kanban.tasks.findIndex(found=>found.id===id),1);
  await page.reload();
  await expect(board(page).locator('.col__name')).toHaveCount(8);
  await expect(board(page).getByText('Old webinar campaign')).toHaveCount(0);
  expect(row(id)).toEqual({made_by:owner});
  const env=execFileSync('npx',['--no-install','supabase','status','-o','env',...(lane?['--workdir',workdirOf(lane)]:[])],{encoding:'utf8'});
  const value=(name:string)=>env.match(new RegExp(`^${name}="(.*)"$`,'m'))![1];
  const service=createClient(value('API_URL'),value('SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
  // This process's own asks of the Engine carry the header; the Engine handle's headers are a plain object.
  globalThis.fetch=(url,init)=>String(url).startsWith(fake.managementAddress)?realFetch(url,{...init,headers:{...init?.headers as Record<string,string>,[passHeader]:'1'}}):realFetch(url,init);
  expect(await keepKanbanCards(service,{memory:{drift:0},health:upkeepSchedule()})).toEqual({forgotten:1});
  expect(row(id)).toBeUndefined();
  // Every other row stays, and the Engine was never asked to delete a Task.
  expect(row(task('Shoot the reel at the office')!.id)).toBeDefined();
  expect(fake.settings.managementRequests.filter(request=>request.method==='DELETE'&&String(request.path).startsWith('/api/plugins/kanban/tasks'))).toEqual([]);
 } finally { globalThis.fetch=realFetch; fake.settings.managedFail=null; }
});
