import { test, expect, freshSeed } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { execFileSync } from 'node:child_process';
import { signIn } from './sign-in';

// #929 (spec #926): the rule record and the approval of a lesson are gone. A person tells an Agent what to remember and
// the Agent keeps it in its own memory; what the whole team shares is written in Company knowledge. RS Learning's
// database is given what a previous release left: two rules Ads was told, one Contributor's rule waiting as a learning
// suggestion with its item in "Waiting on you" for Omar, and the log rows they wrote, all written straight into it. The
// table stays, unread: Ads's page has no Rules list, Learning shows no rule or lesson (and no learning mode since #1483), "Waiting on
// you" neither lists nor counts the suggestion, and since #1093 the database does not either, and the log rows read in
// words.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const reviewer='20000000-0000-0000-0000-000000000003';
const id=(n:number)=>`67000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const [connection,ads,told,suggested,conversation]=[1,2,3,4,6].map(id);
const rule='من دلوقتي ما تبعتش حاجة للعميل من غير ما أشوفها';
const later='From now on, answer every comment within the day';
const suggestion='Every Saudi ad is written in a light Saudi dialect';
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
  insert into public.hermes_agents(id,company_id,connection_id,name,profile) values ('${ads}','${company}','${connection}','Ads','rules-ads');
  insert into public.member_agent_access(company_id,person_id,agent_id) select company_id,person_id,'${ads}' from public.members where company_id='${company}' and removed_at is null and role<>'owner';
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('${conversation}','${company}','${omar}','${ads}','Ads');
  insert into public.agent_rules(id,company_id,agent_id,body,said_by,said_at,conversation_id,run_id,call_id) values
   ('${told}','${company}','${ads}','${rule}','${omar}',now()-interval '2 minutes','${conversation}','rule-run-1','call-0'),
   ('${id(5)}','${company}','${ads}','${later}','${omar}',now()-interval '1 minute','${conversation}','rule-run-2','call-0');
  insert into public.agent_rules(id,company_id,agent_id,body,said_by,said_at,conversation_id,run_id,call_id,suggestion) values
   ('${suggested}','${company}','${ads}','${suggestion}','${reviewer}',now(),'${conversation}','rule-run-3','call-0','pending');
  insert into public.waiting_items(company_id,person_id,kind,title,body,asked_by,agent_rule_id) values ('${company}','${omar}','rule_suggestion','${suggestion}','Ads','مراجع','${suggested}');
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at) values
   ('${company}','${omar}','person','Omar','agent','${ads}','agent_rule_saved',jsonb_build_object('agent_name','Ads','rule','${rule}'),'hermes_agent_audit',929001,now()),
   ('${company}','${omar}','person','Omar','agent','${ads}','agent_rule_approved',jsonb_build_object('agent_name','Ads','rule','${suggestion}','taught_by','مراجع'),'hermes_agent_audit',929002,now());
 end $$;`);
});

test('an Agent\'s page has no Rules list, though the database holds its rules',async({page})=>{
 expect(rows(`select count(*)::int as n from public.agent_rules where agent_id='${ads}'`)).toEqual([{n:3}]);
 for(const email of ['omar@example.com','manager@example.com','reviewer@example.com']) {
  await signIn(page,email,`/c/rs-learning/settings?agent=${ads}`);
  await expect(page.locator('#sov-agent-panel')).toBeVisible();
  await expect(page.locator('#set-h-how')).toBeVisible();
  await expect(page.locator('.sov-rules, .rl-row, #rl-h')).toHaveCount(0);
  await expect(page.getByText(/Rules it was told|قواعد اتقالتله/)).toHaveCount(0);
  for(const body of [rule,later,suggestion]) await expect(page.getByText(body)).toHaveCount(0);
  await expect(page.getByRole('button',{name:/^Remove the rule/})).toHaveCount(0);
  await page.context().clearCookies();
 }
});

test('Learning shows nothing about rules or lessons',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=learning');
 await expect(page.getByRole('dialog',{name:'Settings'}).getByRole('heading',{name:'Learning',exact:true})).toBeVisible();
 await expect(page.locator('#ln-h-rules')).toBeVisible();
 for(const gone of ['A rule it was told','Lessons for the whole company','Forget this','Bring it back',rule,later,suggestion]) await expect(page.getByText(gone)).toHaveCount(0);
 await expect(page.locator('#ln-h-lessons, .ln-rule-act')).toHaveCount(0);
 // No waiting badge beside Learning in Settings' list, though a suggestion is still in the database.
 await expect(page.locator('#sov-nav-learning .sov-count')).toHaveCount(0);
});

test('a lesson suggestion written straight into the database is neither listed nor counted in Waiting on you',async({page})=>{
 // The database no longer returns it to Omar: the suggestion left "Waiting on you" (#1093).
 expect(waitingKinds()).not.toContain('rule_suggestion');
 await signIn(page,'omar@example.com','/c/rs-learning/approvals');
 const column=page.getByRole('region',{name:'Waiting on you'});
 await expect(column.getByText('Nothing waiting on you')).toBeVisible();
 // The rail's Inbox counts nothing (#3701): its name carries no count, and its badge is not drawn.
 await expect(page.locator('.shell-rail').getByRole('link',{name:'Inbox',exact:true})).toBeVisible();
 await expect(page.locator('.shell-rail .rail-badge')).toBeHidden();
 await expect(page.locator('[data-kind="rule_suggestion"]')).toHaveCount(0);
 await expect(page.getByText(suggestion)).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Make it team-wide'})).toHaveCount(0);
 const sidebar=await (await page.request.get(`/api/sidebar?company=${company}`)).json() as {approvals:number};
 expect(sidebar.approvals,'the sidebar\'s count').toBe(0);
 await page.goto('/c/rs-learning/numbers');
 await expect(page.locator('main')).toBeVisible();
 await expect(page.getByText(suggestion)).toHaveCount(0);
});

test('the Activity log still reads the rows already written about a rule and a lesson',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/log');
 await expect(page.locator('.lg-body').filter({hasText:'saved a new rule for Ads'})).toHaveCount(1);
 await expect(page.locator('.lg-body').filter({hasText:'approved what مراجع taught Ads'})).toHaveCount(1);
});
