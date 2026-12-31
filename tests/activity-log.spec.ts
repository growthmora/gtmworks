import { test, expect, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { signIn, openMore } from './sign-in';
import { holdReads, unprefetched, watchPlaceholders } from './slow-reads';
import { asAdmin } from './slow-reads';
import { laneHermes } from './lane-hermes';
import { profileConfig } from '../lib/agent-toolsets.mjs';
import { i18n, counted } from '../lib/i18n.mjs';
import { logPageSize } from '../lib/activity-log.mjs';

// One log for the Company (#11): the Activity log page filters by person or Agent, and a Member reads only their own
// Company's log. The seed's activity is made by five of its Contributors. The old board is switched off (#846): its
// Card filter and its rows' Card links are gone with it, and a Card of the Engine's board keeps its own Activity.
const writer='30000000-0000-0000-0000-000000000001';
const {t}=i18n();

test('the Activity log filters by who, and a filter no row matches offers everything back',async({page})=>{
 await signIn(page,'manager@example.com','/c/pq-learning/log');
 await expect(page).toHaveURL(/\/c\/pq-learning\/log$/);
 await expect(page.getByRole('heading',{level:1,name:t('activityLog')})).toBeVisible();
 // Its entry in the rail's More is marked as the page open (#3701).
 await openMore(page);
 await expect(page.getByRole('menu',{name:'More sections'}).getByRole('menuitem',{name:t('activityLog')})).toHaveAttribute('aria-current','page');
 await page.keyboard.press('Escape');
 const rows=page.locator('.lgp-body .lg-row');
 await expect(rows.first()).toBeVisible();
 await expect.poll(()=>rows.count()).toBeGreaterThan(5);
 const everyone=await rows.count();
 await expect(page.locator('.lg-forever')).toHaveText(t('logForever'));

 // One person: only their own rows remain, and the address carries the filter.
 await page.locator('#lg-who').selectOption(`p:${writer}`);
 await expect(page).toHaveURL(new RegExp(`/c/pq-learning/log\\?who=p%3A${writer}$`));
 // The address turns before the rows do: the log still shows everyone's until the filtered page is drawn.
 const names=page.locator('.lgp-body .lg-row .lg-name');
 await expect.poll(async()=>new Set(await names.allInnerTexts()).size).toBe(1);
 await expect.poll(()=>names.count()).toBeLessThan(everyone);
 await expect(page.locator('.lgp-count')).toHaveText(t(...counted('logEntries',await names.count())));

 // A filter no row matches, on a log that has rows: the page reads the Company's whole log, so it says nothing
 // matches and its own link offers everything back (review of #279: the page, not the component, picks the note).
 await page.goto('/c/pq-learning/log?who=a:ffffffff-ffff-ffff-ffff-ffffffffffff');
 const empty=page.locator('.lgp-body .lgp-empty');
 await expect(empty).toContainText(t('logNoMatch'));
 await expect(empty.getByRole('link',{name:t('logShowAll')})).toHaveAttribute('href','/c/pq-learning/log');
});

// #3384: the Who select is not mounted anew for each filter it picks, so the keyboard keeps its place: each arrow key is
// a filter of its own and the select still holds the focus once the page is drawn again.
test('the Who select keeps the keyboard through each arrow key\'s filter',async({page})=>{
 await signIn(page,'manager@example.com','/c/pq-learning/log');
 const who=page.locator('#lg-who');
 await expect(who).toBeVisible();
 const second=await who.locator('option').nth(2).getAttribute('value');
 expect(second).toMatch(/^p:/);
 await who.focus();
 await page.keyboard.press('ArrowDown');
 await page.keyboard.press('ArrowDown');
 await page.keyboard.press('Enter');
 await expect.poll(()=>new URL(page.url()).searchParams.get('who')).toBe(second);
 await expect(who).toBeFocused();
});

test('older rows are reached page by page in a stable order, each row once',async({page})=>{
 // A Company of its own, so its rows weigh on no other test: a page and two more of the Viewer's rows at a few moments,
 // so the first page ends inside a run of rows with the same time and the next page has to split them by id. The
 // Viewer reads them, filtered to their own, and is removed again at the end, which hides the Company from everyone.
 const stamp=Date.now(), slug=`paged-${stamp}`, viewer='20000000-0000-0000-0000-000000000004';
 const total=logPageSize+2, moment=Math.floor(logPageSize*0.4);
 const company=await laneRunAsync(`with engine as (insert into public.company_engines(address,key_encrypted) values ('http://127.0.0.1:8642','paged') returning id) insert into public.companies(id,slug,name,engine_id) select gen_random_uuid(),'${slug}','Paged ${stamp}',id from engine returning id`);
 await laneRunAsync(`insert into public.members(company_id,person_id,role) values ('${company}','${viewer}','viewer')`);
 try {
  await laneRunAsync(`insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
   select '${company}','${viewer}','person','Viewer','company','company_changed',jsonb_build_object('field','name','old','Paged','new','Paged '||g),'company_audit',g,timestamptz '2026-01-01T00:00:00Z'+(g/${moment})*interval '1 minute' from generate_series(1,${total}) g`);
  const expected=await laneRowsAsync(`select id,created_at from public.company_log where company_id='${company}' and actor_id='${viewer}' order by created_at desc,id desc`);
  expect(expected).toHaveLength(total);
  // The page boundary falls between two rows of the same moment.
  expect(expected[logPageSize-1].created_at).toBe(expected[logPageSize].created_at);
  await signIn(page,'viewer@example.com',`/c/${slug}/log?who=p:${viewer}`);
  const entries=page.locator('.lgp-body .lg-row');
  await expect(page.locator('.lgp-count')).toHaveText(t(...counted('logEntries',total)));
  await expect(entries).toHaveCount(logPageSize);
  await expect(page.locator('.lg-pages .lg-more')).toHaveText(t('logShowing',logPageSize));
  const first=await entries.evaluateAll(list=>list.map(row=>row.getAttribute('data-entry')));
  await page.getByRole('link',{name:t('logOlder')}).click();
  await expect(page).toHaveURL(new RegExp(`/c/${slug}/log\\?who=p%3A${viewer}&before=`));
  await expect(entries).toHaveCount(total-logPageSize);
  await expect(page.locator('.lgp-count')).toHaveText(t(...counted('logEntries',total)));
  await expect(page.locator('.lg-pages .lg-more')).toHaveText(t(...counted('logShowingOlder',total-logPageSize)));
  await expect(page.getByRole('link',{name:t('logOlder')})).toHaveCount(0);
  const second=await entries.evaluateAll(list=>list.map(row=>row.getAttribute('data-entry')));
  // Both pages together are the Viewer's log in its order (time, then id, newest first), each row once.
  expect([...first,...second]).toEqual(expected.map(row=>String(row.id)));
  await page.getByRole('link',{name:t('logNewest')}).click();
  await expect(page).toHaveURL(new RegExp(`/c/${slug}/log\\?who=p%3A${viewer}$`));
  await expect(entries).toHaveCount(logPageSize);
 } finally {
  await laneRunAsync(`update public.members set removed_at=now() where company_id='${company}' and person_id='${viewer}'`);
 }
});

// "Who" names the doer for an Agent as for a person (#3284): Who set to an Agent counts only the rows it wrote, and
// "About" the Agent counts those and what people did to it, as its details panel lists it. An Agent of its own, with
// one row it wrote and two a person wrote about it, written and taken away by this test with triggers off (the log keeps
// every row otherwise).
test('Who set to an Agent counts only its own acts, and About it counts what was done to it too',async({page})=>{
 const pq='10000000-0000-0000-0000-000000000001', agent='6c000000-0000-0000-0000-0000000032a4', manager='20000000-0000-0000-0000-000000000002';
 const source=328400;
 await asAdmin(`insert into public.hermes_agents(id,company_id,name,profile) values ('${agent}','${pq}','Doer','doer-3284');
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at) values
   ('${pq}','${agent}','agent','Doer','agent','${agent}','agent_changed','{"agent_name":"Doer"}','hermes_agent_audit',${source},now()-interval '3 hours'),
   ('${pq}','${manager}','person','Manager','agent','${agent}','agent_changed','{"agent_name":"Doer"}','hermes_agent_audit',${source+1},now()-interval '2 hours'),
   ('${pq}','${manager}','person','Manager','agent','${agent}','agent_changed','{"agent_name":"Doer"}','hermes_agent_audit',${source+2},now()-interval '1 hour');`);
 try {
  await signIn(page,'omar@example.com',`/c/pq-learning/log?who=a:${agent}`);
  const entries=page.locator('.lgp-body .lg-row');
  await expect(page.locator('.lgp-count')).toHaveText(t(...counted('logEntries',1)));
  await expect(entries).toHaveCount(1);
  await expect(entries.locator('.lg-name')).toHaveText(['Doer']);
  await page.locator('#lg-who').selectOption(`t:${agent}`);
  await expect(page).toHaveURL(new RegExp(`/c/pq-learning/log\\?who=t%3A${agent}$`));
  await expect(page.locator('#lg-who option:checked')).toHaveText(t('logAboutAgent','Doer'));
  await expect(page.locator('.lgp-count')).toHaveText(t(...counted('logEntries',3)));
  await expect(entries).toHaveCount(3);
 } finally {
  await asAdmin(`delete from public.company_log where source='hermes_agent_audit' and source_id between ${source} and ${source+2};
   delete from public.hermes_agents where id='${agent}';`);
 }
});

// #3370: the period and the kind are kept in the address with Who, they narrow the rows and the count, and an older page
// keeps them. At 390 the five fields stack and a chosen range adds its two days; at 1440 they sit in one row.
test('the log keeps a period and a kind with Who and Older entries, at 390 and 1440',async({page})=>{
 const manager='20000000-0000-0000-0000-000000000002', source=337000000000, stamp=Date.now(), slug=`log-period-${stamp}`;
 // A Company of its own, so its rows weigh on no other test.
 const company=await laneRunAsync(`with engine as (insert into public.company_engines(address,key_encrypted) values ('http://127.0.0.1:8642','${slug}') returning id) insert into public.companies(id,slug,name,engine_id) select gen_random_uuid(),'${slug}','Log ${stamp}',id from engine returning id`);
 await asAdmin(`insert into public.members(company_id,person_id,role) values ('${company}','${manager}','manager');
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
   select '${company}','${manager}','person','Marta','company','kanban_card_changed',
    jsonb_build_object('card','t_${stamp}','agent_name','Lead'),'work_activity',${source}+g,now()-interval '1 day' from generate_series(1,55) g;
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at) values
   ('${company}','${manager}','person','Marta','company','app_connected','{"app":"airtable"}','work_activity',${source}+101,now()-interval '3 days'),
   ('${company}','${manager}','person','Marta','member','member_changed','{"person_name":"Marta","old_role":"manager","new_role":"manager"}','work_activity',${source}+102,now()-interval '2 days'),
   ('${company}','${manager}','person','Marta','company','app_connected','{"app":"notion"}','work_activity',${source}+103,now()-interval '20 days');`);
 try {
  await page.setViewportSize({width:1440,height:900});
  await signIn(page,'manager@example.com',`/c/${slug}/log?who=p:${manager}`);
  const rows=page.locator('.lgp-body .lg-row');
  await expect(page.locator('.lgp-count')).toHaveText(t(...counted('logEntries',58)));
  await page.locator('#lg-kind').selectOption('apps');
  await expect.poll(()=>new URL(page.url()).searchParams.get('kind')).toBe('apps');
  await expect(rows).toHaveCount(2);
  await page.locator('#lg-period').selectOption('7');
  await expect.poll(()=>new URL(page.url()).searchParams.get('period')).toBe('7');
  await expect(rows).toHaveCount(1);
  const kept={...Object.fromEntries(new URL(page.url()).searchParams)};
  expect(kept).toMatchObject({who:`p:${manager}`,kind:'apps',period:'7'});
  expect(kept.tz).toBeTruthy();
  // The last 30 days hold both Apps (one is older than the week); the Tasks page holds 55 rows, so Older entries keeps every filter.
  await page.locator('#lg-period').selectOption('30');
  await expect(rows).toHaveCount(2);
  await page.locator('#lg-kind').selectOption('tasks');
  await expect(rows).toHaveCount(logPageSize);
  const older=page.getByRole('link',{name:t('logOlder')});
  const olderParams=new URL(await older.getAttribute('href') as string,'http://x').searchParams;
  expect(Object.fromEntries(olderParams)).toMatchObject({who:`p:${manager}`,kind:'tasks',period:'30'});
  expect(olderParams.get('tz')).toBeTruthy();
  await older.click();
  await expect.poll(()=>new URL(page.url()).searchParams.get('before')).toBeTruthy();
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({who:`p:${manager}`,kind:'tasks',period:'30'});
  // The phone: the fields are all there, and a chosen range adds its two days.
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('#lg-who')).toBeVisible();
  await expect(page.locator('#lg-kind')).toBeVisible();
  await expect(page.locator('#lg-period')).toBeVisible();
  await page.locator('#lg-period').selectOption('range');
  await expect(page.locator('#lg-from')).toBeVisible();
  await expect(page.locator('#lg-to')).toBeVisible();
  const range=new URL(page.url()).searchParams;
  expect(range.get('from')).toBeTruthy();
  expect(range.get('to')).toBeTruthy();
  expect(range.get('tz')).toBeTruthy();
 } finally {
  await asAdmin(`delete from public.company_log where company_id='${company}';
   update public.members set removed_at=now() where company_id='${company}' and person_id='${manager}';`);
 }
});

// #3370: a line about an App, a Routine, an Agent's setting or a Member opens it, as a Skill line does; a Routine deleted
// since has no link, so the line's own "deleted" is all it says. A Routine's line opens Settings at the Engine's own id
// of that Routine (#3384), and Settings marks that Agent's row of it: never another Agent's Routine of the same name, nor,
// once it is renamed, a Routine of the same Agent that took its old name (#3530).
test('an Activity log line opens the App, Routine, Agent setting and Member it is about',async({page})=>{
 // An Owner reads every Agent, so the Agent's own lines are on their log; a Manager sees only the Agents shown to
 // them, and these rows carry the Agent whose Routine and setting changed.
 const owner='20000000-0000-0000-0000-000000000001', agent='6c000000-0000-0000-0000-000000003370', other='6c000000-0000-0000-0000-000000003371';
 const source=337000001000, stamp=Date.now(), slug=`log-links-${stamp}`;
 // A Company of its own, so its rows and its Agents weigh on no other test. Its Engine record is the lane's own: the fake
 // Hermes's address and the key encrypted as the app reads it (scripts/local-db.sh), copied from a seeded Company's.
 const company=await laneRunAsync(`with engine as (insert into public.company_engines(address,key_encrypted) select address,key_encrypted from public.company_engines
   where id=(select engine_id from public.companies where slug='pq-learning') returning id)
  insert into public.companies(id,slug,name,engine_id) select gen_random_uuid(),'${slug}','Log ${stamp}',id from engine returning id`);
 // Each Agent on its own `ag-` profile (lib/agent-routines.mjs ownedBy), where the Engine keeps its Routines.
 const own=(id:string)=>`ag-${id.replaceAll('-','')}`, fake=await laneHermes();
 const job=(id:string,name:string)=>({id,name,prompt:name,skills:[],skill:null,model:null,provider:null,
  schedule:{kind:'cron',expr:'0 9 * * *',display:'0 9 * * *'},schedule_display:'0 9 * * *',repeat:{times:null,completed:0},enabled:true,state:'scheduled',
  paused_at:null,paused_reason:null,created_at:'2026-12-01T08:00:00Z',next_run_at:'2026-12-15T09:00:00.000Z',last_run_at:null,last_status:null,last_error:null,
  deliver:'local',origin:null,timezone:'UTC'});
 for(const each of [agent,other]) fake.settings.profiles.set(own(each),{soul:'',provider:'auto',model:'',key:fake.settings.key,config:profileConfig(own(each)),credentials:{}});
 // The line's Routine, and another Agent's Routine of the same name.
 fake.settings.cron.set(own(agent),[job('aa00000000b1','Weekly report')]);
 fake.settings.cron.set(own(other),[job('aa00000000b2','Weekly report')]);
 await asAdmin(`insert into public.members(company_id,person_id,role) values ('${company}','${owner}','owner');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-${company.replaceAll('-','')}',true) on conflict (company_id) do nothing;
  insert into public.hermes_agents(id,company_id,name,profile) values ('${agent}','${company}','Logs Desk','${own(agent)}'),('${other}','${company}','Other Desk','${own(other)}');
  insert into public.agent_profiles(agent_id,company_id) values ('${agent}','${company}'),('${other}','${company}');
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,agent_id,person_id,details,source,source_id,created_at) values
   ('${company}','${owner}','person','Omar','company','app_connected',null,null,'{"app":"airtable"}','work_activity',${source}+1,now()-interval '7 minutes'),
   ('${company}','${owner}','person','Omar','agent','routine_changed','${agent}',null,'{"agent_name":"Logs Desk","routine":"Weekly report","routine_id":"aa00000000b1"}','work_activity',${source}+2,now()-interval '6 minutes'),
   ('${company}','${owner}','person','Omar','agent','agent_setting_changed','${agent}',null,'{"agent_name":"Logs Desk","field":"about"}','work_activity',${source}+3,now()-interval '5 minutes'),
   ('${company}','${owner}','person','Omar','member','member_changed',null,'${owner}','{"person_name":"Omar","old_role":"owner","new_role":"owner"}','work_activity',${source}+4,now()-interval '4 minutes'),
   ('${company}','${owner}','person','Omar','agent','routine_deleted','${agent}',null,'{"agent_name":"Logs Desk","routine":"Old report"}','work_activity',${source}+5,now()-interval '3 minutes');`);
 try {
  const log=`/c/${slug}/log?who=p:${owner}`;
  await signIn(page,'omar@example.com',log);
  // The row's own links: the sidebar also names the Agent and the Owner, so every press stays in the log's body.
  const rows=page.locator('.lgp-body');
  await rows.getByRole('link',{name:/Airtable/}).click();
  await expect(page).toHaveURL(new RegExp(`/c/${slug}/settings\\?section=apps&app=airtable$`));
  // The Routines Settings draws, grouped by Agent: a group is the section its Agent's heading names.
  const settings=page.getByRole('main',{name:'Settings'});
  const group=(id:string)=>settings.locator(`section[aria-labelledby="rt-h-${id}"]`);
  const routine=(id:string,job:string)=>group(id).locator(`.rt-row[data-rt="${job}"]`);
  const opened=async()=>{
   await page.goto(log);
   await rows.getByRole('link',{name:/Weekly report/}).click();
   await expect(page).toHaveURL(new RegExp(`/c/${slug}/settings\\?section=routines&agent=${agent}&routine=aa00000000b1$`));
   // The section read the Agents' Routines, so the rows drawn are the Engine's, not the section's "could not read".
   await expect(settings.getByText(t('routineNoEngine'))).toHaveCount(0);
   await expect(routine(agent,'aa00000000b1')).toHaveClass(/\bis-flash\b/);
   await expect(routine(agent,'aa00000000b1')).toBeInViewport();
  };
  await opened();
  // The Routine's own row is the thing the line names, so Settings reveals it; the other Agent's same-named one stays put.
  await expect(group(agent).locator('.rt-row').filter({hasText:'Weekly report'})).toHaveCount(1);
  await expect(routine(other,'aa00000000b2')).toHaveText(/Weekly report/);
  await expect(routine(other,'aa00000000b2')).not.toHaveClass(/\bis-flash\b/);
  // Renamed since, with a new Routine of the same Agent taking its old name: the line still opens the one it was about.
  fake.settings.cron.set(own(agent),[job('aa00000000b1','Weekly summary'),job('aa00000000b3','Weekly report')]);
  await opened();
  await expect(routine(agent,'aa00000000b1')).toHaveText(/Weekly summary/);
  await expect(routine(agent,'aa00000000b3')).toHaveText(/Weekly report/);
  await expect(routine(agent,'aa00000000b3')).not.toHaveClass(/\bis-flash\b/);
  await expect(settings.locator('.rt-row.is-flash')).toHaveCount(1);
  await page.goto(log);
  // The setting changed on the Agent's own page, so the Agent's name opens it.
  await rows.getByRole('link',{name:'Logs Desk',exact:true}).click();
  await expect(page).toHaveURL(new RegExp(`/c/${slug}/agents/${agent}/settings$`));
  await page.goto(log);
  await rows.getByRole('link',{name:/Omar/}).click();
  await expect(page).toHaveURL(new RegExp(`/c/${slug}/settings\\?section=members#member-${owner}$`));
  await expect(page.locator(`#member-${owner}`)).toBeVisible();
  // The deleted Routine's line says it was deleted and offers no link to it.
  await page.goto(log);
  await expect(rows.getByRole('link',{name:/Old report/})).toHaveCount(0);
 } finally {
  await fake.close();
  await asAdmin(`delete from public.company_log where company_id='${company}';
   delete from public.agent_profiles where company_id='${company}';
   delete from public.hermes_agents where company_id='${company}';
   update public.members set removed_at=now() where company_id='${company}' and person_id='${owner}';`);
 }
});


// #5283: a line about a Kanban Task opens it on its own board, an archived one too. One whose Task is gone from the Engine,
// and one from before the log kept the board, keep their words and open nothing.
test('an Activity log line about a Task opens it on its board',async({page})=>{
 const owner='20000000-0000-0000-0000-000000000001', source=337000002000, stamp=Date.now(), slug=`log-tasks-${stamp}`, board=`log-${stamp}`;
 const company=await laneRunAsync(`with engine as (insert into public.company_engines(address,key_encrypted) select address,key_encrypted from public.company_engines
   where id=(select engine_id from public.companies where slug='pq-learning') returning id)
  insert into public.companies(id,slug,name,engine_id) select gen_random_uuid(),'${slug}','Log ${stamp}',id from engine returning id`);
 const fake=await laneHermes(); const {kanban}=fake.settings;
 kanban.makeBoard({slug:board,name:'Launch'});
 const launch=kanban.on(board)!;
 const live=launch.task({title:'Launch post',status:'todo'}).id, archived=launch.task({title:'Set budgets for Q4 social ads',status:'archived'}).id;
 const row=(n:number,action:string,details:Record<string,string>)=>`('${company}','${owner}','person','Omar','company','${action}','${JSON.stringify(details)}','work_activity',${source+n},now()-interval '${n} minutes')`;
 await asAdmin(`insert into public.members(company_id,person_id,role) values ('${company}','${owner}','owner');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-${company.replaceAll('-','')}',true) on conflict (company_id) do nothing;
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at) values
   ${[row(1,'task_archived',{task:archived,board,title:'Set budgets for Q4 social ads'}),row(2,'kanban_card_made',{task_id:live,board,title:'Launch post',column:'todo'}),
    row(3,'task_restored',{task:'t_gone5283',board,title:'Gone since'}),row(4,'task_archived',{task:live,title:'Before the board was kept'})].join(',\n   ')};`);
 try {
  const log=`/c/${slug}/log?who=p:${owner}`, rows=page.locator('.lgp-body');
  await signIn(page,'omar@example.com',log);
  for(const [title,id] of [['Launch post',live],['Set budgets for Q4 social ads',archived]]) {
   await page.goto(log);
   await rows.getByRole('link',{name:title}).click();
   await expect(page).toHaveURL(new RegExp(`/c/${slug}/work/kanban\\?card=${id}&board=${board}$`));
   await expect(page.getByRole('dialog').getByRole('heading',{name:title})).toBeVisible();
  }
  await page.goto(log);
  for(const title of ['Gone since','Before the board was kept']) {
   await expect(rows.getByText(title)).toBeVisible();
   await expect(rows.getByRole('link',{name:title})).toHaveCount(0);
  }
 } finally {
  await fake.close();
  await asAdmin(`delete from public.company_log where company_id='${company}';
   update public.members set removed_at=now() where company_id='${company}' and person_id='${owner}';`);
 }
});

// #3996: the Activity log's page and head are drawn first, and its filters and rows follow with their loading frame in
// their place while the log is read.
test('while the log is slow the page keeps its head and draws its loading frame', async ({page}) => {
 const placeholders = await watchPlaceholders(page);
 await unprefetched(page);
 await signIn(page, 'manager@example.com', '/c/pq-learning/home');
 let holds: Awaited<ReturnType<typeof holdReads>> | undefined;
 try {
  holds = await holdReads('company_log');
  await openMore(page);
  const link = page.getByRole('menu', { name: 'More sections' }).locator('a[href$="/log"]');
  await link.focus();
  await page.keyboard.press('Enter');
  const frame = page.locator('.log-page .log-loading');
  await expect(frame).toBeVisible();
  await expect(frame).toHaveAttribute('aria-busy', 'true');
  await expect(frame).toHaveText(t('logLoading'));
  await expect(frame.locator('.sk').first()).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: t('activityLog') })).toBeVisible();
  await expect(page).toHaveURL(/\/c\/pq-learning\/log$/);
  holds.letGo();
  await expect(page.locator('.lgp-body .lg-row').first()).toBeVisible();
  await expect(frame).toHaveCount(0);
  expect(placeholders.seen()).toContain(t('logLoading'));
 } finally { await holds?.stop(); }
});
