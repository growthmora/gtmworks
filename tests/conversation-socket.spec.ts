import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { readLaneClock } from './lane.mjs';
import { signIn } from './sign-in';
import { turnOrder } from './turn-order';
import { readFileSync } from 'node:fs';
import {openedMember} from './opened-row';

// #1473 (ADR 0046): a private Conversation's message is a Turn on the Engine's own chat
// socket, which gtmworks's web server holds, not a Run. The reply and each Step show live and stay after a reload; the
// Turn goes on with the page closed, and a page opened again, or a second tab, reads the Steps so far and the rest live.
// The page reaches no socket: it names a Conversation and an act, and another Member's request is refused. The
// Conversation opens on its last messages with no socket to hold. The fake Engine plays a Turn from the message's own
// lines as the probe's fake model did (tests/fake-hermes-socket.mjs: CALL, SAY, REPLY, DELAY); a Step that asks the Engine's
// approval holds the Turn mid-way until the test settles it, so no step here waits a fixed time.
// Every read and write runs without blocking the worker's process, where the fake Engine answers: a Supabase CLI call
// through execFileSync held its answers for seconds on a loaded shard (#1229, #1752, #1643).
const list=(sql:string)=>laneRowsAsync<Record<string,unknown>>(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const contributor='20000000-0000-0000-0000-000000000003';
const manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 // The fake model a Turn may be set to is offered by a switched-on provider (#2103).
 fake.settings.defaultCredentials['openai-codex']='codex-token-playwright-socket-0123';
 fake.settings.subscriptionModels['openai-codex']=['fake-model'];
 await laneRunAsync(`update public.people set language='en' where id in ('${omar}','${contributor}')`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${contributor}','${agent}');
 end $$;`);
 // A tool whose call asks the Engine's approval first, as a plugin's hook does (the probe's line 4.1): its Turn waits there.
 fake.settings.chat.tools.set('web_search',{approval:()=>({command:'web_search',description:'search the web',pattern_key:`web_search:${randomUUID()}`}),run:()=>({results:[]})});
});
test.afterAll(async()=>{ await fake.close(); });
test.afterEach(()=>{ fake.settings.chatRefused=false; fake.settings.chat.replyFrom=null; fake.settings.chat.fallbackFor=null; fake.settings.chat.storeLater=false; fake.settings.chat.unstored.clear(); });

// The live session the fake Engine holds for a Conversation's stored session.
type LiveChat={stored:string,live:string,running:boolean,queue:unknown[],pending:Map<string,{settle:(answer:object,how:string)=>void,locked:Record<string,unknown>}>};
const liveOf=(stored:string)=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===stored)!;
const storedOf=async(conversation:string)=>String((await (await list(`select hermes_session_id from public.conversations where id='${conversation}'`)))[0].hermes_session_id);
// The approval the Turn waits on, allowed as the person would allow it once.
const allow=(stored:string)=>{ for(const pending of [...liveOf(stored).pending.values()]) pending.settle({choice:'once'},'resolved'); };
// A new Conversation of `person`, whose first Turn this is: it holds no session yet, and its first send names one that
// the Engine does not hold, so the Engine makes it. It is made now on the lane server's clock, which a spec before this one
// may have moved on (tests/server-time.ts): the server dates every Turn on it, so a row made on the database's own clock
// would be listed below older Conversations, past the few the sidebar shows (#5269).
const fresh=async(person:string=omar,{id=agent as string,name='Ads'}:{id?:string,name?:string}={})=>{
 const conversation=randomUUID(); const now=`now()+interval '${await readLaneClock()} milliseconds'`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,read_at) values ('${conversation}','${company}','${person}','${id}','${name}',null,${now},${now})`);
 return conversation;
};
const open=async(page:Page,conversation:string)=>{
 await page.goto(`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
};
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
// The thread's own Try again: the Agent's details beside it draw one too when a part of theirs could not be read (#4222),
// as Ads' Routines cannot once the main Agent shares its profile (`leadOf`) (#4285).
const tryAgain=(page:Page)=>page.locator('.transcript').getByRole('button',{name:'Try again'});
const working='CALL skills_list {}\nCALL web_search {"query":"courses"}\nREPLY The plan is ready.';

test('a message is a Turn on the socket: its Steps and its reply show live, then stay after a reload, and no Run is started',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh(); const runs=fake.settings.runs.length;
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,working);
 // The first Step ended and the second is the call made now, while the Turn waits on it.
 const live=page.locator('li[data-live]');
 await expect(live.locator('.steps__toggle')).toHaveText('Looked at its Skills',{timeout:20000});
 await expect(page.locator('li[data-live] .step--run')).toBeVisible();
 await expect(page.locator('li[data-live] .step--run')).toContainText('Searching the web');
 await expect(page.locator('[data-live] .activity__t')).toHaveText('Waiting for your answer');
 // The row keeps the session the Engine made for the Conversation, by the Engine's own stored id.
 const stored=(await storedOf(conversation));
 expect(stored).not.toMatch(/^gtmworks-/);
 expect(liveOf(stored).running).toBe(true);
 allow(stored);
 const reply=page.locator('.msg[data-author=agent]');
 await expect(reply).toHaveText(/The plan is ready\./,{timeout:20000});
 await expect(live).toHaveCount(0);
 await page.reload();
 await expect(reply).toHaveText(/The plan is ready\./,{timeout:20000});
 await expect(reply.locator('.steps__toggle')).toHaveText('Looked at its Skills, searched the web');
 expect(fake.settings.runs.length,'no Run was started').toBe(runs);
});

test('the page is closed mid-Turn: the Turn goes on, and a page opened again and a second tab read the Steps so far and the rest live',async({page,context})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 // A tab of the same person open before the message is sent follows the Turn too.
 const before=await context.newPage(); await open(before,conversation);
 await send(page,working);
 await expect(before.locator('li[data-live] .steps__toggle')).toHaveText('Looked at its Skills',{timeout:20000});
 await expect(page.locator('li[data-live] .steps__toggle')).toHaveText('Looked at its Skills',{timeout:20000});
 const stored=(await storedOf(conversation));
 await page.close();
 // Nobody reads it now; the Turn still runs and still waits on its Step.
 expect(liveOf(stored).running).toBe(true);
 const again=await context.newPage(); const second=await context.newPage();
 for(const tab of [again,second]) {
  await open(tab,conversation);
  await expect(tab.locator('li[data-live] .steps__toggle')).toHaveText('Looked at its Skills',{timeout:20000});
  await expect(tab.locator('li[data-live] .step--run')).toBeVisible();
  await expect(tab.locator('li[data-live] .step--run')).toContainText('Searching the web');
  await expect(tab.locator('[data-live] .activity__t')).toHaveText('Waiting for your answer');
 }
 allow(stored);
 for(const tab of [again,second,before]) await expect(tab.locator('.msg[data-author=agent]')).toHaveText(/The plan is ready\./,{timeout:20000});
});

test('a tab that opens while the first message\'s session is being made reads no message yet, then follows the Turn live',async({page,context})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 // The Engine is slow to make the session: the row names the one gtmworks chose, which the Engine does not hold yet.
 let made=()=>{}; fake.settings.chat.beforeCreate=new Promise(resolve=>{ made=()=>resolve(undefined); });
 await send(page,working);
 await expect.poll(()=>storedOf(conversation),{timeout:20000}).toMatch(/^gtmworks-/);
 const other=await context.newPage();
 const first=other.waitForResponse(response=>response.url().includes('intent=read'),{timeout:20000});
 await open(other,conversation);
 expect(await (await first).json()).toEqual({state:'none'});
 made();
 await expect(other.locator('li[data-live] .steps__toggle')).toHaveText('Looked at its Skills',{timeout:20000});
 await expect(other.locator('[data-outcome=unread]')).toHaveCount(0);
 allow(await storedOf(conversation));
 for(const tab of [page,other]) await expect(tab.locator('.msg[data-author=agent]')).toHaveText(/The plan is ready\./,{timeout:20000});
});

test('a tab that opens after the Engine made the first message\'s session, before it stored it, reads no message yet, then follows the Turn live (#1921)',async({page,context})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 // The Engine made the session and answered its id, which the row takes, but its routes do not read it yet.
 fake.settings.chat.storeLater=true;
 await send(page,working);
 await expect.poll(()=>storedOf(conversation),{timeout:20000}).toMatch(/^\d{8}_/);
 const other=await context.newPage();
 const first=other.waitForResponse(response=>response.url().includes('intent=read'),{timeout:20000});
 await open(other,conversation);
 expect(await (await first).json()).toEqual({state:'none'});
 await expect(other.locator('[data-outcome=unread]')).toHaveCount(0);
 fake.settings.chat.unstored.clear();
 await expect(other.locator('li[data-live] .steps__toggle')).toHaveText('Looked at its Skills',{timeout:20000});
 allow(await storedOf(conversation));
 for(const tab of [page,other]) await expect(tab.locator('.msg[data-author=agent]')).toHaveText(/The plan is ready\./,{timeout:20000});
});

// #1699: a tab open on a new Conversation before its first message holds no session for it. The sidebar's poll names the
// Turn another tab's send started, and the tab follows it and reads the session: the person's message, the Agent
// working, then the reply.
test('a tab open on a new Conversation before its first message follows the Turn another tab starts, with no reload',async({page,context})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 const other=await context.newPage(); await open(other,conversation);
 await expect(other.locator('.msg')).toHaveCount(0);
 await send(page,'DELAY 30\nREPLY followed in the other tab');
 await expect.poll(async()=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 await expect(other.locator('.msg[data-author=person]')).toHaveText(/followed in the other tab/,{timeout:20000});
 await expect(other.locator('li[data-live]')).toBeVisible({timeout:20000});
 await expect(other.locator('.msg[data-author=agent]:not([data-live])')).toHaveCount(0);
 fake.settings.chat.release(liveOf(await storedOf(conversation))!.live);
 for(const tab of [page,other]) await expect(tab.locator('.msg[data-author=agent]')).toHaveText(/followed in the other tab/,{timeout:20000});
 await expect(other.locator('li[data-live]')).toHaveCount(0);
 await expect(other.locator('.msg[data-author=person]')).toHaveCount(1);
});

// #1699: the sidebar's poll names a Turn only while it is open. A Turn that begins and ends between two polls is never
// named; the Conversation's newer activity is, so the tab reads the session and draws the message and the reply it left.
test('a Turn that ends between two sidebar polls is read by a tab open on the Conversation, with no reload',async({page,context})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 const other=await context.newPage();
 // The tab's first poll answers before the send; the next is held until the Turn ended, so no poll names it open.
 let polls=0; let letGo=()=>{}; const next=new Promise<void>(resolve=>{ letGo=resolve; });
 await other.route('**/api/sidebar?**',async route=>{ if(++polls>1) await next; await route.continue(); });
 // The first read the newer activity asks for fails, as an Engine away for a moment: the tab must read again on its own.
 let failing=false, reads=0;
 await other.route('**/api/conversations?**intent=read**',async route=>{ if(failing&&++reads===1) return route.fulfill({status:503,body:''}); await route.continue(); });
 const firstPoll=other.waitForResponse(response=>response.url().includes('/api/sidebar?'),{timeout:20000});
 await open(other,conversation);
 await firstPoll;
 await send(page,'REPLY ended before the poll');
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/ended before the poll/,{timeout:20000});
 await expect.poll(async()=>{ try { return liveOf(await storedOf(conversation))?.running===false; } catch { return false; } },{timeout:20000}).toBe(true);
 failing=true;
 letGo();
 await expect(other.locator('.msg[data-author=person]')).toHaveText(/ended before the poll/,{timeout:20000});
 await expect(other.locator('.msg[data-author=agent]')).toHaveText(/ended before the poll/,{timeout:20000});
 await expect(other.locator('li[data-live]')).toHaveCount(0);
 // One failure, one read again: the retry stops once a read lands.
 await expect.poll(()=>reads,{timeout:4000}).toBe(2);
});

test('a Turn that ends before the page\'s live read opens draws its reply once, with no Agent left working',async({page})=>{
 const conversation=await fresh();
 // The session's read the page opens with answers only once the Turn ended, and the live read is held back until that
 // read draws the reply: the Turn ended before the live read told anything, as on a slow device.
 const ended=async()=>{
  const stored=(await list(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id;
  const chat=stored?liveOf(String(stored)) as LiveChat&{seq:number}|undefined:undefined;
  return !!chat&&!chat.running&&chat.seq>0;
 };
 let release=()=>{}; const held=new Promise<void>(resolve=>{ release=resolve; });
 await page.route('**/api/conversation-live?**',async route=>{ await held; await route.continue(); });
 await page.route('**/api/conversations?**intent=read**',async route=>{ await expect.poll(ended,{timeout:30000}).toBe(true); await route.continue(); });
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'REPLY Done at once.');
 try {
  await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveText(/Done at once\./,{timeout:20000});
  await expect(page.locator('li[data-live]')).toHaveCount(0);
 } finally { release(); }
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Done at once\./,{timeout:20000});
});

test('a page names a Conversation and an act, and another Member\'s request for that Conversation is refused',async({page,browser})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'DELAY 30\nREPLY mine');
 await expect.poll(async()=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 const other=await browser.newPage();
 await signIn(other,'reviewer@example.com','/c/pq-learning');
 const read=await other.request.get(`/api/conversation-live?company=${company}&conversation=${conversation}`);
 expect(read.status()).toBe(404);
 const stop=await other.request.post('/api/conversations',{data:{company,conversation,run:'t-anything',intent:'stop'}});
 expect(stop.status()).toBe(404);
 const sent=await other.request.post('/api/conversations',{data:{company,conversation,sendKey:randomUUID(),message:'REPLY not theirs'}});
 expect(sent.status()).toBe(404);
 await other.close();
 // The Turn is the person's own still, and ends as theirs.
 const stored=(await storedOf(conversation));
 expect(liveOf(stored).queue).toEqual([]);
 fake.settings.chat.release(liveOf(stored).live);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/mine/,{timeout:20000});
});

// The Company's main Agent, on the same profile, made once for the tests that talk to it.
let leadId:string='';
const leadOf=async()=>{
 if(!leadId) { leadId=randomUUID(); await laneRunAsync(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${leadId}','${company}','${randomUUID()}','Lead',true,'${profile}')`); }
 return leadId;
};

test('an Agent the main Agent makes in a Turn is added as the Owner\'s ask, and shows in the sidebar at once',async({page})=>{
 test.setTimeout(120000);
 // The plugin's tool that makes an Agent (its profile, as the Engine lists it).
 const lead=await leadOf(); const made=`ag-${randomUUID().replaceAll('-','')}`;
 fake.settings.chat.tools.set('gtmworks_make_agent',{run:()=>{
  fake.settings.profiles.set(made,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:'Sorter',description:'Sorts the new leads'});
  return {success:true,profile:made,name:'Sorter'};
 }});
 const conversation=await fresh(omar,{id:lead,name:'Lead'});
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'CALL gtmworks_make_agent {"name":"Sorter","speciality":"Sorts the new leads"}\nREPLY Sorter is ready.');
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Sorter is ready\./,{timeout:20000});
 await expect(page.getByRole('region',{name:'Agents'}).getByRole('link',{name:/^Team chat with Sorter/})).toBeVisible({timeout:20000});
 const row=(await list(`select requested_by from public.hermes_agents where company_id='${company}' and profile='${made}'`));
 expect(row).toEqual([{requested_by:omar}]);
 fake.settings.chat.tools.delete('gtmworks_make_agent');
});

test('Stop ends the Turn with the Engine\'s own stop, and Try again sends its words once more, drawn once',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'DELAY 30\nREPLY answered');
 await expect.poll(async()=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 await page.getByRole('button',{name:'Stop Ads'}).click();
 const again=tryAgain(page);
 await expect(again).toBeVisible({timeout:20000});
 const stored=(await storedOf(conversation));
 await expect.poll(()=>liveOf(stored).running).toBe(false);
 await again.click();
 await expect.poll(()=>liveOf(stored).running,{timeout:20000}).toBe(true);
 fake.settings.chat.release(liveOf(stored).live);
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/answered/,{timeout:20000});
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'REPLY answered'})).toHaveCount(1);
 await page.reload();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/answered/,{timeout:20000});
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'REPLY answered'})).toHaveCount(1);
});

// #4183: the Engine takes a message before its Agent is ready, and a Turn that ends in that time sends no start.
test('Stop pressed before the Agent has started stops the Turn at once, nothing of it runs, and its words can be tried again',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 let start=()=>{}; fake.settings.chat.startLater=()=>new Promise<void>(resolve=>{ start=resolve; });
 await send(page,'CALL skills_list {}\nREPLY never wanted');
 await page.getByRole('button',{name:'Stop Ads'}).click();
 await expect(page.getByText('Ads was stopped before replying')).toBeVisible({timeout:20000});
 await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0);
 start();
 await page.reload();
 await expect(tryAgain(page)).toBeVisible({timeout:20000});
 await expect(page.locator('.msg[data-author=agent]')).toHaveCount(0);
 expect(liveOf(await storedOf(conversation)).running).toBe(false);
});

test('an Agent that cannot start says why at once, never Thinking for good, and answers once it can',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 fake.settings.chat.cannotStart='No Anthropic credentials found. Run \'hermes auth add anthropic\' to sign in.';
 try {
  await send(page,'REPLY never comes');
  await expect(page.getByRole('alert').filter({hasText:'the model provider refused the company’s key or sign-in'})).toBeVisible({timeout:20000});
  await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0);
 } finally { fake.settings.chat.cannotStart=null; }
 // Its sign-in put back, the next message is answered.
 await send(page,'REPLY and now');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/and now/,{timeout:20000});
});

test('a Turn a rate limit ends shows the retry at its reset counting down, also after a reload, and the retry replies',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 // An earlier exchange first: the retry cuts the session before its message's row, and that row is no longer drawn.
 await send(page,'REPLY before the limit');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/before the limit/,{timeout:20000});
 // The fake model refuses the words 429 until 20 s from their first call, as the probe's line 15.1 says the Engine ends it:
 // the note has to survive the first read, its countdown and a reload on a shard that is busy with other lanes.
 await send(page,'LIMIT 20\nREPLY after the reset');
 const retry=page.locator('[data-outcome="retry-at"]');
 await expect(retry).toContainText('Ads hit its provider’s rate limit. Retrying at',{timeout:20000});
 await expect(retry.getByRole('button',{name:'Cancel'})).toBeVisible();
 const left=async()=>Number(await retry.locator('[data-left]').getAttribute('data-left'));
 const first=await left();
 expect(first).toBeGreaterThan(0);
 await expect.poll(left,{timeout:5000}).toBeLessThan(first);
 // The holder keeps the retry, not the page: a page opened again reads it from the live read.
 await page.reload();
 await expect(retry).toBeVisible({timeout:20000});
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/after the reset/,{timeout:30000});
 await expect(retry).toHaveCount(0);
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'REPLY after the reset'})).toHaveCount(1);
 await page.reload();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/after the reset/,{timeout:20000});
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'REPLY after the reset'})).toHaveCount(1);
});

test('Cancel lets the retry at a rate limit\'s reset go: nothing is sent, and the message stays with Try again',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'LIMIT 600\nREPLY never retried');
 const retry=page.locator('[data-outcome="retry-at"]');
 await expect(retry).toBeVisible({timeout:20000});
 const stored=(await storedOf(conversation));
 await retry.getByRole('button',{name:'Cancel'}).click();
 const limited=page.locator('[data-outcome="rate-limit"]');
 await expect(limited).toContainText('Ads hit its provider’s rate limit. The limit resets at',{timeout:20000});
 await expect(limited.getByRole('button',{name:'Try again'})).toBeVisible();
 await expect(retry).toHaveCount(0);
 expect(liveOf(stored).running).toBe(false);
 // The session keeps the message and the Engine's failed_turn row, and no second try of it (the probe's line 15.3).
 const held=(fake.settings.sessions.get(stored) as {messages:{role:string,display_kind?:string}[]}).messages.filter(row=>['user','assistant'].includes(row.role));
 expect(held.map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''}`)).toEqual(['user','assistant(failed_turn)']);
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'REPLY never retried'})).toHaveCount(1);
 // Try again sends the words once more: the limit still holds, so the Engine ends it again and a retry is scheduled.
 await limited.getByRole('button',{name:'Try again'}).click();
 await expect(retry).toBeVisible({timeout:20000});
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'REPLY never retried'})).toHaveCount(1);
});

// #4665: the sidebar is read while the retry waits, and its answer comes on a slow server after the Cancel's end: it still names
// the retry as a Turn at work, so the page looks for one again. None is open, and the line keeps its reason and Try again.
test('a sidebar read that lands after the Cancel leaves the rate limit\'s line and its Try again',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 const gate=()=>{ let open=()=>{}; const passed=new Promise<void>(resolve=>{ open=resolve; }); return {open,passed}; };
 const waits=gate(),read=gate(),ended=gate();
 // The answer kept is the first that names this Conversation's Turn. The sidebar draws only its newest read, so each read asked
 // until this one is drawn gets it.
 let late:Awaited<ReturnType<Page['request']['get']>>|null=null;
 await page.route('**/api/sidebar?**',async route=>{
  await waits.passed; const answer=late??await route.fetch();
  if(!late&&(await answer.json() as {chats:{id:string,turn?:string}[]}).chats.find(chat=>chat.id===conversation)?.turn) { late=answer; read.open(); }
  if(late) await ended.passed;
  await route.fulfill({response:late??answer});
 });
 await send(page,'LIMIT 600\nREPLY never retried');
 const retry=page.locator('[data-outcome="retry-at"]');
 await expect(retry).toBeVisible({timeout:20000});
 waits.open(); await read.passed;
 await retry.getByRole('button',{name:'Cancel'}).click();
 const again=page.locator('[data-outcome="rate-limit"]').getByRole('button',{name:'Try again'});
 await expect(again).toBeVisible();
 // Settled once that answer is drawn; the read after it, 5 seconds later, names no Turn, and by then the page has looked.
 const sidebar=page.locator('.sidebar section[aria-busy]').first();
 await expect(sidebar).toHaveAttribute('aria-busy','true');
 ended.open(); await expect(sidebar).toHaveAttribute('aria-busy','false'); late=null;
 await page.waitForResponse(answer=>answer.url().includes('/api/sidebar?'));
 await expect(again).toBeVisible();
 await expect(retry).toHaveCount(0);
 await page.unrouteAll({behavior:'ignoreErrors'});
});

// #1486: the Engine restarts mid-Turn. Its live session goes with its process; the Turn it ran did not finish, and the
// Conversation says why, keeps the person's message and the Step the Turn made, and the next message runs. With the
// Engine's own auto-continue off, nothing runs it again.
test('the Engine restarts mid-Turn: the Conversation says the reply was cut off by the restart, keeps the message, and the next one gets a reply',async({page})=>{
 test.setTimeout(120000);
 fake.settings.chat.autoContinue=false;
 try {
  const conversation=await fresh();
  await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
  await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
  await send(page,'CALL skills_list {}\nCALL web_search {"query":"courses"}\nREPLY never');
  const live=page.locator('li[data-live]');
  await expect(live.locator('.steps__toggle')).toHaveText('Looked at its Skills',{timeout:20000});
  const stored=(await storedOf(conversation));
  await expect.poll(()=>liveOf(stored)?.pending.size,{timeout:20000}).toBe(1);
  fake.settings.chat.restart();
  await expect(page.locator('[data-outcome="cut"]')).toHaveText(/Ads was cut off when the Engine restarted/,{timeout:30000});
  await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0);
  await expect(live).toHaveCount(0);
  await expect(page.locator('.msg[data-author=person]').filter({hasText:'REPLY never'})).toHaveCount(1);
  await send(page,'REPLY Back after the restart.');
  await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Back after the restart\./,{timeout:20000});
  await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0,{timeout:20000});
 } finally { fake.settings.chat.autoContinue=true; }
});

// The pinned Engine runs a turn its restart cut again on its own when the session is resumed soon after (read in its
// code: desktop.auto_continue). gtmworks resumes it as Hermes Desktop does, and follows that as the Agent's next Turn:
// the Engine's note it is sent with is not drawn as the person's message.
test('the Engine restarts mid-Turn and runs it again on its own: the Agent is shown working on it, and its reply lands under the one message',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,working);
 await expect(page.locator('li[data-live] .steps__toggle')).toHaveText('Looked at its Skills',{timeout:20000});
 const stored=(await storedOf(conversation));
 await expect.poll(()=>liveOf(stored)?.pending.size,{timeout:20000}).toBe(1);
 fake.settings.chat.restart();
 // The Engine's run again asks its approval again, on the new live session.
 await expect.poll(()=>liveOf(stored)?.pending.size,{timeout:30000}).toBe(1);
 await expect(page.getByRole('button',{name:'Stop Ads'})).toBeVisible({timeout:20000});
 allow(stored);
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/The plan is ready\./,{timeout:20000});
 await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0,{timeout:20000});
 await page.reload();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/The plan is ready\./,{timeout:20000});
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(1);
 // What the cut turn did and the Engine's run of it again are one reply, under the one message: no cut turn before it.
 await expect(page.locator('.msg[data-author=agent]')).toHaveCount(1);
 await expect(page.getByText('System note')).toHaveCount(0);
});

test('archiving a Conversation while its Turn runs names that work in the one confirmation, and stops the Turn',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'DELAY 30\nREPLY never');
 await expect.poll(async()=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 const stored=(await storedOf(conversation));
 await page.getByRole('button',{name:'More: this conversation'}).click();
 await page.getByRole('menuitem',{name:'Archive'}).click();
 const dialog=page.getByRole('dialog',{name:'Archive the conversation?'});
 await expect(dialog.locator('.cf-row')).toHaveText([/^Ads stops working on /]);
 await dialog.getByRole('button',{name:'Archive and stop'}).click();
 await expect(page.locator('.toast').filter({hasText:'Archived'})).toBeVisible({timeout:20000});
 await expect.poll(()=>liveOf(stored).running,{timeout:20000}).toBe(false);
});

test('with no socket to hold, the Conversation still opens on its last messages',async({page})=>{
 test.setTimeout(120000);
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads','${session}')`);
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar, the plan is below.',timestamp:2}]});
 fake.settings.chatRefused=true;
 for(const socket of fake.settings.chat.sockets) socket.terminate();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Hi Omar, the plan is below\./,{timeout:20000});
 await expect(page.locator('.msg[data-author=person]')).toHaveText(/Hello/);
 // A message has no socket to go on: it is not sent and stays in the box.
 await send(page,'REPLY later');
 await expect(page.getByText(/^Not sent: the agent engine didn’t answer/)).toBeVisible({timeout:20000});
 await expect(page.getByLabel('Message',{exact:true})).toHaveValue('REPLY later');
});

// #1484: the Engine's question and Permission request of a Turn, answered from the page. A tool whose call asks the
// Engine's approval under one rule key (`publish`, the same key on every call of one test) stands for a plugin's hook.
const publishing=()=>{
 const key=`publish:${randomUUID()}`;
 fake.settings.chat.tools.set('publish',{approval:()=>({command:'post to the page',description:'Publish the post',pattern_key:key}),run:()=>({published:true})});
 return key;
};
const permissionCard=(page:Page)=>page.getByRole('group',{name:'Approval request: Publish the post'});

test('a question of one part is answered from its card or the message box, and the Turn carries on with the answer',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'CALL clarify {"question":"Which city?","choices":["Cairo","Giza"]}\nREPLY City noted.');
 const city=page.getByRole('group',{name:'Which city?'});
 await city.getByRole('button',{name:/Giza/}).click({timeout:20000});
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/City noted\./,{timeout:20000});
 await expect(city).toHaveAttribute('aria-label','Which city?: Answered');
 await send(page,'CALL clarify {"question":"What is the course called?"}\nREPLY Name noted.');
 await expect(page.getByRole('group',{name:'What is the course called?'})).toBeVisible({timeout:20000});
 await send(page,'Accounting 101');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Name noted\./,{timeout:20000});
 const tools=fake.settings.sessions.get(await storedOf(conversation))!.messages.filter((row:{role:string})=>row.role==='tool').map((row:{content:string})=>JSON.parse(row.content).responses[0].user_response);
 expect(tools).toEqual(['Giza','Accounting 101']);
 await expect(page.getByRole('group',{name:'What is the course called?: Answered'})).toContainText('Accounting 101');
});

test('words sent at the moment a question is drawn answer it, never queued behind the Turn that waits for them (#4455)',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 const box=page.getByLabel('Message',{exact:true});
 await expect(box).toBeVisible({timeout:20000});
 // Enter is pressed as the card enters the page, before the browser draws another frame.
 await box.evaluate(field=>new MutationObserver((_,watch)=>{
  if(!document.querySelector('[role=group][aria-label="What is the course called?"]')) return;
  watch.disconnect(); field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}));
 }).observe(document.body,{childList:true,subtree:true,attributes:true}));
 await send(page,'DELAY 30\nCALL clarify {"question":"What is the course called?"}\nREPLY Name noted.');
 await expect(page.getByRole('button',{name:'Stop Ads'})).toBeVisible({timeout:20000});
 await expect(box).toHaveValue('');
 await box.fill('Accounting 101');
 const stored=await storedOf(conversation);
 await expect.poll(()=>fake.settings.chat.held.has(liveOf(stored)?.live),{timeout:20000}).toBe(true);
 fake.settings.chat.release(liveOf(stored).live);
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Name noted\./,{timeout:20000});
 await expect(page.getByRole('group',{name:'What is the course called?: Answered'})).toContainText('Accounting 101');
 await expect(page.getByRole('region',{name:'Queued messages'})).toHaveCount(0);
});

test('words an Agent writes with its question show above the card while it waits, and stay after the answer, the Turn and a reload',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 const plan='Here is the plan in two lines: 1) Open short. 2) Warn before writing.';
 await send(page,`SAY ${plan}\nCALL clarify {"question":"Which tone?","choices":["Professional","Friendly"]}\nREPLY Done: written.`);
 // While the Turn waits, the live turn draws the words above its card.
 const live=page.locator('li[data-live]');
 const card=page.getByRole('group',{name:'Which tone?'});
 await expect(card).toBeVisible({timeout:20000});
 await expect(live.locator('.bubble--agent')).toContainText(plan);
 const [wordsBox,cardBox]=await Promise.all([live.locator('.bubble--agent').boundingBox(),card.boundingBox()]);
 expect(wordsBox!.y).toBeLessThan(cardBox!.y);
 await card.getByRole('button',{name:/Professional/}).click({timeout:20000});
 // Once the Turn ends, the session's asked row draws the same words above the answered card, once.
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Done: written\./,{timeout:20000});
 const asked=page.locator('[data-kind=asked]');
 await expect(asked.locator('.bubble--agent')).toHaveCount(1);
 await expect(asked.locator('.bubble--agent')).toContainText(plan);
 await expect(asked).toContainText('Which tone?');
 // A reload reads the session again and still draws them.
 await page.reload();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Done: written\./,{timeout:20000});
 await expect(page.locator('[data-kind=asked] .bubble--agent')).toHaveCount(1);
 await expect(page.locator('[data-kind=asked] .bubble--agent')).toContainText(plan);
});

test('words of an answered question stay above its card when a second question follows in the Turn',async({page,context})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 const first='The first plan: open short.';
 const second='The second plan: ask once.';
 await send(page,`SAY ${first}\nCALL clarify {"question":"First tone?","choices":["Professional","Friendly"]}\nSAY ${second}\nCALL clarify {"question":"Second tone?","choices":["Professional","Friendly"]}\nREPLY Both noted.`);
 await page.getByRole('group',{name:'First tone?'}).getByRole('button',{name:/Professional/}).click({timeout:20000});
 await expect(page.getByRole('group',{name:'Second tone?'})).toBeVisible({timeout:20000});
 // A tab opened while the second question waits reads the session, so the answered question's row is drawn too.
 const tab=await context.newPage();
 await open(tab,conversation);
 const card=tab.getByRole('group',{name:'Second tone?'});
 await expect(card).toBeVisible({timeout:20000});
 const firstRow=tab.locator('[data-kind=asked]').filter({hasText:first});
 await expect(firstRow).toHaveCount(1);
 await expect(firstRow.locator('.bubble--agent')).toContainText(first);
 await expect(firstRow.getByRole('group',{name:'First tone?: Answered'})).toBeVisible();
 // The live reply carries only the words of the question it waits on.
 const live=tab.locator('li[data-live]');
 await expect(live.locator('.bubble--agent')).toContainText(second);
 await expect(live.locator('.bubble--agent')).not.toContainText(first);
 await expect(tab.locator('.bubble--agent').filter({hasText:first})).toHaveCount(1);
 await card.getByRole('button',{name:/Professional/}).click({timeout:20000});
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Both noted\./,{timeout:20000});
 await expect(tab.locator('.bubble--agent').filter({hasText:first})).toHaveCount(1);
});

test('a file a question names stays drawn while the Turn waits on it',async({page,context})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,`SAY Here is the brief: MEDIA: /work/${profile}/brief.pdf\nCALL clarify {"question":"Send it?","choices":["Now","Later"]}\nREPLY Here it is.`);
 await expect(page.getByRole('group',{name:'Send it?'})).toBeVisible({timeout:20000});
 // A tab opened while the question waits reads the session's asked row, whose file stays drawn while the live words carry it.
 const tab=await context.newPage();
 await open(tab,conversation);
 await expect(tab.getByRole('group',{name:'Send it?'})).toBeVisible({timeout:20000});
 await expect(tab.locator('.file-chip').filter({hasText:'brief.pdf'})).toHaveCount(1);
 await tab.getByRole('group',{name:'Send it?'}).getByRole('button',{name:'Now'}).click({timeout:20000});
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Here it is\./,{timeout:20000});
 await expect(tab.locator('.file-chip').filter({hasText:'brief.pdf'})).toHaveCount(1);
});

test('words sent from the message box answer the parts of a question still open, beside what its card already holds (#5251)',async({page})=>{
 test.setTimeout(120000);
 const other=await fresh(); const conversation=await fresh();
 await page.setViewportSize({width:1440,height:900}); await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 const box=page.getByLabel('Message',{exact:true}); await expect(box).toBeVisible({timeout:20000});
 await send(page,'CALL clarify {"questions":[{"question":"Which offer leads?","choices":["Free delivery","A tasting box"]},{"question":"Who is it for?","choices":["Subscribers","Everyone"]},{"question":"Which days?","choices":["Monday","Friday"],"multi_select":true}]}\nREPLY Written for them.');
 const card=page.locator('.reply-card--parts'); await expect(card.getByRole('status')).toHaveText('0 of 3 answered',{timeout:20000});
 await card.getByRole('group',{name:'Which offer leads?'}).getByRole('button',{name:'A tasting box'}).click();
 // A look at another chat leaves the choice on the card.
 await page.locator('.sidebar').locator(`a[href$="/conversations/${other}"]`).first().click(); await page.waitForURL(`**/conversations/${other}`); await expect(card).toHaveCount(0);
 await page.locator('.sidebar').locator(`a[href$="/conversations/${conversation}"]`).first().click();
 await expect(card.getByRole('status')).toHaveText('1 of 3 answered',{timeout:20000});
 await expect(card.getByRole('button',{name:'A tasting box'})).toHaveAttribute('aria-pressed','true');
 await send(page,'Subscribers first, on Friday');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Written for them\./,{timeout:20000});
 await expect(page.getByText('1 queued')).toHaveCount(0);
 const tool=fake.settings.sessions.get(await storedOf(conversation))!.messages.find((row:{role:string})=>row.role==='tool') as {content:string};
 expect(JSON.parse(tool.content).responses.map((each:{status:string,user_response:unknown})=>[each.status,each.user_response]))
  .toEqual([['answered','A tasting box'],['answered','Subscribers first, on Friday'],['answered',['Subscribers first, on Friday']]]);
});

test('a question of three parts shows its progress, takes words in place of a choice, lets one be skipped, is confirmed once, and stays answered',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'CALL clarify {"questions":[{"question":"Which plan?","choices":["Starter","Team"]},{"question":"Which channels?","choices":["Ads","Email","SEO"],"multi_select":true},{"question":"Anything else?"}]}\nREPLY Noted, thank you.');
 const card=page.locator('.reply-card--parts');
 await expect(card.getByRole('status')).toHaveText('0 of 3 answered',{timeout:20000});
 const confirm=card.getByRole('button',{name:'Confirm and continue'});
 await expect(confirm).toBeDisabled();
 const plan=card.getByRole('group',{name:'Which plan?'});
 await plan.getByRole('button',{name:'Team'}).click();
 // Words typed beside the choices replace the pick, as the single question takes them.
 await plan.getByLabel('Your answer to: Which plan?').fill('Enterprise');
 await expect(plan.getByRole('button',{name:'Team'})).toHaveAttribute('aria-pressed','false');
 const channels=card.getByRole('group',{name:'Which channels?'});
 await channels.getByRole('button',{name:'Ads'}).click();
 await channels.getByRole('button',{name:'SEO'}).click();
 await expect(card.getByRole('status')).toHaveText('2 of 3 answered');
 await card.getByRole('group',{name:'Anything else?'}).getByRole('button',{name:'Skip'}).click();
 await expect(card.getByRole('group',{name:'Anything else?'})).toContainText('Skipped');
 // Nothing reached the Engine before the one Confirm: the question waits with no part locked.
 const stored=(await storedOf(conversation));
 const waiting=[...liveOf(stored).pending.values()];
 expect(waiting.length).toBe(1);
 expect(waiting[0].locked).toEqual({});
 await confirm.click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Noted, thank you\./,{timeout:20000});
 const tool=fake.settings.sessions.get(stored)!.messages.find((row:{role:string})=>row.role==='tool') as {content:string};
 expect(JSON.parse(tool.content).responses.map((each:{status:string,user_response:unknown})=>[each.status,each.user_response]))
  .toEqual([['answered','Enterprise'],['answered',['Ads','SEO']],['skipped',null]]);
 // The answered question stays in the Conversation with what was given (#1340), each part as it was answered.
 await page.reload();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Noted, thank you\./,{timeout:20000});
 await expect(page.getByRole('group',{name:'Which plan?: Answered'})).toContainText('Enterprise');
 await expect(page.getByRole('group',{name:'Which channels?: Answered'})).toContainText(/Ads[\s\S]*SEO/);
 await expect(page.getByRole('group',{name:'Anything else?'})).toContainText('Skipped');
});

test('a Permission request offers three choices; for the rest of this Conversation is not asked again in it, and is asked in another',async({page})=>{
 test.setTimeout(120000);
 publishing();
 const conversation=await fresh(contributor);
 await signIn(page,'reviewer@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'CALL publish {}\nHOLD\nREPLY Published once.');
 const card=permissionCard(page);
 // A Contributor is not offered Always allow.
 await expect(card.getByRole('button')).toHaveText(['Deny','For this conversation','Allow once'],{timeout:20000});
 await card.getByRole('button',{name:'For this conversation'}).click();
 await expect(card).toContainText('Allowed for this conversation');
 fake.settings.chat.release(liveOf(await storedOf(conversation)).live);
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Published once\./,{timeout:20000});
 await send(page,'CALL publish {}\nREPLY Published again.');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Published again\./,{timeout:20000});
 await expect(permissionCard(page)).toHaveCount(0);
 // Another Conversation of the same Agent asks again.
 const other=await fresh(contributor);
 await open(page,other);
 await send(page,'CALL publish {}\nREPLY Asked there.');
 await expect(permissionCard(page).getByRole('button',{name:'Allow once'})).toBeVisible({timeout:20000});
 await permissionCard(page).getByRole('button',{name:'Allow once'}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Asked there\./,{timeout:20000});
});

test('a Manager is offered Always allow, and it lands on the Agent\'s own profile as today',async({page})=>{
 test.setTimeout(120000);
 const key=publishing();
 await laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${agent}') on conflict do nothing`);
 const conversation=await fresh(manager);
 await signIn(page,'manager@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'CALL publish {}\nHOLD\nREPLY Published for good.');
 const card=permissionCard(page);
 await expect(card.getByRole('button')).toHaveText(['Deny','Always allow','For this conversation','Allow once'],{timeout:20000});
 await card.getByRole('button',{name:'Always allow'}).click();
 await expect(card).toContainText('Always allowed');
 fake.settings.chat.release(liveOf(await storedOf(conversation)).live);
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Published for good\./,{timeout:20000});
 expect((fake.settings.profiles.get(profile)!.config as {command_allowlist?:string[]}).command_allowlist).toContain(key);
 expect((await list(`select allowed_by from public.agent_permission_allowed where agent_id='${agent}' and entry='${key}'`))).toEqual([{allowed_by:manager}]);
});

test('a request raised while no page is open waits for its person, and is answered when they open the Conversation',async({page,context})=>{
 test.setTimeout(120000);
 publishing();
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'DELAY 30\nCALL publish {}\nREPLY Published while away.');
 await expect.poll(async()=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 const stored=(await storedOf(conversation));
 await page.close();
 // With no page open, the Turn goes on and the Engine asks gtmworks's holder.
 fake.settings.chat.release(liveOf(stored).live);
 await expect.poll(()=>liveOf(stored).pending.size,{timeout:20000}).toBe(1);
 const again=await context.newPage();
 await open(again,conversation);
 await permissionCard(again).getByRole('button',{name:'Allow once'}).click({timeout:20000});
 await expect(again.locator('.msg[data-author=agent]').last()).toHaveText(/Published while away\./,{timeout:20000});
});

test('a request nobody answers is shown as not allowed after the Engine\'s limit',async({page})=>{
 test.setTimeout(120000);
 publishing();
 fake.settings.chat.approvalTimeout=3000;
 try {
  const conversation=await fresh();
  await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
  await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
  // The Turn is held after its Step, so the card is read before the reply ends the Turn.
  await send(page,'CALL publish {}\nHOLD\nREPLY Not published.');
  const card=permissionCard(page);
  await expect(card.getByRole('button',{name:'Allow once'})).toBeVisible({timeout:20000});
  await expect(card).toContainText('Not allowed',{timeout:20000});
  await expect(card.getByRole('button')).toHaveCount(0);
  const stored=(await storedOf(conversation));
  expect(fake.settings.sessions.get(stored)!.messages.some((row:{role:string,content?:unknown})=>row.role==='tool'&&String(row.content).includes('timed out without user response'))).toBe(true);
  fake.settings.chat.release(liveOf(stored).live);
  await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Not published\./,{timeout:20000});
 } finally { fake.settings.chat.approvalTimeout=300000; }
});

// #1487: the Agent's thinking in a Turn, from the Engine's reasoning as it streams and as its session keeps it.
const thinkingTurn='THINK Totals by channel first.\nTHINK Then the week-2 plan.\nDELAY 1\nREPLY The plan is ready.';
// The row first holds no session (null), then the one gtmworks chose, then the Engine's: the release waits for the
// Engine's. `String(null)` is no `gtmworks-` id, so a read before the send wrote the row named no session at all (#1933).
const released=async(conversation:string)=>{
 await expect.poll(async()=>(await list(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id,{timeout:20000}).toMatch(/^(?!gtmworks-)./);
 const stored=(await storedOf(conversation));
 await expect.poll(()=>fake.settings.chat.release(liveOf(stored)?.live??''),{timeout:20000}).toBe(true);
};

test('the Agent\'s thinking shows live, folds to how long it took, opens with a press, and the person\'s fold holds across Conversations and reloads',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,thinkingTurn);
 // While the model reasons (its next call held), the line reads "Thinking", and its card holds the thought as it is written.
 const live=page.locator('li[data-live]');
 await expect(live.locator('.steps__said')).toHaveText('Thinking',{timeout:20000});
 await expect(live.locator('.think__start')).toBeVisible({timeout:20000});
 await expect(live.locator('.think__start')).toHaveText(/Then the week-2 plan\.$/,{timeout:20000});
 await released(conversation);
 const reply=page.locator('.msg[data-author=agent]');
 await expect(reply).toHaveText(/The plan is ready\./,{timeout:20000});
 // After the Turn its card folds to the line that says how long it thought (#5811); the thought in it is folded by default, and
 // opens to the text with a press.
 const line=reply.locator('.steps__toggle'); const fold=reply.locator('.think .step__open');
 await expect(line).toHaveText('Thought briefly'); await expect(line).toHaveAttribute('aria-expanded','false');
 await line.click();
 await expect(fold).toHaveAttribute('aria-expanded','false');
 const body=reply.locator('.think__body');
 await expect(body).toBeHidden();
 await fold.click();
 await expect(body).toBeVisible();
 await expect(body).toHaveText('Totals by channel first.\nThen the week-2 plan.');
 // Read back from the Engine after a reload, and open, as the person last left one.
 await page.reload();
 await expect(line).toHaveText('Thought briefly',{timeout:20000}); await expect(line).toHaveAttribute('aria-expanded','false');
 await line.click();
 await expect(fold).toHaveAttribute('aria-expanded','true');
 await expect(body).toHaveText('Totals by channel first.\nThen the week-2 plan.');
 // Another Conversation's thinking opens too; folding it there folds them by default again, after a reload too.
 const other=await fresh();
 await open(page,other);
 await send(page,thinkingTurn);
 await released(other);
 await expect(reply).toHaveText(/The plan is ready\./,{timeout:20000});
 await line.click();
 await expect(fold).toHaveAttribute('aria-expanded','true');
 await fold.click();
 await expect(body).toBeHidden();
 await open(page,conversation);
 await line.click({timeout:20000});
 await expect(fold).toHaveAttribute('aria-expanded','false',{timeout:20000});
 await expect(body).toBeHidden();
 // gtmworks keeps none of the thinking: no row of the Conversations holds it.
 expect((await list(`select count(*)::int as kept from public.conversations c where row_to_json(c)::text like '%week-2 plan%'`))[0].kept).toBe(0);
});

// #5523: each piece of thinking stands before the calls it led to.
test('the Agent\'s thinking and Steps are drawn in the order they happened live, after a reload mid-Turn and once the reply is in',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'THINK Look for it first.\nCALL skills_list {"category":"leads"}\nCALL skills_list {}\nTHINK Now the totals.\nCALL skills_list {"category":"totals"}\nHOLD\nREPLY The plan is ready.');
 const working=['thinking','Looked at its Skills','Looked at its Skills','thinking','Looked at its Skills'];
 await expect.poll(()=>turnOrder(page),{timeout:20000}).toEqual(working);
 await page.reload();
 await expect(page.locator('li[data-live]')).toHaveCount(1,{timeout:20000});
 await expect.poll(()=>turnOrder(page),{timeout:20000}).toEqual(working);
 await released(conversation);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/The plan is ready\./,{timeout:20000});
 expect(await turnOrder(page)).toEqual([...working,'words']);
 await page.reload();
 await expect.poll(()=>turnOrder(page),{timeout:20000}).toEqual([...working,'words']);
 // The Step after the second thought opens to its own call.
 const last=page.locator('.msg[data-author=agent] .step').last();
 await last.locator('.step__open').click();
 await expect(last.locator('.sdet')).toContainText('totals',{timeout:20000});
});

test('thinking the Engine did not keep shows live, and no empty line is left after the Turn or a reload',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,`UNKEPT\n${thinkingTurn}`);
 await expect(page.locator('li[data-live] .steps__toggle:enabled')).toContainText('Thinking',{timeout:20000});
 await released(conversation);
 const reply=page.locator('.msg[data-author=agent]');
 await expect(reply).toHaveText(/The plan is ready\./,{timeout:20000});
 await expect(page.locator('.steps')).toHaveCount(0);
 await page.reload();
 await expect(reply).toHaveText(/The plan is ready\./,{timeout:20000});
 await expect(page.locator('.steps')).toHaveCount(0);
});

// #1485: everything that leaned on a Conversation's Run is carried by a socket Turn, as each Run test proves it.

test('while a Turn runs its Agent\'s face works for everyone who sees it, and the list reads it Running, then Waiting on you while it asks',async({page,browser})=>{
 test.setTimeout(120000);
 // tests/agent-details.spec.ts and tests/all-conversations.spec.ts read the same open Turn on their own pages (#1511).
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'DELAY 30\nCALL web_search {"query":"courses"}\nREPLY searched');
 await expect.poll(async()=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 const stored=(await storedOf(conversation));
 // A Contributor who sees Ads, on another page, sees it at work from the sidebar's poll.
 const other=await browser.newPage();
 try {
  await signIn(other,'reviewer@example.com','/c/pq-learning/home');
  await expect(other.locator(`.sidebar .agent-tile[data-agent="${agent}"] .fw > .dot`)).toHaveClass('dot dot--working',{timeout:20000});
  // The person's own list: Running while it works.
  const row=page.locator('.cv-list .cv-row').filter({has:page.locator(`a[href$="/conversations/${conversation}"]`)});
  await page.goto('/c/pq-learning/conversations');
  await expect(row).toContainText('Running',{timeout:20000});
  // It asks the Engine's approval: Waiting on you.
  fake.settings.chat.release(liveOf(stored).live);
  await expect.poll(()=>liveOf(stored).pending.size,{timeout:20000}).toBe(1);
  await expect(async()=>{ await page.reload(); await expect(row).toContainText('Waiting on you',{timeout:2000}); }).toPass({timeout:30000});
  allow(stored);
  await expect.poll(()=>liveOf(stored).running,{timeout:20000}).toBe(false);
  await expect(other.locator(`.sidebar .agent-tile[data-agent="${agent}"] .fw > .dot`)).toHaveClass('dot dot--idle',{timeout:20000});
  await page.reload();
  await expect(row).not.toContainText('Running');
  await expect(row).not.toContainText('Waiting on you');
 } finally { await other.close(); }
});

test('the usage the Engine counted shows under the Conversation once its Turn ends, and none while its first Turn runs, which counts its time',async({page})=>{
 test.setTimeout(120000);
 // As tests/engine-handle-roles.spec.ts reads a Run's session's usage.
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'DELAY 1\nCALL skills_list {}\nREPLY counted');
 // #1549: while the first Turn runs, the line counts how long it has run, and no usage line reads 0.
 await expect.poll(async()=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 const time=page.locator('li[data-live] .steps__time');
 const seconds=async()=>{ const read=/^(?:(\d+)m )?(\d+)s$/.exec(await time.textContent({timeout:1000}).catch(()=>'')??''); return read?Number(read[1]??0)*60+Number(read[2]):-1; };
 await expect.poll(seconds,{timeout:20000}).toBeGreaterThanOrEqual(1);
 await expect(page.locator('[data-usage]')).toHaveCount(0);
 // It counts on, and opened again mid-Turn it counts from the Turn's start, not from 0: the first time drawn after the
 // reload is no less than the last one drawn before it.
 await expect.poll(seconds,{timeout:20000}).toBeGreaterThanOrEqual(3);
 const before=await seconds();
 await page.reload();
 await expect(time).toBeVisible({timeout:20000});
 expect(await seconds()).toBeGreaterThanOrEqual(before);
 await expect(page.locator('[data-usage]')).toHaveCount(0);
 fake.settings.chat.release(liveOf(await storedOf(conversation)).live);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/counted/,{timeout:20000});
 await expect(page.locator('[data-usage]')).toHaveText('1,212 tokens (1,200 in, 12 out)',{timeout:20000});
});

test('a Conversation whose session the Engine already holds takes its next Turn on the socket and shows its whole history, migrated nowhere',async({page})=>{
 test.setTimeout(120000);
 // A Conversation made before #1511, when a Run carried its messages: its row names a session the Engine keeps, with
 // the history that Run left.
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Write the plan',timestamp:1},{role:'assistant',content:'Reply to: Write the plan',finish_reason:'stop',timestamp:2}]});
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads','${session}')`);
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText([/Reply to: Write the plan/],{timeout:20000});
 const runs=fake.settings.runs.length;
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'REPLY on the socket now');
 const replies=page.locator('.msg[data-author=agent]');
 await expect(replies).toHaveText([/Reply to: Write the plan/,/on the socket now/],{timeout:20000});
 await page.reload();
 await expect(replies).toHaveText([/Reply to: Write the plan/,/on the socket now/],{timeout:20000});
 await expect(page.locator('.msg[data-author=person]')).toHaveText([/Write the plan/,/REPLY on the socket now/]);
 // The same session, resumed: the row names it still, and no Run carried the second message.
 expect(await storedOf(conversation)).toBe(session);
 expect(liveOf(session)).toBeTruthy();
 expect(fake.settings.runs.length).toBe(runs);
});

test('an Administrator\'s socket Conversation with the main Agent makes an Agent; a Manager\'s same ask is refused with today\'s words',async({page})=>{
 test.setTimeout(180000);
 // As tests/main-agent-makes-agent.spec.ts proves on a Run: the plugin's gate reads the Owner mark gtmworks sets on the
 // session's stored id before each Turn. The fake model says what its tool answered.
 const lead=await leadOf();
 fake.settings.pluginsLoaded.set(profile,'gtmworks plugin.');
 fake.settings.chat.replyFrom=(reply,answers)=>answers.map(answer=>answer?.success?`I made ${answer.name}.`:String(answer?.error??'')).join(' ')||reply;
 const made=fake.settings.agentsMade.length;
 try {
  const mine=await fresh(omar,{id:lead,name:'Lead'});
  await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${mine}`);
  await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
  await send(page,'CALL gtmworks_make_agent {"name":"Pricer","speciality":"Prices the courses"}');
  await expect(page.locator('.msg[data-author=agent]')).toHaveText(/I made Pricer\./,{timeout:20000});
  expect(fake.settings.agentsMade.length).toBe(made+1);
  const stored=(await storedOf(mine));
  expect(fake.settings.ownerSessions.get(profile)?.get(stored)).toMatchObject({person:omar,tools:['make','pause']});
  await expect(page.getByRole('region',{name:'Agents'}).getByRole('link',{name:/^Team chat with Pricer/})).toBeVisible({timeout:20000});
  await page.context().clearCookies();

  const theirs=await fresh(manager,{id:lead,name:'Lead'});
  await signIn(page,'manager@example.com',`/c/pq-learning/conversations/${theirs}`);
  await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
  await send(page,'CALL gtmworks_make_agent {"name":"Lister","speciality":"Lists the leads"}');
  await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Only an Administrator of this Company can make an Agent\. Ask an Administrator to make it\./,{timeout:20000});
  expect(fake.settings.agentsMade.length,'nothing more was made').toBe(made+1);
  expect(fake.settings.ownerSessions.get(profile)?.get(await storedOf(theirs))?.tools,'a Manager\'s mark is for the Pause alone (#5938)').toEqual(['connections','pause']);
 } finally { await laneRunAsync(`update public.members set role='manager' where company_id='${company}' and person_id='${manager}'`); }
});

test('an Administrator who stops being one loses the mark, and their next ask in the same socket Conversation is refused',async({page,browser})=>{
 test.setTimeout(180000);
 const lead=await leadOf();
 fake.settings.pluginsLoaded.set(profile,'gtmworks plugin.');
 fake.settings.chat.replyFrom=(reply,answers)=>answers.map(answer=>answer?.success?`I made ${answer.name}.`:String(answer?.error??'')).join(' ')||reply;
 await laneRunAsync(`update public.members set role='owner' where company_id='${company}' and person_id='${manager}'`);
 try {
  const conversation=await fresh(manager,{id:lead,name:'Lead'});
  await signIn(page,'manager@example.com',`/c/pq-learning/conversations/${conversation}`);
  await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
  await send(page,'REPLY Hello');
  await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Hello/,{timeout:20000});
  const stored=(await storedOf(conversation));
  expect(fake.settings.ownerSessions.get(profile)?.get(stored)?.person).toBe(manager);
  // Omar changes their Role in Settings, as an Owner does (tests/main-agent-makes-agent.spec.ts).
  const other=await browser.newContext(); const owner=await other.newPage();
  try {
   await signIn(owner,'omar@example.com','/c/pq-learning/settings?section=members');
   await openedMember(owner.getByRole('main',{name:'Settings'}),'Marta');
   await owner.getByRole('combobox',{name:'Member role · Marta',exact:true}).selectOption('manager');
   await owner.getByRole('button',{name:'Save · Marta'}).click();
   await expect(owner.getByRole('main',{name:'Settings'}).getByRole('row').filter({has:owner.locator('.ta-name bdi',{hasText:/^Marta$/})}).locator('.ta-role')).toHaveText('Manager');
  } finally { await other.close(); }
  expect(fake.settings.ownerSessions.get(profile)?.has(stored),'the mark was taken off').toBe(false);
  const made=fake.settings.agentsMade.length;
  await send(page,'CALL gtmworks_make_agent {"name":"Lister","speciality":"Lists the leads"}');
  await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Only an Administrator of this Company can make an Agent\./,{timeout:20000});
  expect(fake.settings.agentsMade.length,'nothing was made').toBe(made);
  expect(fake.settings.ownerSessions.get(profile)?.get(stored)?.tools,'the new mark is a Manager\'s, for the Pause alone (#5938)').toEqual(['connections','pause']);
 } finally { await laneRunAsync(`update public.members set role='manager' where company_id='${company}' and person_id='${manager}'`); }
});

test('a Turn the Fallback model answered is one line in the Activity log, though two tabs read it',async({page,context})=>{
 test.setTimeout(120000);
 // As tests/provider-fallback.spec.ts proves for a Run: the Agent's profile holds Claude Sonnet as its Fallback model,
 // and the Engine moves the Turn to it.
 const moves=async()=>(await list(`select details from public.company_log where company_id='${company}' and action='fallback_model_used' order by id`));
 const before=(await moves()).length;
 const held=fake.settings.profiles.get(profile)!;
 const was={provider:held.provider,model:held.model,config:held.config};
 Object.assign(held,{provider:'custom',model:'fake-model',config:{...held.config,fallback_providers:[{provider:'anthropic',model:'claude-sonnet-4-6'}]}});
 fake.settings.chat.fallbackFor=name=>name===profile?{provider:'anthropic',model:'claude-sonnet-4-6'}:null;
 try {
  const conversation=await fresh();
  await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
  await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
  await send(page,'DELAY 30\nREPLY answered on the fallback');
  await expect.poll(async()=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
  // A second tab follows the same Turn as it runs: only the tab that sent it logs the move. It opens once the Turn has
  // begun; a tab opened before the first message follows it too (#1699).
  const second=await context.newPage(); await open(second,conversation);
  await expect(second.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
  // No reply yet: the Agent's live turn, drawn working from the moment the tab knows the Turn runs (#694), is not one (#1715).
  await expect(second.locator('.msg[data-author=agent]:not([data-live])')).toHaveCount(0);
  fake.settings.chat.release(liveOf(await storedOf(conversation))!.live);
  for(const tab of [page,second]) await expect(tab.locator('.msg[data-author=agent]')).toHaveText(/answered on the fallback/,{timeout:20000});
  await expect.poll(async()=>(await moves()).length,{timeout:20000}).toBe(before+1);
  expect((await moves()).at(-1)).toEqual({details:{from_provider:'custom',from_model:'fake-model',to_provider:'anthropic',to_model:'claude-sonnet-4-6'}});
  await page.goto('/c/pq-learning/log');
  await expect(page.locator('.lgp-body .lg-row').filter({hasText:'answered a request with the Fallback model'})).toHaveCount(before+1);
  // A Turn on the chosen model logs nothing.
  fake.settings.chat.fallbackFor=null;
  await open(second,conversation);
  await send(second,'REPLY on the chosen model');
  await expect(second.locator('.msg[data-author=agent]').last()).toHaveText(/on the chosen model/,{timeout:20000});
  await second.reload();
  await expect(second.locator('.msg[data-author=agent]').last()).toHaveText(/on the chosen model/,{timeout:20000});
  expect((await moves()).length).toBe(before+1);
 } finally { Object.assign(held,was); }
});

test('a socket Conversation exports the Engine\'s own file, and deletes only once its Turn has ended',async({page})=>{
 test.setTimeout(120000);
 // As tests/conversation-delete.spec.ts proves for a Conversation a Run made.
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'DELAY 30\nREPLY kept');
 await expect.poll(async()=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 const stored=(await storedOf(conversation));
 const menu=async(item:string)=>{
  await page.getByRole('button',{name:'More: this conversation'}).click();
  await page.getByRole('menuitem',{name:item}).click();
 };
 const deleting=()=>page.getByRole('dialog',{name:'Delete this conversation?'});
 // Its Turn holds the session: the Engine refuses, and nothing is deleted.
 await menu('Delete');
 await deleting().getByRole('button',{name:'Delete for good'}).click();
 await expect(page.locator('.toast').filter({hasText:'Nothing was deleted: the Agent is still working here. Stop it first.'})).toBeVisible({timeout:20000});
 expect(fake.settings.sessions.has(stored)).toBe(true);
 fake.settings.chat.release(liveOf(stored).live);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/kept/,{timeout:20000});
 const downloading=page.waitForEvent('download');
 await menu('Export');
 const file=JSON.parse(readFileSync((await (await downloading).path())!,'utf8'));
 expect(file.id).toBe(stored);
 expect(file.messages.map((message:{role:string})=>message.role)).toEqual(['user','assistant']);
 await menu('Delete');
 await deleting().getByRole('button',{name:'Delete for good'}).click();
 // Deleted: the page moves to the list (the refusal's toast above also holds the word).
 await expect(page).toHaveURL(/\/c\/pq-learning\/conversations$/,{timeout:20000});
 expect(fake.settings.sessions.has(stored)).toBe(false);
 expect((await list(`select count(*)::int as n from public.conversations where id='${conversation}'`))[0].n).toBe(0);
});
