import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { profileConfig } from '../lib/agent-toolsets.mjs';

// #1058 (spec #1054): an Agent whose profile the Engine no longer holds is drawn as missing on its page and in the
// Agents list, in English and Egyptian Arabic, and no profile is made for it. A Conversation with it says the Agent is
// missing and sends nothing. The Engine is the lane's fake.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001';
const [lead,writer]=['6d000000-0000-0000-0000-000000000001','6d000000-0000-0000-0000-000000000002'];
const own=(agent:string)=>`ag-${agent.replaceAll('-','')}`;
const profile=`co-${company.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const [name,soul] of [[profile,'Lead the team.'],[own(writer),'Write the launch posts.']] as const)
  fake.settings.profiles.set(name,{soul,provider:'auto',model:'',key:fake.settings.key,config:profileConfig(name),credentials:{},
   display_name:name===profile?'Lead':'Writer',description:name===profile?'Runs the team.':'Writes the launch posts.',description_auto:false});
 query(`update public.people set language='en' where id='${owner}'`);
 // RS Learning: Lead keeps the Company profile, Writer has its own; the fake Engine holds both until the test loses the
 // Writer's. A Company with no Agent profile is not a Company gtmworks lists (#1057).
 query(`do $$ begin
  set local session_replication_role=replica;
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
   ('${lead}','${company}','6e000000-0000-0000-0000-000000000001','Lead','General',true,'${profile}'),
   ('${writer}','${company}','6e000000-0000-0000-0000-000000000002','Writer','Writes the launch posts.',false,'${own(writer)}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${writer}','${company}',true);
  set local session_replication_role=origin;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

async function english(page:Page) {
 query(`update public.people set language='en' where id='${owner}'`);
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=agents');
}
async function arabic(page:Page) {
 query(`update public.people set language='ar' where id='${owner}'`);
 await page.goto('/c/rs-learning/settings?section=agents');
}

test('the Agents list and its page name the missing Agent in both languages, and no profile is made for it',async({page})=>{
 fake.settings.profiles.delete(own(writer));
 await english(page);
 const overlay=page.locator('.sov');
 // The list draws from the database, then the one presence read marks the Agent whose profile is gone.
 await expect(overlay.locator(`#sov-ag-${writer}`)).toContainText('Missing',{timeout:30000});
 await expect(overlay.locator(`#sov-ag-${lead}`)).not.toContainText('Missing');
 expect(fake.settings.profiles.has(own(writer)),'the lost profile is not made again').toBe(false);
 await overlay.locator(`#sov-ag-${writer}`).click();
 await expect(overlay.locator('#agent-profile-missing')).toHaveText('This agent’s profile is gone from the agent engine. Restore the engine’s backup, or remove the agent.');
 expect(fake.settings.profiles.has(own(writer)),'opening its page makes no profile either').toBe(false);

 // Egyptian Arabic, as the person chose it: the list's word and the page's line.
 await arabic(page);
 await expect(overlay.locator(`#sov-ag-${writer}`)).toContainText('مش موجود');
 await overlay.locator(`#sov-ag-${writer}`).click();
 await expect(overlay.locator('#agent-profile-missing')).toHaveText('بروفايل الوكيل ده مش موجود في محرك الوكلاء. رجّع نسخة الاحتياطي بتاعة المحرك، أو شيل الوكيل.');
 expect(fake.settings.profiles.has(own(writer)),'still no profile made').toBe(false);
});

test('the Agents page in the sidebar names the missing Agent too',async({page})=>{
 fake.settings.profiles.delete(own(writer));
 await english(page);
 await page.goto('/c/rs-learning/agents');
 await expect(page.locator('.company-hermes-agents')).toContainText('Writer');
 await expect(page.locator('.company-hermes-agents [data-missing]')).toHaveText('Missing',{timeout:30000});
 expect(fake.settings.profiles.has(own(writer))).toBe(false);
});

test('a Conversation with the missing Agent says so and sends nothing',async({page})=>{
 fake.settings.profiles.delete(own(writer));
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
  ('6f000000-0000-0000-0000-000000000001','${company}','${owner}','${writer}','Writer','gtmworks-missing-writer')`);
 await english(page);
 await page.goto('/c/rs-learning/conversations/6f000000-0000-0000-0000-000000000001');
 await expect(page.locator('[data-outcome="agent-missing"]')).toHaveText('This agent’s profile is gone from the agent engine, so nothing was sent. Restore the engine’s backup, or remove the agent.',{timeout:30000});
 const runs=fake.settings.runs.length;
 const answer=await page.request.post('/api/conversations',{data:{company,conversation:'6f000000-0000-0000-0000-000000000001',agent:writer,sendKey:randomUUID(),message:'Write the launch post.'}});
 expect(answer.status()).toBe(409);
 expect((await answer.json()).error).toBe('conversationAgentMissing');
 // Sent from the composer, the refusal is its line under the box, and the page stays (#1120: it fell to the error page).
 await page.getByRole('textbox',{name:'Message'}).fill('Write the launch post.');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('.composer-error')).toHaveText('This agent’s profile is gone from the agent engine, so nothing was sent. Restore the engine’s backup, or remove the agent.');
 await expect(page.getByRole('textbox',{name:'Message'})).toBeVisible();
 expect(fake.settings.runs.length,'nothing is sent').toBe(runs);
});
