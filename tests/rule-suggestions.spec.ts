import { test, expect, freshSeed } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #25, what people see: in a team a direct Conversation says it is private, and worked alone it does not; the Owner
// approves a Contributor's suggested rule and a Manager declines the other from "Waiting on you", Settings and the
// Activity log follow both. Each Conversation is its Agent's Engine session on the lane's fake Hermes (#883). The rules
// are told through agent_save_rule on the record a previous release's Conversation Run left (no Run writes it since
// #883); the line a suggestion and its decision drew in the Conversation left with that record (spec #926 takes rules on).
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const [rsLearning,rsConsultations]=['10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002'];
const [omar,reviewer]=['20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003'];
const id=(n:number)=>`69000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const [connection,ads,theirs,elsewhere,alone,omars]=[1,2,3,4,5,6].map(id);
const profileOf=(agent:string)=>`ag-${agent.replaceAll('-','')}`;
const saudi='From now on, write every Saudi ad in a light Saudi dialect';
const emojis='From now on, no emojis';
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
// A serial file's retry starts again from its first test, and its beforeAll from the seed (#451, tests/fresh-seed.ts).
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const [agent,conversation,words] of [[ads,theirs,'Write the Saudi ads'],[alone,omars,'Plan the week']]) {
  fake.settings.profiles.set(profileOf(agent),{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.sessions.set(`gtmworks-${conversation}`,{profile:profileOf(agent),messages:[{role:'user',content:words,timestamp:1},{role:'assistant',content:'Done.',timestamp:2}]});
 }
 query(`do $$ begin
  -- Each Company's own Engine profile, as the worker leaves it, so its Agents' Engine is found.
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'co-'||replace(id::text,'-',''),true from public.companies where id in ('${rsLearning}','${rsConsultations}')
   on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${ads}','${rsLearning}',true),('${alone}','${rsConsultations}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,profile) values ('${ads}','${rsLearning}','${connection}','Ads','Runs the ads.','${profileOf(ads)}'),('${alone}','${rsConsultations}','${elsewhere}','Ads','Runs the ads.','${profileOf(alone)}');
  insert into public.member_agent_access(company_id,person_id,agent_id) select company_id,person_id,'${ads}' from public.members where company_id='${rsLearning}' and removed_at is null and role<>'owner';
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${theirs}','${rsLearning}','${reviewer}','${ads}','Ads','gtmworks-${theirs}'),('${omars}','${rsConsultations}','${omar}','${alone}','Ads','gtmworks-${omars}');
  insert into public.conversation_messages(company_id,conversation_id,author,person_id,agent_id,author_name,body,send_key,run_id,created_at) values
   ('${rsLearning}','${theirs}','person','${reviewer}',null,'مراجع','${saudi}','${id(7)}','suggest-1',now()-interval '10 minutes'),
   ('${rsLearning}','${theirs}','agent',null,'${ads}','Ads','I will write that way in my work with you, and I suggested it for the team.',null,'suggest-1',now()-interval '9 minutes'),
   ('${rsLearning}','${theirs}','person','${reviewer}',null,'مراجع','${emojis}','${id(8)}','suggest-2',now()-interval '8 minutes'),
   ('${rsLearning}','${theirs}','agent',null,'${ads}','Ads','No emojis in my work with you, and I suggested it for the team.',null,'suggest-2',now()-interval '7 minutes');
  perform public.agent_save_rule('${theirs}','suggest-1','call-0','${saudi}');
  perform public.agent_save_rule('${theirs}','suggest-2','call-0','${emojis}');
 end $$;`);
});
test.afterAll(async()=>{ query(`update public.companies set work_mode='team' where id='${rsConsultations}'`); await fake?.close(); });

test('in a team a direct Conversation says it is private; worked alone it does not',async({page})=>{
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${theirs}`);
 await expect(page.locator('.priv-line')).toHaveText('This chat is just between you and Ads');
 await page.goto(`/c/rs-learning/chat/${ads}`);
 await expect(page.locator('.priv-line')).toHaveText('This chat is just between you and Ads');
 await page.context().clearCookies();

 query(`update public.companies set work_mode='alone' where id='${rsConsultations}'`);
 await signIn(page,'omar@example.com',`/c/rs-consultations/conversations/${omars}`);
 await expect(page.locator('.msg')).not.toHaveCount(0,{timeout:20000});
 await expect(page.locator('.priv-line')).toHaveCount(0);
 await page.goto(`/c/rs-consultations/chat/${alone}`);
 await expect(page.locator('.empty-chat')).toBeVisible();
 await expect(page.locator('.priv-line')).toHaveCount(0);
 query(`update public.companies set work_mode='team' where id='${rsConsultations}'`);
 await page.goto(`/c/rs-consultations/conversations/${omars}`);
 await expect(page.locator('.priv-line')).toHaveText('This chat is just between you and Ads');
});

const suggestion=(page:import('@playwright/test').Page,rule:string)=>page.getByRole('group',{name:'A rule for Ads, told by مراجع'}).filter({hasText:rule});
// A decision is saved by a server action whose answer redirects back to "Waiting on you" with the decision in the
// address, and the toast is drawn only once that page is read again (#451), which on a loaded runner takes longer than
// the default 5 s (#420). Wait for the action's own answer and the rule's saved decision, and give the toast the
// re-read's time. The answer's body is not awaited: Next stops reading it once the page is drawn, which the browser
// reports as an aborted request.
// The toast is recorded by the page itself, from the click on (#561): it shows for 2.8 s, and on a runner loaded by four
// lanes the browser can go seconds without answering Playwright, so a toast looked for from outside (after the database
// poll, or while the browser is not answering) has come and gone. Each toast's text is kept as it is put on the page,
// in this document and in one a press before the page is ready would load.
const reread={timeout:15000};
const recordToasts=()=>{
 const page=window as unknown as {toastsSaid?:string[]};
 if(page.toastsSaid) return;
 const said:string[]=page.toastsSaid=[];
 new MutationObserver(()=>{ for(const toast of document.querySelectorAll('.toast')) { const text=toast.textContent||''; if(said.at(-1)!==text) said.push(text); } }).observe(document,{subtree:true,childList:true,characterData:true});
};
const decide=async(page:import('@playwright/test').Page,rule:string,button:string,saved:'approved'|'rejected',said:string)=>{
 await page.addInitScript(recordToasts);
 await page.evaluate(recordToasts);
 const answered=page.waitForResponse(response=>response.request().method()==='POST'&&!!response.request().headers()['next-action']);
 await suggestion(page,rule).getByRole('button',{name:button}).click();
 expect((await answered).headers()['x-action-redirect']).toMatch(new RegExp(`\\?decided=${saved==='approved'?'approve':'reject'}&item=\\d+`));
 const decision=()=>(JSON.parse(query(`select suggestion from public.agent_rules where agent_id='${ads}' and body='${rule}'`)) as {suggestion:string}[])[0]?.suggestion;
 await expect.poll(decision).toBe(saved);
 await expect.poll(()=>page.evaluate(()=>(window as unknown as {toastsSaid?:string[]}).toastsSaid??[]),reread).toContain(said);
};

test('the Owner makes one team-wide from "Waiting on you"; Settings shows it and the log names it',async({page})=>{
 // A suggested rule is not the Agent's until it is approved.
 await signIn(page,'reviewer@example.com',`/c/rs-learning/settings?agent=${ads}`);
 await expect(page.locator('.rl-row')).toHaveCount(0);
 await page.context().clearCookies();

 await signIn(page,'omar@example.com','/c/rs-learning/approvals');
 await expect(suggestion(page,saudi)).toContainText('Told by مراجع');
 await expect(suggestion(page,saudi).locator('.badge--wait')).toHaveText('Waiting for an OK');
 await expect(suggestion(page,emojis)).toBeVisible();
 await page.goto('/c/rs-learning/settings?section=learning');
 await expect(page.locator('#sov-nav-learning')).toHaveAccessibleName(/^Learning\s*2 waiting for your OK$/);
 await page.goto('/c/rs-learning/approvals');
 await decide(page,saudi,'Make it team-wide','approved','The rule now applies team-wide for Ads');
 await expect(suggestion(page,saudi)).toHaveCount(0);
 await expect(suggestion(page,emojis)).toBeVisible();
 await page.goto(`/c/rs-learning/settings?agent=${ads}`);
 await expect(page.locator('.rl-row .panel-row__t')).toHaveText([saudi]);
 await expect(page.locator('#sov-nav-learning')).toHaveAccessibleName(/^Learning\s*1 waiting for your OK$/);
 await page.goto('/c/rs-learning/log');
 const approved=page.locator('.lg-body').filter({hasText:'approved what مراجع taught Ads'});
 await expect(approved).toHaveCount(1);
 await expect(approved.locator('.lg-change')).toHaveText('For the whole team');
 await expect(page.locator('.lg-body').filter({hasText:'suggested a rule for the team for Ads'})).toHaveCount(2);
});

test('a Manager declines the other, and the log names it for those who may read it',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/approvals');
 await expect(suggestion(page,saudi)).toHaveCount(0);
 await decide(page,emojis,'Decline','rejected','Ads won’t save it');
 await expect(suggestion(page,emojis)).toHaveCount(0);
 await page.goto('/c/rs-learning/settings?section=learning');
 await expect(page.locator('#sov-nav-learning .sov-count')).toHaveCount(0);
 await page.goto('/c/rs-learning/log');
 const declined=page.locator('.lg-body').filter({hasText:'declined a rule مراجع suggested for Ads'});
 await expect(declined).toHaveCount(1);
 await expect(declined.locator('.lg-change')).toHaveText('The agent won’t follow it');
 await page.context().clearCookies();

 await signIn(page,'reviewer@example.com','/c/rs-learning/log');
 await expect(page.locator('.lg-body').filter({hasText:'declined a rule مراجع suggested for Ads'})).toHaveCount(1);
 await page.context().clearCookies();

 await signIn(page,'multi@example.com','/c/rs-learning/log');
 await expect(page.locator('.lg-body').filter({hasText:'approved what مراجع taught Ads'})).toHaveCount(1);
 await expect(page.locator('.lg-body').filter({hasText:'suggested a rule for the team for Ads'})).toHaveCount(0);
});
