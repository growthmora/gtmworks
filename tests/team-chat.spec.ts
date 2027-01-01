import { test, expect, freshSeed, type Page, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { doorOf } from './doors';
import { signIn } from './sign-in';
import { giveFile } from './composer-files';
import { opensBeneath } from './opened-step';
import { turnOrder } from './turn-order';
import { creditExhaustedError, noCredentialsError } from './fake-hermes.mjs';
import { connectOutsideAssistant, outsideAssistantTokens } from './outside-assistant';

// #1027 (spec #1017, ADR 0037): a Member opens an Agent's team chat, reads it and writes in it, and every person's name is
// over their message. The chat is the Agent's profile's Bot Chat in the Engine and gtmworks keeps no message of it: the
// fake Engine plays the Bot Chat the probe of #969/#1026 measured (tests/fake-hermes.mjs), and the page reads the session.
// A message is one Run there, its text under the sender's name in the Engine's own shape; gtmworks keeps one row (the
// Company, the Agent, the Member and the Engine's delivery id) and the name is read through it, never another's.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const mainProfile=`co-${'10000000-0000-0000-0000-000000000001'.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
let lead='';
const chatOf=()=>fake.settings.botChats.get(mainProfile)!;
const runsIn=()=>fake.settings.runs.filter(run=>run.session===chatOf()?.id);

// The Agent answers each turn with the sender's name, so the reply is seen to follow the right message.
const greeting=(input:string)=>{ const name=/^Message from ([^:]+):/.exec(input)?.[1]; return name?`Got it, ${name}.`:'Got it.'; };

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await laneRunAsync(`update public.people set name=case id when '${omar}' then 'Omar' when '${manager}' then 'Nour' else name end,language='en' where id in ('${omar}','${manager}')`);
 await laneRunAsync(`update public.hermes_agents set is_default=false where company_id='${company}' and is_default`);
 await laneRunAsync(`insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-${company.replaceAll('-','')}',true)
  on conflict (company_id) do update set tools_confirmed=true,tools_pending=false`);
 lead=randomUUID(); const profile=mainProfile;
 // The Agent on its own Engine profile, confirmed, as the worker leaves one it made (#121), and the Company's default so
 // every Member sees it.
 await laneRunAsync(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Mona',true,'${profile}')`);
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.reply=greeting;
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{
 fake.settings.liveHold=false; fake.settings.writingHold=false; fake.settings.livePace=10; fake.settings.liveSteps=()=>[]; fake.settings.ending='completed'; fake.settings.failure=undefined; fake.settings.failureSurface=undefined;
 fake.settings.questions=()=>[]; fake.settings.approvals=()=>[]; fake.settings.reply=greeting; fake.settings.teamCallDelay=0; fake.settings.teamCallGate=null;
 for(const run of fake.settings.runs) { fake.settings.releaseWriting(run.id); if(!run.released) fake.settings.release(run.id); }
});
// The Steps drawn after the newest person's message, seen at every change of the page: how many lines at once, each count once.
const watchSteps=(page:Page)=>page.evaluate(()=>{
 const list=document.querySelector('ol.turns')!; const seen:number[]=[];
 const look=()=>{ const rows=[...list.children]; const last=rows.findLastIndex(row=>row.getAttribute('data-author')==='person'); const count=rows.slice(last+1).reduce((sum,row)=>sum+row.querySelectorAll('.steps__toggle').length,0); if(seen.at(-1)!==count) seen.push(count); };
 look(); new MutationObserver(look).observe(list,{childList:true,subtree:true}); (window as unknown as {stepsSeen:number[]}).stepsSeen=seen;
});
const stepsSeen=(page:Page)=>page.evaluate(()=>(window as unknown as {stepsSeen:number[]}).stepsSeen);
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };

test('a Member opens an Agent\'s team chat: it is made, one Run carries the words under their name, and the same chat is found again',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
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
 await expect(laneRunAsync(`do $$ declare r record; n bigint; bad text[]:='{}'; begin
  for r in select table_name,column_name from information_schema.columns where table_schema='public' and data_type in ('text','character varying') loop
   execute format('select count(*) from public.%I where %I::text like %L',r.table_name,r.column_name,'%${marker}%') into n;
   if n>0 then bad:=bad||(r.table_name||'.'||r.column_name); end if;
  end loop;
  if cardinality(bad)>0 then raise exception 'team chat text kept in %',bad; end if;
 end $$`)).resolves.toBeDefined();
});

test('two Members write in one team chat and each sees both messages with the right names',async({page,browser})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'From Omar');
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Omar');
 // The page was opened before the send: the idle read brings the other Member's message in without a reload.
 await expect(second.locator('.msg[data-author=person]').filter({hasText:'From Omar'})).toBeVisible({timeout:15000});
 // The name comes with the writer's row, written once the Engine tells the Run's delivery id after the send's answer
 // (app/api/team-chat/route.ts): a read made before it draws the message as a Member's, and the next idle read names it (#3244).
 await expect(second.locator('.msg[data-author=person]').filter({hasText:'From Omar'}).locator('.sender--user')).toHaveText('Omar',{timeout:15000});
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
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const run=runsIn().find(one=>String(one.input).includes('From Omar'))!;
 const delivery=(run as {deliveryId?:string}).deliveryId;
 await laneRunAsync(`delete from public.team_chat_writers where delivery_id='${delivery}'`);
 await page.reload();
 const message=page.locator('.msg[data-author=person]').filter({hasText:'From Omar'});
 await expect(message).toBeVisible();
 await expect(message.locator('.sender--user')).toHaveText('Member');
 await expect(message.locator('.sender--user')).not.toHaveText('Omar');
});

test('while a Run is open the screen says the Agent is writing and draws its Steps live, a Member has Stop, and the reply shows when it ends',async({page,browser})=>{
 test.setTimeout(120000);
 // #2081: the Engine's one watch of the chat (ADR 0041) draws a Turn's Steps with the Conversation's own parts. The Turn is
 // held after its Steps and the first word of its reply, so the page is seen mid-Turn.
 fake.settings.writingHold=true;
 // The second Step's output is one line longer than the column, so its panel takes its whole reading width (#4474).
 const read='Two plans were read from the sheet, with the price of each, what it includes, who asked for it, and when it was last changed by the team that keeps it.';
 fake.settings.liveSteps=()=>[{tool:'skills_list'},{tool:'terminal',args:{command:'cat plans.txt'},result:JSON.stringify({output:read,exit_code:0,error:null})}];
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Held hello');
 // The Member's message is drawn at once, before the Engine's session holds it, and the Agent's Steps show as they happen.
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Held hello'})).toBeVisible();
 await expect(page.locator('li[data-live] .steps__toggle')).toHaveText('Looked at its Skills, ran a command',{timeout:20000});
 // Open with no press (#5811), and a Step pressed in its card opens beneath its name, at every width (#4474).
 await expect(page.locator('li[data-live] .steps__toggle')).toHaveAttribute('aria-expanded','true');
 await opensBeneath(page,page.locator('li[data-live] .steps__list .step').nth(1));
 // A Member who may write has Stop while the Turn runs (#2082).
 await expect(page.locator('.composer__send.is-stop')).toBeVisible();
 // A question or a permission request is answered here now (#2083): no line says it cannot be, nor links away.
 await expect(page.locator('.note[data-outcome=team-chat]')).toHaveCount(0);
 const run=runsIn().at(-1)!;
 await watchSteps(page);
 fake.settings.writingHold=false; fake.settings.releaseWriting(run.id); fake.settings.release(run.id);
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Omar',{timeout:20000});
 await expect(page.locator('[data-live]')).toHaveCount(0);
 // The Steps stay above the reply (#4530), open since the reader opened one, with no moment where they are gone or drawn twice.
 const kept=(each:Page)=>each.locator('ol.turns > li').last().locator('.steps__toggle');
 await expect(kept(page)).toHaveText('Looked at its Skills, ran a command');
 await expect(kept(page)).toHaveAttribute('aria-expanded','true');
 expect(await stepsSeen(page)).toEqual([1]);
 // They are there after a reload, for a second Member and for a Viewer, and a Step opens to what it answered.
 await page.reload();
 const [second,viewer]=await Promise.all(['manager@example.com','viewer@example.com'].map(async email=>{ const each=await browser.newPage(); await signIn(each,email,`/c/pq-learning/team/${lead}`); return each; }));
 for(const each of [page,second,viewer]) {
  await expect(kept(each)).toHaveText('Looked at its Skills, ran a command');
  await kept(each).click();
  const step=each.locator('ol.turns > li').last().locator('.steps__list .step').nth(1);
  await step.locator('.step__open').click();
  await expect(step.locator('.sdet')).toContainText('cat plans.txt');
  await expect(step.locator('.sdet')).toContainText('Two plans were read from the sheet');
 }
 await second.close(); await viewer.close();
});

test('two Members on one team chat see the same Steps live, a Member who comes mid-Turn sees the earlier ones too, and a Viewer sees them with no control',async({page,browser})=>{
 test.setTimeout(120000);
 fake.settings.writingHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'},{tool:'web_search'}];
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Watch together');
 const steps=(each:Page)=>each.locator('li[data-live] .steps__toggle');
 await expect(steps(page)).toHaveText('Looked at its Skills, searched the web',{timeout:20000});
 await expect(steps(second)).toHaveText('Looked at its Skills, searched the web',{timeout:20000});
 // A Viewer who opens the chat now is a late joiner: it is told the Steps that happened and no control is drawn.
 const viewer=await browser.newPage();
 await signIn(viewer,'viewer@example.com',`/c/pq-learning/team/${lead}`);
 await expect(steps(viewer)).toHaveText('Looked at its Skills, searched the web',{timeout:20000});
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
 await signIn(back,'manager@example.com',`/c/pq-learning/team/${lead}`);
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
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/pq-learning/team/${lead}`);
 const replies=()=>fake.settings.sessions.get(chatOf().id)!.messages.filter(message=>message.role==='assistant'&&String(message.content).includes('Got it')).length;
 const before=replies();
 const ran=runsIn().length;
 await send(page,'Slow hello');
 await expect.poll(()=>runsIn().length,{timeout:20000}).toBe(ran+1);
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
 await expect.poll(async()=>(held=await laneRowsAsync(`select person_id,execution_generation,session_id from public.team_chat_stops where agent_id='${lead}'`)).length,{timeout:10000}).toBe(1);
 expect(held[0].person_id).toBe(manager);
 expect(Number(held[0].execution_generation)).toBe(fake.settings.teamCalls[0].params.execution_generation);
 // It is kept with the Bot Chat session the Engine stopped it in, so only that session's page names it (#3122).
 expect(held[0].session_id).toBe(chatOf().id);
 // A reload, and a later Member, find the same line with the same name.
 await page.reload();
 await expect(page.locator('.note[data-outcome=stopped-by]')).toHaveText('Stopped by Nour');
 fake.settings.release(run.id);
 await second.close();
});

test('a Viewer has no Stop, and the route refuses a Stop from a Viewer',async({page,browser})=>{
 test.setTimeout(120000);
 fake.settings.liveHold=true;
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const viewer=await browser.newPage();
 await signIn(viewer,'viewer@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'A held one');
 await expect(page.locator('.composer__send.is-stop')).toBeVisible({timeout:20000});
 // Its Run has begun on the Engine before the test ends (#3244): Stop shows once the page sent, while the send still goes
 // through the Engine's calls, each held a while by the disorderly fake. A Run that lands after `afterEach` released the
 // Runs plays in the next test, under that test's reply and holds, and the Turn sent there waits behind it.
 await expect.poll(()=>runsIn().filter(run=>run.input==='Message from Omar: A held one'&&run.turnStarted).length,{timeout:20000}).toBe(1);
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

// #2083 (ADR 0041 items 6 and 7): the question and the Permission request a Team chat Turn waits on are drawn as the private
// Conversation's cards for every Member, answered through the watch, and the first answer counts.
// A question is drawn as a card of parts (app/c/[slug]/team/[agent]/team-live.ts), so a Member's own words go beside its choices.
const planCard=(page:Page)=>page.locator('.reply-card--parts').filter({hasText:'Which plan?'});
const pick=async(page:Page,choice:string)=>{ await planCard(page).getByRole('group',{name:'Which plan?'}).getByRole('button',{name:choice}).click(); await planCard(page).getByRole('button',{name:'Confirm and continue'}).click(); };
const publishCard=(page:Page)=>page.getByRole('group',{name:'Approval request: Publish the post'});

test('an Agent\'s question and Permission request are answered in the Team chat: two Members answer at once and the first counts, a Viewer cannot answer, and the Turn goes on',async({page,browser})=>{
 test.setTimeout(180000);
 fake.settings.questions=(input:string)=>input.includes('Pick a plan')?[{question:'Which plan?',choices:['Starter','Team']}]:[];
 fake.settings.approvals=(input:string)=>input.includes('Pick a plan')?[{description:'Publish the post',command:'post to the page'}]:[];
 fake.settings.reply=(_input:string,answers:unknown[],choices:unknown[])=>`Plan ${answers[0]}, publish ${choices[0]}.`;
 // The Turn is held after its answers, before its reply ends, so the cards are read while it is open.
 fake.settings.writingHold=true;
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/pq-learning/team/${lead}`);
 const viewer=await browser.newPage();
 await signIn(viewer,'viewer@example.com',`/c/pq-learning/team/${lead}`);
 const before=fake.settings.teamCalls.length;
 await send(page,'Pick a plan and publish it');
 // Every Member sees the question's card, the Viewer too, with no way to answer it.
 for(const each of [page,second,viewer]) await expect(planCard(each)).toBeVisible({timeout:20000});
 await expect(planCard(viewer).getByRole('button')).toHaveCount(0);
 // Two Members answer at once: the Engine holds the first until the second press was told it is taken.
 let letThrough=()=>{}; fake.settings.teamCallGate=new Promise<void>(resolve=>{ letThrough=resolve; });
 await pick(page,'Team');
 await expect.poll(()=>fake.settings.teamCalls.length).toBe(before+1);
 await pick(second,'Starter');
 await expect(second.getByText('Another Member answered this first.')).toBeVisible({timeout:20000});
 fake.settings.teamCallGate=null; letThrough();
 // The first answer counted: one answer reached the Engine, with the prompt's generation, and both Members see who gave it.
 expect(fake.settings.teamCalls.slice(before).map(call=>[call.method,call.params.answer])).toEqual([['clarify','Team']]);
 expect(Number.isSafeInteger(fake.settings.teamCalls.at(-1)!.params.execution_generation)).toBe(true);
 for(const each of [page,second,viewer]) await expect(each.locator('.note[data-outcome=answered-by]').first()).toHaveText('Answered by Omar',{timeout:20000});
 // The Turn goes on to its Permission request: the choices a Team chat offers, never Always allow, and none for the Viewer.
 await expect(publishCard(second).getByRole('button')).toHaveText(['Deny','For this conversation','Allow once'],{timeout:20000});
 await expect(publishCard(viewer)).toBeVisible();
 await expect(publishCard(viewer).getByRole('button')).toHaveCount(0);
 // The route refuses the Viewer's answer, and the Engine is asked nothing.
 const asked=fake.settings.teamCalls.length;
 expect((await viewer.request.post('/api/team-chat-answer',{data:{company,agent:lead,prompt:'p2083viewer',choice:'once'}})).status()).toBe(403);
 expect((await viewer.request.post('/api/team-chat-answer',{headers:{origin:'https://other.example'},data:{company,agent:lead,prompt:'p2083viewer',choice:'once'}})).status()).toBe(403);
 expect(fake.settings.teamCalls.length).toBe(asked);
 await publishCard(second).getByRole('button',{name:'Allow once'}).click();
 await expect(publishCard(second)).toContainText('Allowed once',{timeout:20000});
 expect(fake.settings.teamCalls.slice(asked).map(call=>[call.method,call.params.choice])).toEqual([['approve','once']]);
 for(const each of [page,second]) await expect(each.locator('.note[data-outcome=answered-by]').last()).toHaveText('Answered by Nour',{timeout:20000});
 // The Turn went on with both answers.
 const run=runsIn().at(-1)!;
 fake.settings.writingHold=false; fake.settings.releaseWriting(run.id);
 for(const each of [page,second,viewer]) await expect(each.locator('.msg[data-author=agent] .bubble').last()).toContainText('Plan Team, publish once.',{timeout:20000});
 // Who answered is one row each, by the Engine's id of the prompt and the session it was answered in (#3122), and keeps no
 // words of the chat.
 const rows=await laneRowsAsync(`select person_id,session_id from public.team_chat_answers where agent_id='${lead}' order by created_at`);
 expect(rows.map(row=>[row.person_id,row.session_id])).toEqual([[omar,chatOf().id],[manager,chatOf().id]]);
 await second.close(); await viewer.close();
});

// #2084 (ADR 0041 item 10): a Member's file goes with a Team chat message on the Engine, as docs/engine-probes/team-chat-file.md
// measured; gtmworks keeps no copy.
const kept=async()=>(await laneRowsAsync('select (select count(*) from storage.objects)::int as objects,(select count(*) from public.conversation_attachments)::int as rows'))[0];

test('a Member attaches, pastes and drops a file with a Team chat message: the Agent reads each, every Member sees it, a Viewer cannot, and gtmworks keeps no copy',async({page,browser})=>{
 test.setTimeout(180000);
 // The Agent answers with the words of the file the Engine read for its turn.
 fake.settings.reply=(input:string)=>{ const read=/--- Attached Context ---[\s\S]*?```\n([^\n]*)/.exec(input)?.[1]; return read?`Read: ${read}`:'No file.'; };
 const before=await kept();
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/pq-learning/team/${lead}`);
 const box=page.getByLabel('Message',{exact:true});
 // The picker, a paste and a drop each go through the shared step (tests/composer-files.ts, #3924): it gives the file only
 // once the composer is free of the message before, and waits for the file's tile, so Enter never races the draw (#3883).
 const composer=page.locator('.composer');
 await giveFile(composer,'pick',{name:'brief.txt',type:'text/plain',body:'Launch on Sunday 2084'});
 await box.fill('When do we launch?'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Read: Launch on Sunday 2084',{timeout:30000});
 // The Run's words open with the line the Engine answered for the file, then the words under the sender's name, then where
 // the Agent's tools open its copy in the Agent's own folder of the work folder (#3255), which holds the same bytes.
 const words=String(runsIn().at(-1)!.input);
 expect(words).toMatch(/^@file:\/opt\/data\/profiles\/co-\w+\/attachments\/brief(-\d+)?\.txt\n\nMessage from Omar: When do we launch\?\n\n--- Your copies of the attached files ---\n[^\n]+\n- \/work\/co-\w+\/attachments\/brief(-\d+)?\.txt$/);
 const copy=words.split('\n').at(-1)!.slice('- /work/'.length);
 expect(String(fake.settings.fileBytes.get(`/opt/data/work/${copy}`)?.body)).toBe('Launch on Sunday 2084');
 const uploads=()=>fake.settings.libraryWrites.filter((write:{act:string})=>write.act==='upload').length;
 await giveFile(composer,'paste',{name:'pasted.txt',type:'text/plain',body:'Pasted on Monday 2084'});
 await box.fill('And this one?'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Read: Pasted on Monday 2084',{timeout:30000});
 await giveFile(composer,'drop',{name:'dropped.csv',type:'text/csv',body:'Dropped on Tuesday 2084'});
 await box.fill('And the sheet?'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Read: Dropped on Tuesday 2084',{timeout:30000});
 // Every Member on the chat sees each file in its message, by its name, and never the Engine's line or what it read.
 for(const each of [page,second]) {
  const sent=each.locator('.msg[data-author=person]').filter({hasText:'When do we launch?'}).last();
  await expect(sent.locator('.file-chip')).toHaveText(['brief.txt'],{timeout:20000});
  await expect(each.locator('.msg[data-author=person]').filter({hasText:'And the sheet?'}).last().locator('.file-chip')).toHaveText(['dropped.csv'],{timeout:20000});
  expect(await sent.innerHTML()).not.toMatch(/@file:|attachments\/|Attached Context|Your copies|Launch on Sunday/);
 }
 await page.reload();
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'And this one?'}).last().locator('.file-chip')).toHaveText(['pasted.txt'],{timeout:20000});
 // A send tried again with its key is the same Run: its file is not put on the Engine a second time under another name.
 const again={company,agent:lead,message:'Once only',sendKey:randomUUID(),files:{name:'again.txt',mimeType:'text/plain',buffer:Buffer.from('Again 2084')}};
 const first=await page.request.post('/api/team-chat',{multipart:again});
 // The answer names each file as the stored message will, which is how the page knows its own message (#4534).
 expect((await first.json()).refs).toEqual([String(runsIn().at(-1)!.input).split('\n')[0]]);
 const once={runs:runsIn().length,staged:fake.settings.chat.staged.size,copies:uploads()};
 expect((await page.request.post('/api/team-chat',{multipart:again})).ok()).toBe(true);
 expect({runs:runsIn().length,staged:fake.settings.chat.staged.size,copies:uploads()}).toEqual(once);
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Read: Again 2084',{timeout:30000});
 // Two tries of one send at once are one Run too, its file staged once.
 const together={...again,message:'Together',sendKey:randomUUID(),files:{...again.files,buffer:Buffer.from('Together 2084')}};
 const answers=await Promise.all([1,2].map(()=>page.request.post('/api/team-chat',{multipart:together})));
 expect(answers.map(answer=>answer.ok())).toEqual([true,true]);
 expect({runs:runsIn().length,staged:fake.settings.chat.staged.size,copies:uploads()}).toEqual({runs:once.runs+1,staged:once.staged+1,copies:once.copies+1});
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Read: Together 2084',{timeout:30000});
 // A Viewer has no box to attach with, and the route refuses a message with a file from a Viewer.
 const viewer=await browser.newPage();
 await signIn(viewer,'viewer@example.com',`/c/pq-learning/team/${lead}`);
 await expect(viewer.locator('.composer')).toHaveCount(0);
 const runs=runsIn().length; const staged=fake.settings.chat.staged.size; const copies=uploads();
 const refused=await viewer.request.post('/api/team-chat',{multipart:{company,agent:lead,message:'not allowed',sendKey:randomUUID(),files:{name:'v.txt',mimeType:'text/plain',buffer:Buffer.from('viewer file')}}});
 expect(refused.status()).toBe(403);
 expect(runsIn().length).toBe(runs);
 expect(fake.settings.chat.staged.size).toBe(staged);
 expect(uploads()).toBe(copies);
 // gtmworks keeps no copy: no stored object or attachment row was made, and no text column holds a file's words.
 expect(await kept()).toEqual(before);
 await expect(laneRunAsync(`do $$ declare r record; n bigint; bad text[]:='{}'; begin
  for r in select table_name,column_name from information_schema.columns where table_schema='public' and data_type in ('text','character varying') loop
   execute format('select count(*) from public.%I where %I::text like %L',r.table_name,r.column_name,'%on % 2084%') into n;
   if n>0 then bad:=bad||(r.table_name||'.'||r.column_name); end if;
  end loop;
  if cardinality(bad)>0 then raise exception 'team chat file kept in %',bad; end if;
 end $$`)).resolves.toBeDefined();
 await second.close(); await viewer.close();
});

test('a turn the Agent could not answer stops saying it is writing, and says it was not answered',async({page})=>{
 test.setTimeout(120000);
 fake.settings.ending='failed';
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Unanswered hello');
 await expect(page.getByText('The Agent did not answer')).toBeVisible({timeout:15000});
 await expect(page.locator('.composer__send.is-stop')).toHaveCount(0);
 await expect(page.locator('[data-live]')).toHaveCount(0);
 // The line the Engine closes a failed turn with is never drawn as the Agent's words: nothing stands under the message, and
 // the session alone still says, once the tab holds the Run no more, that it was not answered. Only what follows this
 // message is read: an earlier turn somebody stopped keeps the Engine's line (#2082).
 const under=page.locator('li[data-author=person]').filter({hasText:'Unanswered hello'}).last().locator('xpath=following-sibling::li');
 await expect(under).toHaveCount(0);
 await page.reload();
 await expect(under).toHaveText([/did not answer\./],{timeout:15000});
});

test('a turn a rate limit ended says so under the message, with when the limit resets and a Try again',async({page})=>{
 test.setTimeout(120000);
 fake.settings.ending='failed'; fake.settings.failureSurface={code:'rate_limit',resets_at:Math.round(Date.now()/1000)+3600};
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Limited hello');
 const limit=page.locator('[data-outcome=rate-limit]');
 await expect(limit).toContainText('hit its provider’s rate limit. The limit resets at',{timeout:15000});
 // Said to a screen reader as every other failed message of the sender's is.
 await expect(limit).toHaveAttribute('role','alert');
 await expect(limit.getByRole('button',{name:'Try again'})).toBeVisible();
 await expect(page.getByText('The Agent did not answer')).toHaveCount(0);
});

// #2434: the page's own read of the session saw the Run fail first, and only then did the live read bring the Turn's end.
// The read that end asks for names no Run any more, and the session alone guesses the Agent is still writing a turn with
// no reply: the page knows this turn was not answered, so its Stop goes at once, not after that read's retries. The live
// read is held until the page says the turn was not answered, then gives one Turn: a line it waits on, and its end.
test('a failed turn whose live end comes after the page read it as not answered lets the Stop go at once',async({page})=>{
 test.setTimeout(120000);
 fake.settings.ending='failed';
 let notAnswered=()=>{}; const said=new Promise<void>(resolve=>{ notAnswered=resolve; });
 let held=false;
 await page.route('**/api/team-chat-live?**',async route=>{
  if(held) { await route.continue(); return; }
  held=true; await said;
  await route.fulfill({status:200,contentType:'application/x-ndjson',body:`${JSON.stringify({wait:'Thinking'})}\n${JSON.stringify({end:'ended',outcome:'failed'})}\n`});
 });
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Unanswered again');
 const note=page.getByText('The Agent did not answer');
 await expect(note).toBeVisible({timeout:15000});
 await expect.poll(()=>held,'the live read is held').toBe(true);
 // The live Turn is drawn, its Stop with it, before its end lets them go: noted as it happens, since it may last a moment.
 await page.evaluate(()=>{
  const seen=window as unknown as {stopSeen?:boolean};
  const look=()=>{ if(document.querySelector('.composer__send.is-stop')) seen.stopSeen=true; };
  new MutationObserver(look).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});
 });
 notAnswered();
 await expect.poll(()=>page.evaluate(()=>(window as unknown as {stopSeen?:boolean}).stopSeen===true),'the live Turn drew its Stop').toBe(true);
 await expect(page.locator('.composer__send.is-stop')).toHaveCount(0,{timeout:5000});
 await expect(note).toBeVisible();
 await expect(page.locator('[data-live]')).toHaveCount(0);
});

// #2434: a read of the session sent before the send's answer names no Run, and the session it read may not hold the
// message yet, so it says no one is writing. It lands after the send's answer: the page must not take it for the Run's end
// and let the Run go, or no later read names the Run and the turn is never said to be unanswered (1 of 50 CI repeats).
// The send is held until such a read goes out; that read is held until the send has answered, then answers as the session
// did before the message was stored.
test('a read sent before the send answered does not end the Run, and the failed turn still says it was not answered',async({page})=>{
 test.setTimeout(120000);
 fake.settings.ending='failed';
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 let readOut=()=>{}; const readSent=new Promise<void>(resolve=>{ readOut=resolve; });
 let sendDone=()=>{}; const sendAnswered=new Promise<void>(resolve=>{ sendDone=resolve; });
 let sending=false; let early=false;
 await page.route('**/api/team-chat?**',async route=>{
  const url=new URL(route.request().url());
  if(route.request().method()!=='GET'||!sending||early||url.searchParams.has('run')||url.searchParams.has('offset')) { await route.continue(); return; }
  early=true; readOut(); await sendAnswered;
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({messages:[],writing:false,failedMessage:null,more:false,nextOffset:0})});
 });
 await page.route('**/api/team-chat',async route=>{
  if(route.request().method()!=='POST') { await route.continue(); return; }
  sending=true; await readSent;
  const answer=await route.fetch(); await route.fulfill({response:answer});
 });
 // The send's whole answer is in the page (its body read, so the page keeps its Run) before the held read is let go.
 page.on('requestfinished',request=>{ if(request.method()==='POST'&&new URL(request.url()).pathname==='/api/team-chat') sendDone(); });
 await send(page,'Unanswered while read');
 await expect.poll(()=>early,'a read went out before the send answered').toBe(true);
 await expect(page.getByText('The Agent did not answer')).toBeVisible({timeout:15000});
 await expect(page.locator('.composer__send.is-stop')).toHaveCount(0);
});

// #3250: the failed turn is the Run's own message, tied by its delivery, never the chat's newest: another Member's message
// written before the sender's page reads the failure is open, and the Agent is seen writing for it.
test('a failed turn is said under its own message, while another Member\'s newer message goes on being answered',async({page,browser})=>{
 test.setTimeout(150000);
 fake.settings.ending='failed'; fake.settings.liveHold=true;
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Omar lost hello');
 const runOf=(words:string)=>runsIn().find(run=>String(run.input).endsWith(words));
 await expect.poll(()=>runOf('Omar lost hello')?.turnStarted,{timeout:20000}).toBe(true);
 const omarRun=runOf('Omar lost hello')!;
 // Omar's page reads nothing of the chat until Nour's message is stored behind the failure.
 let open:()=>void=()=>{};
 const gate=new Promise<void>(resolve=>{ open=resolve; });
 const reads=(url:URL)=>url.pathname==='/api/team-chat';
 await page.route(reads,async route=>{ if(route.request().method()==='GET') await gate; await route.continue(); });
 await send(second,'Nour new hello');
 await expect.poll(()=>!!runOf('Nour new hello'),{timeout:20000}).toBe(true);
 const nourRun=runOf('Nour new hello')!;
 fake.settings.release(omarRun.id);
 await expect.poll(()=>omarRun.liveFailed,{timeout:20000}).toBe(true);
 // Nour's turn starts behind the failed one, its message stored, and is held working.
 fake.settings.ending='completed';
 await expect.poll(()=>fake.settings.sessions.get(chatOf().id)!.messages.some(message=>message.role==='user'&&String(message.content).includes('Nour new hello')),{timeout:20000}).toBe(true);
 open();
 const omars=page.locator('.msg[data-author=person]').filter({hasText:'Omar lost hello'});
 const nours=page.locator('.msg[data-author=person]').filter({hasText:'Nour new hello'});
 await expect(nours).toBeVisible({timeout:20000});
 await expect(omars.getByText('The Agent did not answer')).toBeVisible({timeout:20000});
 await expect(page.getByText('The Agent did not answer')).toHaveCount(1);
 await expect(nours.locator('[data-outcome=not-answered]')).toHaveCount(0);
 // The Agent is seen working on Nour's message: Stop stands for the open turn.
 await expect(page.locator('.composer__send.is-stop')).toBeVisible({timeout:20000});
 fake.settings.release(nourRun.id);
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Nour',{timeout:20000});
 await expect(omars.locator('[data-outcome=not-answered]')).toHaveCount(1);
 await expect(page.getByText('The Agent did not answer')).toHaveCount(1);
 await page.unroute(reads);
 await second.close();
});

// #3282: a read that named the earlier Run, answered after a newer send's Run was taken, never lets go of the newer one, so
// its failure is still said under its own message.
test('a read of the earlier Run answered after a newer send keeps following the newer Run, whose failure is said',async({page})=>{
 test.setTimeout(150000);
 fake.settings.liveHold=true;
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const runOf=(words:string)=>runsIn().find(run=>String(run.input).endsWith(words));
 await send(page,'First of two');
 await expect.poll(()=>runOf('First of two')?.turnStarted,{timeout:20000}).toBe(true);
 const first=runOf('First of two')!;
 // Every read of the chat and the second send's answer wait until the test lets them go.
 let readsGo:()=>void=()=>{}; const readsGate=new Promise<void>(resolve=>{ readsGo=resolve; });
 let sendGo:()=>void=()=>{}; const sendGate=new Promise<void>(resolve=>{ sendGo=resolve; });
 // Reads are held only once the second send's POST is seen, so the read held is one made after the send began.
 const named:string[]=[];
 let posted=false;
 const chat=(url:URL)=>url.pathname==='/api/team-chat';
 await page.route(chat,async route=>{
  if(route.request().method()!=='GET') { posted=true; await sendGate; }
  else if(posted) { named.push(new URL(route.request().url()).searchParams.get('run')??''); await readsGate; }
  await route.continue();
 });
 await send(page,'Second of two');
 // A read made after the send still names the first Run, while the second's answer waits.
 await expect.poll(()=>named.includes(first.id),{timeout:20000}).toBe(true);
 // The first Run fails; the second's answer then comes, naming its own Run; only then is the first Run's end read.
 fake.settings.ending='failed';
 fake.settings.release(first.id);
 await expect.poll(()=>first.liveFailed,{timeout:20000}).toBe(true);
 const answered=page.waitForResponse(response=>chat(new URL(response.url()))&&response.request().method()==='POST');
 sendGo(); await answered;
 readsGo();
 // The second Run fails too: its note is under its own message, read by the Run the page still follows.
 await expect.poll(()=>runOf('Second of two')?.turnStarted,{timeout:20000}).toBe(true);
 fake.settings.release(runOf('Second of two')!.id);
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Second of two'}).locator('[data-outcome=not-answered]')).toHaveCount(1,{timeout:20000});
 await page.unroute(chat);
});

// #4397: a Run that fails before its model call never stores the message it carried, so no stored message can be marked:
// the server says so apart, with the cause, and the page marks its own copy, which a reload keeps.
const lostHello=async(page:Page,words:string)=>{
 await send(page,words);
 const mine=page.locator('.msg[data-author=person]').filter({hasText:words});
 const line=mine.locator('[data-outcome=key-refused]');
 await expect(line).toContainText('Mona could not reply: the model provider refused the company’s key or sign-in.',{timeout:15000});
 await expect(page.locator('.composer__send.is-stop')).toHaveCount(0);
 await expect(page.locator('[data-live]')).toHaveCount(0);
 expect(fake.settings.sessions.get(chatOf().id)!.messages.some(message=>String(message.content).includes(words)),'the Engine never stored it').toBe(false);
 return {mine,line};
};
test('a message whose Run fails before the model is called says why under it at once, and a reload keeps it',async({page})=>{
 test.setTimeout(120000);
 fake.settings.ending='failed'; fake.settings.failure=noCredentialsError;
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const {mine,line}=await lostHello(page,'Never stored hello');
 await expect(line.getByRole('link',{name:'Check the agent’s model in Providers'})).toHaveAttribute('href',/\/c\/pq-learning\/settings/);
 await page.reload();
 await expect(mine).toHaveCount(1);
 await expect(line).toBeVisible();
 await expect(page.locator('.composer__send.is-stop')).toHaveCount(0);
 // Sent again once the account is back: answered, and drawn once.
 fake.settings.ending='completed'; fake.settings.failure=undefined;
 await send(page,'Never stored hello');
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Omar',{timeout:20000});
 await expect(mine).toHaveCount(1); await expect(line).toHaveCount(0);
});

test('a Member whose message was never stored is told to ask, and another Member\'s newer message is answered with no mark',async({page,browser})=>{
 test.setTimeout(150000);
 fake.settings.ending='failed'; fake.settings.failure=noCredentialsError;
 await signIn(page,'manager@example.com',`/c/pq-learning/team/${lead}`);
 const {line}=await lostHello(page,'Nour never stored');
 await expect(line).toContainText('Ask an Administrator of the company to check it in Settings.');
 await expect(line.getByRole('link')).toHaveCount(0);
 fake.settings.ending='completed'; fake.settings.failure=undefined; fake.settings.liveHold=true;
 const second=await browser.newPage();
 await signIn(second,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await send(second,'Omar after the loss');
 const omars=page.locator('.msg[data-author=person]').filter({hasText:'Omar after the loss'});
 await expect(omars).toBeVisible({timeout:20000});
 // The Agent is seen working on it, below the message that was lost before it.
 await expect(page.locator('.composer__send.is-stop')).toBeVisible({timeout:20000});
 await expect(omars.locator('[role=alert]')).toHaveCount(0);
 await expect(line).toBeVisible();
 await expect(page.locator('.msg[data-author=person]').last()).toContainText('Omar after the loss');
 fake.settings.release(runsIn().find(run=>String(run.input).endsWith('Omar after the loss'))!.id);
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Omar',{timeout:20000});
 await second.close();
});

test('a Viewer reads the team chat and cannot write in it',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'viewer@example.com',`/c/pq-learning/team/${lead}`);
 await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Mona'})).toBeVisible();
 await expect(page.locator('.composer')).toHaveCount(0);
 // The chat's own line, where the composer would be: the sidebar's empty Chats panel says view-only too (#4072).
 await expect(page.locator('main .ro-line')).toBeVisible();
 await expect(page.locator('main .ro-line')).toHaveText('Your account is view-only.');
 // No pen to a new private Conversation, in the header or on a face (#2080).
 await expect(page.getByRole('link',{name:/^New private conversation with/})).toHaveCount(0);
 // No starters either: they fill a box a Viewer has not (#3706).
 await expect(page.getByRole('group',{name:'Start from'})).toHaveCount(0);
 const before=runsIn().length;
 const response=await page.request.post('/api/team-chat',{data:{company,agent:lead,message:'not allowed',sendKey:randomUUID()}});
 expect(response.status()).toBe(403);
 expect(runsIn().length).toBe(before);
 // A Viewer copies (#1477): the Agent's reply and a Member's message, each as written, by keyboard.
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 // The very reply pressed, by its row: focus on it can bring the reader near the top, where the earlier messages load above
 // it (#5162), and another reply is then the first.
 const row=await page.locator('.msg[data-author=agent]').filter({hasText:'Got it, Omar'}).first().getAttribute('data-reply');
 const reply=page.locator(`.msg[data-reply="${row}"]`);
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
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 const open=()=>fake.settings.teamWatches.filter(watch=>watch.socket.readyState===1).length;
 // A watch an earlier case left ends a moment after its last reader went.
 await expect.poll(open,{timeout:15000}).toBe(0);
 const before=fake.settings.teamWatches.length;
 // An Agent id that is no Agent of the Company, and a Company the reader is not in: neither opens a watch on the Engine.
 expect((await page.request.get(`/api/team-chat-live?company=${company}&agent=${randomUUID()}`)).status()).toBe(404);
 expect((await page.request.get(`/api/team-chat-live?company=${randomUUID()}&agent=${lead}`)).status()).toBeGreaterThanOrEqual(403);
 expect((await page.request.get('/api/team-chat-live?company=x&agent=y')).status()).toBe(400);
 // Nor does a Step of a reply open for them (#4530).
 expect((await page.request.get(`/api/team-chat-step?company=${company}&agent=${randomUUID()}&reply=1&step=0`)).status()).toBe(404);
 expect((await page.request.get(`/api/team-chat-step?company=${randomUUID()}&agent=${lead}&reply=1&step=0`)).status()).toBe(403);
 expect((await page.request.get(`/api/team-chat-step?company=${company}&agent=${lead}&reply=x&step=0`)).status()).toBe(400);
 // Each refusal was answered before any watch could be made, so the count is read with every request done.
 expect(fake.settings.teamWatches.length).toBe(before);
});

test('a message from a profile that is no Agent is a line naming it, and a turn of a kind not drawn yet is a plain line, never hidden',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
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

test('a chat its Engine compacted shows one closed line for the summary, and the Member\'s message carried with it under their name',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 // #4624: the Engine folded its summary into the messages it carried forward, stored as the pinned release stores them: a
 // Member's own message behind the summary, then a request it wrote again after the compaction as it was not finished.
 const at=Date.now()/1000; const delivery=randomUUID().replaceAll('-','');
 const summary=`[CONTEXT COMPACTION — REFERENCE ONLY] Earlier turns were compacted into the summary below.\n\n${'They compared three suppliers. '.repeat(400)}\n\n--- END OF CONTEXT SUMMARY — respond to the message below, not the summary above ---\n\n`;
 const chat=fake.settings.sessions.get(chatOf().id)!.messages;
 chat.push({role:'user',content:`${summary}Message from Omar: Which supplier is the cheapest?`,timestamp:at,platform_message_id:`bot:${delivery}`},
  {role:'assistant',content:'The second one.',finish_reason:'stop',timestamp:at+1},
  {role:'user',content:'Message from Omar: Order from them, then tell me the date.',timestamp:at+2},
  {role:'user',content:`${summary}[STILL IN PROGRESS — this is the active request, restated after the compaction boundary because it was not finished yet. Continue it; do not start over.]\nMessage from Omar: Order from them, then tell me the date.`,timestamp:at+3},
  {role:'assistant',content:'[PRIOR CONTEXT — for reference only; not a new message]\nOrdered. It comes on Sunday.\n\n[END OF PRIOR CONTEXT — COMPACTION SUMMARY BELOW]\n\n'+summary,finish_reason:'stop',timestamp:at+4});
 await laneRunAsync(`insert into public.team_chat_writers(company_id,agent_id,delivery_id,person_id) values ('${company}','${lead}','${delivery}','${omar}')`);
 await page.reload();
 const folded=page.locator('.turns [data-kind=summary]');
 await expect(folded).toHaveCount(2);
 await expect(folded.first()).toContainText('The Engine’s summary of earlier messages');
 const asked=page.locator('.msg[data-author=person]').filter({hasText:'Which supplier is the cheapest?'});
 await expect(asked).toHaveCount(1);
 await expect(asked.locator('.bubble')).toHaveText('Which supplier is the cheapest?');
 await expect(asked.locator('.sender--user')).toHaveText('Omar');
 // The line stands right above the message it came with, and the page holds none of the summary until it is pressed.
 expect(await asked.evaluate(row=>row.previousElementSibling?.getAttribute('data-kind'))).toBe('summary');
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Order from them'})).toHaveCount(1);
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toHaveText('Ordered. It comes on Sunday.');
 for(const words of ['three suppliers','CONTEXT COMPACTION','CONTEXT SUMMARY','STILL IN PROGRESS','PRIOR CONTEXT']) await expect(page.locator('main .turns')).not.toContainText(words);
 await test.info().attach('compacted-team-chat',{body:await page.screenshot(),contentType:'image/png'});
 await folded.first().getByRole('button').click();
 await expect(folded.first()).toContainText('They compared three suppliers.');
 await expect(folded.nth(1)).not.toContainText('three suppliers');
 // Closed again on every load.
 await page.reload();
 await expect(folded).toHaveCount(2);
 await expect(page.locator('main .turns')).not.toContainText('three suppliers');
});

test('a chat longer than one page opens on its newest and reads earlier messages on scrolling up',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const chat=chatOf();
 const messages=fake.settings.sessions.get(chat.id)!.messages;
 for(let n=1;n<=55;n++) messages.push({role:'user',content:`Message from 🤖 Alpha Writer (@alpha): Old line ${n}.`,timestamp:Date.now()/1000-1000+n,display_kind:'internal_notification'});
 await page.reload();
 // The newest page is drawn, with the way back to the older messages, whose oldest line is not on it yet.
 const earlier=page.getByRole('button',{name:'Load earlier messages'});
 await expect(earlier).toBeVisible();
 await expect(page.locator('.note[data-kind=profileFrom]').filter({hasText:'Old line 1.'})).toHaveCount(0);
 // No press (#5142): the hover waits until the page is wired (tests/wired.ts), and the wheel is the Member scrolling up.
 await page.locator('.transcript').hover();
 await page.mouse.wheel(0,-6000);
 await expect(page.locator('.note[data-kind=profileFrom]').filter({hasText:'Old line 1.'})).toBeVisible();
});

test('a starter fills the box with its words for the Agent, and sends nothing until the Member does (#3706)',async({page})=>{
 test.setTimeout(120000);
 const runs=fake.settings.runs.length;
 // The long chat already has messages: its starters are gone (#3978).
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await expect(page.locator('.turns > li').first()).toBeVisible();
 await expect(page.getByRole('group',{name:'Start from'})).toHaveCount(0);
 // A new Agent's chat has no message yet: its starters fill the box, and sending the first message hides them for good.
 const fresh=randomUUID();
 const profile=`ag-${fresh.replaceAll('-','')}`;
 await laneRunAsync(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${fresh}','${company}','${randomUUID()}','Nada',false,'${profile}')`);
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await page.goto(`/c/pq-learning/team/${fresh}`);
 const starters=page.getByRole('group',{name:'Start from'});
 await expect(starters.getByRole('button')).toHaveText(['Set priorities','Plan a campaign','Review a draft']);
 await starters.getByRole('button',{name:'Plan a campaign'}).click();
 const box=page.getByLabel('Message',{exact:true});
 await expect(box).toHaveValue('Nada, plan a two-week campaign: channels, posts and budget.');
 await expect(box).toBeFocused();
 await starters.getByRole('button',{name:'Review a draft'}).click();
 await expect(box).toHaveValue('Nada, review the latest draft and list what to fix.');
 expect(fake.settings.runs.length,'a starter sends nothing').toBe(runs);
 await send(page,'First message');
 await expect(starters).toHaveCount(0);
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Omar',{timeout:20000});
 await page.reload();
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'First message'})).toBeVisible();
 await expect(page.getByRole('group',{name:'Start from'})).toHaveCount(0);
});

test('the pen opens the Member\'s private Conversation with the Agent, which still has live steps and Stop',async({page})=>{
 test.setTimeout(120000);
 const runs=fake.settings.runs.length;
 await signIn(page,'omar@example.com','/c/pq-learning/chat');
 // Pressing the Agent opens its Team chat (#2080); the pen on its face opens a new private Conversation.
 await page.locator('.sidebar .agent-tile').filter({hasText:'Mona'}).click();
 await expect(page).toHaveURL(/\/c\/pq-learning\/team\/[0-9a-f-]{36}$/);
 await page.locator('.sidebar').getByRole('link',{name:'New private conversation with Mona'}).click();
 await expect(page).toHaveURL(/\/c\/pq-learning\/chat\/[0-9a-f-]{36}$/);
 // The private Conversation's message is a Turn on the Engine's socket, not a Run (#1511): its own lines call a tool and
 // then hold the Turn before its reply (tests/fake-hermes-socket.mjs: CALL, HOLD), so its Step and Stop are seen live.
 await send(page,'A private hello\nCALL web_search {"query":"leads"}\nHOLD');
 await expect(page).toHaveURL(/\/c\/pq-learning\/conversations\/[0-9a-f-]{36}$/);
 const conversation=page.url().split('/').at(-1)!;
 const live=async ()=>{ const stored=String((await laneRowsAsync(`select hermes_session_id from public.conversations where id='${conversation}'`))[0]?.hermes_session_id);
  return ([...fake.settings.chat.live.values()] as {stored:string,live:string,running:boolean}[]).find(chat=>chat.stored===stored); };
 try {
  await expect(page.locator('.composer__send.is-stop')).toBeVisible({timeout:20000});
  await expect(page.locator('li[data-live] .steps__toggle:enabled')).toContainText('Thinking',{timeout:20000});
  await expect.poll(async()=>(await live())?.running,{timeout:20000}).toBe(true);
 } finally { const held=await live(); if(held) fake.settings.chat.release(held.live); }
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it.',{timeout:20000});
 await expect(page.locator('.msg[data-author=agent] .steps__toggle').last()).toHaveText('Searched the web',{timeout:20000});
 expect(fake.settings.runs.length,'no Run was started').toBe(runs);
});

// #4157: a Team chat whose first server read failed says so with Try again, reads again on its own until one lands, and
// draws the chat in the line's place with no reload.
test('a team chat whose first read fails draws itself when the next read lands, with no reload',async({page})=>{
 test.setTimeout(60000);
 // Every read fails until the server's page is in: an earlier test's page reads too, and
 // one of its own would take a failure kept for the first read alone.
 let failing=true; let reads=0;
 fake.settings.messagesFail=()=>{ reads++; return failing; };
 try {
  const loaded=page.waitForResponse(response=>response.request().resourceType()==='document'&&response.status()===200&&new URL(response.url()).pathname===`/c/pq-learning/team/${lead}`);
  await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
  const first=await loaded;
  if(await doorOf(page.context())==='server') expect(await first.text(),'the server drew the line for its failed first read').toContain('The team chat could not be read.');
  else await expect(page.locator('.note[data-outcome="unread"]')).toContainText('The team chat could not be read.');
  failing=false; const before=reads;
  const documents:string[]=[];
  page.on('request',request=>{ if(request.resourceType()==='document') documents.push(request.url()); });
  await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Mona'})).toBeVisible({timeout:15000});
  await expect(page.locator('.note[data-outcome="unread"]')).toHaveCount(0);
  expect(reads,'a read after the failed first one landed').toBeGreaterThan(before);
  expect(documents,'the chat took the line\'s place with no reload').toEqual([]);
 } finally { fake.settings.messagesFail=()=>false; }
});

test('a team chat whose first read failed offers Try again, which reads it at once from the keyboard',async({page})=>{
 test.setTimeout(60000);
 let failing=true; let reads=0;
 fake.settings.messagesFail=()=>{ reads++; return failing; };
 try {
  await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
  const button=page.getByRole('button',{name:'Try again'});
  await expect(button).toBeVisible();
  await expect(page.locator('.note[data-outcome="unread"]')).toContainText('The team chat could not be read.');
  const before=reads;
  failing=false;
  await button.focus();
  await expect(button).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Mona'})).toBeVisible({timeout:10000});
  expect(reads,'Try again read the chat').toBeGreaterThan(before);
  await expect(page.locator('.note[data-outcome="unread"]')).toHaveCount(0);
 } finally { fake.settings.messagesFail=()=>false; }
});

// #4445: the files an Agent names in its reply are handed over in a Team chat as in a private Conversation: by a full path in
// its own work folder, and by a name alone on its line for one in the same folder. Every reader of the chat opens them.
test('the files an Agent names in a team chat are a chip, and an image that opens large, for every Member and a Viewer, and no path is drawn',async({page,browser})=>{
 test.setTimeout(180000);
 const html=Buffer.from('<!doctype html><title>Trial</title><h1>The trial page</h1>'); const pdf=Buffer.from('%PDF-1.4 the page\n%%EOF\n');
 // An image tall enough to move the chat's end when it comes in.
 await page.goto('/'); const png=await page.screenshot();
 const folder=`/opt/data/work/${mainProfile}/design`; const made={'page.html':html,'page.png':png,'page.pdf':pdf};
 fake.settings.files.set(`/opt/data/work/${mainProfile}`,[{name:'design',isFolder:true},{name:'attachments',isFolder:true}]);
 fake.settings.files.set(folder,Object.entries(made).map(([name,body])=>({name,size:body.length})));
 fake.settings.files.set(`/opt/data/work/${mainProfile}/attachments`,[{name:'private.png',size:png.length}]);
 for(const [name,body] of Object.entries(made)) fake.settings.fileBytes.set(`${folder}/${name}`,{body,type:'application/octet-stream'});
 fake.settings.fileBytes.set(`/opt/data/work/${mainProfile}/attachments/private.png`,{body:png,type:'image/png'});
 fake.settings.reply=()=>`The page is ready:\n/work/${mainProfile}/design/page.html\nAnd in the same folder:\n- page.png\n- page.pdf\n- draft.pdf\n/work/${mainProfile}/attachments/private.png`;
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Send me the page');
 const replyIn=(on:Page)=>on.locator('.msg[data-author=agent]:not([data-live])').filter({hasText:'The page is ready'});
 const opens=async(on:Page)=>{
  const reply=replyIn(on);
  await expect(reply).toHaveCount(1,{timeout:20000});
  // A name its folder does not hold stays as the Agent wrote it, and is no file that could not be attached.
  await expect(reply.locator('.bubble')).toContainText('draft.pdf');
  await expect(reply.locator('.bubble')).not.toContainText(/page\.(png|pdf|html)/);
  await expect(reply.locator('a.file-chip bdi')).toHaveText(['page.html','page.pdf']);
  await expect(reply.locator('[data-outcome=file-missed]')).toHaveCount(1);
  await expect(reply.locator('[data-outcome=file-missed]')).toHaveText(/^private\.png wasn’t attached: it is outside the folders/);
  expect(await on.locator('main .turns').innerHTML()).not.toMatch(/\/work\/|\/opt\/data|co-1000/);
  for(const [name,body] of [['page.html',html],['page.pdf',pdf]] as const) {
   const href=(await reply.locator('a.file-chip',{hasText:name}).getAttribute('href'))!;
   expect(href).toMatch(new RegExp(`^/c/pq-learning/files/team/${lead}/f\\d+-\\d+$`));
   const download=await on.request.get(href);
   expect(download.status()).toBe(200);
   // An HTML page is downloaded, never run on the app's own address.
   expect(download.headers()['content-disposition']).toMatch(/^attachment;/);
   expect(download.headers()['content-type']).toBe('application/octet-stream');
   expect(Buffer.from(await download.body()).equals(body)).toBe(true);
  }
  const image=reply.locator('.reply-media__image');
  await expect.poll(()=>image.evaluate(element=>(element as HTMLImageElement).naturalWidth),{timeout:15000}).toBeGreaterThan(100);
  // The chat stays at its end once the image is in.
  await expect.poll(()=>on.locator('main .transcript').evaluate(view=>view.scrollHeight-view.scrollTop-view.clientHeight)).toBeLessThan(2);
  return (await reply.locator('a.file-chip').first().getAttribute('href'))!;
 };
 const href=await opens(page);
 await replyIn(page).locator('.reply-media__open').click();
 await expect(page.getByRole('dialog').locator('img.pv-img')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('dialog')).toHaveCount(0);
 // The file of attachments/ has a number in the reply and is no file of the chat; nor is a number the reply has not.
 for(const n of [1,9]) expect((await page.request.get(href.replace(/-\d+$/,`-${n}`))).status(),`file ${n}`).toBe(404);
 // Another Member and a Viewer who open the chat later find the same files and the same bytes, on a phone too.
 for(const email of ['manager@example.com','viewer@example.com']) {
  const context=await browser.newContext({viewport:{width:390,height:844}}); const other=await context.newPage();
  try {
   await signIn(other,email,`/c/pq-learning/team/${lead}`);
   expect(await opens(other)).toBe(href);
   expect(await other.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'nothing runs off the phone').toBe(true);
  } finally { await context.close(); }
 }
 // An Outside assistant that reads the chat learns which files the reply handed over, and no path.
 const flow=await outsideAssistantTokens(browser,'omar@example.com','Claude');
 const client=await connectOutsideAssistant(flow.tokens.access_token);
 try {
  const result=await client.callTool({name:'read_team_chat',arguments:{company:'pq-learning',agent:lead}});
  const text=(result.content as Array<{type:string,text?:string}>).find(part=>part.type==='text')?.text||'';
  expect(result.isError,text).toBeFalsy();
  const messages=JSON.parse(text).messages as Array<{body:string,files?:{name:string}[],missed?:string[]}>;
  const told=messages.filter(message=>message.body.includes('The page is ready'));
  expect(told.map(message=>[message.files?.map(file=>file.name),message.missed])).toEqual([[['page.html','page.png','page.pdf'],['private.png']]]);
  expect(text).not.toContain('/work/');
 } finally { await client.close(); await flow.context.close(); }
 // Signed out, the address is the missing page.
 const stranger=await browser.newContext();
 try { expect((await stranger.request.get(new URL(href,page.url()).href)).status()).toBe(404); } finally { await stranger.close(); }
 // With the work sandbox stopped the files are named and say they cannot be read now.
 fake.settings.sandboxDown=true;
 try {
  await page.reload();
  await expect(replyIn(page).locator('a.file-chip')).toHaveCount(0);
  await expect(replyIn(page)).toContainText('page.html');
  expect((await page.request.get(href,{failOnStatusCode:false})).status()).toBe(503);
 } finally { fake.settings.sandboxDown=false; }
 // The Agent's own message to a profile that is no Agent is one line, with the file it named under it.
 fake.settings.sessions.get(chatOf().id)!.messages.push({role:'assistant',content:'',finish_reason:'tool_calls',timestamp:Date.now()/1000,
  tool_calls:[{id:'to-root',type:'function',function:{name:'message_agent',arguments:JSON.stringify({target:'hermes',message:`Look at this:\n/work/${mainProfile}/design/page.html`})}}]});
 await page.reload();
 const line=page.locator('.note[data-kind=profileTo]').last();
 await expect(line).toContainText('Look at this:');
 await expect(line).not.toContainText('/work/');
 expect(await (await page.request.get((await line.locator('a.file-chip',{hasText:'page.html'}).getAttribute('href'))!)).text()).toBe(html.toString());
});

// #4414: a message the Engine stored, whose Run then failed: the page opened again names that Run, so it reads its end and never
// guesses from the message's age that the Agent is still writing.
// Last in the file: its messages would push the first ones, which earlier cases look for, off the page of fifty.
test('a stored message whose Run failed is still not answered after a reload, with nobody writing',async({page})=>{
 test.setTimeout(120000);
 fake.settings.ending='failed'; fake.settings.failure=creditExhaustedError;
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Stored and refused');
 const mine=page.locator('.msg[data-author=person]').filter({hasText:'Stored and refused'});
 const line=mine.locator('[data-outcome=no-credit]');
 await expect(line).toBeVisible({timeout:15000});
 expect(fake.settings.sessions.get(chatOf().id)!.messages.some(message=>message.role==='user'&&String(message.content).includes('Stored and refused')),'the Engine stored it').toBe(true);
 for(const time of ['first','second']) {
  await page.reload();
  await expect(line,`the ${time} reload`).toBeVisible({timeout:15000});
  await expect(page.locator('.composer__send.is-stop')).toHaveCount(0);
  await expect(page.locator('main .activity, li[data-live]')).toHaveCount(0);
  // Nor do the next reads, which name no Run, take it for open again: the page reads an idle chat every five seconds.
  await page.waitForResponse(response=>new URL(response.url()).pathname==='/api/team-chat'&&!new URL(response.url()).searchParams.has('run'),{timeout:15000});
  await expect(line).toBeVisible();
  await expect(page.locator('.composer__send.is-stop')).toHaveCount(0);
  await expect(page.locator('main .activity, li[data-live]')).toHaveCount(0);
 }
 // The reader's next send is the try again: the line goes, after a reload too.
 fake.settings.ending='completed'; fake.settings.failure=undefined;
 await send(page,'Asked again');
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Omar',{timeout:20000});
 await page.reload();
 await expect(mine).toBeVisible(); await expect(line).toHaveCount(0);
});

// #5378: with nothing written, mentioned or attached again. The Run failed after the Engine took its file, its message stored.
test('a message with a file the Agent did not answer goes again, its file with it, by one press',async({page})=>{
 test.setTimeout(120000);
 fake.settings.ending='failed';
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await giveFile(page.locator('.composer'),'pick',{name:'monday.txt',type:'text/plain',body:'Launch on Monday'});
 await send(page,'When by this brief?');
 const mine=page.locator('.msg[data-author=person]').filter({hasText:'When by this brief?'});
 const line=mine.locator('[data-outcome=not-answered]');
 await expect(line).toHaveText('The Agent did not answer. Try again',{timeout:20000});
 fake.settings.ending='completed'; fake.settings.reply=(input:string)=>/--- Attached Context ---[\s\S]*Launch on Monday/.test(input)?'Read: Monday.':'No file.';
 const runs=runsIn().length;
 await line.getByRole('button',{name:'Try again'}).click();
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Read: Monday.',{timeout:20000});
 expect(runsIn().length,'one Run').toBe(runs+1);
 await expect(line).toHaveCount(0);
 await expect(mine.last().locator('.file-chip')).toHaveText([/^monday(-\d+)?\.txt$/]);
});

// #4530, last in the file: the chat is one for every case, and the cases above count its stops.
test('a Turn a Member stops keeps the Steps it made before the stop, beside who stopped it',async({page})=>{
 test.setTimeout(120000);
 fake.settings.writingHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Stop after a Step');
 await expect(page.locator('li[data-live] .steps__toggle')).toHaveText('Looked at its Skills',{timeout:20000});
 await watchSteps(page);
 await page.locator('.composer__send.is-stop').click();
 const last=page.locator('ol.turns > li').last();
 await expect(last.locator('.note[data-outcome=stopped-by]')).toHaveText('Stopped by Omar',{timeout:20000});
 await expect(last.locator('.steps__toggle')).toHaveText('Looked at its Skills');
 await expect(page.locator('[data-live]')).toHaveCount(0);
 expect(await stepsSeen(page)).toEqual([1]);
 await page.reload();
 await expect(last.locator('.steps__toggle')).toHaveText('Looked at its Skills');
});

// #5807: the watch's connection drops as the Stop goes out: the Engine took it, and its answer is lost.
test('a Stop whose connection drops as it is sent still says who stopped the Turn, for every Member',async({page,browser})=>{
 test.setTimeout(120000);
 fake.settings.liveHold=true;
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Stop as the connection drops');
 await expect(page.locator('.composer__send.is-stop')).toBeVisible({timeout:20000});
 await expect(second.locator('.composer__send.is-stop')).toBeVisible({timeout:20000});
 fake.settings.teamStopDrops=['taken'];
 await page.locator('.composer__send.is-stop').click();
 for(const each of [page,second]) {
  const last=each.locator('ol.turns > li').last();
  await expect(last.locator('.note[data-outcome=stopped-by]')).toHaveText('Stopped by Omar',{timeout:20000});
  await expect(each.locator('[data-live]')).toHaveCount(0);
 }
 expect(fake.settings.teamStopDrops).toEqual([]);
 await second.close();
});

// Last in the file: a message sent earlier would push the first ones off the newest page, which tests above read.
// #4534: the image itself, never its name: on the sender's screen from the press of Send, before the server has answered, and on
// a second Member's open chat without a reload, read from the Engine's attachments through the chat's own route.
for(const [screen,size] of [['a phone',{width:390,height:844}],['a desktop',{width:1440,height:900}]] as const)
test(`on ${screen}, an image a Member sends is drawn as they press Send, and a second Member with the chat open sees it without a reload`,async({page,browser})=>{
 test.setTimeout(120000);
 const before=await kept(); const words=`Our new shop front, from ${screen}`;
 await page.setViewportSize(size);
 // An image of the browser's own making, wider than its place.
 const shot=Buffer.from(await page.evaluate(()=>{ const canvas=Object.assign(document.createElement('canvas'),{width:640,height:400}); const paint=canvas.getContext('2d')!; paint.fillStyle='#2a8c6a'; paint.fillRect(0,0,640,400); return canvas.toDataURL('image/png').split(',')[1]; }),'base64');
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const second=await browser.newPage({viewport:size});
 await signIn(second,'manager@example.com',`/c/pq-learning/team/${lead}`);
 await expect(second.getByLabel('Message',{exact:true})).toBeVisible();
 await second.evaluate(()=>{ (window as unknown as {stayed:boolean}).stayed=true; });
 await giveFile(page.locator('.composer'),'pick',{name:'shop front.png',type:'image/png',body:shot});
 await page.getByLabel('Message',{exact:true}).fill(words);
 // The send is not answered until the test lets it through.
 let letGo=()=>{}; const held=new Promise<void>(resolve=>{ letGo=resolve; });
 await page.route('**/api/team-chat',async route=>{ if(route.request().method()==='POST') await held; await route.continue(); });
 await page.locator('.composer__send').click();
 const mine=page.locator('.msg[data-author=person]').filter({hasText:words}).last(); const image=mine.locator('.file-thumb img');
 // How soon is message-drawn.spec.ts's, measured with the machine to itself (#1945).
 await expect.poll(()=>image.evaluateAll(all=>all.map(element=>(element as HTMLImageElement).naturalWidth))).toEqual([640]);
 await expect(mine.locator('.file-chip')).toHaveCount(0);
 // Pressed while it is on its way, the browser's own copy opens large over the chat, in no new tab (#5393).
 const own=(await image.getAttribute('src'))!; const tabs:string[]=[]; const noteTab=(other:Page)=>{ tabs.push(other.url()); };
 page.context().on('page',noteTab);
 await image.click();
 const large=page.locator('dialog.pv[open] img.pv-img');
 await expect(large).toHaveAttribute('src',own); await expect(large).toHaveJSProperty('naturalWidth',640);
 await page.keyboard.press('Escape');
 await expect(page.locator('dialog.pv')).toHaveCount(0);
 expect(tabs,'no new tab').toEqual([]);
 page.context().off('page',noteTab);
 // With Ctrl or Cmd held, the same copy opens in a tab of its own.
 const [opened]=await Promise.all([page.context().waitForEvent('page'),image.click({modifiers:['ControlOrMeta']})]);
 await expect(opened.locator('img')).toHaveJSProperty('naturalWidth',640);
 await opened.close();
 const place=await image.evaluate(element=>[element.clientWidth,element.clientHeight]);
 const drawn=await image.elementHandle(); const copy=await image.getAttribute('src');
 letGo();
 const theirs=second.locator('.msg[data-author=person]').filter({hasText:words}).last(); const seen=theirs.locator('.file-thumb img');
 await expect.poll(()=>seen.evaluateAll(all=>all.map(element=>(element as HTMLImageElement).naturalWidth)),{timeout:20000}).toEqual([640]);
 await expect(theirs.locator('.file-chip')).toHaveCount(0);
 expect(await second.evaluate(()=>(window as unknown as {stayed?:boolean}).stayed),'not reloaded').toBe(true);
 expect(await seen.evaluate(element=>[element.clientWidth,element.clientHeight]),'the same place on both screens').toEqual(place);
 const href=(await theirs.locator('a.file-thumb').getAttribute('href'))!;
 expect(href).toMatch(new RegExp(`^/c/pq-learning/files/team/${lead}/f\\d+-0$`));
 expect(Buffer.from(await (await second.request.get(href)).body())).toEqual(shot);
 expect(await theirs.innerHTML()).not.toMatch(/@file:|attachments\/|\/opt\/data/);
 // Stored, the sender's own image is the one drawn at the press, in the same place, and opens the stored file.
 await expect(mine.locator('a.file-thumb')).toHaveAttribute('href',href,{timeout:20000});
 expect(await image.evaluate((element,first)=>element===first,drawn),'never drawn again').toBe(true);
 await expect.poll(()=>image.getAttribute('src')).toBe(copy);
 expect(await image.evaluate(element=>[element.clientWidth,element.clientHeight])).toEqual(place);
 expect(await kept(),'gtmworks keeps no copy').toEqual(before);
 await second.close();
});

// #4771: last, so the messages the tests before it count on stay on the newest page.
test('a reference typed in a Team chat goes to the Agent as words the Engine reads nothing for, and the chat shows it as it was typed',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 const typed='Read @file:brief.md and @folder:plans, then @diff';
 await send(page,typed);
 const named=()=>runsIn().find(run=>String(run.input).includes('brief.md'));
 await expect.poll(()=>!!named(),{timeout:20000}).toBe(true);
 // The words' own references, as the pinned Engine finds them (agent/context_references.py): none is left.
 const input=String(named()!.input);
 expect(input).not.toMatch(/@(?:(?:diff|staged)\b|(?:file|folder|git):)/);
 // Drawn once, as typed, from this page's copy and from the Engine's record after it.
 const mine=page.locator('.msg[data-author=person] .bubble').filter({hasText:'brief.md'});
 await expect(mine).toHaveCount(1); await expect(mine).toHaveText(typed);
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'brief.md'}).locator('xpath=following::*[contains(@class,"msg") and @data-author="agent"]').first()).toBeVisible({timeout:20000});
 await page.reload();
 await expect(mine).toHaveCount(1); await expect(mine).toHaveText(typed);
});

// Last in the file: a test above looks for the chat's first messages, which stay on its first page only while the chat is short.
// #4476 (ADR 0090): "/" in the Team chat is the private Conversation's list, less what does not fit a chat the whole team reads.
// The fake Engine answers the plugin route's `command` as the pinned one did (docs/engine-probes/team-chat-viewer.md, question 6).
const contributor='20000000-0000-0000-0000-000000000003';
const commandList=(page:Page)=>page.getByRole('listbox',{name:'Commands and Skills'});
const skillFile=(name:string,description:string)=>`---\nname: ${name}\ndescription: ${description}\n---\n\nWrite it from the numbers.\n`;
const giveContributor=async()=>{
 fake.settings.skills.set(mainProfile,new Map([['launch-report',skillFile('launch-report','Write the launch report')]]));
 await laneRunAsync(`update public.people set name='Lina',language='en' where id='${contributor}'`);
};
// Typed by hand: a list that opens for the words is waited for and closed first, so Enter sends them as they are and picks nothing.
const typed=async(page:Page,text:string,{listed=false}={})=>{
 const box=page.getByLabel('Message',{exact:true}); await box.fill(text);
 if(listed) await expect(commandList(page)).toBeVisible({timeout:20000});
 await box.press('Escape'); await expect(commandList(page)).toHaveCount(0); await box.press('Enter');
};

test('a Contributor types "/" in the Team chat, runs a Skill, and a second Member reads it under their name with the Agent\'s reply (#4476)',async({page,browser})=>{
 test.setTimeout(120000);
 await giveContributor();
 await signIn(page,'reviewer@example.com',`/c/pq-learning/team/${lead}`);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/pq-learning/team/${lead}`);
 const box=page.getByLabel('Message',{exact:true}); const shown=commandList(page);
 await box.fill('/');
 await expect(shown.getByRole('option',{name:/\/launch-report/})).toBeVisible({timeout:20000});
 await expect(shown.getByRole('option',{name:/\/help$/})).toBeVisible();
 await expect(shown.getByText('Commands',{exact:true})).toBeVisible(); await expect(shown.getByText('Skills',{exact:true})).toBeVisible();
 // A Manager's and an Administrator's command, and what rewrites the shared chat, steers it or queues in it, are not there.
 for(const name of ['/cron','/version','/undo','/retry','/title','/steer','/queue']) await expect(shown.getByRole('option',{name:new RegExp(`${name}$`)})).toHaveCount(0);
 // A Skill added to the Agent is in the list the next time it opens, with no restart.
 fake.settings.skills.get(mainProfile)!.set('brand-voice-check',skillFile('brand-voice-check','Check copy against the brand voice'));
 await box.fill(''); await box.fill('/');
 await expect(shown.getByRole('option',{name:/\/brand-voice-check/})).toBeVisible({timeout:20000});
 // The list fits the screen on a phone and on a computer.
 for(const [width,height] of [[390,844],[1440,900]]) {
  await page.setViewportSize({width,height});
  const place=(await shown.boundingBox())!;
  expect(place.x).toBeGreaterThanOrEqual(0); expect(place.x+place.width).toBeLessThanOrEqual(width); expect(place.y).toBeGreaterThanOrEqual(0); expect(place.y+place.height).toBeLessThanOrEqual(height);
 }
 await box.fill('/laun'); await box.press('Enter');
 await expect(page.locator('.boxchips .rchip')).toHaveText('/launch-report');
 const before=runsIn().length;
 await box.fill('for March'); await box.press('Enter');
 // One Run carries the Skill under the Contributor's name, on the Agent's own chat; every page draws what they typed.
 for(const each of [page,second]) {
  const asked=each.locator('.msg[data-author=person]').filter({hasText:'/launch-report for March'});
  await expect(asked).toHaveCount(1,{timeout:20000});
  await expect(asked.locator('.sender--user')).toHaveText('Lina',{timeout:20000});
  await expect(each.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Lina',{timeout:20000});
  await expect(each.locator('.team-body')).not.toContainText('IMPORTANT: The user has invoked');
 }
 expect(runsIn().length).toBe(before+1);
 expect(runsIn().at(-1)!.input).toMatch(/^Message from Lina: \[IMPORTANT: The user has invoked the "launch-report" skill/);
 expect((fake.settings.chat.ran as {name:string,chat?:string}[]).at(-1)).toMatchObject({name:'launch-report',chat:chatOf().id});
 await page.reload();
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'/launch-report for March'})).toHaveCount(1,{timeout:20000});
 await second.close();
});

test('a Manager\'s command is refused to a Contributor who types or posts it by hand, a command\'s words are read by its Member alone and stored nowhere, and a Viewer has no list (#4476)',async({page,browser})=>{
 test.setTimeout(120000);
 await giveContributor();
 fake.settings.chat.outputs.set('bundles','No bundles yet, say 4476.'); fake.settings.chat.outputs.set('cron','Nothing scheduled.');
 await signIn(page,'reviewer@example.com',`/c/pq-learning/team/${lead}`);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/pq-learning/team/${lead}`);
 const ran=()=>fake.settings.chat.ran.length; const runs=runsIn().length; const asked=ran();
 const box=page.getByLabel('Message',{exact:true});
 await expect(box).toBeVisible({timeout:20000});
 await typed(page,'/cron list');
 await expect(page.getByText('Only Managers and Administrators can run /cron.')).toBeVisible({timeout:20000});
 await expect(box).toHaveValue('/cron list');
 const post=(who:Page,text:string,more={})=>who.request.post('/api/team-chat-commands',{data:{company,agent:lead,text,sendKey:randomUUID(),...more}});
 expect(await (await post(page,'/cron list')).json()).toEqual({state:'refused',name:'/cron',who:'manager'});
 // One that does not fit a shared chat is refused to everyone, and a session or a method the caller names is not read.
 expect(await (await post(second,'/undo',{session:'local-other',method:'session.undo'})).json()).toEqual({state:'refused',name:'/undo',who:'team'});
 expect(ran()).toBe(asked);
 expect(await (await post(second,'/cron list')).json()).toEqual({state:'output',name:'/cron',output:'Nothing scheduled.'});
 // A command's words: one quiet line for its Member, no message, and nothing of it in gtmworks's database or in the session.
 await typed(page,'/bundles',{listed:true});
 await expect(page.getByText('No bundles yet, say 4476.')).toBeVisible({timeout:20000});
 await expect(box).toHaveValue('');
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'/bundles'})).toHaveCount(0);
 await second.reload();
 await expect(second.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await expect(second.locator('.team-body')).not.toContainText('say 4476');
 expect(runsIn().length).toBe(runs);
 // The words, not the number alone: a message's random delivery id can hold it.
 expect(JSON.stringify(fake.settings.sessions.get(chatOf().id)?.messages)).not.toContain('say 4476');
 const tables=(await laneRowsAsync<{name:string}>(`select format('%I.%I',schemaname,tablename) as name from pg_tables where schemaname='public'`)).map(row=>row.name);
 expect(tables.length).toBeGreaterThan(10);
 const held=await laneRowsAsync(tables.map(table=>`select '${table}' as name from ${table} each where each::text like '%say 4476%'`).join(' union all '));
 expect(held).toHaveLength(0);
 // A Viewer: no box, no list, and nothing run by hand.
 await second.close(); const viewer=await browser.newPage();
 await signIn(viewer,'viewer@example.com',`/c/pq-learning/team/${lead}`);
 await expect(viewer.locator('main .ro-line')).toBeVisible({timeout:20000});
 await expect(viewer.locator('.composer')).toHaveCount(0);
 expect((await viewer.request.get(`/api/team-chat-commands?company=${company}&agent=${lead}`)).status()).toBe(403);
 const before=ran(); expect((await post(viewer,'/launch-report')).status()).toBe(403); expect(ran()).toBe(before);
 await viewer.close();
});

test('a command typed while a Turn runs, or that the Engine does not take, says what happened and keeps the words (#4476)',async({page})=>{
 test.setTimeout(120000);
 await giveContributor();
 fake.settings.liveHold=true;
 await signIn(page,'reviewer@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Hold for the command');
 await expect.poll(()=>runsIn().filter(run=>run.input.endsWith(': Hold for the command')&&run.turnStarted).length,{timeout:20000}).toBe(1);
 const box=page.getByLabel('Message',{exact:true});
 await typed(page,'/plan the launch week');
 await expect(page.locator('.composer-error')).toContainText('The Agent is working, and this command runs only once it has finished.',{timeout:20000});
 await expect(box).toHaveValue('/plan the launch week');
 // The Agent done, the same words go: the plan's one message, drawn as it was typed.
 fake.settings.liveHold=false; for(const run of runsIn()) if(!run.released) fake.settings.release(run.id);
 await expect(page.locator('.composer__send.is-stop')).toHaveCount(0,{timeout:20000});
 // An Engine that does not take the call yet (an older plugin) says so, and the words stay.
 fake.settings.noTeamCommands=true;
 try {
  await box.press('Enter');
  await expect(page.locator('.composer-error')).toContainText('update',{timeout:20000,ignoreCase:true});
  await expect(box).toHaveValue('/plan the launch week');
 } finally { fake.settings.noTeamCommands=false; }
 await box.press('Enter');
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'/plan the launch week'})).toHaveCount(1,{timeout:20000});
 await expect(box).toHaveValue('');
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('Got it, Lina',{timeout:20000});
 await page.reload();
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'/plan the launch week'})).toHaveCount(1,{timeout:20000});
 await expect(page.locator('.team-body')).not.toContainText('Task to plan');
});

// #5390: the Engine runs a message sent during a Turn after it. It stands under the reply being written, in sight, and its own reply under it.
test('messages sent while the Agent writes a long reply wait under it, in sight, and each is answered in its turn',async({page})=>{
 test.setTimeout(120000);
 fake.settings.writingHold=true;
 const words=(name:string)=>Array.from({length:30},(_,at)=>`${name} ${at+1}: what the cafe should do that week, and why it matters.`).join('\n\n');
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 await signIn(page,'reviewer@example.com',`/c/pq-learning/team/${lead}`);
 const turns=page.locator('ol.turns > li'); const said=(text:string)=>turns.filter({has:page.locator('.bubble--user',{hasText:text})});
 const order=async()=>turns.evaluateAll(all=>all.slice(-6).map(turn=>turn.hasAttribute('data-live')?'live':turn.getAttribute('data-author')==='person'?turn.querySelector('.bubble--user')?.textContent??'':'reply'));
 await send(page,words('Week'));
 await expect(page.locator('li[data-live] .steps__toggle')).toBeVisible({timeout:20000});
 await send(page,'Then the budget'); await send(page,'Then the posts');
 const waits='It’ll read this after the current reply';
 for(const text of ['Then the budget','Then the posts']) await expect(said(text)).toContainText(waits);
 await expect(said('Then the posts')).toBeInViewport();
 expect((await order()).slice(-3)).toEqual(['live','Then the budget','Then the posts']);
 // The first Turn ends: the second message's begins, and the third still waits.
 const letGo=async(input:string)=>{ await expect.poll(()=>runsIn().some(run=>run.input.endsWith(input)&&run.turnStarted),{timeout:20000}).toBe(true); const run=runsIn().findLast(each=>each.input.endsWith(input))!; fake.settings.releaseWriting(run.id); fake.settings.release(run.id); };
 await letGo(words('Week'));
 await expect.poll(async()=>(await order()).slice(-4),{timeout:20000}).toEqual(['reply','Then the budget','live','Then the posts']);
 await expect(said('Then the budget')).not.toContainText(waits);
 await expect(said('Then the posts')).toContainText(waits);
 fake.settings.writingHold=false; await letGo('Then the budget'); await letGo('Then the posts');
 await expect.poll(async()=>(await order()).slice(-4),{timeout:20000}).toEqual(['Then the budget','reply','Then the posts','reply']);
});

// #5523: the Agent's thinking and Steps are read in the order they happened, by whoever follows the Turn, comes in its middle or
// comes after it; the thinking stays with the reply, read from the Engine's rows.
test('an Agent\'s thinking and Steps are drawn in the order they happened live, after a reload mid-Turn and once the reply is in',async({page,browser})=>{
 test.setTimeout(120000);
 fake.settings.writingHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list',thought:'Look at what I know first.'},{tool:'web_search',thought:'Now the prices.'}];
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Think in order');
 const order=['thinking','Looked at its Skills','thinking','Searched the web','words'];
 await expect.poll(()=>turnOrder(page),{timeout:20000}).toEqual(order);
 await expect(page.locator('li[data-live]')).toHaveCount(1);
 await page.reload();
 await expect(page.locator('li[data-live]')).toHaveCount(1,{timeout:20000});
 await expect.poll(()=>turnOrder(page),{timeout:20000}).toEqual(order);
 const run=runsIn().at(-1)!;
 fake.settings.writingHold=false; fake.settings.releaseWriting(run.id); fake.settings.release(run.id);
 await expect(page.locator('[data-live]')).toHaveCount(0,{timeout:20000});
 expect(await turnOrder(page)).toEqual(order);
 // Read again, and by another Member, the thinking is still there in its own words, each in its place.
 await page.reload();
 const second=await browser.newPage(); await signIn(second,'manager@example.com',`/c/pq-learning/team/${lead}`);
 for(const each of [page,second]) {
  await expect.poll(()=>turnOrder(each),{timeout:20000}).toEqual(order);
  const reply=each.locator('ol.turns > li').last();
  await expect(reply.locator('.think')).toHaveText(['Look at what I know first.','Now the prices.']);
 }
 await second.close();
 // gtmworks keeps none of it.
 expect(JSON.stringify(await laneRowsAsync(`select * from public.team_chat_writers where agent_id='${lead}'`))).not.toContain('Now the prices');
});
