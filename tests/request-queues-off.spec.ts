import { test, expect, freshSeed } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { execFileSync } from 'node:child_process';
import { openNavigation, signIn } from './sign-in';

// #930 (spec #926): the three request queues are gone. A Manager or a Contributor who wants an Agent, wants an Agent
// opened for them, or wants an Agent's setting changed tells an Administrator. RS Learning's database is given what a
// previous release left, written straight into it: مراجع's waiting request for a Blog Writer, their request to open Quill
// (hidden from them), Ads's proposed model change from their Conversation, the made request Reach came from with the
// look it gave Reach, and the log rows they wrote. The tables stay, unread: since #1093 waiting_list answers none of the
// three items either, and no screen lists, counts, marks or draws them; Reach keeps its look; the log rows read in words.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const reviewer='20000000-0000-0000-0000-000000000003';
const id=(n:number)=>`93000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const [lead,ads,quill,reach,talk]=[2,3,4,5,6].map(id);
// Each Agent's own Connection.
const connection=(agent:string)=>agent.replace(/^93/,'94');
const asked='I want someone to write our blog every week';
const reason='Cheaper for drafts, the same quality.';
// What waiting_list answers Omar, read as him (auth.uid() reads the claims set first).
const waitingKinds=()=>rows(`select w.kind from (select set_config('request.jwt.claims','{"sub":"${omar}","role":"authenticated"}',false) as claims) s
 cross join lateral public.waiting_list(case when s.claims is not null then '${company}'::uuid end) w order by w.kind`).map(row=>row.kind as string);

// The lane's fake Engine (#342): the seed's Companies point their board reads at it, so what waits on the reader is a
// read that answers — an empty board here — and not a read that failed, which says it does not know (#3338).
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.describe.configure({mode:'serial'});
test.afterAll(async()=>{ await fake?.close(); });
test.use({timezoneId:'UTC'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 query(`do $$ begin
  update public.people set language='en' where id='${omar}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','${connection(lead)}','Lead',true,'co-${company.replaceAll('-','')}'),
   ('${ads}','${company}','${connection(ads)}','Ads',false,'requests-ads'),
   ('${quill}','${company}','${connection(quill)}','Quill',false,'requests-quill');
  -- Every Member but the Owner sees Ads; nobody but the Owner sees Quill.
  insert into public.member_agent_access(company_id,person_id,agent_id) select company_id,person_id,'${ads}' from public.members where company_id='${company}' and removed_at is null and role<>'owner';
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('${talk}','${company}','${reviewer}','${lead}','Lead');
  insert into public.lead_agent_requests(id,company_id,conversation_id,run_id,call_id,asked_by,asked_with,agent_name,job,apps) overriding system value values
   (930001,'${company}','${talk}','request-run-1','call-0','${reviewer}','${asked}','Blog Writer','Writes the blog every week.',array['WordPress']);
  insert into public.lead_agent_requests(id,company_id,conversation_id,run_id,call_id,asked_by,asked_with,agent_name,job,apps,state,answered_by,answered_at) overriding system value values
   (930002,'${company}','${talk}','request-run-2','call-0','${reviewer}','Someone to follow up the leads','Reach','Follows up the leads.',array[]::text[],'made','${omar}',now());
  -- The look the request gave Reach before Reach was made: the Agent made from it keeps it (give_agent_look).
  insert into public.agent_looks(agent_id,company_id,request_id,auto_shape,auto_colour,auto_temperament) values ('${reach}','${company}',930002,'squircle','jade','neat');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${reach}','${company}','${connection(reach)}','Reach',false,'requests-reach');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${reviewer}','${reach}');
  insert into public.agent_access_requests(company_id,conversation_id,run_id,call_id,agent_id,asked_by,named_to,state,pressed_at) values
   ('${company}','${talk}','request-run-3','call-0','${quill}','${reviewer}','${omar}','asked',now());
  insert into public.agent_change_proposals(company_id,conversation_id,run_id,call_id,agent_id,proposed_by,asked_by,change,value,reason) values
   ('${company}','${talk}','request-run-4','call-0','${ads}','${ads}','${reviewer}','model','"openai/gpt-5-mini"'::jsonb,'${reason}');
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at) values
   ('${company}','${reviewer}','person','مراجع','agent','${lead}','agent_request_sent',jsonb_build_object('agent_name','Lead','asked_for','Blog Writer'),'hermes_agent_audit',930001,now()),
   ('${company}','${omar}','person','Omar','agent','${reach}','agent_request_made',jsonb_build_object('agent_name','Reach','asked_by','مراجع'),'hermes_agent_audit',930002,now()),
   ('${company}','${omar}','person','Omar','agent','${quill}','agent_kept_hidden',jsonb_build_object('agent_name','Quill','asked_by','مراجع'),'hermes_agent_audit',930003,now()),
   ('${company}','${ads}','agent','Ads','agent','${ads}','agent_change_proposed',jsonb_build_object('agent_name','Ads','setting','model','new','openai/gpt-5-mini'),'hermes_agent_audit',930004,now());
 end $$;`);
});

test('a request, a request to open an Agent and a change proposal written straight into the database are neither listed nor counted in Waiting on you',async({page})=>{
 // The database no longer returns them to Omar: the queue left "Waiting on you" with its feature (#1093).
 expect(waitingKinds().filter(kind=>['agent_access','agent_change','agent_request'].includes(kind))).toEqual([]);
 await signIn(page,'omar@example.com','/c/rs-learning/approvals');
 const column=page.getByRole('region',{name:'Waiting on you'});
 await expect(column.getByText('Nothing waiting on you')).toBeVisible();
 await expect(page.locator('[data-kind="agent_request"], [data-kind="agent_access"], [data-kind="agent_change"]')).toHaveCount(0);
 for(const gone of ['Blog Writer','Quill',reason]) await expect(page.locator('main').getByText(gone)).toHaveCount(0);
 for(const button of ['Make it','No','Approve','Decline']) await expect(page.getByRole('button',{name:button,exact:true})).toHaveCount(0);
 const sidebar=await (await page.request.get(`/api/sidebar?company=${company}`)).json() as {approvals:number};
 expect(sidebar.approvals,'the sidebar\'s count').toBe(0);
 await page.goto('/c/rs-learning/home');
 await expect(page.locator('main')).toBeVisible();
 for(const gone of ['Blog Writer',reason]) await expect(page.locator('main').getByText(gone)).toHaveCount(0);
});

test('Settings draws no waiting badge for a proposal, on Agents or on the Agent\'s page',async({page})=>{
 for(const email of ['omar@example.com','reviewer@example.com']) {
  await signIn(page,email,'/c/rs-learning/settings?section=agents');
  const settings=page.getByRole('dialog',{name:'Settings'});
  await expect(settings.locator('.sov-ag').first()).toBeVisible();
  await expect(settings.getByText('Proposal waiting')).toHaveCount(0);
  await expect(settings.locator('#sov-nav-agents .sov-count, .panel-row__meta--wait')).toHaveCount(0);
  await page.goto(`/c/rs-learning/settings?agent=${ads}`);
  await expect(page.locator('#sov-agent-panel')).toBeVisible();
  await expect(page.locator('.sov-pend')).toHaveCount(0);
  await expect(page.getByText(reason)).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Open the proposal'})).toHaveCount(0);
  await page.context().clearCookies();
 }
});

test('the Conversation the requests came from draws no request, access or change card',async({page})=>{
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${talk}`);
 await expect(page.getByRole('textbox',{name:'Message'})).toBeVisible();
 await expect(page.locator('[data-request], .ac-card--req, [data-kind="decided"]')).toHaveCount(0);
 await expect(page.getByRole('group',{name:/^Agent request/})).toHaveCount(0);
 // The transcript alone: Lead's Activity beside it reads the log rows about the request in words, as it should.
 const turns=page.locator('.turns');
 await expect(turns).toBeAttached();
 for(const gone of ['Blog Writer','Quill',reason]) await expect(turns.getByText(gone)).toHaveCount(0);
 for(const button of ['Ask','No, never mind']) await expect(page.getByRole('button',{name:button,exact:true})).toHaveCount(0);
});

test('an Agent\'s Look that an old request made still draws',async({page})=>{
 expect(rows(`select request_id::int as request from public.agent_looks where agent_id='${reach}'`)).toEqual([{request:930002}]);
 await signIn(page,'reviewer@example.com','/c/rs-learning/home');
 await openNavigation(page);
 const face=page.locator(`.sidebar .face[data-agent="${reach}"]`).first();
 await expect(face).toHaveAttribute('data-shape','squircle');
 await expect(face).toHaveAttribute('data-colour','jade');
 await expect(face).toHaveAttribute('data-temperament','neat');
});

test('the Activity log still reads the rows already written about a request, in words that link nowhere',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/log');
 const log=page.locator('.log-page');
 for(const line of ['asked Lead for an agent','made an agent مراجع asked for','kept an agent closed for مراجع','proposed a change to']) await expect(log).toContainText(line);
 for(const line of ['asked Lead for an agent','made an agent مراجع asked for']) await expect(page.locator('.lg-body').filter({hasText:line}).locator('a')).toHaveCount(0);
});

// #1012: only an Administrator adds an Agent (decision 0074, point 8), so no other Member is offered a way to ask for one:
// no sidebar tile, no Settings link, and Lead's chat at ?new=agent or ?new=ready is its ordinary chat.
test('a Manager and a Contributor have no way in to ask for an agent; a Viewer has none either',async({page})=>{
 for(const email of ['manager@example.com','reviewer@example.com']) {
  await signIn(page,email,'/c/rs-learning/home');
  await openNavigation(page);
  await expect(page.locator('.sidebar .agent-grid .agent-tile').first()).toBeVisible();
  await expect(page.locator('.sidebar .agent-tile--new')).toHaveCount(0);
  await expect(page.locator('.sidebar').getByText('Ask for an agent')).toHaveCount(0);
  for(const path of ['/c/rs-learning/chat?new=agent','/c/rs-learning/chat?new=ready']) {
   await page.goto(path);
   await expect(page.getByRole('textbox',{name:'Message'})).toHaveAttribute('placeholder',/^Write to /);
   await expect(page.locator('.new-hint:not([data-no-model])')).toHaveCount(0);
   await expect(page.locator('.new-hint__alt')).toHaveCount(0);
   await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await page.goto('/c/rs-learning/settings?section=agents');
  const settings=page.getByRole('dialog',{name:'Settings'});
  await expect(settings.locator('.sov-ag').first()).toBeVisible();
  await expect(settings.getByText('Ask for an agent')).toHaveCount(0);
  await expect(settings.locator('a[href$="/chat?new=agent"]')).toHaveCount(0);
  await page.context().clearCookies();
 }

 await signIn(page,'viewer@example.com','/c/rs-learning/home');
 await openNavigation(page);
 await expect(page.locator('.sidebar .agent-grid .agent-tile').first()).toBeVisible();
 await expect(page.locator('.sidebar .agent-tile--new')).toHaveCount(0);
 await page.goto('/c/rs-learning/chat?new=agent');
 await expect(page.locator('.ro-line')).toHaveText('Your account is view-only: you read without writing or approving, and you can’t ask for a new agent.');
 await expect(page.locator('.new-hint')).toHaveCount(0);
 await expect(page.getByRole('textbox',{name:'Message'})).toHaveCount(0);
 await page.goto('/c/rs-learning/settings?section=agents');
 const settings=page.getByRole('dialog',{name:'Settings'});
 await expect(settings.locator('.sov-ag').first()).toBeVisible();
 await expect(settings.getByText('Ask for an agent')).toHaveCount(0);
 await expect(settings.locator('a[href$="/chat?new=agent"]')).toHaveCount(0);
});
