import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { laneHermes } from './lane-hermes';
import { laneEngineRecords } from './spec-engine-records';
import { signIn } from './sign-in';
import { lane, workdirOf } from './lane.mjs';
import { switchGoodMornings } from '../lib/good-morning-switch.mjs';
import { workerPasses } from './server-time';
import {openedRow} from './opened-row';

// #1030 (spec #1017): Good morning is a Routine of the main Agent with "send the result to the team chat" on, and its own
// machinery is gone. An install the release before made holds the job on the main Agent's profile, marked at the head
// of its prompt and delivering to the job's own record; the first start after the update turns the switch on, once, and
// the job keeps its time. Its run then lands in the main Agent's team chat and opens no Conversation for any Member; it
// is listed, paused, resumed, re-timed and deleted among that Agent's Routines; a Company made after the update has none.
// RS Learning: Owner (omar@), Manager (manager@); Mona is the main Agent, on its own profile. The Engine is the fake.
const company='10000000-0000-0000-0000-000000000001';
const profileOf=(id:string)=>`ag-${id.replaceAll('-','')}`;
const mona=randomUUID();
const morning='ee00000000e1';
let fake:Awaited<ReturnType<typeof laneHermes>>;
const tomorrowAt=(clock:string)=>`${new Date(Date.now()+864e5).toISOString().slice(0,10)}T${clock}:00.000Z`;
// The job as the release before made it (lib/agent-morning.mjs, #182): its marker line, a daily time, delivered locally.
const morningJob=()=>({id:morning,name:'Good morning',prompt:'[gtmworks: good morning]\nWrite the morning summary for the team: what is waiting on people today and what ran overnight.',
 skills:[],skill:null,schedule:{kind:'cron',expr:'30 8 * * *',display:'30 8 * * *'},schedule_display:'30 8 * * *',repeat:{times:null,completed:0},enabled:true,state:'scheduled',
 paused_at:null,paused_reason:null,created_at:'2026-11-20T08:00:00Z',next_run_at:tomorrowAt('06:30'),last_run_at:null,last_status:null,last_error:null,deliver:'local',origin:null,timezone:'Africa/Cairo'});
const job=()=>fake.settings.cron.get(profileOf(mona))?.find(each=>each.id===morning);
const chat=()=>fake.settings.botChats.get(profileOf(mona));
// The worker's own client, on this lane's database, as the first start after the update runs it.
const service=async()=>{
 const env=(await promisify(execFile)('npx',['--no-install','supabase','status','-o','env',...(lane?['--workdir',workdirOf(lane)]:[])],{encoding:'utf8',timeout:30000})).stdout;
 const value=(name:string)=>env.match(new RegExp(`^${name}="(.*)"$`,'m'))![1];
 return createClient(value('API_URL'),value('SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
};
const conversations=async()=>(await laneRowsAsync<{n:number}>(`select count(*)::int as n from public.conversations where company_id='${company}'`))[0].n;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 laneEngineRecords();
 fake=await laneHermes();
 fake.settings.profiles.set(profileOf(mona),{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.cron.set(profileOf(mona),[morningJob()]);
 fake.settings.reply=(input:string)=>input.startsWith('[Cronjob "')?'Thanks, I will follow the two leads first.':'Got it.';
 await laneRunAsync(`update public.people set language='en' where id::text like '20000000%'`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await laneRunAsync(`do $$ begin
   set local session_replication_role=replica;
   update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${mona}','${company}','${randomUUID()}','Mona',true,'${profileOf(mona)}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-${company.replaceAll('-','')}',true)
    on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
   insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${mona}','${company}',true);
   set local session_replication_role=origin;
   -- The Company was there at the update, so the update left it one switch to do (the seed is laid after the migrations).
   insert into public.good_morning_switches(company_id) values ('${company}') on conflict (company_id) do update set done_at=null;
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

const settings=(page:Page)=>page.getByRole('main',{name:'Settings'});
const morningRow=(page:Page)=>settings(page).locator('.rt-row').filter({hasText:'Good morning'});

test('the first start after the update turns the job\'s team chat switch on and keeps its time; a second start changes nothing',async()=>{
 expect(chat(),'no team chat yet').toBeUndefined();
 expect(await switchGoodMornings(await service())).toEqual({switched:1,kept:0,none:0,pending:0});
 expect([job()!.deliver,job()!.schedule.expr,job()!.timezone,job()!.state]).toEqual(['bot-chat','30 8 * * *','Africa/Cairo','scheduled']);
 expect(chat()?.title,'the main Agent\'s team chat, made for it to deliver into').toBe('Bot Chat');
 expect(await laneRowsAsync(`select done_at is not null as done from public.good_morning_switches where company_id='${company}'`)).toEqual([{done:true}]);
 const before=JSON.stringify(job());
 expect(await switchGoodMornings(await service())).toEqual({switched:0,kept:0,none:0,pending:0});
 expect(JSON.stringify(job())).toBe(before);
});

test('its run lands in the main Agent\'s team chat with the Agent\'s answer, and opens no Conversation for any Member',async({page})=>{
 test.setTimeout(120000);
 const before=await conversations();
 fake.settings.cronReply='Good morning, team. Two leads wait on a reply today.';
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${mona}`);
 const ran=await page.request.post('/api/agent-routines',{data:{company,agent:mona,action:'run',routine:morning}});
 expect(ran.status()).toBe(200);
 await page.reload();
 const result=page.locator('.msg[data-author=agent][data-kind=routine]');
 await expect(result).toHaveCount(1);
 await expect(result.locator('.sender')).toContainText('Result of “Good morning”');
 await expect(result.locator('.bubble')).toHaveText('Good morning, team. Two leads wait on a reply today.');
 await expect(page.locator('.msg[data-author=agent]').last().locator('.bubble')).toHaveText('Thanks, I will follow the two leads first.');
 // The worker has no Good morning loop any more: two passes of each of its loops later still no Conversation was made,
 // and nothing was copied.
 await workerPasses();
 expect(await conversations()).toBe(before);
});

test('it is listed among the main Agent\'s Routines and paused, resumed, re-timed and deleted there; the main Agent\'s page has no row of it',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=routines');
 const row=await openedRow(morningRow(page));
 await expect(row.getByRole('switch',{name:'Send the result of “Good morning” to the team chat'})).toHaveAttribute('aria-checked','true');
 await expect(row.locator('.panel-row__d')).toHaveText(/^Every day · 8:30 AM/);
 await row.getByRole('switch',{name:'Good morning',exact:true}).click();
 await expect(row.getByRole('switch',{name:'Good morning',exact:true})).toHaveAttribute('aria-checked','false');
 expect(job()!.state).toBe('paused');
 await row.getByRole('switch',{name:'Good morning',exact:true}).click();
 await expect(row.getByRole('switch',{name:'Good morning',exact:true})).toHaveAttribute('aria-checked','true');
 expect(job()!.state).toBe('scheduled');
 await row.getByRole('button',{name:'Change when “Good morning” runs'}).click();
 await row.getByLabel('Time').fill('09:15');
 await row.getByRole('button',{name:'Save'}).click();
 await expect(row.locator('.panel-row__d')).toHaveText(/^Every day · 9:15 AM/);
 expect(job()!.schedule.expr).toBe('15 9 * * *');
 // The main Agent's own page names no Good morning.
 await page.goto(`/c/rs-learning/agents/${mona}/settings`);
 await expect(page.getByRole('main').locator('#set-desc, #set-name, #set-name-val').first()).toBeVisible();
 await expect(page.getByRole('main').locator('#set-checkin')).toHaveCount(0);
 await expect(page.getByRole('main').getByText('Good morning',{exact:true})).toHaveCount(0);
 await page.goto('/c/rs-learning/settings?section=routines');
 await openedRow(morningRow(page));
 await morningRow(page).getByRole('button',{name:'Change when “Good morning” runs'}).click();
 await morningRow(page).getByRole('button',{name:'Delete “Good morning”'}).click();
 await expect(morningRow(page)).toHaveCount(0);
 expect(job()).toBeUndefined();
 expect((await laneRowsAsync<{action:string}>(`select action from public.company_log where company_id='${company}' and details->>'routine'='Good morning' and action like 'routine_%' order by id`)).map(entry=>entry.action))
  .toEqual(['routine_run','routine_paused','routine_resumed','routine_changed','routine_deleted']);
});

test('a Company made after the update has no Good morning job and no switch to do',async()=>{
 const made=randomUUID();
 await laneRunAsync(`do $$ declare engine uuid; begin
  insert into public.company_engines(address,key_encrypted) values ('http://127.0.0.1:8642','seed') returning id into engine;
  insert into public.companies(id,slug,name,engine_id) values ('${made}','gm-after-${made.slice(0,8)}','After the update',engine);
 end $$;`);
 expect((await laneRowsAsync<{n:number}>(`select count(*)::int as n from public.good_morning_switches where company_id='${made}'`))[0].n).toBe(0);
 expect([...fake.settings.cron.values()].flat().filter(each=>String(each.prompt).startsWith('[gtmworks: good morning]'))).toEqual([]);
});
