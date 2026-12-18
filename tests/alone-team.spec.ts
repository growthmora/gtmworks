import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { openMore, signIn } from './sign-in';

// #10: a person working alone sees no channels (nor does a team, #922), no Member permissions and no per-member
// Agents, and keeps the Activity log; when the first invited Member accepts, the Company is a team and nothing earlier is moved or lost. RS
// Consultations, where Omar is the only Member, is set to alone for this file (the seed is put back per file).
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000002';
const omar='20000000-0000-0000-0000-000000000001';
const counts=()=>rows(`select (select count(*) from public.conversations where company_id='${company}')::int conversations`)[0];
const logRows=(upTo?:number)=>rows(`select id,actor_id,actor_kind,actor_name,subject,card_id,person_id,agent_id,action,details,body,source,source_id,created_at from public.company_log where company_id='${company}'${upTo===undefined?'':` and id<=${upTo}`} order by id`);
const channels=(page:Page)=>page.getByRole('heading',{name:'Channels',exact:true});

test.describe.configure({mode:'serial'});
let before:Record<string,unknown>; let earlierLog:Record<string,unknown>[];

test.beforeAll(({},testInfo)=>{
 freshSeed(testInfo);
 query(`do $$ begin
  update public.companies set work_mode='alone' where id='${company}';
  if not exists(select 1 from public.conversations where company_id='${company}') then
   insert into public.conversations(id,company_id,person_id,agent_name) values (gen_random_uuid(),'${company}','${omar}','Lead');
  end if;
 end $$;`);
 before=counts(); earlierLog=logRows();
 expect(before).toEqual({conversations:expect.any(Number)});
 expect(Number(before.conversations)).toBeGreaterThan(0);
});

test('alone: the sidebar has no channels and keeps the log; settings has no members, permissions or per-member agents',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-consultations/home');
 await expect(page.locator('.home-dashboard')).toBeVisible();
 // The log is an item of the rail's More (#3701).
 await openMore(page);
 await expect(page.getByRole('menu',{name:'More sections'}).getByRole('menuitem',{name:'Activity log'})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(channels(page)).toHaveCount(0);
 await expect(page.locator('#lbl-ch')).toHaveCount(0);

 await page.goto('/c/rs-consultations/settings');
 await expect(page.getByText('Alone · just you and the agents')).toBeVisible();
 // The Invite link for the first Member is on Members (#612, #953).
 await page.goto('/c/rs-consultations/settings?section=members');
 await page.getByRole('button',{name:'Make an invite link'}).click();
 await expect(page.locator('#lnk-role')).toHaveValue('contributor');
 await expect(page.locator('#lnk-role-d')).toHaveText('Contributor: Writes with the agents you choose for them.');
 await page.locator('#lnk-role').selectOption('viewer');
 await expect(page.locator('#lnk-role-d')).toHaveText('Viewer: Reads only, without writing or approving.');
 await expect(page.getByRole('heading',{name:'Members and the agents they work with'})).toHaveCount(0);
 await expect(page.getByRole('switch')).toHaveCount(0);

 await page.goto('/c/rs-consultations/settings?section=agents');
 await expect(page.locator('.sov-page--agents')).toBeVisible();
 await expect(page.getByRole('switch')).toHaveCount(0);

 // The old Members address opens Settings › Members (#1351); alone, it has no Member's Role to change.
 await page.goto('/c/rs-consultations/settings/members');
 await expect(page).toHaveURL(/\/c\/rs-consultations\/settings\?section=members$/);
 await expect(page.locator('.ta-change')).toHaveCount(0);
});

test('the first Person who joins with an Invite link makes the Company a team and every earlier Conversation, Card and log row is unchanged',async({page,browser})=>{
 const label='Alone Person', email=`alone-${Date.now()}@example.com`;
 await signIn(page,'omar@example.com','/c/rs-consultations/settings?section=members');
 await page.getByRole('button',{name:'Make an invite link'}).click();
 await page.locator('#lnk-label').fill(label);
 await page.getByRole('button',{name:'Make the link'}).click();
 const field=page.getByLabel(`Invite link for ${label}`);
 await expect(field).toHaveValue(/\/join#code=[a-f0-9]{64}$/);
 const link=await field.inputValue();
 await page.locator('section[aria-labelledby="lnk-h"]').getByRole('button',{name:'Done'}).click();
 // A link is not a Member yet: the Company stays alone until its Person joins.
 await page.goto('/c/rs-consultations/settings');
 await expect(page.getByText('Alone · just you and the agents')).toBeVisible();
 expect(rows(`select work_mode from public.companies where id='${company}'`)[0].work_mode).toBe('alone');

 const fresh=await browser.newContext(); const person=await fresh.newPage();
 await person.goto(link);
 await person.getByLabel('Your name').fill(label);
 await person.getByLabel('Email').fill(email);
 await person.getByLabel('Password',{exact:true}).fill('alone-joined-password');
 await person.getByLabel('Confirm password').fill('alone-joined-password');
 await person.getByRole('button',{name:'Join and sign in'}).click();
 await expect(person).toHaveURL(/\/c\/rs-consultations\/(?:chat|team\/[0-9a-f-]{36})$/);
 await fresh.close();
 expect(rows(`select work_mode from public.companies where id='${company}'`)[0].work_mode).toBe('team');

 // Omar's own page is still signed in: the new Person joined in a separate context.
 await page.goto('/c/rs-consultations/home');
 await expect(page.locator('#lbl-agents')).toBeVisible();
 // Channels are switched off (#922): a team's sidebar has no Channels group either.
 await expect(channels(page)).toHaveCount(0);
 await expect(page.locator('#lbl-ch')).toHaveCount(0);
 await page.goto('/c/rs-consultations/settings');
 await expect(page.getByText('With a team · two members')).toBeVisible();
 await page.goto('/c/rs-consultations/settings?section=members');
 await expect(page.getByRole('heading',{name:'Members and the agents they work with'})).toBeVisible();

 expect(counts()).toEqual(before);
 const last=Number(earlierLog.at(-1)?.id ?? 0);
 expect(logRows(last)).toEqual(earlierLog);
});
