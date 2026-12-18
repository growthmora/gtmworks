import { test, expect, freshSeed } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';

// #1059 (spec #1054): gtmworks's own cards are gone, and the table that held them is off. A Conversation's Run carries no
// tool of gtmworks's, and a Conversation draws only the Engine's own question and permission request, from the Run's live
// turn. A card of a stored kind, written straight into the database, waits on nobody: "Waiting on you" neither lists nor
// counts it, in the column, in the sidebar's poll or on Numbers, and since #1093 the database answers none of them either.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const ads=randomUUID();
const conversations={question:randomUUID(),hand:randomUUID(),permission:randomUUID()};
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
  insert into public.hermes_agents(id,company_id,connection_id,name,profile) values ('${ads}','${company}','${randomUUID()}','Ads','stored-cards-off');
  insert into public.member_agent_access(company_id,person_id,agent_id) select company_id,person_id,'${ads}' from public.members where company_id='${company}' and removed_at is null and role<>'owner';
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values
   ('${conversations.question}','${company}','${omar}','${ads}','Ads'),
   ('${conversations.hand}','${company}','${omar}','${ads}','Ads'),
   ('${conversations.permission}','${company}','${omar}','${ads}','Ads');
 end $$;`);
});

test('a stored question, handed step and permission request, written straight into the database, are neither listed nor counted in Waiting on you',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/approvals');
 const before=await (await page.request.get(`/api/sidebar?company=${company}`)).json() as {approvals:number};
 query(`insert into public.reply_cards(company_id,conversation_id,run_id,call_id,kind,title,content,state,created_at) values
  ('${company}','${conversations.question}','stored-question','q1','question','Which tone for the launch?','{"question":"Which tone for the launch?","choices":["Warm","Direct"],"multiple":false}','open',now()),
  ('${company}','${conversations.hand}','stored-hand','h1','hand','Publish the spring post','{"app":"WordPress","line":"The draft is ready","rows":[]}','open',now()),
  ('${company}','${conversations.permission}','stored-permission','p1','permission','Publish the spring post','{"description":"Publish the spring post","command":"post","choices":["once","deny"]}','open',now())`);
 // The database no longer returns any of them to Omar: the stored kinds left "Waiting on you" (#1093).
 expect(waitingKinds().filter(kind=>['hand','permission','question'].includes(kind))).toEqual([]);
 const asked=/Which tone for the launch|Publish the spring post/;
 await page.reload();
 const column=page.getByRole('region',{name:'Waiting on you'});
 await expect(column.getByText('Nothing waiting on you')).toBeVisible();
 // The rail's Inbox counts nothing (#3701): its name carries no count, and its badge is not drawn.
 await expect(page.locator('.shell-rail').getByRole('link',{name:'Inbox',exact:true})).toBeVisible();
 await expect(page.locator('.shell-rail .rail-badge')).toBeHidden();
 for(const kind of ['question','hand','permission']) await expect(page.locator(`[data-kind="${kind}"]`)).toHaveCount(0);
 await expect(page.getByText(asked)).toHaveCount(0);
 const after=await (await page.request.get(`/api/sidebar?company=${company}`)).json() as {approvals:number};
 expect([before.approvals,after.approvals],'the sidebar\'s count').toEqual([0,0]);
 await page.goto('/c/rs-learning/numbers');
 await expect(page.locator('main')).toBeVisible();
 await expect(page.getByText(asked)).toHaveCount(0);
});
