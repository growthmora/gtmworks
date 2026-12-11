import { test, expect, freshSeed, type Page, laneRowsAsync } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1027 (spec #1017, ADR 0037): a Member opens an Agent's team chat, reads it and writes in it, and every person's name is
// over their message. The chat is the Agent's profile's Bot Chat in the Engine and gtmworks keeps no message of it: the
// fake Engine plays the Bot Chat the probe of #969/#1026 measured (tests/fake-hermes.mjs), and the page reads the session.
// A message is one Run there, its text under the sender's name in the Engine's own shape; gtmworks keeps one row (the
// Company, the Agent, the Member and the Engine's delivery id) and the name is read through it, never another's.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const mainProfile=`co-${'10000000-0000-0000-0000-000000000001'.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
let lead='';
const chatOf=()=>fake.settings.botChats.get(mainProfile)!;
const runsIn=()=>fake.settings.runs.filter(run=>run.session===chatOf()?.id);

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 query(`update public.people set name=case id when '${omar}' then 'Omar' when '${manager}' then 'Nour' else name end,language='en' where id in ('${omar}','${manager}')`);
 query(`update public.hermes_agents set is_default=false where company_id='${company}' and is_default`);
 query(`insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-${company.replaceAll('-','')}',true)
  on conflict (company_id) do update set tools_confirmed=true,tools_pending=false`);
 lead=randomUUID(); const profile=mainProfile;
 // The Agent on its own Engine profile, confirmed, as the worker leaves one it made (#121), and the Company's default so
 // every Member sees it.
 query(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Mona',true,'${profile}')`);
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 // The Agent answers each turn with the sender's name, so the reply is seen to follow the right message.
 fake.settings.reply=(input:string)=>{ const name=/^Message from ([^:]+):/.exec(input)?.[1]; return name?`Got it, ${name}.`:'Got it.'; };
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{
 fake.settings.liveHold=false; fake.settings.writingHold=false; fake.settings.livePace=10; fake.settings.liveSteps=()=>[]; fake.settings.ending='completed';
 for(const run of fake.settings.runs) { fake.settings.releaseWriting(run.id); if(!run.released) fake.settings.release(run.id); }
});
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };

test('a Member opens an Agent\'s team chat: it is made, one Run carries the words under their name, and the same chat is found again',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Mona'})).toBeVisible();
 const made=chatOf();
 expect(made?.id).toMatch(/^local-/);
 expect(fake.settings.sessions.get(made.id)?.messages).toEqual([]);
 await send(page,'First hello');
 // The Member's own message is drawn at once, their name over it, and the reply follows.
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'First hello'})).toBeVisible();
 await expect(page.locator('.msg[data-author=person] .sender--user').last()).toHaveText('Omar');
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Omar');
 // The Run carried the words under the sender's name in the Engine's own shape, and the screen never shows that head.
 const sent=runsIn().at(-1)!;
 expect(sent.input).toBe('Message from Omar: First hello');
 await expect(page.locator('.msg[data-author=person] .bubble').last()).toHaveText('First hello');
 // The row names who wrote it, by the Engine's delivery id.
 let held:Record<string,unknown>[]=[];
 await expect.poll(async()=>(held=await laneRowsAsync(`select delivery_id,person_id,agent_id from public.team_chat_writers where agent_id='${lead}'`)).length,{timeout:10000}).toBe(1);
 expect(held[0].person_id).toBe(omar);
 expect(held[0].delivery_id).toBe((sent as {deliveryId?:string}).deliveryId);
 // A reload finds the same chat, the same message and the same name.
 await page.reload();
 await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Mona'})).toBeVisible();
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(1);
 await expect(page.locator('.msg[data-author=person] .sender--user')).toHaveText('Omar');
 expect(chatOf()?.id).toBe(made.id);
 expect(runsIn().length).toBe(1);
 // No text of a team chat message is in the database: the row is the writer and the delivery id only.
 const marker='First hello';
 // No table of the database keeps the words: every text column of the public schema is searched in one pass, not only
 // the new row, and a column holding them fails the query with its name.
 expect(()=>query(`do $$ declare r record; n bigint; bad text[]:='{}'; begin
  for r in select table_name,column_name from information_schema.columns where table_schema='public' and data_type in ('text','character varying') loop
   execute format('select count(*) from public.%I where %I::text like %L',r.table_name,r.column_name,'%${marker}%') into n;
   if n>0 then bad:=bad||(r.table_name||'.'||r.column_name); end if;
  end loop;
  if cardinality(bad)>0 then raise exception 'team chat text kept in %',bad; end if;
 end $$`)).not.toThrow();
});

test('two Members write in one team chat and each sees both messages with the right names',async({page,browser})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/rs-learning/team/${lead}`);
 await send(page,'From Omar');
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Omar');
 // The page was opened before the send: the idle read brings the other Member's message in without a reload.
 await expect(second.locator('.msg[data-author=person]').filter({hasText:'From Omar'})).toBeVisible({timeout:15000});
 await expect(second.locator('.msg[data-author=person]').filter({hasText:'From Omar'}).locator('.sender--user')).toHaveText('Omar');
 await send(second,'From Nour');
 await expect(second.locator('.msg[data-author=person]').filter({hasText:'From Nour'}).locator('.sender--user')).toHaveText('Nour');
 await expect(second.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Nour');
 await page.reload();
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(3);
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'From Omar'}).locator('.sender--user')).toHaveText('Omar');
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'From Nour'}).locator('.sender--user')).toHaveText('Nour');
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Nour');
 await second.close();
});

test('a message whose writer row is gone is shown as a Member\'s, with no name',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 const run=runsIn().find(one=>String(one.input).includes('From Omar'))!;
 const delivery=(run as {deliveryId?:string}).deliveryId;
 query(`delete from public.team_chat_writers where delivery_id='${delivery}'`);
 await page.reload();
 const message=page.locator('.msg[data-author=person]').filter({hasText:'From Omar'});
 await expect(message).toBeVisible();
 await expect(message.locator('.sender--user')).toHaveText('Member');
 await expect(message.locator('.sender--user')).not.toHaveText('Omar');
});

test('while a Run is open the screen says the Agent is writing and draws its Steps live, a Member has Stop, and the reply shows when it ends',async({page})=>{
 test.setTimeout(120000);
 // #2081: the Engine's one watch of the chat (ADR 0041) draws a Turn's Steps with the Conversation's own parts. The Turn is
 // held after its Steps and the first word of its reply, so the page is seen mid-Turn.
 fake.settings.writingHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'},{tool:'web_search'}];
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 await send(page,'Held hello');
 // The Member's message is drawn at once, before the Engine's session holds it, and the Agent's Steps show as they happen.
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Held hello'})).toBeVisible();
 await expect(page.locator('li[data-live] .steps__toggle')).toHaveText('Used 2 tools',{timeout:20000});
 // A Member who may write has Stop while the Turn runs (#2082).
 await expect(page.locator('.composer__send.is-stop')).toBeVisible();
 // The one line says a question or a permission request cannot be answered here yet.
 await expect(page.locator('.note[data-outcome=team-chat]')).toContainText('question or a permission request');
 const run=runsIn().at(-1)!;
 fake.settings.writingHold=false; fake.settings.releaseWriting(run.id); fake.settings.release(run.id);
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Omar',{timeout:20000});
 await expect(page.locator('[data-live]')).toHaveCount(0);
});

test('two Members on one team chat see the same Steps live, a Member who comes mid-Turn sees the earlier ones too, and a Viewer sees them with no control',async({page,browser})=>{
 test.setTimeout(120000);
 fake.settings.writingHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'},{tool:'web_search'}];
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/rs-learning/team/${lead}`);
 await send(page,'Watch together');
 const steps=(each:Page)=>each.locator('li[data-live] .steps__toggle');
 await expect(steps(page)).toHaveText('Used 2 tools',{timeout:20000});
 await expect(steps(second)).toHaveText('Used 2 tools',{timeout:20000});
 // A Viewer who opens the chat now is a late joiner: it is told the Steps that happened and no control is drawn.
 const viewer=await browser.newPage();
 await signIn(viewer,'viewer@example.com',`/c/rs-learning/team/${lead}`);
 await expect(steps(viewer)).toHaveText('Used 2 tools',{timeout:20000});
 await expect(viewer.locator('.composer')).toHaveCount(0);
 await expect(viewer.locator('.composer__send.is-stop')).toHaveCount(0);
 // One watch for the three pages: the Engine holds one viewer on the chat, not one for each Member.
 expect(fake.settings.teamWatches.filter(watch=>watch.socket.readyState===1).length).toBeLessThanOrEqual(1);
 // A page closed mid-Turn finds the reply on return.
 await second.close();
 const run=runsIn().at(-1)!;
 fake.settings.writingHold=false; fake.settings.releaseWriting(run.id); fake.settings.release(run.id);
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Omar',{timeout:20000});
 const back=await browser.newPage();
 await signIn(back,'manager@example.com',`/c/rs-learning/team/${lead}`);
 await expect(back.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Omar');
 await expect(back.locator('[data-live]')).toHaveCount(0);
 await viewer.close(); await back.close();
});

// #2082, ADR 0041 items 5 and 7: any Member who may write stops a Turn, through the watch with the Turn's generation; the Engine's
// own line for the stopped Turn stays the Agent's message and the chat says who stopped it, for every Member. gtmworks keeps
// who stopped which Turn and no text of the chat.
test('a Member stops a Turn whose model is slow: the reply never arrives and both Members see who stopped it',async({page,browser})=>{
 test.setTimeout(120000);
 fake.settings.liveHold=true;
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/rs-learning/team/${lead}`);
 const replies=()=>fake.settings.sessions.get(chatOf().id)!.messages.filter(message=>message.role==='assistant'&&String(message.content).includes('Got it')).length;
 const before=replies();
 await send(page,'Slow hello');
 const run=runsIn().at(-1)!;
 await expect.poll(()=>fake.settings.teamWatches.some(watch=>watch.socket.readyState===1),{timeout:20000}).toBe(true);
 // Both Members have Stop: the other Member's page drew the Turn by its live read, with no message of its own.
 await expect(page.locator('.composer__send.is-stop')).toBeVisible({timeout:20000});
 await expect(second.locator('.composer__send.is-stop')).toBeVisible({timeout:20000});
 await second.locator('.composer__send.is-stop').click();
 // The stop went through the watch with the Turn's generation: one `interrupt` on the plugin's route, no Run stop.
 await expect.poll(()=>fake.settings.teamCalls.map(call=>call.method)).toEqual(['interrupt']);
 expect(Number.isSafeInteger(fake.settings.teamCalls[0].params.execution_generation)).toBe(true);
 // The Engine's own line stays the Agent's message, and every Member's chat says who stopped it.
 for(const each of [page,second]) {
  await expect(each.locator('.msg[data-author=agent] .bubble').last()).toContainText('Your request was not processed',{timeout:20000});
  await expect(each.locator('.note[data-outcome=stopped-by]')).toHaveText('Stopped by Nour',{timeout:20000});
  await expect(each.locator('[data-live]')).toHaveCount(0);
  await expect(each.locator('.composer__send.is-stop')).toHaveCount(0);
 }
 expect(replies()).toBe(before);
 // The row names the Member by the Turn's generation, and the stop kept no text of the chat.
 let held:Record<string,unknown>[]=[];
 await expect.poll(async()=>(held=await laneRowsAsync(`select person_id,execution_generation from public.team_chat_stops where agent_id='${lead}'`)).length,{timeout:10000}).toBe(1);
 expect(held[0].person_id).toBe(manager);
 expect(Number(held[0].execution_generation)).toBe(fake.settings.teamCalls[0].params.execution_generation);
 // A reload, and a later Member, find the same line with the same name.
 await page.reload();
 await expect(page.locator('.note[data-outcome=stopped-by]')).toHaveText('Stopped by Nour');
 fake.settings.release(run.id);
 await second.close();
});

test('a Viewer has no Stop, and the route refuses a Stop from a Viewer',async({page,browser})=>{
 test.setTimeout(120000);
 fake.settings.liveHold=true;
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 const viewer=await browser.newPage();
 await signIn(viewer,'viewer@example.com',`/c/rs-learning/team/${lead}`);
 await send(page,'A held one');
 await expect(page.locator('.composer__send.is-stop')).toBeVisible({timeout:20000});
 // The Viewer reads the Turn and has no composer, so no Stop.
 await expect(viewer.locator('.composer')).toHaveCount(0);
 await expect(viewer.locator('.composer__send.is-stop')).toHaveCount(0);
 // The route refuses a Viewer's Stop, and the Engine is asked nothing.
 const before=fake.settings.teamCalls.length;
 const kept=(await laneRowsAsync(`select 1 from public.team_chat_stops where agent_id='${lead}'`)).length;
 const refused=await viewer.request.post('/api/team-chat-stop',{data:{company,agent:lead}});
 expect(refused.status()).toBe(403);
 // A body that is no object is a request refused as one, never a fault of the route (#2725).
 expect((await viewer.request.post('/api/team-chat-stop',{headers:{'content-type':'application/json'},data:'null'})).status()).toBe(400);
 // A page of another site is refused before its body is read (a body that is no object would be a 400): #2745.
 expect((await viewer.request.post('/api/team-chat-stop',{headers:{'content-type':'application/json',origin:'https://other.example'},data:'null'})).status()).toBe(403);
 expect(fake.settings.teamCalls.length).toBe(before);
 expect(await laneRowsAsync(`select 1 from public.team_chat_stops where agent_id='${lead}'`)).toHaveLength(kept);
 await viewer.close();
});

test('a turn the Agent could not answer stops saying it is writing, and says it was not answered',async({page})=>{
 test.setTimeout(120000);
 fake.settings.ending='failed';
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 await send(page,'Unanswered hello');
 await expect(page.getByText('The Agent did not answer this turn')).toBeVisible({timeout:15000});
 await expect(page.locator('.composer__send.is-stop')).toHaveCount(0);
 await expect(page.locator('[data-live]')).toHaveCount(0);
});

test('a Viewer reads the team chat and cannot write in it',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'viewer@example.com',`/c/rs-learning/team/${lead}`);
 await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Mona'})).toBeVisible();
 await expect(page.locator('.composer')).toHaveCount(0);
 await expect(page.getByText('Your account is view-only',{exact:false})).toBeVisible();
 // No pen to a new private Conversation, in the header or on a face (#2080).
 await expect(page.getByRole('link',{name:/^New private conversation with/})).toHaveCount(0);
 const before=runsIn().length;
 const response=await page.request.post('/api/team-chat',{data:{company,agent:lead,message:'not allowed',sendKey:randomUUID()}});
 expect(response.status()).toBe(403);
 expect(runsIn().length).toBe(before);
 // A Viewer copies (#1477): the Agent's reply and a Member's message, each as written, by keyboard.
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 const reply=page.locator('.msg[data-author=agent]').filter({hasText:'Got it, Omar'}).first();
 await reply.getByRole('button',{name:'Copy'}).focus();
 await page.keyboard.press('Enter');
 await expect(reply.getByRole('button',{name:'Copied'})).toBeVisible();
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe('Got it, Omar.');
 const message=page.locator('.msg[data-author=person]').filter({hasText:'First hello'}).first();
 await message.getByRole('toolbar',{name:/^Actions for Omar’s .+ message$/}).getByRole('button',{name:'Copy'}).click();
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe('First hello');
});

test('the live read of a team chat answers only for an Agent the reader is shown, of their own Company, and attaches nothing for any other',async({page})=>{
 test.setTimeout(120000);
 // Signed in on a page that opens no team chat, so no watch of this page's own is among the count.
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const open=()=>fake.settings.teamWatches.filter(watch=>watch.socket.readyState===1).length;
 // A watch an earlier case left ends a moment after its last reader went.
 await expect.poll(open,{timeout:15000}).toBe(0);
 const before=fake.settings.teamWatches.length;
 // An Agent id that is no Agent of the Company, and a Company the reader is not in: neither opens a watch on the Engine.
 expect((await page.request.get(`/api/team-chat-live?company=${company}&agent=${randomUUID()}`)).status()).toBe(404);
 expect((await page.request.get(`/api/team-chat-live?company=${randomUUID()}&agent=${lead}`)).status()).toBeGreaterThanOrEqual(403);
 expect((await page.request.get('/api/team-chat-live?company=x&agent=y')).status()).toBe(400);
 // Each refusal was answered before any watch could be made, so the count is read with every request done.
 expect(fake.settings.teamWatches.length).toBe(before);
});

test('a message from a profile that is no Agent is a line naming it, and a turn of a kind not drawn yet is a plain line, never hidden',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 // Another profile's message, as the Engine stores it in the chat (bot_mode_dm.py): a user turn gtmworks did not write, so
 // it has no writer's row. A profile that is no Agent of the Company is named by its handle (#1031); the Engine's head is
 // never drawn. A user turn of no shape gtmworks draws is a plain line. (A Routine's result is drawn as that Routine's
 // since #1029.)
 const at=Date.now()/1000;
 fake.settings.sessions.get(chatOf().id)!.messages.push({role:'user',content:'Message from 🤖 Alpha Writer (@alpha): Today: three leads came in.',timestamp:at,display_kind:'internal_notification'},
  {role:'user',content:'The Engine restarted overnight.',timestamp:at+0.001,display_kind:'internal_notification'});
 await page.reload();
 await expect(page.locator('.note[data-kind=profileFrom]').last()).toHaveText('From @alpha Today: three leads came in.');
 await expect(page.locator('main .turns')).not.toContainText('Message from 🤖');
 await expect(page.locator('.note[data-kind=plain]').last()).toContainText('The Engine restarted overnight.');
});

test('a chat longer than one page opens on its newest and reads earlier messages when asked',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 const chat=chatOf();
 const messages=fake.settings.sessions.get(chat.id)!.messages;
 for(let n=1;n<=55;n++) messages.push({role:'user',content:`Message from 🤖 Alpha Writer (@alpha): Old line ${n}.`,timestamp:Date.now()/1000-1000+n,display_kind:'internal_notification'});
 await page.reload();
 // The newest page is drawn, with the way back to the older messages, whose oldest line is not on it yet.
 const earlier=page.getByRole('button',{name:'Load earlier messages'});
 await expect(earlier).toBeVisible();
 await expect(page.locator('.note[data-kind=profileFrom]').filter({hasText:'Old line 1.'})).toHaveCount(0);
 await earlier.click();
 await expect(page.locator('.note[data-kind=profileFrom]').filter({hasText:'Old line 1.'})).toBeVisible();
});

test('the pen opens the Member\'s private Conversation with the Agent, which still has live steps and Stop',async({page})=>{
 test.setTimeout(120000);
 const runs=fake.settings.runs.length;
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 // Pressing the Agent opens its Team chat (#2080); the pen on its face opens a new private Conversation.
 await page.locator('.sidebar .agent-tile').filter({hasText:'Mona'}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/team\/[0-9a-f-]{36}$/);
 await page.locator('.sidebar').getByRole('link',{name:'New private conversation with Mona'}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/chat\/[0-9a-f-]{36}$/);
 // The private Conversation's message is a Turn on the Engine's socket, not a Run (#1511): its own lines call a tool and
 // then hold the Turn before its reply (tests/fake-hermes-socket.mjs: CALL, HOLD), so its Step and Stop are seen live.
 await send(page,'A private hello\nCALL web_search {"query":"leads"}\nHOLD');
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 const conversation=page.url().split('/').at(-1)!;
 const live=()=>{ const stored=String(JSON.parse(query(`select hermes_session_id from public.conversations where id='${conversation}'`))[0]?.hermes_session_id);
  return ([...fake.settings.chat.live.values()] as {stored:string,live:string,running:boolean}[]).find(chat=>chat.stored===stored); };
 try {
  await expect(page.locator('.composer__send.is-stop')).toBeVisible({timeout:20000});
  await expect(page.locator('li[data-live] .steps__toggle')).toHaveText('Used 1 tool',{timeout:20000});
  await expect.poll(()=>live()?.running,{timeout:20000}).toBe(true);
 } finally { const held=live(); if(held) fake.settings.chat.release(held.live); }
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it.',{timeout:20000});
 await expect(page.locator('.msg[data-author=agent] .steps__toggle').last()).toContainText('Used 1 tool',{timeout:20000});
 expect(fake.settings.runs.length,'no Run was started').toBe(runs);
});
