import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1473 (ADR 0046): with its Company's switch on, a private Conversation's message is a Turn on the Engine's own chat
// socket, which gtmworks's web server holds, not a Run. The reply and each Step show live and stay after a reload; the
// Turn goes on with the page closed, and a page opened again, or a second tab, reads the Steps so far and the rest live.
// The page reaches no socket: it names a Conversation and an act, and another Member's request is refused. The
// Conversation opens on its last messages with no socket to hold. The fake Engine plays a Turn from the message's own
// lines as the probe's fake model did (tests/fake-hermes-socket.mjs: CALL, REPLY, DELAY); a Step that asks the Engine's
// approval holds the Turn mid-way until the test settles it, so no step here waits a fixed time.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>JSON.parse(query(sql)) as Record<string,unknown>[]|{rows:Record<string,unknown>[]};
const list=(sql:string)=>{ const read=rows(sql); return Array.isArray(read)?read:read.rows; };
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const contributor='20000000-0000-0000-0000-000000000003';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`update public.people set language='en' where id in ('${omar}','${contributor}')`);
 query(`do $$ begin
  update public.companies set conversation_socket=true where id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${contributor}','${agent}');
 end $$;`);
 // A tool whose call asks the Engine's approval first, as a plugin's hook does (the probe's line 4.1): its Turn waits there.
 fake.settings.chat.tools.set('web_search',{approval:()=>({command:'web_search',description:'search the web',pattern_key:`web_search:${randomUUID()}`}),run:()=>({results:[]})});
});
test.afterAll(async()=>{ await fake.close(); });
test.afterEach(()=>{ fake.settings.chatRefused=false; });

// The live session the fake Engine holds for a Conversation's stored session.
type LiveChat={stored:string,live:string,running:boolean,queue:unknown[],pending:Map<string,{settle:(answer:object,how:string)=>void,locked:Record<string,unknown>}>};
const liveOf=(stored:string)=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===stored)!;
const storedOf=(conversation:string)=>String(list(`select hermes_session_id from public.conversations where id='${conversation}'`)[0].hermes_session_id);
// The approval the Turn waits on, allowed as the person would allow it once.
const allow=(stored:string)=>{ for(const pending of [...liveOf(stored).pending.values()]) pending.settle({choice:'once'},'resolved'); };
// A new Conversation of `person`, whose first Turn this is: it holds no session yet, and its first send names one that
// the Engine does not hold, so the Engine makes it.
const fresh=(person=omar,{id=agent,name='Ads'}={})=>{
 const conversation=randomUUID();
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${person}','${id}','${name}',null)`);
 return conversation;
};
const open=async(page:Page,conversation:string)=>{
 await page.goto(`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
};
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
const working='CALL skills_list {}\nCALL web_search {"query":"courses"}\nREPLY The plan is ready.';

test('a message is a Turn on the socket: its Steps and its reply show live, then stay after a reload, and no Run is started',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh(); const runs=fake.settings.runs.length;
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,working);
 // The first Step ended and the second is the call made now, while the Turn waits on it.
 const live=page.locator('li[data-live]');
 await expect(live.locator('.steps__toggle')).toHaveText('Used 1 tool',{timeout:20000});
 await expect(page.locator('[data-live] .activity__t')).toContainText('web_search');
 // The row keeps the session the Engine made for the Conversation, by the Engine's own stored id.
 const stored=storedOf(conversation);
 expect(stored).not.toMatch(/^gtmworks-/);
 expect(liveOf(stored).running).toBe(true);
 allow(stored);
 const reply=page.locator('.msg[data-author=agent]');
 await expect(reply).toHaveText(/The plan is ready\./,{timeout:20000});
 await expect(live).toHaveCount(0);
 await page.reload();
 await expect(reply).toHaveText(/The plan is ready\./,{timeout:20000});
 await expect(reply.locator('.steps__toggle')).toContainText('Used 2 tools');
 expect(fake.settings.runs.length,'no Run was started').toBe(runs);
});

test('the page is closed mid-Turn: the Turn goes on, and a page opened again and a second tab read the Steps so far and the rest live',async({page,context})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 // A tab of the same person open before the message is sent follows the Turn too.
 const before=await context.newPage(); await open(before,conversation);
 await send(page,working);
 await expect(before.locator('li[data-live] .steps__toggle')).toHaveText('Used 1 tool',{timeout:20000});
 await expect(page.locator('li[data-live] .steps__toggle')).toHaveText('Used 1 tool',{timeout:20000});
 const stored=storedOf(conversation);
 await page.close();
 // Nobody reads it now; the Turn still runs and still waits on its Step.
 expect(liveOf(stored).running).toBe(true);
 const again=await context.newPage(); const second=await context.newPage();
 for(const tab of [again,second]) {
  await open(tab,conversation);
  await expect(tab.locator('li[data-live] .steps__toggle')).toHaveText('Used 1 tool',{timeout:20000});
  await expect(tab.locator('[data-live] .activity__t')).toContainText('web_search');
 }
 allow(stored);
 for(const tab of [again,second,before]) await expect(tab.locator('.msg[data-author=agent]')).toHaveText(/The plan is ready\./,{timeout:20000});
});

test('a tab that opens while the first message\'s session is being made reads no message yet, then follows the Turn live',async({page,context})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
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
 await expect(other.locator('li[data-live] .steps__toggle')).toHaveText('Used 1 tool',{timeout:20000});
 await expect(other.locator('[data-outcome=unread]')).toHaveCount(0);
 allow(storedOf(conversation));
 for(const tab of [page,other]) await expect(tab.locator('.msg[data-author=agent]')).toHaveText(/The plan is ready\./,{timeout:20000});
});

test('a message sent while a Turn runs is queued by the Engine and runs after it',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'DELAY 30\nREPLY first answer');
 await expect.poll(()=>{ try { return liveOf(storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 const stored=storedOf(conversation);
 await send(page,'REPLY second answer');
 await expect(page.locator('.msg[data-author=person]').last()).toHaveText(/REPLY second answer/,{timeout:5000});
 await expect.poll(()=>liveOf(stored).queue.length,{timeout:10000}).toBe(1);
 fake.settings.chat.release(liveOf(stored).live);
 const replies=page.locator('.msg[data-author=agent]');
 await expect(replies).toHaveText([/first answer/,/second answer/],{timeout:30000});
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(2);
});

test('a Turn that ends before the page\'s live read opens draws its reply once, with no Agent left working',async({page})=>{
 const conversation=fresh();
 // The session's read the page opens with answers only once the Turn ended, and the live read is held back until that
 // read draws the reply: the Turn ended before the live read told anything, as on a slow device.
 const ended=()=>{
  const stored=list(`select hermes_session_id from public.conversations where id='${conversation}'`)[0].hermes_session_id;
  const chat=stored?liveOf(String(stored)) as LiveChat&{seq:number}|undefined:undefined;
  return !!chat&&!chat.running&&chat.seq>0;
 };
 let release=()=>{}; const held=new Promise<void>(resolve=>{ release=resolve; });
 await page.route('**/api/conversation-live?**',async route=>{ await held; await route.continue(); });
 await page.route('**/api/conversations?**intent=read**',async route=>{ await expect.poll(ended,{timeout:30000}).toBe(true); await route.continue(); });
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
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
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'DELAY 30\nREPLY mine');
 await expect.poll(()=>{ try { return liveOf(storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 const other=await browser.newPage();
 await signIn(other,'reviewer@example.com','/c/rs-learning');
 const read=await other.request.get(`/api/conversation-live?company=${company}&conversation=${conversation}`);
 expect(read.status()).toBe(404);
 const stop=await other.request.post('/api/conversations',{data:{company,conversation,run:'t-anything',intent:'stop'}});
 expect(stop.status()).toBe(404);
 const sent=await other.request.post('/api/conversations',{data:{company,conversation,sendKey:randomUUID(),message:'REPLY not theirs'}});
 expect(sent.status()).toBe(404);
 await other.close();
 // The Turn is the person's own still, and ends as theirs.
 const stored=storedOf(conversation);
 expect(liveOf(stored).queue).toEqual([]);
 fake.settings.chat.release(liveOf(stored).live);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/mine/,{timeout:20000});
});

test('an Agent the main Agent makes in a Turn is added as the Owner\'s ask, and shows in the sidebar at once',async({page})=>{
 test.setTimeout(120000);
 // The Company's main Agent on the same profile, and the plugin's tool that makes an Agent (its profile, as the Engine lists it).
 const lead=randomUUID(); const made=`ag-${randomUUID().replaceAll('-','')}`;
 query(`insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead','General',true,'${profile}')`);
 fake.settings.chat.tools.set('gtmworks_make_agent',{run:()=>{
  fake.settings.profiles.set(made,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:'Sorter',description:'Sorts the new leads'});
  return {success:true,profile:made,name:'Sorter'};
 }});
 const conversation=fresh(omar,{id:lead,name:'Lead'});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'CALL gtmworks_make_agent {"name":"Sorter","speciality":"Sorts the new leads"}\nREPLY Sorter is ready.');
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Sorter is ready\./,{timeout:20000});
 await expect(page.getByRole('region',{name:'Agents'}).getByRole('link',{name:/^Sorter/})).toBeVisible({timeout:20000});
 const row=list(`select requested_by from public.hermes_agents where company_id='${company}' and profile='${made}'`);
 expect(row).toEqual([{requested_by:omar}]);
});

test('Stop ends the Turn with the Engine\'s own stop, and Try again sends its words once more, drawn once',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'DELAY 30\nREPLY answered');
 await expect.poll(()=>{ try { return liveOf(storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 await page.getByRole('button',{name:'Stop Ads'}).click();
 const again=page.getByRole('button',{name:'Try again'});
 await expect(again).toBeVisible({timeout:20000});
 const stored=storedOf(conversation);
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

test('Stop with a message queued behind the Turn ends both: the Agent is not left working, and the queued words stay drawn',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'DELAY 30\nREPLY first answer');
 await expect.poll(()=>{ try { return liveOf(storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 const stored=storedOf(conversation);
 await send(page,'REPLY never run');
 await expect.poll(()=>liveOf(stored).queue.length,{timeout:10000}).toBe(1);
 await page.getByRole('button',{name:'Stop Ads'}).click();
 await expect(page.getByText('Ads stopped before replying')).toBeVisible({timeout:20000});
 await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0,{timeout:20000});
 const dropped=page.locator('.msg[data-author=person]').filter({hasText:'REPLY never run'});
 await expect(dropped).toHaveCount(1);
 // The queued message is the person's again, no longer drawn waiting its turn behind work that has ended.
 await expect(dropped).not.toHaveClass(/is-queued/,{timeout:10000});
 await expect.poll(()=>liveOf(stored).running).toBe(false);
 expect(fake.settings.sessions.get(stored)!.messages.some((row:{content?:unknown})=>row.content==='never run')).toBe(false);
});

test('archiving a Conversation while its Turn runs names that work in the one confirmation, and stops the Turn',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'DELAY 30\nREPLY never');
 await expect.poll(()=>{ try { return liveOf(storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 const stored=storedOf(conversation);
 await page.getByRole('button',{name:'More: this conversation'}).click();
 await page.getByRole('menuitem',{name:'Archive the conversation'}).click();
 const dialog=page.getByRole('dialog',{name:'Archive the conversation?'});
 await expect(dialog.locator('.cf-row')).toHaveText([/^Ads stops working on /]);
 await dialog.getByRole('button',{name:'Archive and stop'}).click();
 await expect(page.locator('.toast').filter({hasText:'Archived'})).toBeVisible({timeout:20000});
 await expect.poll(()=>liveOf(stored).running,{timeout:20000}).toBe(false);
});

test('a Run still open when the switch is turned on is followed and stopped as a Run until it ends',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 query(`update public.companies set conversation_socket=false where id='${company}'`);
 fake.settings.liveHold=true;
 try {
  await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
  await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
  await send(page,'Write the plan');
  await expect.poll(()=>(list(`select open_runs from public.conversations where id='${conversation}'`)[0].open_runs as string[]|null)?.length??0,{timeout:20000}).toBe(1);
  const run=fake.settings.runs.at(-1)!;
  query(`update public.companies set conversation_socket=true where id='${company}'`);
  await open(page,conversation);
  await page.getByRole('button',{name:'Stop Ads'}).click({timeout:20000});
  await expect.poll(()=>run.stopped,{timeout:20000}).toBe(true);
  await expect.poll(()=>list(`select open_runs from public.conversations where id='${conversation}'`)[0].open_runs,{timeout:20000}).toEqual([]);
 } finally {
  query(`update public.companies set conversation_socket=true where id='${company}'`);
  fake.settings.liveHold=false;
  for(const run of fake.settings.runs) if(!run.released) fake.settings.release(run.id);
 }
});

test('with no socket to hold, the Conversation still opens on its last messages',async({page})=>{
 test.setTimeout(120000);
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads','${session}')`);
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar, the plan is below.',timestamp:2}]});
 fake.settings.chatRefused=true;
 for(const socket of fake.settings.chat.sockets) socket.terminate();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Hi Omar, the plan is below\./,{timeout:20000});
 await expect(page.locator('.msg[data-author=person]')).toHaveText(/Hello/);
 // A message has no socket to go on: it is not sent and stays in the box.
 await send(page,'REPLY later');
 await expect(page.getByText('The agent engine could not be reached.')).toBeVisible({timeout:20000});
 await expect(page.getByLabel('Message',{exact:true})).toHaveValue('REPLY later');
});

// #1484: the Engine's question and Permission request of a Turn, answered from the page. A tool whose call asks the
// Engine's approval under one rule key (`publish`, the same key on every call of one test) stands for a plugin's hook.
const manager='20000000-0000-0000-0000-000000000002';
const publishing=()=>{
 const key=`publish:${randomUUID()}`;
 fake.settings.chat.tools.set('publish',{approval:()=>({command:'post to the page',description:'Publish the post',pattern_key:key}),run:()=>({published:true})});
 return key;
};
const permissionCard=(page:Page)=>page.getByRole('group',{name:'Approval request: Publish the post'});

test('a question of one part is answered from its card or the message box, and the Turn carries on with the answer',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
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
 const tools=fake.settings.sessions.get(storedOf(conversation))!.messages.filter((row:{role:string})=>row.role==='tool').map((row:{content:string})=>JSON.parse(row.content).responses[0].user_response);
 expect(tools).toEqual(['Giza','Accounting 101']);
 await expect(page.getByRole('group',{name:'What is the course called?: Answered'})).toContainText('Accounting 101');
});

test('a question of three parts shows its progress, takes words in place of a choice, lets one be skipped, is confirmed once, and stays answered',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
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
 const stored=storedOf(conversation);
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
 const conversation=fresh(contributor);
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'CALL publish {}\nHOLD\nREPLY Published once.');
 const card=permissionCard(page);
 // A Contributor is not offered Always allow.
 await expect(card.getByRole('button')).toHaveText(['Don’t allow','For the rest of this conversation','Allow once'],{timeout:20000});
 await card.getByRole('button',{name:'For the rest of this conversation'}).click();
 await expect(card).toContainText('Allowed for this conversation');
 fake.settings.chat.release(liveOf(storedOf(conversation)).live);
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Published once\./,{timeout:20000});
 await send(page,'CALL publish {}\nREPLY Published again.');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Published again\./,{timeout:20000});
 await expect(permissionCard(page)).toHaveCount(0);
 // Another Conversation of the same Agent asks again.
 const other=fresh(contributor);
 await open(page,other);
 await send(page,'CALL publish {}\nREPLY Asked there.');
 await expect(permissionCard(page).getByRole('button',{name:'Allow once'})).toBeVisible({timeout:20000});
 await permissionCard(page).getByRole('button',{name:'Allow once'}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Asked there\./,{timeout:20000});
});

test('a Manager is offered Always allow, and it lands on the Agent\'s own profile as today',async({page})=>{
 test.setTimeout(120000);
 const key=publishing();
 query(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${agent}') on conflict do nothing`);
 const conversation=fresh(manager);
 await signIn(page,'manager@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'CALL publish {}\nHOLD\nREPLY Published for good.');
 const card=permissionCard(page);
 await expect(card.getByRole('button')).toHaveText(['Don’t allow','Always allow','For the rest of this conversation','Allow once'],{timeout:20000});
 await card.getByRole('button',{name:'Always allow'}).click();
 await expect(card).toContainText('Always allowed');
 fake.settings.chat.release(liveOf(storedOf(conversation)).live);
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Published for good\./,{timeout:20000});
 expect((fake.settings.profiles.get(profile)!.config as {command_allowlist?:string[]}).command_allowlist).toContain(key);
 expect(list(`select allowed_by from public.agent_permission_allowed where agent_id='${agent}' and entry='${key}'`)).toEqual([{allowed_by:manager}]);
});

test('a request raised while no page is open waits for its person, and is answered when they open the Conversation',async({page,context})=>{
 test.setTimeout(120000);
 publishing();
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'DELAY 30\nCALL publish {}\nREPLY Published while away.');
 await expect.poll(()=>{ try { return liveOf(storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 const stored=storedOf(conversation);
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
  const conversation=fresh();
  await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
  await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
  // The Turn is held after its Step, so the card is read before the reply ends the Turn.
  await send(page,'CALL publish {}\nHOLD\nREPLY Not published.');
  const card=permissionCard(page);
  await expect(card.getByRole('button',{name:'Allow once'})).toBeVisible({timeout:20000});
  await expect(card).toContainText('Not allowed',{timeout:20000});
  await expect(card.getByRole('button')).toHaveCount(0);
  const stored=storedOf(conversation);
  expect(fake.settings.sessions.get(stored)!.messages.some((row:{role:string,content?:unknown})=>row.role==='tool'&&String(row.content).includes('timed out without user response'))).toBe(true);
  fake.settings.chat.release(liveOf(stored).live);
  await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Not published\./,{timeout:20000});
 } finally { fake.settings.chat.approvalTimeout=300000; }
});
