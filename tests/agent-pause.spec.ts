import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { pressPause } from './fake-hermes-pauses.mjs';
import { giveSharedSpace } from './shared-space';
import { chooseDoor, doorOf } from './doors';
import { signIn } from './sign-in';
import { profileConfig } from '../lib/agent-toolsets.mjs';

// #5938, ADR 0105: a Pause of a Company's Agents, or of one, as its Members meet it: who may press it and lift it, the line every
// screen shows while it stands, and what the Administrators are told when the main Agent pressed it. What a Pause holds and ends is the
// Engine's, and is tests/plugin-pause.test.mjs's, tests/plugin-pause-ends.test.mjs's and the probe's. The Engine is the fake.
const company='10000000-0000-0000-0000-000000000001', hex=company.replaceAll('-',''), main=`co-${hex}`;
const [lead,ads,copy]=[1,2,3].map(n=>`6d000000-0000-0000-0000-${String(n).padStart(12,'0')}`);
const own=(agent:string)=>`ag-${agent.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000,timezoneId:'Africa/Cairo'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const [profile,name] of [[main,'Lead'],[own(ads),'Ads'],[own(copy),'Copy']]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,
  config:profileConfig(profile),credentials:{},display_name:name,description:'Works.',description_auto:false});
 await giveSharedSpace(fake,company);
 await laneRunAsync(`do $$ begin
  set local session_replication_role=replica;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','6d000000-0000-0000-0000-000000000011','Lead',true,'${main}'),
   ('${ads}','${company}','6d000000-0000-0000-0000-000000000012','Ads',false,'${own(ads)}'),
   ('${copy}','${company}','6d000000-0000-0000-0000-000000000013','Copy',false,'${own(copy)}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${main}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.company_profile_keepers(company_id,agent_id) values ('${company}','${lead}') on conflict (company_id) do update set agent_id=excluded.agent_id;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) select a,'${company}',true from unnest(array['${ads}','${copy}']::uuid[]) a;
  insert into public.member_agent_access(company_id,person_id,agent_id) select m.company_id,m.person_id,a from public.members m,unnest(array['${ads}','${copy}']::uuid[]) a
   where m.company_id='${company}' and m.removed_at is null and m.role<>'owner';
  set local session_replication_role=origin;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const line=(page:Page)=>page.getByRole('region',{name:'Paused'});
const standing=()=>(fake.settings.pauses.get(main)?.standing??[]).map((one:{scope:string,person:string|null,reason:string})=>[one.scope,!!one.person,one.reason]);
/** The lines the Activity log holds of them, oldest first. */
const logged=()=>laneRowsAsync<{action:string,reason:string|null,who:string}>(`select action,details->>'reason' as reason,actor_name as who from public.company_log
 where company_id='${company}' and action in ('agents_paused','agents_resumed','agent_paused','agent_resumed') order by id`);
const answer=(page:Page,asked:object)=>page.request.post('/api/agent-pause',{data:{company,...asked},headers:{Origin:new URL(page.url()).origin}});

test('a Manager pauses every Agent with why, every screen says so until they lift it, and each is one line of the log',async({page})=>{
 await signIn(page,'manager@example.com','/c/pq-learning/agents');
 await expect(line(page)).toHaveCount(0);
 await page.getByRole('button',{name:'Pause every Agent'}).click();
 const asks=page.getByRole('dialog',{name:'Pause every Agent?'});
 await expect(asks).toContainText('Ads that already run go on spending.');
 await asks.getByLabel('Why').fill('The prices are wrong');
 await asks.getByRole('button',{name:'Pause every Agent'}).click();
 const said=/Every Agent is paused by .+ · .*Today.* · “The prices are wrong”/;
 await expect(line(page)).toContainText(said);
 expect(standing()).toEqual([['team',true,'The prices are wrong']]);
 for(const place of ['chat','work/kanban','log','settings']) {
  await page.goto(`/c/pq-learning/${place}`);
  await expect(line(page),place).toContainText(said);
 }
 await page.goto('/c/pq-learning/agents');
 await line(page).getByRole('button',{name:'Lift the Pause'}).click();
 await expect(line(page)).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Pause every Agent'})).toBeVisible();
 expect(standing()).toEqual([]);
 const [paused,resumed]=await logged();
 expect([paused.action,paused.reason,resumed.action,resumed.who]).toEqual(['agents_paused','The prices are wrong','agents_resumed',paused.who]);
 await page.goto('/c/pq-learning/log');
 // Its own line, not the list: the log draws a list a day, and the seed's lines are yesterday's just after midnight (#5952).
 await expect(page.locator('.lg-row').filter({hasText:'paused every Agent'})).toContainText('The prices are wrong');
});

test('an Administrator pauses one Agent on its page, the others keep their own button, and its Settings lift it',async({page})=>{
 await signIn(page,'omar@example.com',`/c/pq-learning/agents/${ads}`);
 await page.getByRole('button',{name:'Pause Ads'}).click();
 const asks=page.getByRole('dialog',{name:'Pause Ads?'});
 await expect(asks).toContainText('the other Agents go on');
 // Nothing is paused until the window is answered.
 await page.keyboard.press('Escape');
 await expect(asks).toHaveCount(0); expect(standing()).toEqual([]);
 await page.getByRole('button',{name:'Pause Ads'}).click();
 await asks.getByRole('button',{name:'Pause',exact:true}).click();
 await expect(line(page)).toContainText(/Ads is paused by/);
 expect(standing()).toEqual([[own(ads),true,'']]);
 await page.goto(`/c/pq-learning/agents/${copy}`);
 await expect(page.getByRole('button',{name:'Pause Copy'})).toBeVisible();
 await page.goto(`/c/pq-learning/agents/${ads}/settings`);
 await page.locator('#set-g-advanced').click();
 await page.locator('#danger-pause').click();
 await expect(line(page)).toHaveCount(0); expect(standing()).toEqual([]);
});

test('the main Agent\'s own Pause is an alert to the Administrators, and a Contributor and a Viewer on a phone read the line with no button',async({page,browser})=>{
 test.setTimeout(120000);
 pressPause(fake.settings,main,{act:'pause',scope:'team',reason:'Two Agents post the same ad'});
 await signIn(page,'omar@example.com','/c/pq-learning/agents');
 // The worker hears it from the Engine, and the open page from the sidebar's poll.
 await expect(line(page)).toContainText('Every Agent is paused by the main Agent itself',{timeout:40000});
 await page.locator('.top-bell').getByRole('button',{name:/^Notifications/}).click();
 await expect(page.getByRole('link',{name:/Lead paused every Agent: Two Agents post the same ad/})).toBeVisible();
 await Promise.all((['reviewer@example.com','viewer@example.com'] as const).map(async email=>{
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  await chooseDoor(context,await doorOf(page.context()));
  const phone=await context.newPage();
  try {
   await signIn(phone,email,'/c/pq-learning/agents');
   await expect(line(phone)).toContainText('“Two Agents post the same ad”');
   await expect(phone.getByRole('button',{name:/Pause/})).toHaveCount(0);
   expect(await phone.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
   for(const act of ['pause','lift']) expect((await answer(phone,{act})).status(),`${email} ${act}`).toBe(403);
  } finally { await context.close(); }
 }));
 expect(standing()).toEqual([['team',false,'Two Agents post the same ad']]);
 // The bell's window is closed by a press on the page; then the lift, by a person, ends the alert too.
 await page.keyboard.press('Escape');
 await line(page).getByRole('button',{name:'Lift the Pause'}).click();
 await expect(line(page)).toHaveCount(0);
 await expect.poll(async()=>(await laneRowsAsync<{open:number}>(`select count(*)::int as open from public.company_alerts where kind='paused' and ended_at is null`))[0].open).toBe(0);
});
