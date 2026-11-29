import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1029 (spec #1017): a Routine can send its result to its Agent's team chat, and every Routine's row opens its last
// result. The switch is the Engine's own `deliver` setting on the job (`bot-chat` or `local`), read back from the job;
// gtmworks keeps nothing of it and nothing of a result. The fake Engine delivers a run's result into the profile's Bot Chat
// as the probe of #969 measured (tests/fake-hermes.mjs): under the Engine's wrapper, answered by the Agent; nothing for a
// silent run; a diagnostic notice for a failed one. RS Learning: Owner, Manager, Contributor (reviewer@) and Viewer.
// Mona is every Member's Agent; Quiet is not shown to the Contributor.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const people=['20000000-0000-0000-0000-000000000001',manager,'20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000004'];
const profileOf=(id:string)=>`ag-${id.replaceAll('-','')}`;
const [mona,quiet]=[randomUUID(),randomUUID()];
const brief='cc00000000c1';
let fake:Awaited<ReturnType<typeof laneHermes>>;
const tomorrowAt9=()=>`${new Date(Date.now()+864e5).toISOString().slice(0,10)}T09:00:00.000Z`;
const job=(id:string,name:string)=>({id,name,prompt:name,skills:[],skill:null,schedule:{kind:'cron',expr:'0 9 * * *',display:'0 9 * * *'},schedule_display:'0 9 * * *',
 repeat:{times:null,completed:0},enabled:true,state:'scheduled',paused_at:null,paused_reason:null,created_at:'2026-11-20T08:00:00Z',
 next_run_at:tomorrowAt9(),last_run_at:null,last_status:null,last_error:null,deliver:'local',origin:null,timezone:'UTC'});
const briefJob=()=>fake.settings.cron.get(profileOf(mona))!.find(each=>each.id===brief)!;
const chat=()=>fake.settings.botChats.get(profileOf(mona));
const chatMessages=()=>fake.settings.sessions.get(chat()!.id)?.messages??[];

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const id of [mona,quiet]) fake.settings.profiles.set(profileOf(id),{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.cron.set(profileOf(mona),[job(brief,'Leads brief')]);
 fake.settings.cron.set(profileOf(quiet),[job('dd00000000d1','Quiet check')]);
 // The Agent answers a Routine's result as the Engine hands it over, and anything else plainly.
 fake.settings.reply=(input:string)=>input.startsWith('[Cronjob "')?'Noted: I will call the three leads today.':'Got it.';
 query(`update public.people set language='en' where id in (${people.map(id=>`'${id}'`).join(',')})`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  query(`do $$ begin
   set local session_replication_role=replica;
   update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
   insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
    ('${mona}','${company}','${randomUUID()}','Mona','Marketing',true,'${profileOf(mona)}'),
    ('${quiet}','${company}','${randomUUID()}','Quiet','Research',false,'${profileOf(quiet)}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-${company.replaceAll('-','')}',true)
    on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
   insert into public.agent_profiles(agent_id,company_id,tools_confirmed) select a,'${company}',true from unnest(array['${mona}','${quiet}']::uuid[]) a;
   set local session_replication_role=origin;
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{ fake.settings.cronOutcome='ok'; });

const settings=(page:Page)=>page.getByRole('dialog',{name:'Settings'});
const row=(page:Page,title:string)=>settings(page).locator('.rt-row').filter({hasText:title});
const chatSwitch=(page:Page)=>row(page,'Leads brief').getByRole('switch',{name:'Send the result of “Leads brief” to the team chat'});
const run=async(page:Page)=>{
 const ran=await page.request.post('/api/agent-routines',{data:{company,agent:mona,action:'run',routine:brief}});
 expect(ran.status()).toBe(200);
};

test('a Manager turns the switch on: the team chat is made, the job delivers to it, and it reads on after a reload; a Contributor cannot change it',async({page})=>{
 test.setTimeout(120000);
 expect(chat(),'no team chat yet').toBeUndefined();
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=routines');
 await expect(chatSwitch(page)).toHaveAttribute('aria-checked','false');
 // The line under it says what it costs: the Agent answers each result.
 await expect(row(page,'Leads brief').locator('.rt-chat__d')).toHaveText('Mona answers each result in the chat, which is one more reply for each run.');
 await chatSwitch(page).click();
 await expect(chatSwitch(page)).toHaveAttribute('aria-checked','true');
 // The Engine's own setting on the job, and the Agent's team chat made for it to deliver into.
 expect(briefJob().deliver).toBe('bot-chat');
 expect(chat()?.title).toBe('Bot Chat');
 await page.reload();
 await expect(chatSwitch(page)).toHaveAttribute('aria-checked','true');
 // Logged as a Routine change is, as the Manager's.
 expect(rows(`select actor_id,details->>'routine' as routine from public.company_log where company_id='${company}' and action='routine_team_chat_on'`)).toEqual([{actor_id:manager,routine:'Leads brief'}]);
 // Both languages: the switch and the line under it.
 query(`update public.people set language='ar' where id='${manager}'`);
 await page.goto('/c/rs-learning/settings?section=routines');
 // The Settings dialog is named in Arabic here, so the row is found on the page.
 await expect(page.getByRole('switch',{name:'ابعت نتيجة «Leads brief» لشات الفريق'})).toHaveAttribute('aria-checked','true');
 await expect(page.locator('.rt-row').filter({hasText:'Leads brief'}).locator('.rt-chat__d')).toHaveText('Mona بيرد على كل نتيجة في الشات، يعني رد زيادة في كل مرة يشتغل فيها.');
 query(`update public.people set language='en' where id='${manager}'`);

 // A Contributor reads that it sends its result and has no switch; the route refuses the change and the job keeps it.
 await page.context().clearCookies();
 await signIn(page,'reviewer@example.com','/c/rs-learning/settings?section=routines');
 await expect(row(page,'Leads brief').locator('.rt-chat')).toHaveText('Sends its result to the team chat');
 await expect(row(page,'Leads brief').getByRole('switch')).toHaveCount(0);
 const refused=await page.request.post('/api/agent-routines',{data:{company,agent:mona,action:'deliver',routine:brief,toTeamChat:false}});
 expect(refused.status()).toBe(403);
 expect(briefJob().deliver).toBe('bot-chat');
});

test('after a run the result is in the team chat as that Routine\'s, with the Agent\'s answer under it and no wrapper; a silent run leaves nothing and a failed one says so',async({page})=>{
 test.setTimeout(120000);
 fake.settings.cronReply='Three new leads came in overnight.';
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${mona}`);
 await run(page);
 await page.reload();
 const result=page.locator('.msg[data-author=agent][data-kind=routine]');
 await expect(result).toHaveCount(1);
 await expect(result.locator('.sender')).toContainText('Result of “Leads brief”');
 await expect(result.locator('.bubble')).toHaveText('Three new leads came in overnight.');
 // The Agent's answer follows it, and the Engine's wrapper is never shown.
 await expect(page.locator('.msg[data-author=agent]').last().locator('.bubble')).toHaveText('Noted: I will call the three leads today.');
 await expect(page.locator('main')).not.toContainText('Cronjob');
 await expect(page.locator('main')).not.toContainText('scheduled job, not the user');

 // A run that chose silence leaves nothing in the chat.
 const held=chatMessages().length;
 fake.settings.cronReply='[SILENT]';
 await run(page);
 expect(chatMessages().length).toBe(held);
 await page.reload();
 await expect(result).toHaveCount(1);

 // A failed run leaves one line in plain words, and nothing of the Engine's notice.
 fake.settings.cronOutcome='error';
 await run(page);
 await page.reload();
 await expect(page.locator('.note[data-kind=routineFailed]')).toHaveText('The recurring task “Leads brief” failed, so it has no result this time.');
 await expect(page.locator('main')).not.toContainText('Cron \'Leads brief\' failed');
 await expect(page.locator('main')).not.toContainText('The model did not answer');
});

test('with the switch off a run leaves nothing in the team chat',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=routines');
 await chatSwitch(page).click();
 await expect(chatSwitch(page)).toHaveAttribute('aria-checked','false');
 expect(briefJob().deliver).toBe('local');
 expect(rows(`select count(*)::int as n from public.company_log where company_id='${company}' and action='routine_team_chat_off'`)).toEqual([{n:1}]);
 const held=chatMessages().length;
 fake.settings.cronReply='Two more leads.';
 await run(page);
 expect(chatMessages().length).toBe(held);
});

test('a Routine\'s row opens its last result for anyone shown the Agent; a silent run and a run with no text say so; a Member not shown the Agent cannot',async({page,browser})=>{
 test.setTimeout(120000);
 // The Owner runs the Routine in a page of their own; the Contributor reads its rows.
 const owner=await browser.newPage();
 await signIn(owner,'omar@example.com','/c/rs-learning/home');
 fake.settings.cronReply='Spend 806 EGP, 22 leads.';
 await run(owner);
 await signIn(page,'reviewer@example.com',`/c/rs-learning/chat/${mona}`);
 const details=page.getByRole('complementary',{name:'Details: Mona',exact:true});
 const briefRow=details.locator('#dp-routines .rt-row').filter({hasText:'Leads brief'});
 const open=briefRow.getByRole('button',{name:'Show the last result of “Leads brief”'});
 const hide=briefRow.getByRole('button',{name:'Hide the result'});
 await open.click();
 await expect(briefRow.locator('.rt-result')).toHaveAttribute('data-outcome','text');
 await expect(briefRow.locator('.rt-result__text')).toHaveText('Spend 806 EGP, 22 leads.');
 await expect(briefRow.locator('.rt-result__at')).toHaveText(/^From the run Today /);
 await hide.click();
 await expect(briefRow.locator('.rt-result')).toHaveCount(0);
 // Read from the Engine each time it is asked for, so the newest run is what it shows.
 fake.settings.cronReply='[SILENT]';
 await run(owner);
 await open.click();
 await expect(briefRow.locator('.rt-result__text')).toHaveText('The last run stayed silent: it had nothing to say.');
 await hide.click();
 fake.settings.cronReply='';
 await run(owner);
 await open.click();
 await expect(briefRow.locator('.rt-result__text')).toHaveText('The last run wrote nothing.');
 await owner.close();
 // Quiet is not shown to the Contributor: its Routine's last result is not found for them.
 const hidden=await page.request.get(`/api/agent-routines?company=${company}&agent=${quiet}&routine=dd00000000d1`);
 expect(hidden.status()).toBe(404);
});

// routine_results is the Good morning worker's older copy of every Routine's result line (#183), which #1030 removes with
// the rest of that machinery; it is the one place left out, and nothing of this ticket writes to it.
test('the database holds no delivery setting and no result',()=>{
 for(const marker of ['Three new leads came in overnight','Spend 806 EGP','bot-chat']) expect(()=>query(`do $$ declare r record; n bigint; bad text[]:='{}'; begin
  for r in select table_name,column_name from information_schema.columns where table_schema='public' and data_type in ('text','character varying','jsonb') and table_name<>'routine_results' loop
   execute format('select count(*) from public.%I where %I::text like %L',r.table_name,r.column_name,'%${marker}%') into n;
   if n>0 then bad:=bad||(r.table_name||'.'||r.column_name); end if;
  end loop;
  if cardinality(bad)>0 then raise exception '% kept in %','${marker}',bad; end if;
 end $$`),marker).not.toThrow();
});
