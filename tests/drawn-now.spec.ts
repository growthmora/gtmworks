import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// A page the server draws says days by the server's clock, and the browser hydrates it by that same clock (lib/hydrated
// ServerNow), then moves on to its own. Before, the browser read its own clock at once: a page drawn before midnight and
// hydrated after it said "Today" on one side and the day on the other, and React reported error #418. Here the browser's
// clock is set past the server's on purpose, so each load is drawn on one day and hydrated on a later one; the fixtures
// fail a test on any error the page reports.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
const day=86_400_000;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

const clockAhead=(page:Page,by:number)=>page.clock.setFixedTime(Date.now()+by);

test('a message sent today hydrates with no error on a browser already past midnight, then says its day',async({page})=>{
 test.setTimeout(120000);
 const conversation=randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',null)`);
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 const box=page.getByLabel('Message',{exact:true});
 await box.fill('REPLY The copy.'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toContainText('The copy.',{timeout:30000});
 const sent=page.locator('.msg[data-author=person] time');
 await expect(sent).toHaveText(/^\d{1,2}:\d\d [AP]M$/);
 for(const ahead of [day,400*day]) {
  await clockAhead(page,ahead);
  await page.reload();
  // The day joins the time once hydrated, and a year later its year too.
  await expect(sent).toHaveText(ahead===day?/^[A-Z][a-z]{2} \d{1,2}(, \d{4})?, \d{1,2}:\d\d [AP]M$/:/^[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d\d [AP]M$/,{timeout:20000});
 }
});

test('the Activity log and a question left in the Inbox hydrate the same way, their day and their age moving on after',async({page})=>{
 test.setTimeout(120000);
 await laneRunAsync(`insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,action,details,source,source_id,created_at) select company_id,actor_id,actor_kind,actor_name,subject,card_id,action,details,source,990001,now() from public.company_log where company_id='${company}' limit 1`);
 await laneRunAsync(`insert into public.agent_questions(company_id,person_id,agent_id,key,question,answers,pick,reason) values ('${company}','${omar}','${agent}','drawn-now','Which split for July?','{a,b}','a','because.')`);
 await signIn(page,'omar@example.com','/c/pq-learning/log');
 const heading=page.locator('.lg-day__h').first();
 await expect(heading).toHaveText('Today');
 await clockAhead(page,day);
 await page.reload();
 await expect(heading).toHaveText('Yesterday');
 await clockAhead(page,400*day);
 await page.reload();
 await expect(heading).toHaveText(/\d{4}/);
 await clockAhead(page,400*day);
 await page.goto('/c/pq-learning/approvals');
 await expect(page.locator('.qcard__time')).toContainText(/\d{4} · 400 days/,{timeout:20000});
});
