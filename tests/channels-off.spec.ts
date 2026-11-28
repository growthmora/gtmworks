import { test, expect, freshSeed } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';

// #922 (spec #921): a Channel can no longer be opened or made. RS Learning is worked as a team and its database still
// holds the general channel the seed made (supabase/seed.sql): nothing draws it, an old address of it opens the
// Company's Conversations page, the address that opened New channel opens its page with no dialog, and the Channel API
// route is not found. The tables stay, so the channel's row is still there.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000001';
const general='69000000-0000-0000-0000-000000000001';
// Lead, the Company's main Agent and shown to every Member, so its chat draws the composer and its "+".
const lead=randomUUID();

test.describe.configure({mode:'serial'});
test.beforeAll(({},testInfo)=>{
 freshSeed(testInfo);
 query(`do $$ begin
  update public.people set language='en' where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002');
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead','General',true,'channels-off');
  insert into public.member_agent_access(company_id,person_id,agent_id) select company_id,person_id,'${lead}' from public.members where company_id='${company}' and removed_at is null and role<>'owner';
 end $$;`);
});

test('a team\'s sidebar has no Channels group and no New channel button, and the "+" menu has no New channel',async({page})=>{
 expect(rows(`select work_mode from public.companies where id='${company}'`)).toEqual([{work_mode:'team'}]);
 expect(rows(`select kind from public.channels where id='${general}'`)).toEqual([{kind:'general'}]);
 for(const email of ['omar@example.com','manager@example.com']) {
  await signIn(page,email,`/c/rs-learning/chat/${lead}`);
  const sidebar=page.locator('.sidebar');
  await expect(sidebar.getByRole('heading',{name:'Agents',exact:true})).toBeVisible();
  await expect(sidebar.getByRole('link',{name:'All conversations'})).toBeVisible();
  await expect(sidebar.getByRole('heading',{name:'Channels',exact:true})).toHaveCount(0);
  await expect(sidebar.getByRole('button',{name:'New channel'})).toHaveCount(0);
  await expect(sidebar.getByRole('link',{name:'general',exact:true})).toHaveCount(0);
  await expect(page.locator('a[href*="/channels/"]')).toHaveCount(0);
  const plus=page.getByRole('button',{name:/^More:/});
  await expect(plus).not.toHaveAttribute('aria-label',/new channel/);
  await plus.click();
  await expect(page.getByRole('menu',{name:'More'})).toBeVisible();
  await expect(page.getByRole('menu').getByRole('menuitem',{name:/New channel/})).toHaveCount(0);
  await page.context().clearCookies();
 }
});

test('an old Channel address opens the Conversations page, and the New channel address opens its page with no dialog',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 for(const path of [`/c/rs-learning/channels/${general}`,`/c/rs-learning/channels/${general}?new=channel`,'/c/rs-learning/channels']) {
  const opened=await page.goto(path);
  expect(opened?.status(),path).toBe(200);
  await expect(page,path).toHaveURL(/\/c\/rs-learning\/conversations$/);
  await expect(page.getByRole('heading',{name:'Could not load this page'}),path).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Page not found'}),path).toHaveCount(0);
 }
 await page.goto('/c/rs-learning/home?new=channel');
 await expect(page.locator('.home-dashboard')).toBeVisible();
 await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the former Channel API route and a Channel file\'s route are not found',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 expect((await page.request.get(`/api/channels?company=${company}&channel=${general}`)).status()).toBe(404);
 expect((await page.request.post('/api/channels',{data:{company,channel:general,sendKey:randomUUID(),message:'Hello'}})).status()).toBe(404);
 expect((await page.request.get('/c/rs-learning/files/channel/1')).status()).toBe(404);
 // Nothing was written: the general channel holds no message from this request.
 expect(rows(`select count(*)::int as n from public.channel_messages where channel_id='${general}' and body='Hello'`)).toEqual([{n:0}]);
});
