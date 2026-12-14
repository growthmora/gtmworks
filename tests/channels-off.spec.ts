import { test, expect, freshSeed } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';

// #922 (spec #921): a Channel can no longer be opened or made. RS Learning is worked as a team and its database still
// holds the general channel the seed made (supabase/seed.sql): nothing draws it, an old address of it opens the
// Company's Conversations page, the address that opened New channel opens its page with no dialog, and the Channel API
// route is not found. The tables stay, so the channel's row is still there.
// #923: nothing a person reads lists, counts or names a Channel. The database is given a Channel message, a team channel
// archived with its own message, an item of each Channel kind in "Waiting on you" and a log row about a Channel, all
// written straight into it: All conversations, its search and its Archived list hold no Channel row; "Waiting on you",
// its count in the sidebar's poll and the Numbers page leave out every Channel item, and since #1093 the database does
// too; the routes that took a Channel refuse one as any unknown place; and the log row reads in words, with no link.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000001';
const general='69000000-0000-0000-0000-000000000001';
// Lead, the Company's main Agent and shown to every Member, so its chat draws the composer and its "+".
const lead=randomUUID();
const omar='20000000-0000-0000-0000-000000000001';
const launch=randomUUID();
// What waiting_list answers Omar, read as him (auth.uid() reads the claims set first).
const waitingKinds=()=>rows(`select w.kind from (select set_config('request.jwt.claims','{"sub":"${omar}","role":"authenticated"}',false) as claims) s
 cross join lateral public.waiting_list(case when s.claims is not null then '${company}'::uuid end) w order by w.kind`).map(row=>row.kind as string);

// The lane's fake Engine (#342): the seed's Companies point their board reads at it, so what waits on the reader is a
// read that answers — an empty board here — and not a read that failed, which says it does not know (#3338).
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.describe.configure({mode:'serial'});
test.afterAll(async()=>{ await fake?.close(); });
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 query(`do $$ begin
  update public.people set language='en' where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'co-${company.replaceAll('-','')}');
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

test('All conversations, its search and its Archived list hold no Channel, though the database holds Channels with messages',async({page})=>{
 query(`do $$ begin
  insert into public.channel_messages(company_id,channel_id,author,person_id,author_name,body,send_key) values ('${company}','${general}','person','${omar}','Omar','Spring launch plan for the general channel','${randomUUID()}');
  insert into public.channels(id,company_id,kind,name,created_by,create_key) values ('${launch}','${company}','team','launch','${omar}','${randomUUID()}');
  insert into public.channel_people(channel_id,company_id,person_id,added_by) values ('${launch}','${company}','${omar}','${omar}');
  insert into public.channel_messages(company_id,channel_id,author,person_id,author_name,body,send_key) values ('${company}','${launch}','person','${omar}','Omar','Spring launch plan for the launch channel','${randomUUID()}');
  update public.channels set archived_at=now(),archived_by='${omar}' where id='${launch}';
 end $$;`);
 expect(rows(`select count(*)::int as n from public.channel_messages where body like 'Spring launch plan%'`)).toEqual([{n:2}]);
 await signIn(page,'omar@example.com','/c/rs-learning/conversations');
 const list=page.locator('.all-convos');
 await expect(list.getByRole('heading',{name:'All conversations'})).toBeAttached();
 const noChannel=async(where:string)=>{
  await expect(list.locator('a[href*="/channels/"]'),where).toHaveCount(0);
  await expect(list.getByText(/Spring launch plan/),where).toHaveCount(0);
  await expect(list.getByText(/^#/),where).toHaveCount(0);
 };
 await noChannel('Current');
 await list.getByRole('button',{name:'Search conversations'}).click();
 await page.getByRole('searchbox',{name:'Search conversations'}).fill('Spring launch');
 await expect(list.getByText(/No conversation matches/)).toBeVisible();
 await noChannel('the search');
 await page.goto('/c/rs-learning/conversations?tab=archived');
 await expect(list.getByRole('button',{name:/^Archived/,pressed:true})).toBeVisible();
 await noChannel('Archived');
});

test('an item of each Channel kind, written straight into the database, is neither listed nor counted in Waiting on you',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/approvals');
 const before=await (await page.request.get(`/api/sidebar?company=${company}`)).json() as {approvals:number};
 query(`do $$ declare asked bigint; said bigint; begin
  insert into public.channel_messages(company_id,channel_id,author,person_id,author_name,body,send_key) values ('${company}','${general}','person','${omar}','Omar','@Lead plan the spring launch','${randomUUID()}') returning id into asked;
  insert into public.channel_runs(message_id,ordinal,company_id,channel_id,agent_id,agent_name,session,input,run_id,profile,attempts,attempted_at)
   values (asked,1,'${company}','${general}','${lead}','Lead',gen_random_uuid(),'@Lead plan the spring launch','channels-off-run','channels-off',1,now());
  insert into public.reply_cards(company_id,channel_message_id,channel_ordinal,run_id,call_id,kind,title,content,state) values
   ('${company}',asked,1,'channels-off-run','q1','question','Which week for the launch?','{"question":"Which week for the launch?","choices":["This","Next"],"multiple":false}','open'),
   ('${company}',asked,1,'channels-off-run','h1','hand','Publish the launch post','{"app":"WordPress","line":"The draft is ready","rows":[]}','open');
  insert into public.channel_permissions(company_id,channel_id,message_id,run_id,ordinal,request_id,title,content,state)
   values ('${company}','${general}',asked,'channels-off-run',1,'p1','Post the launch to the page','{"description":"Post the launch to the page","command":"post","choices":["once","deny"]}','open');
  insert into public.channel_messages(company_id,channel_id,author,agent_id,author_name,body,reply_to) values ('${company}','${general}','agent','${lead}','Lead','@Omar which tone for the launch?',asked) returning id into said;
  insert into public.waiting_items(company_id,person_id,kind,title,channel_message_id) values ('${company}','${omar}','channel_mention','general',said);
 end $$;`);
 // The database no longer returns any of them to Omar: the Channel kinds left "Waiting on you" (#1093).
 expect(waitingKinds().filter(kind=>kind.startsWith('channel_'))).toEqual([]);
 const asked=/Which week for the launch|Publish the launch post|Post the launch to the page|which tone for the launch/;
 await page.reload();
 // Omar has nothing else waiting on him in this Company: the column and the sidebar's entry still say so.
 const column=page.getByRole('region',{name:'Waiting on you'});
 await expect(column.getByText('Nothing waiting on you')).toBeVisible();
 await expect(page.getByRole('link',{name:'Nothing waiting on you'})).toBeVisible();
 await expect(page.locator('[data-kind^="channel_"]')).toHaveCount(0);
 await expect(page.getByText(asked)).toHaveCount(0);
 await expect(page.locator('a[href*="/channels/"]')).toHaveCount(0);
 const after=await (await page.request.get(`/api/sidebar?company=${company}`)).json() as {approvals:number};
 expect([before.approvals,after.approvals],'the sidebar\'s count').toEqual([0,0]);
 await page.goto('/c/rs-learning/numbers');
 await expect(page.locator('main')).toBeVisible();
 await expect(page.getByText(asked)).toHaveCount(0);
 await expect(page.locator('a[href*="/channels/"]')).toHaveCount(0);
});

test('the routes for dictation and an Agent\'s face refuse a Channel as any unknown place, and the steps route is gone',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const unknown=randomUUID();
 // Dictation: a Channel, which once listened with the main Agent, is refused as an Agent nobody knows is.
 for(const ask of [`channel=${general}`,`agent=${unknown}`]) {
  const answer=await page.request.get(`/api/dictation?company=${company}&${ask}`);
  expect([ask,answer.status(),await answer.json()]).toEqual([ask,404,{error:'dictationNotFound'}]);
 }
 const spoken=await page.request.post('/api/dictation',{data:{company,channel:general,dataUrl:'data:audio/webm;base64,AAAA',mimeType:'audio/webm'}});
 expect([spoken.status(),await spoken.json()]).toEqual([404,{error:'dictationNotFound'}]);
 // An Agent's face: a failure seen in a Channel is refused as a place of no kind, and one seen in a Conversation answers.
 for(const place of [{channel:general},{card:1}]) {
  const answer=await page.request.post('/api/agent-face',{data:{company,place}});
  expect([place,answer.status(),await answer.json()]).toEqual([place,400,{error:'Invalid request'}]);
 }
 const seen=await page.request.post('/api/agent-face',{data:{company,place:{conversation:unknown}}});
 expect([seen.status(),await seen.json()]).toEqual([200,{changed:false}]);
 // The route that read a Channel's open Run, its last branch, is gone; a Conversation's Run is /api/conversation-live's.
 expect((await page.request.get(`/api/run-steps?company=${company}&channel=${general}`)).status()).toBe(404);
});

test('a log row written earlier about a Channel reads in both languages and links nowhere',async({page})=>{
 query(`insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
  values ('${company}','${omar}','person','Omar','company','channel_archived','{"channel_id":"${launch}","channel":"launch"}','channel_archives',nextval('public.agent_log_ids'),now())`);
 for(const [language,words] of [['en','archived the channel'],['ar','أرشف قناة']]) {
  query(`update public.people set language='${language}' where id='${omar}'`);
  await signIn(page,'omar@example.com','/c/rs-learning/log');
  const row=page.locator('.lg-body').filter({hasText:words}).filter({hasText:'#launch'});
  await expect(row,language).toHaveCount(1);
  await expect(row.locator('xpath=..').locator('a'),language).toHaveCount(0);
  await page.context().clearCookies();
 }
 query(`update public.people set language='en' where id='${omar}'`);
});
