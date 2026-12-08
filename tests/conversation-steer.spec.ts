import { test, expect, freshSeed, laneRowsAsync, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #878: a person steers the Agent's work from a Conversation whose messages are the Engine's: stops it, answers its
// question, and allows or refuses an action it asks to take, each on the Turn gtmworks's web server holds on the Engine's
// chat socket (#1511; through the Run's own routes until then). "Always allow" is an Owner's and a Manager's alone,
// refused on the server for anyone else; a card the Engine stopped waiting on shows as not allowed; a card answered in
// one tab closes in the other. Nothing of it is written to the database. The fake Engine plays a Turn from its message's
// lines (tests/fake-hermes-socket.mjs): `CALL clarify` asks a question, a call of a tool given an approval asks first,
// `DELAY` holds the Turn until the test lets it go, and `REPLY` is its reply.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>JSON.parse(query(sql)) as Record<string,unknown>[]|{rows:Record<string,unknown>[]};
const list=(sql:string)=>{ const read=rows(sql); return Array.isArray(read)?read:read.rows; };
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const contributor='20000000-0000-0000-0000-000000000003';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;
const oldRecord=['conversation_messages','conversation_queued_turns','conversation_run_reservations','conversation_run_ends','reply_cards'];
const counted=()=>list(`select ${oldRecord.map(table=>`(select count(*) from public.${table}) as ${table}`).join(',')}`)[0];

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`update public.people set language='en' where id in ('${omar}','${contributor}')`);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Ads','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${contributor}','${lead}');
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });
test.afterEach(()=>{
 Object.assign(fake.settings.chat,{approvalTimeout:300000,clarifyTimeout:300000});
 fake.settings.chat.tools.delete('clean');
 for(const chat of [...fake.settings.chat.live.values()] as {live:string}[]) fake.settings.chat.release(chat.live);
});

// A Conversation of `person` already on the Engine, opened on its empty session.
const opened=async(page:Page,{person=omar,email='omar@example.com'}={})=>{
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${person}','${lead}','Ads','${session}')`);
 fake.settings.sessions.set(session,{profile,messages:[]});
 await signIn(page,email,`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 return conversation;
};
// The same on a session that already holds `turns` exchanges, so the transcript scrolls.
const openedLong=async(page:Page,turns:number)=>{
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Ads','${session}')`);
 fake.settings.sessions.set(session,{profile,messages:Array.from({length:turns},(_,at)=>[{role:'user',content:`Question ${at}`,timestamp:at*2+1},{role:'assistant',content:`Answer ${at}\n\nwith a second paragraph to take some room.`,finish_reason:'stop',timestamp:at*2+2}]).flat()});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Answer \d+/,{timeout:20000});
};
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
const reply=(page:Page)=>page.locator('.msg[data-author=agent]').last();
// The Conversation's stored session, the live session the fake Engine holds for it, and a held Turn let go.
// #1947: the row is read without blocking the worker the fake Engine answers from (#1404): a poll of `execFileSync` reads
// held the fake for seconds at a time on a loaded machine, so the Turn a test waited for could not begin.
type LiveChat={live:string,stored:string,running:boolean,prompt?:string,pending:Map<string,unknown>};
const storedOf=async(conversation:string)=>String((await laneRowsAsync<{hermes_session_id:string}>(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
const liveOf=(stored:string)=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===stored);
const runningOn=async(conversation:string,words:string)=>{ const chat=liveOf(await storedOf(conversation)); return !!chat?.running&&String(chat.prompt??'').startsWith(words); };
const release=async(conversation:string)=>fake.settings.chat.release(liveOf(await storedOf(conversation))!.live);
// The Engine stops waiting on the requests the Conversation's live session has open, as their timeouts would.
const expire=async(conversation:string)=>fake.settings.chat.expire(liveOf(await storedOf(conversation))!.live);
// #1947: a decided Permission card is the live Turn's alone and leaves the thread with the Turn's end (`settleEnd` in
// app/conversation/engine-run.ts): the Engine's session keeps nothing of the request. A test that reads how the card
// settled holds the Turn after its Step (`HOLD`), reads the card, then lets the Turn go on to its reply; otherwise a Turn
// that ends at once takes the card with it. The hold is let go once the Turn reached it, never before: a release that
// comes first finds nothing held, and the Turn then waits for good. The session is read once, so the poll does not block
// the worker the fake Engine answers from (#1404).
const writeOn=async(conversation:string)=>{
 const stored=await storedOf(conversation);
 await expect.poll(()=>{ const chat=liveOf(stored); return !!chat&&fake.settings.chat.release(chat.live); },{timeout:20000}).toBe(true);
};
// The answers the Engine's clarify tool returned on the session, in order.
const answered=async(conversation:string)=>(fake.settings.sessions.get(await storedOf(conversation))!.messages as {role:string,tool_name?:string,content:string}[])
 .filter(row=>row.role==='tool'&&row.tool_name==='clarify').map(row=>JSON.parse(row.content).responses.map((each:{user_response:unknown})=>each.user_response));
const clarify=(question:string,choices?:string[])=>`CALL clarify ${JSON.stringify(choices?{question,choices}:{question})}`;
// A tool whose call asks the Engine's approval first, as a plugin's hook does, under a rule key of its own each test.
const cleaning=()=>fake.settings.chat.tools.set('clean',{approval:()=>({command:'rm -rf build',description:'recursive delete',pattern_key:`clean:${randomUUID()}`}),run:()=>({cleaned:true})});
const cleaned=async(conversation:string)=>(fake.settings.sessions.get(await storedOf(conversation))!.messages as {role:string,tool_name?:string,content:string}[])
 .filter(row=>row.role==='tool'&&row.tool_name==='clean').map(row=>row.content.includes('cleaned'));
const permission=(page:Page)=>page.getByRole('group',{name:'Approval request: recursive delete'});

test('Stop ends the open Turn, and the stopped turn keeps its steps, its words and its note in the Conversation',async({page,context})=>{
 test.setTimeout(150000);
 const before=counted();
 const conversation=await opened(page);
 // Two Steps, then the reply's first words, then the Turn held until it is stopped.
 await send(page,['Write the long plan','CALL web_search {"query":"last week"}','CALL read_file {"path":"plan.md"}','PARTIAL One two three four','HOLD'].join('\n'));
 const writing=page.locator('li[data-live] [data-writing]');
 await expect(writing).toHaveText(/^One two/,{timeout:20000});
 await page.getByRole('button',{name:'Stop Ads'}).click();
 const stoppedLine=page.locator('[data-outcome=stopped]');
 await expect(stoppedLine).toContainText('Stopped. Ads stopped mid-reply',{timeout:20000});
 // As any reply that did not finish (#879), it offers to send the message again.
 await expect(stoppedLine.getByRole('button',{name:'Try again'})).toBeVisible();
 await expect.poll(async()=>runningOn(conversation,'Write the long plan')).toBe(false);
 // #1330: the turn is drawn from the Engine's session as a finished one is, its words above the one stop note.
 const stopped=page.locator('.msg[data-author=agent]').filter({has:page.locator('[data-outcome=stopped]')});
 await expect(stopped).toHaveCount(1,{timeout:20000});
 await expect(page.locator('[data-outcome=stopped]')).toHaveCount(1);
 const turnHolds=async(turn:typeof stopped)=>{
  await expect(turn.locator('.sender')).toContainText('Ads');
  await expect(turn.locator('.steps__toggle')).toHaveText(/^Used 2 tools/);
  await expect(turn.locator('.bubble--agent')).toHaveText(/^One two/);
  await expect(turn.locator('[data-outcome=stopped]')).toContainText('Stopped. Ads stopped mid-reply');
 };
 await turnHolds(stopped);
 await stopped.locator('.steps__toggle').click();
 await expect(stopped.locator('.step')).toHaveCount(2);
 // The next message is a new Turn; the stopped turn stays with its note, which no longer offers to send it again.
 await send(page,'Short one');
 await expect(reply(page)).toHaveText(/Reply to: Short one/,{timeout:30000});
 await turnHolds(stopped);
 await expect(stopped.getByRole('button',{name:'Try again'})).toHaveCount(0);
 // Read again, and in a second tab: it is the Engine's session, and gtmworks wrote nothing of it.
 await page.reload();
 await turnHolds(page.locator('.msg[data-author=agent]').filter({has:page.locator('[data-outcome=stopped]')}));
 const other=await context.newPage();
 await other.goto(`/c/rs-learning/conversations/${conversation}`);
 await turnHolds(other.locator('.msg[data-author=agent]').filter({has:other.locator('[data-outcome=stopped]')}));
 await other.close();
 expect(counted(),'nothing of it was written to the database').toEqual(before);
});

test('Try again on a turn that was stopped sends its message again, and the reply comes under the stopped turn',async({page})=>{
 test.setTimeout(120000);
 const conversation=await opened(page);
 const words='Write the plan\nDELAY 60';
 await send(page,words);
 await expect.poll(async()=>runningOn(conversation,'Write the plan'),{timeout:20000}).toBe(true);
 await page.getByRole('button',{name:'Stop Ads'}).click();
 const stopped=page.locator('.msg[data-author=agent]').filter({has:page.locator('[data-outcome=stopped]')});
 await expect(stopped.getByRole('button',{name:'Try again'})).toBeVisible({timeout:20000});
 await expect.poll(async()=>runningOn(conversation,'Write the plan')).toBe(false);
 const sent=fake.settings.chat.prompts.length;
 await stopped.getByRole('button',{name:'Try again'}).click();
 // The same words again, held as before until they are let go.
 await expect.poll(async()=>runningOn(conversation,'Write the plan'),{timeout:20000}).toBe(true);
 await release(conversation);
 await expect(reply(page)).toHaveText(/Reply to: Write the plan/,{timeout:30000});
 expect(fake.settings.chat.prompts.slice(sent),'one Turn started for the press').toEqual([words]);
 await expect(page.locator('[data-outcome=stopped]')).toHaveCount(1);
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Write the plan'})).toHaveCount(1);
});

test('a turn stopped while its question waits keeps the question, closed, and says it stopped before replying',async({page})=>{
 test.setTimeout(120000);
 await opened(page);
 await send(page,`Pick a city\n${clarify('Which city?',['Cairo','Giza'])}\nREPLY City picked.`);
 await expect(page.getByRole('group',{name:'Which city?'})).toBeVisible({timeout:20000});
 await page.getByRole('button',{name:'Stop Ads'}).click();
 const stopped=page.locator('.msg[data-author=agent]').filter({has:page.locator('[data-outcome=stopped]')});
 await expect(stopped.locator('[data-outcome=stopped]')).toContainText('Stopped. Ads stopped before replying',{timeout:20000});
 await page.reload();
 await expect(stopped.locator('[data-outcome=stopped]')).toContainText('Stopped. Ads stopped before replying',{timeout:20000});
 const asked=stopped.getByRole('group',{name:'Which city?'});
 await expect(asked).toContainText('This question can no longer be answered');
 await expect(asked.getByRole('button')).toHaveCount(0);
 await expect(page.getByRole('group',{name:'Which city?'}),'drawn once, in its stopped turn (#1328)').toHaveCount(1);
 await expect(stopped.locator('.bubble--agent')).toHaveCount(0);
});

test('the Agent\'s question appears as its card, a pick or typed words reach that Turn, and the Agent goes on',async({page})=>{
 test.setTimeout(120000);
 const before=counted();
 const conversation=await opened(page);
 await send(page,`Pick a city\n${clarify('Which city?',['Cairo','Giza'])}\nREPLY City noted.`);
 const card=page.getByRole('group',{name:'Which city?'});
 await expect(card).toBeVisible({timeout:20000});
 await card.getByRole('button',{name:/Giza/}).click();
 await expect(card).toHaveAttribute('aria-label','Which city?: Answered');
 await expect(reply(page)).toHaveText(/City noted\./,{timeout:30000});
 // A question with no choices is answered in the message; the words go to the Turn, not to a new one.
 await send(page,`Now the name\n${clarify('What is the course called?')}\nREPLY Name noted.`);
 await expect(page.getByRole('group',{name:'What is the course called?'})).toBeVisible({timeout:20000});
 const sent=fake.settings.chat.prompts.length;
 await send(page,'Accounting 101');
 // #1947: the box lets the words go once the Turn took them; a press it dropped, or an answer refused, keeps them there.
 await expect(page.getByLabel('Message',{exact:true})).toHaveValue('',{timeout:20000});
 await expect(reply(page)).toHaveText(/Name noted\./,{timeout:30000});
 expect(fake.settings.chat.prompts.length,'the answer started no Turn').toBe(sent);
 expect(await answered(conversation)).toEqual([['Giza'],['Accounting 101']]);
 expect(counted(),'nothing of it was written to the database').toEqual(before);
});

// #1328: an answered question stays in the thread where it was asked, with its answer, read from the Engine's session.
test('answered questions stay in the thread with their answers, in order, during the Turn, after it, after a reload and in a second tab',async({page,context})=>{
 test.setTimeout(120000);
 const before=counted();
 const conversation=await opened(page);
 await send(page,`Make a plan\n${clarify('Which city?',['Cairo','Giza'])}\n${clarify('What is the course called?')}\nREPLY Planned.`);
 const city=page.getByRole('group',{name:'Which city?'});
 await city.getByRole('button',{name:/Giza/}).click({timeout:20000});
 // While the Turn waits on its second question, the first stays answered above it.
 const course=page.getByRole('group',{name:'What is the course called?'});
 await expect(course).toBeVisible({timeout:20000});
 await expect(city).toHaveAttribute('aria-label','Which city?: Answered');
 await expect(city.locator('.opt.is-chosen')).toHaveText(/Giza/);
 await send(page,'Accounting 101');
 await expect(reply(page)).toHaveText(/Planned\./,{timeout:30000});
 expect(await answered(conversation)).toEqual([['Giza'],['Accounting 101']]);
 const shownAfter=async(on=page)=>{
  const cards=on.locator('.reply-card--question.is-resolved');
  await expect(cards).toHaveCount(2,{timeout:20000});
  await expect(cards.nth(0)).toHaveAttribute('aria-label','Which city?: Answered');
  await expect(cards.nth(0).locator('.opt.is-chosen')).toHaveText(/Giza/);
  await expect(cards.nth(1)).toHaveAttribute('aria-label','What is the course called?: Answered');
  await expect(cards.nth(1).locator('.opt.is-chosen')).toHaveText(/Accounting 101/);
 };
 await shownAfter();
 // The question is its card, no longer a step of the reply.
 await expect(reply(page).locator('.steps__toggle')).toHaveCount(0);
 await page.reload();
 await shownAfter();
 const other=await context.newPage();
 await other.goto(page.url());
 await shownAfter(other);
 expect(counted(),'nothing of it was written to the database').toEqual(before);
});

test('a question asked again in the same words keeps the first one answered while the second waits',async({page})=>{
 test.setTimeout(120000);
 const conversation=await opened(page);
 await send(page,`Ask twice\n${clarify('Which city?',['Cairo','Giza'])}\n${clarify('Which city?',['Cairo','Giza'])}\nREPLY Asked twice.`);
 const cards=page.getByRole('group',{name:'Which city?'});
 await cards.last().getByRole('button',{name:/Giza/}).click({timeout:20000});
 // The second asking is open, and the first stays above it with its answer.
 await expect(cards).toHaveCount(2,{timeout:20000});
 await expect(cards.nth(0)).toHaveAttribute('aria-label','Which city?: Answered');
 await expect(cards.nth(1)).toHaveAttribute('aria-label','Which city?');
 await cards.nth(1).getByRole('button',{name:/Cairo/}).click();
 await expect(reply(page)).toHaveText(/Asked twice\./,{timeout:30000});
 expect(await answered(conversation)).toEqual([['Giza'],['Cairo']]);
 await expect(page.locator('.reply-card--question.is-resolved')).toHaveCount(2,{timeout:20000});
});

test('a question asked a page before its Run\'s reply is drawn once the older page is read',async({page})=>{
 test.setTimeout(120000);
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Ads','${session}')`);
 const asked={questions:[{question:'Which city?',choices:['Cairo','Giza']}]};
 const answer={responses:[{question:'Which city?',choices_offered:['Cairo','Giza'],status:'answered',user_response:'Giza'}],outcome:'submitted'};
 // One Run: the question and its answer, then sixty tool messages, so its reply is on the newest page and the question a page before it.
 const work=Array.from({length:30},(_,at)=>[{role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id:`call_w${at}`,type:'function',function:{name:'web_search',arguments:'{}'}}],timestamp:10+at*2},
  {role:'tool',tool_call_id:`call_w${at}`,tool_name:'web_search',content:'{}',timestamp:11+at*2}]).flat();
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Plan the long launch',timestamp:1},
  {role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id:'call_q',type:'function',function:{name:'clarify',arguments:JSON.stringify(asked)}}],timestamp:2},
  {role:'tool',tool_call_id:'call_q',tool_name:'clarify',content:JSON.stringify(answer),timestamp:3},
  ...work,{role:'assistant',content:'The long plan.',finish_reason:'stop',timestamp:100}]});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(reply(page)).toHaveText(/The long plan/,{timeout:20000});
 const card=page.getByRole('group',{name:'Which city?: Answered'});
 await expect(card).toBeVisible({timeout:20000});
 await expect(card.locator('.opt.is-chosen')).toHaveText(/Giza/);
});

test('a request to act offers "Allow once" and "Don\'t allow", "Always allow" to an Owner; each reaches the Turn',async({page})=>{
 test.setTimeout(120000);
 cleaning();
 const conversation=await opened(page);
 await send(page,'Please clean up\nCALL clean {}\nHOLD\nREPLY Cleaned up.');
 const card=permission(page);
 await expect(card).toBeVisible({timeout:20000});
 await expect(card.getByRole('button')).toHaveText(['Don’t allow','Always allow','For the rest of this conversation','Allow once']);
 await card.getByRole('button',{name:'Allow once'}).click();
 await expect(card).toContainText('Allowed once',{timeout:20000});
 await writeOn(conversation);
 await expect(reply(page)).toHaveText(/Cleaned up\./,{timeout:30000});
 // Allowed once, so the same act is asked again.
 await send(page,'Again clean up\nCALL clean {}\nHOLD\nREPLY Left as it was.');
 const again=permission(page).last();
 await expect(again.getByRole('button',{name:'Don’t allow'})).toBeVisible({timeout:20000});
 await again.getByRole('button',{name:'Don’t allow'}).click();
 await expect(again).toContainText('Not allowed',{timeout:20000});
 await writeOn(conversation);
 await expect(reply(page)).toHaveText(/Left as it was\./,{timeout:30000});
 // The tool ran for the first answer only.
 expect(await cleaned(conversation)).toEqual([true,false]);
});

test('"Always allow" is not offered to a Contributor and is refused on the server',async({page})=>{
 test.setTimeout(120000);
 cleaning();
 const conversation=await opened(page,{person:contributor,email:'reviewer@example.com'});
 await send(page,'Please clean up\nCALL clean {}\nREPLY Cleaned up.');
 const card=permission(page);
 await expect(card).toBeVisible({timeout:20000});
 await expect(card.getByRole('button')).toHaveText(['Don’t allow','For the rest of this conversation','Allow once']);
 const stored=await storedOf(conversation);
 const pending=()=>liveOf(stored)!.pending.size;
 expect(pending()).toBe(1);
 const pressed=await page.request.post('/api/conversations',{headers:{'Content-Type':'application/json',Origin:new URL(page.url()).origin},
  data:{company,conversation,intent:'permit',run:'t-anything',permission:'anything',choice:'always'}});
 expect(pressed.status()).toBe(403);
 expect(pending(),'the Engine was never answered').toBe(1);
 await card.getByRole('button',{name:'Allow once'}).click();
 await expect(reply(page)).toHaveText(/Cleaned up\./,{timeout:30000});
 expect(await cleaned(conversation)).toEqual([true]);
});

test('a request left unanswered until the Engine stops waiting shows as not allowed, and a question as closed',async({page})=>{
 test.setTimeout(120000);
 cleaning();
 // The Turn is held after its Step, so the card is read before the reply ends the Turn: a Permission request is the live
 // Turn's card, which the session does not keep (#1511). The Engine stops waiting once the card was read open (#1947): a
 // short timeout raced the card's drawing on a loaded machine, which then drew it already settled.
 const conversation=await opened(page);
 await send(page,'Please clean up\nCALL clean {}\nHOLD\nREPLY Not cleaned.');
 const card=permission(page);
 await expect(card.getByRole('button',{name:'Allow once'})).toBeVisible({timeout:20000});
 expect(await expire(conversation),'the Engine was waiting on the request').toBe(true);
 await expect(card).toContainText('Not allowed',{timeout:20000});
 await expect(card.getByRole('button')).toHaveCount(0);
 await writeOn(conversation);
 await expect(reply(page)).toHaveText(/Not cleaned\./,{timeout:30000});
 await send(page,`Pick a city\n${clarify('Which city?',['Cairo','Giza'])}\nREPLY No city.`);
 const asked=page.getByRole('group',{name:'Which city?'});
 await expect(asked.getByRole('button',{name:/Giza/})).toBeVisible({timeout:20000});
 expect(await expire(conversation),'the Engine was waiting on the question').toBe(true);
 await expect(asked).toContainText('This question can no longer be answered',{timeout:20000});
});

test('a card answered in one tab closes in the person\'s other tab',async({page,context})=>{
 test.setTimeout(120000);
 cleaning();
 const conversation=await opened(page);
 const other=await context.newPage();
 await other.goto(`/c/rs-learning/conversations/${conversation}`);
 await expect(other.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 // Held before its Step, so the other tab opens on the Turn before it asks.
 await send(page,'Please clean up\nDELAY 60\nCALL clean {}\nHOLD\nREPLY Cleaned up.');
 await expect.poll(async()=>runningOn(conversation,'Please clean up'),{timeout:20000}).toBe(true);
 await other.reload();
 await release(conversation);
 const here=permission(page);
 const there=permission(other);
 await expect(here).toBeVisible({timeout:20000});
 await expect(there).toBeVisible({timeout:20000});
 await here.getByRole('button',{name:'Allow once'}).click();
 await expect(there).toContainText('Allowed once',{timeout:20000});
 await expect(there.getByRole('button')).toHaveCount(0);
 await writeOn(conversation);
 // A question too: picked in this tab, its card shows the pick in the other.
 await expect(reply(page)).toHaveText(/Cleaned up\./,{timeout:30000});
 await send(page,`Pick a city\nDELAY 60\n${clarify('Which city?',['Cairo','Giza'])}\nREPLY City picked.`);
 await expect.poll(async()=>runningOn(conversation,'Pick a city'),{timeout:20000}).toBe(true);
 await other.reload();
 await release(conversation);
 const asked=other.getByRole('group',{name:'Which city?'});
 await expect(asked).toBeVisible({timeout:20000});
 await page.getByRole('group',{name:'Which city?'}).getByRole('button',{name:/Cairo/}).click();
 await expect(asked).toHaveAttribute('aria-label','Which city?: Answered',{timeout:20000});
 await expect(asked).toContainText('Cairo');
 await other.close();
});

test('a card that arrives while the reader is at the bottom of a long Conversation comes into view',async({page})=>{
 test.setTimeout(120000);
 await openedLong(page,20);
 await send(page,`Pick a city\n${clarify('Which city?',['Cairo','Giza'])}\nREPLY City picked.`);
 const card=page.getByRole('group',{name:'Which city?'});
 await expect(card).toBeVisible({timeout:20000});
 await expect(card.getByRole('button',{name:/Giza/})).toBeInViewport();
 await card.getByRole('button',{name:/Giza/}).click();
 await expect(reply(page)).toHaveText(/City picked\./,{timeout:30000});
});
