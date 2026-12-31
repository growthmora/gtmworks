import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { asAdmin } from './slow-reads';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { openMore, signIn } from './sign-in';
import { profileConfig } from '../lib/agent-toolsets.mjs';
import {openedRow} from './opened-row';

// #31: Routines in Settings lists every Routine of every Agent the reader sees, read from each Agent's own Engine profile,
// with its schedule, next run and last result. The Owner pauses and resumes one, runs one now, changes when it runs,
// adds one and deletes one, each a request to that Agent's profile and one row of the Company log; a Contributor reads
// them and changes nothing; and a Routine the main Agent makes in chat with the Engine's own scheduling tool, which every
// Agent is offered (ADR 0018, spec #389), shows here. PQ Learning: Lead, the main Agent, and Ads. The Engine is the fake.
const query=laneRunAsync;
const company='10000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const id=(n:number)=>`6a000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const [lead,ads]=[1,2].map(id);
const own=(agent:string)=>`ag-${agent.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
// Tomorrow at 9:00 UTC, as the Engine works out "0 9 * * *" for a Routine that runs in UTC: one time basis for the fixture
// and the words it is read back in, whatever the season.
const tomorrowAt9=()=>`${new Date(Date.now()+864e5).toISOString().slice(0,10)}T09:00:00.000Z`;
const job=(jobId:string,name:string,expr:string,extra:object={})=>({id:jobId,name,prompt:name,skills:[],skill:null,model:null,provider:null,schedule:{kind:'cron',expr,display:expr},schedule_display:expr,
 repeat:{times:null,completed:0},enabled:true,state:'scheduled',paused_at:null,paused_reason:null,created_at:'2026-11-20T08:00:00Z',
 next_run_at:tomorrowAt9(),last_run_at:null,last_status:null,last_error:null,deliver:'local',origin:null,timezone:'UTC',...extra});
const logRows=(act:string)=>laneRowsAsync(`select actor_id,agent_id,details from public.company_log where company_id='${company}' and action='${act}' order by id`);

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const name of [profile,own(ads)]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:profileConfig(name),credentials:{}});
 fake.settings.cron.set(profile,[job('aa00000000a1','Morning brief','0 8 * * *',{last_run_at:new Date(Date.now()-3600e3).toISOString(),last_status:'ok'})]);
 fake.settings.cron.set(own(ads),[job('bb00000000b1','Ads summary','0 9 * * *')]);
 await query(`update public.people set language='en' where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003')`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  await query(`do $$ begin
   set local session_replication_role=replica;
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
    ('${lead}','${company}','${id(4)}','Lead',true,'${profile}'),
    ('${ads}','${company}','${id(5)}','Ads',false,'${own(ads)}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.company_profile_keepers(company_id,agent_id) values ('${company}','${lead}') on conflict (company_id) do update set agent_id=excluded.agent_id;
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${company}');
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','20000000-0000-0000-0000-000000000003','${ads}') on conflict do nothing;
   set local session_replication_role=origin;
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

const section=(page:Page)=>page.getByRole('main',{name:'Settings'});
const row=(page:Page,name:string)=>section(page).locator('.rt-row').filter({hasText:name});

test('the Owner sees each Agent\'s Routines and pauses, resumes, runs now, reschedules, adds and deletes one, each logged',async({page})=>{
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=routines');
 const overlay=section(page);
 await expect(overlay.getByRole('heading',{name:'Routines',level:3})).toBeVisible();
 await expect(overlay.locator('.sov-h-meta')).toHaveText('2 on out of 2 · across two agents.');
 await expect(overlay.locator('.dp-sec .dp-label')).toHaveText([/Lead\s*1/,/Ads\s*1/]);
 await expect(row(page,'Morning brief').locator('.panel-row__d')).toHaveText(/^Every day · 8:00 AM · Last run (Today|Yesterday) /);
 await expect(row(page,'Ads summary').locator('.panel-row__d')).toHaveText('Every day · 9:00 AM');
 await expect(row(page,'Ads summary').locator('.rt-next')).toHaveText(/^Next run: Tomorrow 9:00 AM$/);

 // Pause, then resume: the Engine's job follows, and each is one row of the log.
 const ad=row(page,'Ads summary');
 await ad.getByRole('switch',{name:'Ads summary',exact:true}).click();
 await expect(ad.getByRole('switch',{name:'Ads summary',exact:true})).toHaveAttribute('aria-checked','false');
 // The switch says it is off; nothing says it again (#4465).
 await expect(ad.locator('.rt-next')).toHaveCount(0);
 expect(fake.settings.cron.get(own(ads))![0].state).toBe('paused');
 await expect(ad.getByRole('button',{name:'Run “Ads summary” now'})).toHaveCount(0);
 await ad.getByRole('switch',{name:'Ads summary',exact:true}).click();
 await expect(ad.getByRole('switch',{name:'Ads summary',exact:true})).toHaveAttribute('aria-checked','true');
 expect(fake.settings.cron.get(own(ads))![0].state).toBe('scheduled');

 // Run now: the Engine starts it once, and its last run shows when it has ended.
 await ad.getByRole('button',{name:'Run “Ads summary” now'}).click();
 await expect(page.locator('.toast')).toContainText('“Ads summary” started');
 await expect(ad.locator('.panel-row__d')).toHaveText(/^Every day · 9:00 AM · Last run (Today|Yesterday) /);
 expect(fake.settings.cron.get(own(ads))![0].last_status).toBe('ok');

 // Change time: every Thursday at 4:30 PM, in the person's own zone.
 // It waits in the row, which Enter opens as a press does.
 const opener=ad.getByRole('button',{name:'Ads summary',exact:true});
 await expect(ad.getByRole('button',{name:'Change when “Ads summary” runs'})).toHaveCount(0);
 await opener.focus();
 await page.keyboard.press('Enter');
 await expect(opener).toHaveAttribute('aria-expanded','true');
 await ad.getByRole('button',{name:'Change when “Ads summary” runs'}).click();
 await ad.getByLabel('When').selectOption('weekly');
 await ad.getByLabel('Day').selectOption({label:'Thursday'});
 await ad.getByLabel('Time').fill('16:30');
 await ad.getByRole('button',{name:'Save'}).click();
 await expect(ad.locator('.panel-row__d')).toHaveText(/^Every Thursday · 4:30 PM/);
 expect(fake.settings.cron.get(own(ads))![0].schedule.expr).toBe('30 16 * * 4');
 const changes=fake.settings.managementRequests.filter(request=>request.method!=='GET'&&String(request.path).startsWith('/api/cron/jobs/bb00000000b1'));
 expect(changes.map(request=>new URL(String(request.path),'http://m').searchParams.get('profile'))).toEqual(Array(changes.length).fill(own(ads)));

 // Add a routine for Ads, with an empty sentence refused first.
 // Every Agent has a Routine, so each adds from its own section, and the head offers no second way.
 await expect(overlay.locator('#rt-add')).toHaveCount(0);
 await overlay.locator('.dp-sec').filter({has:page.locator('.dp-label',{hasText:'Ads'})}).getByRole('button',{name:'Add a routine'}).click();
 await overlay.getByRole('button',{name:'Add',exact:true}).click();
 await expect(overlay.locator('#rt-err')).toHaveText('Write the routine first, even a short sentence.');
 await overlay.getByLabel('Agent',{exact:true}).selectOption({label:'Ads'});
 await overlay.getByLabel('What to do').fill('Send me the cost per lead');
 await overlay.locator('#rt-n-time').fill('08:15');
 // The result arrives in Ads's team chat unless the person clears it (#1824).
 await expect(overlay.getByRole('checkbox',{name:'Send the result to Ads’s team chat'})).toBeChecked();
 await overlay.getByRole('button',{name:'Add',exact:true}).click();
 await expect(row(page,'Send me the cost per lead').locator('.panel-row__d')).toHaveText('Every day · 8:15 AM');
 await openedRow(row(page,'Send me the cost per lead'));
 await expect(row(page,'Send me the cost per lead').getByRole('switch',{name:'Send the result of “Send me the cost per lead” to the team chat'})).toHaveAttribute('aria-checked','true');
 expect(fake.settings.cron.get(own(ads))!.find(each=>each.name==='Send me the cost per lead')!.deliver).toBe('bot-chat');
 const addedId=fake.settings.cron.get(own(ads))!.find(each=>each.name==='Send me the cost per lead')!.id;
 await expect(overlay.locator('.sov-h-meta')).toHaveText('3 on out of 3 · across two agents.');
 expect(fake.settings.cron.get(own(ads))!.map(each=>each.schedule.expr)).toEqual(['30 16 * * 4','15 8 * * *']);
 expect(fake.settings.cron.get(profile)!.length,'the main Agent\'s profile got nothing').toBe(1);

 // Delete it again.
 const added=row(page,'Send me the cost per lead');
 await added.getByRole('button',{name:'Change when “Send me the cost per lead” runs'}).click();
 await added.getByRole('button',{name:'Delete “Send me the cost per lead”'}).click();
 await expect(row(page,'Send me the cost per lead')).toHaveCount(0);
 expect(fake.settings.cron.get(own(ads))!.length).toBe(1);

 // Every change is one row of the Company log, naming the Owner, Ads, the Routine and the Engine's own id of it (#3384).
 const omar='20000000-0000-0000-0000-000000000001';
 for(const [act,routine,schedule,routine_id] of [['routine_paused','Ads summary',undefined,'bb00000000b1'],['routine_resumed','Ads summary',undefined,'bb00000000b1'],['routine_run','Ads summary',undefined,'bb00000000b1'],['routine_changed','Ads summary','30 16 * * 4','bb00000000b1'],['routine_created','Send me the cost per lead','15 8 * * *',addedId],['routine_team_chat_on','Send me the cost per lead',undefined,addedId],['routine_deleted','Send me the cost per lead',undefined,addedId]] as const)
  expect(await logRows(act),act).toEqual([{actor_id:omar,agent_id:ads,details:{agent_name:'Ads',routine,...(schedule?{schedule}:{}),change:expect.stringMatching(/^[0-9a-f-]{36}$/),routine_id}}]);
 // The log reads them in words, the Routine as the object.
 await page.goto('/c/pq-learning/log');
 await expect(page.getByText('paused a routine of Ads').first()).toBeVisible();
});

// #3384: an Activity log line keeps the Engine's own id of its Routine, so the line opens that Routine and Settings
// brings its row into view; a Routine gone from the Engine since keeps the line's words and no link.
test('an Activity log line opens its Routine by the Engine\'s id, and a Routine gone since has no link',async({page})=>{
 const omar='20000000-0000-0000-0000-000000000001', source=338400001;
 // Written and taken away with the log's triggers off (tests/slow-reads.ts): the log keeps every row otherwise.
 await asAdmin(`insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at) values
  ('${company}','${omar}','person','Omar','agent','${ads}','routine_changed','{"agent_name":"Ads","routine":"Ads summary","routine_id":"bb00000000b1"}','work_activity',${source},now()-interval '2 minutes'),
  ('${company}','${omar}','person','Omar','agent','${ads}','routine_changed','{"agent_name":"Ads","routine":"Gone report","routine_id":"dd00000000d1"}','work_activity',${source+1},now()-interval '1 minute')`);
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/log');
  // The test before this one left more lines of the same Routine, each opening it by the same id.
  await page.getByRole('link',{name:'“Ads summary”'}).first().click();
  await expect(page).toHaveURL(new RegExp(`/c/pq-learning/settings\\?section=routines&agent=${ads}&routine=bb00000000b1$`));
  await expect(row(page,'Ads summary')).toBeVisible();
  // The Routine the Engine no longer holds: the line keeps its words, and offers no page that is gone.
  await page.goto('/c/pq-learning/log');
  await expect(page.getByText('Gone report')).toBeVisible();
  await expect(page.getByRole('link',{name:'“Gone report”'})).toHaveCount(0);
 } finally {
  await asAdmin(`delete from public.company_log where company_id='${company}' and source='work_activity' and source_id in (${source},${source+1})`);
 }
});

test('a Contributor reads the Routines of the Agents shown to them, On or Off, with nothing to change, and the route refuses them',async({page})=>{
 // #1826, #3701: Routines is an item of the rail's More, and pressing it opens Settings on its section.
 await signIn(page,'reviewer@example.com','/c/pq-learning/home');
 await openMore(page);
 await page.getByRole('menu',{name:'More sections'}).getByRole('menuitem',{name:'Routines'}).click();
 await expect(page).toHaveURL(/\/c\/pq-learning\/settings\?section=routines$/);
 const overlay=section(page);
 await expect(overlay.getByRole('heading',{name:'Routines',level:3})).toBeVisible();
 await expect(row(page,'Ads summary')).toBeVisible();
 await expect(row(page,'Ads summary').locator('.panel-row__meta')).toHaveText('On');
 await openedRow(row(page,'Ads summary'));
 await expect(overlay.getByRole('switch')).toHaveCount(0);
 await expect(overlay.getByRole('button',{name:/Run|Change|Add a routine|Edit/})).toHaveCount(0);
 // Settings are a page (#3812): Back returns to the page the entry was pressed from.
 await page.goBack();
 await expect(page.locator('.sov-root')).toHaveCount(0);
 await expect(page).toHaveURL(/\/c\/pq-learning\/home$/);
 const refused=await page.request.post('/api/agent-routines',{data:{company,agent:ads,action:'pause',routine:'bb00000000b1'}});
 expect(refused.status()).toBe(403);
 expect(fake.settings.cron.get(own(ads))![0].state).toBe('scheduled');
 // Nor its text, its model or its Skills (#1258), and what it may be given is not read for them.
 for(const data of [{action:'edit',prompt:'Mine now',name:'Mine'},{action:'model',model:'anthropic/claude-haiku'},{action:'skills',skills:['meta-ads']}])
  expect((await page.request.post('/api/agent-routines',{data:{company,agent:ads,routine:'bb00000000b1',...data}})).status(),data.action).toBe(403);
 expect((await page.request.get(`/api/agent-routines/choices?company=${company}&agent=${ads}`)).status()).toBe(403);
 expect(fake.settings.cron.get(own(ads))![0]).toMatchObject({name:'Ads summary',model:null,skills:[]});
 // A Viewer is not shown the Company's sections at all: the address opens their first section instead.
 await page.context().clearCookies();
 await signIn(page,'viewer@example.com','/c/pq-learning/settings?section=routines');
 await expect(section(page).getByRole('heading',{name:'Routines',level:3})).toHaveCount(0);
 // Nor is the rail's More entry (#3701), which opens the section a Viewer may not read (#1826).
 await page.goto('/c/pq-learning/chats');
 await openMore(page);
 const more=page.getByRole('menu',{name:'More sections'});
 await expect(more.getByRole('menuitem',{name:'Activity log'})).toBeVisible();
 await expect(more.getByRole('menuitem',{name:'Routines'})).toHaveCount(0);
});

test('a Routine asked for in the main Agent\'s chat is made in its own profile and shows in Routines',async({page})=>{
 test.setTimeout(90000);
 // The Engine's own scheduling tool, as a Turn calls it (#1511): the job is made in the profile of the session the Turn
 // runs on, as tools/cronjob_tools.py makes it in the calling profile.
 fake.settings.chat.tools.set('cronjob_manage',{run:(args:{name:string,prompt:string,schedule:string},{live}:{live:string})=>{
  const home=String(fake.settings.chat.live.get(live)?.profile);
  const made=job('cc00000000c1',args.name,args.schedule,{prompt:args.prompt,origin:{platform:'tui'}});
  fake.settings.cron.set(home,[...(fake.settings.cron.get(home)??[]),made]);
  return {success:true,job_id:made.id,name:made.name,schedule:args.schedule};
 }});
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  const text='Send me the new leads every day at 7';
  await page.locator('.sidebar').getByRole('link',{name:'New chat',exact:true}).click();
  await page.getByLabel('Message',{exact:true}).fill(`${text}\nCALL cronjob_manage {"action":"create","name":"Lead summary","prompt":"Send me the new leads","schedule":"0 7 * * *"}\nREPLY Lead summary is set for 7.`);
  await page.getByLabel('Message',{exact:true}).press('Enter');
  await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toContainText('Lead summary is set for 7.',{timeout:30000});
  // The Turn called the Engine's scheduling tool, and the job is in Lead's own profile alone.
  expect(fake.settings.cron.get(profile)!.map(each=>each.name)).toEqual(['Morning brief','Lead summary']);
  expect(fake.settings.cron.get(own(ads))!.map(each=>each.name)).not.toContain('Lead summary');
  await page.goto('/c/pq-learning/settings?section=routines');
  await expect(row(page,'Lead summary').locator('.panel-row__d')).toHaveText('Every day · 7:00 AM');
  await expect(section(page).locator('.dp-sec .dp-label').first()).toHaveText(/Lead\s*2/);
 } finally { fake.settings.chat.tools.delete('cronjob_manage'); }
});

// #1258: the Owner edits a Routine's text and name, gives it a model of those the Company may use on Ads and a Skill Ads
// has, and puts both back on the Agent's own: each is written to the Engine's job, read back and shown, the next run
// uses it, and each is one row of the log. A change the Engine answers without shows as not kept; a model or a Skill Ads
// cannot use is refused by the route.
test('the Owner edits a Routine\'s text, gives it its own model and Skills and puts them back, each kept by the Engine and logged',async({page})=>{
 // The Company's shared space, where the Engine lists the models its Providers give (lib/provider-models.mjs).
 await giveSharedSpace(fake,company,{provider:'anthropic',model:'claude-sonnet'});
 fake.settings.defaultCredentials.anthropic='claude-token-playwright-routines-1258';
 fake.settings.subscriptionModels.anthropic=['claude-sonnet','claude-haiku'];
 Object.assign(fake.settings.profiles.get(own(ads))!,{provider:'anthropic',model:'claude-sonnet'});
 fake.settings.skills.set(own(ads),new Map([['meta-ads','---\nname: meta-ads\ndescription: Reads the Meta ads account.\n---\n\nRead the account.\n']]));
 const job=()=>fake.settings.cron.get(own(ads))!.find(each=>each.id==='bb00000000b1')!;
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=routines');
 const ad=await openedRow(row(page,'Ads summary'));
 await ad.getByRole('button',{name:'Edit “Ads summary”'}).click();
 await expect(ad.getByLabel('Model')).toBeVisible();
 await expect(ad.getByLabel('Model').locator('option')).toHaveText(['The agent’s model (anthropic/claude-sonnet)','claude-sonnet','claude-haiku']);
 await ad.getByLabel('Name').fill('Weekly ads');
 await ad.getByLabel('What to do').fill('Send me the weekly ads report');
 await ad.getByLabel('Model').selectOption('anthropic/claude-haiku');
 await ad.getByRole('checkbox',{name:/meta-ads/}).check();
 await ad.getByRole('button',{name:'Save'}).click();
 const weekly=row(page,'Weekly ads');
 await expect(weekly.locator('.rt-uses > span')).toHaveText(['Model: anthropic/claude-haiku','Skills: meta-ads']);
 await expect(page.locator('.toast')).toContainText('Saved “Weekly ads”');
 expect(job()).toMatchObject({name:'Weekly ads',prompt:'Send me the weekly ads report',model:'claude-haiku',provider:'anthropic',skills:['meta-ads']});
 // Its next run uses its new text, its model and its Skill.
 await weekly.getByRole('button',{name:'Run “Weekly ads” now'}).click();
 await expect(page.locator('.toast')).toContainText('“Weekly ads” started');
 expect(fake.settings.cronRunsUsed.at(-1)).toMatchObject({id:'bb00000000b1',prompt:'Send me the weekly ads report',model:'claude-haiku',provider:'anthropic',skills:['meta-ads']});

 // Back on the Agent's model and Skills: the job holds none, and the run uses the Agent's.
 await weekly.getByRole('button',{name:'Edit “Weekly ads”'}).click();
 await expect(weekly.getByLabel('Model')).toHaveValue('anthropic/claude-haiku');
 await weekly.getByLabel('Model').selectOption({label:'The agent’s model (anthropic/claude-sonnet)'});
 await weekly.getByRole('checkbox',{name:/meta-ads/}).uncheck();
 await weekly.getByRole('button',{name:'Save'}).click();
 await expect(weekly.locator('.rt-uses')).toHaveCount(0);
 expect(job()).toMatchObject({model:null,provider:null,skills:[]});
 await weekly.getByRole('button',{name:'Run “Weekly ads” now'}).click();
 await expect.poll(()=>fake.settings.cronRunsUsed.at(-1)?.model).toBe('claude-sonnet');
 expect(fake.settings.cronRunsUsed.at(-1)!.skills).toEqual([]);

 // An Engine that answers without the change: not kept, said in words, and the row shows what it holds.
 fake.settings.cronDrops.add('model'); fake.settings.cronDrops.add('provider');
 await weekly.getByRole('button',{name:'Edit “Weekly ads”'}).click();
 await weekly.getByLabel('Model').selectOption('anthropic/claude-haiku');
 await weekly.getByRole('button',{name:'Save'}).click();
 await expect(weekly.getByRole('alert')).toHaveText('Not kept: the Engine answered without this change, so the routine shows what it holds.');
 await expect(weekly.locator('.rt-uses')).toHaveCount(0);
 fake.settings.cronDrops.clear();
 await weekly.getByRole('button',{name:'Cancel'}).click();

 // A model the Company does not offer Ads and a Skill Ads does not have are refused, and nothing is written.
 const model=await page.request.post('/api/agent-routines',{data:{company,agent:ads,action:'model',routine:'bb00000000b1',model:'anthropic/claude-opus'}});
 expect([model.status(),(await model.json()).error]).toEqual([400,'routineModelNotOffered']);
 const skill=await page.request.post('/api/agent-routines',{data:{company,agent:ads,action:'skills',routine:'bb00000000b1',skills:['seo-audit']}});
 expect([skill.status(),(await skill.json()).error]).toEqual([400,'routineSkillUnknown']);
 expect(job()).toMatchObject({model:null,skills:[]});

 // Each change is one row of the log naming the Owner, Ads, the Routine and what changed.
 const omar='20000000-0000-0000-0000-000000000001';
 const change=expect.stringMatching(/^[0-9a-f-]{36}$/);
 expect(await logRows('routine_text_changed')).toEqual([{actor_id:omar,agent_id:ads,details:{agent_name:'Ads',routine:'Weekly ads',new:'name text',change,routine_id:'bb00000000b1'}}]);
 expect(await logRows('routine_model_changed')).toEqual([{actor_id:omar,agent_id:ads,details:{agent_name:'Ads',routine:'Weekly ads',new:'anthropic/claude-haiku',change,routine_id:'bb00000000b1'}},
  {actor_id:omar,agent_id:ads,details:{agent_name:'Ads',routine:'Weekly ads',change,routine_id:'bb00000000b1'}}]);
 expect(await logRows('routine_skills_changed')).toEqual([{actor_id:omar,agent_id:ads,details:{agent_name:'Ads',routine:'Weekly ads',new:'meta-ads',change,routine_id:'bb00000000b1'}},
  {actor_id:omar,agent_id:ads,details:{agent_name:'Ads',routine:'Weekly ads',change,routine_id:'bb00000000b1'}}]);
 await page.goto('/c/pq-learning/log');
 await expect(page.getByText('changed the model of a routine of Ads').first()).toBeVisible();
});

// #1825: a Routine's run opens from its last result as its steps and final text, drawn by the Conversation's own steps
// list; the page and its API refuse a Member who does not see the Agent and a session that is not a run of that Agent's
// own job.
test('a Routine\'s run opens with its steps and final text, and another Agent\'s run or one that is not a run is refused',async({page})=>{
 // Two jobs, each with one stubbed run in the fake Engine: Ads' run opens, Lead's is hidden from the reviewer.
 const started=Math.floor(Date.now()/1000)-600;
 const recap='dd00000000d1';
 const owned=`cron_${recap}_${started*1000}`;
 fake.settings.cron.get(own(ads))!.push(job(recap,'Weekly recap','0 9 * * 1',{last_run_at:new Date(started*1000).toISOString(),last_status:'ok'}));
 fake.settings.sessions.set(owned,{profile:own(ads),started_at:started,ended_at:started+2,messages:[
  {role:'user',content:'Write the weekly recap.',timestamp:started},
  {role:'assistant',content:'',tool_calls:[{id:'call_1',type:'function',function:{name:'web_search',arguments:'{"query":"weekly leads"}'}}],finish_reason:'tool_calls',timestamp:started+1},
  {role:'tool',tool_call_id:'call_1',content:'{"success":true,"results":[]}',timestamp:started+1.5},
  {role:'assistant',content:'Spend 806 EGP, 22 leads.',timestamp:started+2},
 ]});
 const brief='ee00000000e1'; const leadRun=`cron_${brief}_${started*1000}`;
 fake.settings.cron.get(profile)!.push(job(brief,'Lead brief','0 8 * * *',{last_run_at:new Date(started*1000).toISOString(),last_status:'ok'}));
 fake.settings.sessions.set(leadRun,{profile,started_at:started,ended_at:started+2,messages:[
  {role:'user',content:'Write the team brief.',timestamp:started},
  {role:'assistant',content:'The team is ready.',timestamp:started+2},
 ]});

 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=routines');
 const recapRow=await openedRow(row(page,'Weekly recap'));
 await expect(recapRow.getByText('Spend 806 EGP, 22 leads.')).toBeVisible();
 const open=recapRow.getByRole('link',{name:'Open the run'});
 await expect(open).toHaveAttribute('href',`/c/pq-learning/routines/${ads}/runs/${owned}?routine=${recap}`);
 await open.click();
 await expect(page).toHaveURL(new RegExp(`/c/pq-learning/routines/${ads}/runs/${owned}\\?routine=${recap}$`));
 await expect(page.getByRole('main').getByRole('heading',{name:'“Weekly recap” · a run'})).toBeVisible();
 await expect(page.getByText('Write the weekly recap.',{exact:true})).toBeVisible();
 await expect(page.getByText('Spend 806 EGP, 22 leads.')).toBeVisible();
 // The line of its work is drawn as a chat draws it: words, with no box of a button (#5660).
 const work=page.getByRole('button',{name:'Searched the web'});
 await expect(work).toHaveCSS('border-top-width','0px');
 await expect(work).toHaveCSS('font-weight','400');
 await work.click();
 await expect(page.getByRole('main').locator('.step')).toHaveText('Searched the web weekly leads');
 // The run leads to a chat about it (#5155): the result is quoted in a new Conversation's box, the caret after it, unsent.
 const sent=fake.settings.runs.length;
 await page.getByRole('main').getByRole('link',{name:'Ask about it'}).click();
 await expect(page).toHaveURL(new RegExp(`/c/pq-learning/chat/${ads}$`));
 const box=page.getByLabel('Message',{exact:true});
 await expect(box).toHaveValue(/^From your Routine “Weekly recap”, .+:\n\n> Spend 806 EGP, 22 leads\.\n\n$/);
 await expect(box).toBeFocused();
 expect(await box.evaluate((field:HTMLTextAreaElement)=>field.selectionStart===field.value.length)).toBe(true);
 expect(fake.settings.runs.length,'nothing is sent').toBe(sent);
 // An Owner opening a run that is not one of Ads' jobs, or one of another Agent's, is no page of theirs.
 expect((await page.goto(`/c/pq-learning/routines/${ads}/runs/cron_notarun_1?routine=${recap}`))!.status()).toBe(404);
 await expect(page.getByRole('heading',{name:'Page not found'})).toBeVisible();
 expect((await page.goto(`/c/pq-learning/routines/${ads}/runs/${leadRun}?routine=${recap}`))!.status()).toBe(404);
 expect((await page.request.get(`/api/agent-routines?company=${company}&agent=${ads}&run=${leadRun}&routine=${recap}`)).status()).toBe(404);
 // A session of Ads' job named with Lead's job is not one of that job's runs either.
 expect((await page.request.get(`/api/agent-routines?company=${company}&agent=${ads}&run=${owned}&routine=${brief}`)).status()).toBe(404);
 // A Member who does not see Ads is not shown its run, and its API answers so too: the reviewer is shown Ads by the
 // seed's grant, which is taken away here.
 const reviewer='20000000-0000-0000-0000-000000000003';
 await query(`delete from public.member_agent_access where company_id='${company}' and person_id='${reviewer}' and agent_id='${ads}'`);
 await page.context().clearCookies();
 await signIn(page,'reviewer@example.com',`/c/pq-learning/routines/${ads}/runs/${owned}?routine=${recap}`);
 await expect(page.getByRole('heading',{name:'Page not found'})).toBeVisible();
 expect((await page.request.get(`/api/agent-routines?company=${company}&agent=${ads}&run=${owned}&routine=${recap}`)).status()).toBe(404);
});

// #1356: a run longer than any request. The pinned Engine answers "Run now" only when the run has ended, so the row says
// "Running" the moment it is pressed, is told the run started once the Engine lists it, follows it, and shows its last run
// when it has ended: no "That didn't work", no second press, and the run is one row of the log.
test('Run now on a long run says Running at once, follows the run to its end and is logged once',async({page})=>{
 // A run of 60 seconds, ended by the test once the row has shown it running.
 fake.settings.cronRunTakes=60000;
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/settings?section=routines');
  const brief=row(page,'Morning brief');
  const before=(await logRows('routine_run')).length; const was=fake.settings.cron.get(profile)![0].last_run_at;
  await brief.getByRole('button',{name:'Run “Morning brief” now'}).click();
  await expect(brief.getByRole('status')).toHaveText('Running…',{timeout:1000});
  await expect(page.locator('.toast')).toContainText('“Morning brief” started',{timeout:6000});
  await expect(brief.getByRole('status')).toHaveText('Running…');
  await expect(brief.getByRole('button',{name:'Run “Morning brief” now'})).toHaveCount(0);
  // Followed past a pass of its run history, still running and never said to have failed.
  await page.waitForResponse(response=>response.url().includes('/api/agent-routines?')&&response.url().includes('routine=aa00000000a1'));
  await expect(brief.getByRole('status')).toHaveText('Running…');
  await expect(brief.locator('.set-err')).toHaveCount(0);
  fake.settings.finishCronRuns();
  await expect(brief.getByRole('button',{name:'Run “Morning brief” now'})).toBeVisible({timeout:10000});
  expect(fake.settings.cron.get(profile)![0].last_run_at).not.toBe(was);
  await expect(brief.locator('.panel-row__d')).toHaveText(/^Every day · 8:00 AM · Last run (Today|Yesterday) /);
  await expect(brief.locator('.set-err')).toHaveCount(0);
  expect(fake.settings.cronRunsUsed.filter(run=>run.id==='aa00000000a1')).toHaveLength(1);
  expect(await logRows('routine_run')).toHaveLength(before+1);
 } finally { fake.settings.cronRunTakes=0; fake.settings.finishCronRuns(); }
});

// #1782: a Routine added to an Agent whose group is far down the list is found at once: the row is brought into
// view, marked by the one flash and its switch takes the focus, so it is one press away instead of a scroll and a search.
test.describe('a routine added to an Agent far down the list', () => {
 test.use({ viewport: { width: 390, height: 844 } });
 const addForAds=async(page:Page,title:string)=>{
  const overlay=section(page);
  const ads=overlay.locator('.dp-sec').filter({has:page.locator('.dp-label',{hasText:'Ads'})});
  await ads.getByRole('button',{name:'Add a routine'}).click();
  await overlay.getByLabel('What to do').fill(title);
  await overlay.getByRole('button',{name:'Add',exact:true}).click();
 };

 test('is in view, marked and focused',async({page})=>{
  // Fifteen more Tasks on the main Agent put Ads' group far below the fold at 390 wide.
  fake.settings.cron.set(profile,[...fake.settings.cron.get(profile)!,...Array.from({length:15},(_,index)=>job(`ab00000000${String(index).padStart(2,'0')}`,`Filler ${index}`,'0 7 * * *',{enabled:false,state:'paused',next_run_at:null}))]);
  await signIn(page,'omar@example.com','/c/pq-learning/settings?section=routines');
  await addForAds(page,'Send me the cost per lead');
  const added=row(page,'Send me the cost per lead');
  await expect(added).toHaveClass(/is-flash/);
  await expect(added).toBeInViewport();
  await expect(added.getByRole('switch',{name:'Send me the cost per lead',exact:true})).toBeFocused();
 });

 test('with reduced motion is in view, still marked and nothing animates',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await signIn(page,'omar@example.com','/c/pq-learning/settings?section=routines');
  await addForAds(page,'Send me the cost per lead too');
  const added=row(page,'Send me the cost per lead too');
  await expect(added).toHaveClass(/is-flash/);
  const drawn=await added.evaluate(element=>{ const css=getComputedStyle(element); return {animation:css.animationName,background:css.backgroundColor}; });
  expect(drawn.animation).toBe('none');
  expect(drawn.background).not.toBe('rgba(0, 0, 0, 0)');
  await expect(added).toBeInViewport();
  await expect(added.getByRole('switch',{name:'Send me the cost per lead too',exact:true})).toBeFocused();
 });
});
