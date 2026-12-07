import { test, expect, freshSeed, laneRowsAsync, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #878: a person steers the Agent's work from a Conversation whose messages are the Engine's: stops it, answers its
// question, and allows or refuses an action it asks to take, each through the Run's own routes on the Engine, relayed by
// gtmworks's web server. "Always allow" is an Owner's and a Manager's alone, refused on the server for anyone else; a card
// the Engine stopped waiting on shows as not allowed; a card answered in one tab closes in the other. Nothing of it is
// written to the database. The fake Engine pauses a Run on a chosen session as the pinned release does
// (tests/fake-hermes.mjs).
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
test.afterEach(()=>{ Object.assign(fake.settings,{questions:()=>[],approvals:()=>[],liveSteps:()=>[],livePace:10,liveHold:false,writingHold:false,reply:(input:string)=>`Reply to: ${input}`}); });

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
// #1947: a settled Permission card is the live Run's alone, drawn until that Run ends (#878): the Engine's session keeps
// nothing of the request. A test that reads how the card settled holds the Run after its reply's first word
// (`writingHold`), reads the card, then lets the Run write the rest; otherwise a Run that ends at once takes the card with it.
const writeOn=()=>fake.settings.releaseWriting(fake.settings.runs.at(-1)!.id);
// #1947: the server holds a Run on the Conversation's row only once the Engine answered its start
// (lib/conversation-start.mjs), so a tab that reads the row before then is told no Run works. Read without blocking the
// worker the fake Engine answers from (#1404).
const rowHolds=(conversation:string,run:string)=>expect.poll(async()=>(await laneRowsAsync<{open_runs:string[]|null}>(`select open_runs from public.conversations where id='${conversation}'`))[0]?.open_runs??[],{timeout:20000}).toContain(run);

test('Stop ends the open Run, and the stopped turn keeps its steps, its words and its note in the Conversation',async({page,context})=>{
 test.setTimeout(150000);
 const before=counted();
 const conversation=await opened(page);
 fake.settings.livePace=400;
 fake.settings.liveSteps=input=>input.includes('plan')?[{tool:'web_search',preview:'last week'},{tool:'read_file',preview:'plan.md'}]:[];
 fake.settings.reply=()=>'One two three four five six seven eight nine ten';
 await send(page,'Write the long plan');
 const writing=page.locator('li[data-live] [data-writing]');
 await expect(writing).toHaveText(/^One two/,{timeout:20000});
 await page.getByRole('button',{name:'Stop Ads'}).click();
 const stoppedLine=page.locator('[data-outcome=stopped]');
 await expect(stoppedLine).toContainText('Stopped. Ads stopped mid-reply',{timeout:20000});
 // As any reply that did not finish (#879), it offers to send the message again.
 await expect(stoppedLine.getByRole('button',{name:'Try again'})).toBeVisible();
 expect(fake.settings.runs.at(-1)!.stopped).toBe(true);
 await expect.poll(()=>list(`select open_runs from public.conversations where id='${conversation}'`)[0].open_runs,{timeout:10000}).toEqual([]);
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
 // The next message is a new Run; the stopped turn stays with its note, which no longer offers to send it again.
 fake.settings.liveSteps=()=>[];
 fake.settings.reply=input=>`Reply to: ${input}`;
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
 await opened(page);
 fake.settings.livePace=400;
 fake.settings.liveSteps=input=>input.includes('plan')?[{tool:'web_search',preview:'last week'},{tool:'read_file',preview:'plan.md'}]:[];
 await send(page,'Write the plan');
 await expect(page.locator('li[data-live] .steps__toggle')).toBeVisible({timeout:20000});
 await page.getByRole('button',{name:'Stop Ads'}).click();
 const stopped=page.locator('.msg[data-author=agent]').filter({has:page.locator('[data-outcome=stopped]')});
 await expect(stopped.getByRole('button',{name:'Try again'})).toBeVisible({timeout:20000});
 const starts=fake.settings.counts().runStart??0;
 fake.settings.liveSteps=()=>[];
 fake.settings.livePace=10;
 await stopped.getByRole('button',{name:'Try again'}).click();
 await expect(reply(page)).toHaveText(/Reply to: Write the plan/,{timeout:30000});
 expect(fake.settings.counts().runStart??0,'one Run started for the press').toBe(starts+1);
 await expect(page.locator('[data-outcome=stopped]')).toHaveCount(1);
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Write the plan'})).toHaveCount(1);
});

test('a turn stopped while its question waits keeps the question, closed, and says it stopped before replying',async({page})=>{
 test.setTimeout(120000);
 await opened(page);
 fake.settings.questions=input=>input.includes('city')?[{question:'Which city?',choices:['Cairo','Giza']}]:[];
 await send(page,'Pick a city');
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

test('the Agent\'s question appears as its card, a pick or typed words reach that Run, and the Agent goes on',async({page})=>{
 test.setTimeout(120000);
 const before=counted();
 await opened(page);
 fake.settings.questions=input=>input.includes('city')?[{question:'Which city?',choices:['Cairo','Giza']}]:input.includes('name')?[{question:'What is the course called?'}]:[];
 fake.settings.reply=(input,answers)=>`${input}: ${answers.join(', ')}`;
 await send(page,'Pick a city');
 const card=page.getByRole('group',{name:'Which city?'});
 await expect(card).toBeVisible({timeout:20000});
 await card.getByRole('button',{name:/Giza/}).click();
 await expect(card).toHaveAttribute('aria-label','Which city?: Answered');
 await expect(reply(page)).toHaveText(/Pick a city: Giza/,{timeout:30000});
 // A question with no choices is answered in the message; the words go to the Run, not to a new one.
 await send(page,'Now the name');
 await expect(page.getByRole('group',{name:'What is the course called?'})).toBeVisible({timeout:20000});
 const starts=fake.settings.counts().runStart??0;
 await send(page,'Accounting 101');
 // #1947: the box lets the words go once the Run took them; a press it dropped, or an answer refused, keeps them there.
 await expect(page.getByLabel('Message',{exact:true})).toHaveValue('',{timeout:20000});
 await expect(reply(page)).toHaveText(/Now the name: Accounting 101/,{timeout:30000});
 expect(fake.settings.counts().runStart??0,'the answer started no Run').toBe(starts);
 expect(counted(),'nothing of it was written to the database').toEqual(before);
});

// #1328: an answered question stays in the thread where it was asked, with its answer, read from the Engine's session.
test('answered questions stay in the thread with their answers, in order, during the Run, after it, after a reload and in a second tab',async({page,context})=>{
 test.setTimeout(120000);
 const before=counted();
 await opened(page);
 fake.settings.questions=input=>input.includes('plan')?[{question:'Which city?',choices:['Cairo','Giza']},{question:'What is the course called?'}]:[];
 fake.settings.reply=(input,answers)=>`${input}: ${answers.join(', ')}`;
 await send(page,'Make a plan');
 const city=page.getByRole('group',{name:'Which city?'});
 await city.getByRole('button',{name:/Giza/}).click({timeout:20000});
 // While the Run waits on its second question, the first stays answered above it.
 const course=page.getByRole('group',{name:'What is the course called?'});
 await expect(course).toBeVisible({timeout:20000});
 await expect(city).toHaveAttribute('aria-label','Which city?: Answered');
 await expect(city.locator('.opt.is-chosen')).toHaveText(/Giza/);
 await send(page,'Accounting 101');
 await expect(reply(page)).toHaveText(/Make a plan: Giza, Accounting 101/,{timeout:30000});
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
 await opened(page);
 fake.settings.questions=input=>input.includes('twice')?[{question:'Which city?',choices:['Cairo','Giza']},{question:'Which city?',choices:['Cairo','Giza']}]:[];
 fake.settings.reply=(input,answers)=>`${input}: ${answers.join(', ')}`;
 await send(page,'Ask twice');
 const cards=page.getByRole('group',{name:'Which city?'});
 await cards.last().getByRole('button',{name:/Giza/}).click({timeout:20000});
 // The second asking is open, and the first stays above it with its answer.
 await expect(cards).toHaveCount(2,{timeout:20000});
 await expect(cards.nth(0)).toHaveAttribute('aria-label','Which city?: Answered');
 await expect(cards.nth(1)).toHaveAttribute('aria-label','Which city?');
 await cards.nth(1).getByRole('button',{name:/Cairo/}).click();
 await expect(reply(page)).toHaveText(/Ask twice: Giza, Cairo/,{timeout:30000});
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

test('a request to act offers "Allow once" and "Don\'t allow", "Always allow" to an Owner; each reaches the Run',async({page})=>{
 test.setTimeout(120000);
 await opened(page);
 fake.settings.approvals=input=>input.includes('clean')?[{description:'recursive delete',command:'rm -rf build'}]:[];
 fake.settings.reply=(input,answers,choices)=>`${input}: ${choices.join(', ')}`;
 fake.settings.writingHold=true;
 await send(page,'Please clean up');
 const card=page.getByRole('group',{name:'Approval request: recursive delete'});
 await expect(card).toBeVisible({timeout:20000});
 await expect(card.getByRole('button')).toHaveText(['Don’t allow','Always allow','Allow once']);
 await card.getByRole('button',{name:'Allow once'}).click();
 await expect(card.locator('.card__outcome')).toContainText('Allowed once');
 writeOn();
 await expect(reply(page)).toHaveText(/Please clean up: once/,{timeout:30000});
 await send(page,'Again clean up');
 const again=page.getByRole('group',{name:'Approval request: recursive delete'});
 await expect(again).toBeVisible({timeout:20000});
 await again.getByRole('button',{name:'Don’t allow'}).click();
 await expect(again.locator('.card__outcome')).toContainText('Not allowed');
 writeOn();
 await expect(reply(page)).toHaveText(/Again clean up: deny/,{timeout:30000});
});

test('"Always allow" is not offered to a Contributor and is refused on the server',async({page})=>{
 test.setTimeout(120000);
 const conversation=await opened(page,{person:contributor,email:'reviewer@example.com'});
 fake.settings.approvals=input=>input.includes('clean')?[{description:'recursive delete',command:'rm -rf build'}]:[];
 fake.settings.reply=(input,answers,choices)=>`${input}: ${choices.join(', ')}`;
 await send(page,'Please clean up');
 const card=page.getByRole('group',{name:'Approval request: recursive delete'});
 await expect(card).toBeVisible({timeout:20000});
 await expect(card.getByRole('button')).toHaveText(['Don’t allow','Allow once']);
 const run=fake.settings.runs.at(-1)!;
 const permits=fake.settings.permits.length;
 const pressed=await page.request.post('/api/conversations',{headers:{'Content-Type':'application/json',Origin:new URL(page.url()).origin},
  data:{company,conversation,intent:'permit',run:run.id,permission:run.approvals[0].request_id,choice:'always'}});
 expect(pressed.status()).toBe(403);
 expect(fake.settings.permits.length,'the Engine was never asked').toBe(permits);
 await card.getByRole('button',{name:'Allow once'}).click();
 await expect(reply(page)).toHaveText(/Please clean up: once/,{timeout:30000});
});

test('a request left unanswered until the Engine stops waiting shows as not allowed, and a question as closed',async({page})=>{
 test.setTimeout(120000);
 await opened(page);
 fake.settings.approvals=input=>input.includes('clean')?[{description:'recursive delete',command:'rm -rf build'}]:[];
 fake.settings.questions=input=>input.includes('city')?[{question:'Which city?',choices:['Cairo','Giza']}]:[];
 fake.settings.writingHold=true;
 await send(page,'Please clean up');
 const card=page.getByRole('group',{name:'Approval request: recursive delete'});
 await expect(card).toBeVisible({timeout:20000});
 expect(fake.settings.expireApproval(fake.settings.runs.at(-1)!.id)).toBe(true);
 await expect(card.locator('.card__outcome')).toContainText('Not allowed',{timeout:20000});
 await expect(card.getByRole('button')).toHaveCount(0);
 writeOn(); fake.settings.writingHold=false;
 await expect(reply(page)).toHaveText(/Reply to: Please clean up/,{timeout:30000});
 await send(page,'Pick a city');
 const asked=page.getByRole('group',{name:'Which city?'});
 await expect(asked).toBeVisible({timeout:20000});
 expect(fake.settings.expire(fake.settings.runs.at(-1)!.id)).toBe(true);
 await expect(asked).toContainText('This question can no longer be answered',{timeout:20000});
});

test('a card answered in one tab closes in the person\'s other tab',async({page,context})=>{
 test.setTimeout(120000);
 const conversation=await opened(page);
 const other=await context.newPage();
 await other.goto(`/c/rs-learning/conversations/${conversation}`);
 await expect(other.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 fake.settings.approvals=input=>input.includes('clean')?[{description:'recursive delete',command:'rm -rf build'}]:[];
 fake.settings.liveHold=true;
 fake.settings.writingHold=true;
 await send(page,'Please clean up');
 await expect.poll(()=>fake.settings.runs.at(-1)?.input).toBe('Please clean up');
 // The other tab follows the same Run once it reads the row again, which holds the Run once the Engine started it.
 await rowHolds(conversation,fake.settings.runs.at(-1)!.id);
 await other.reload();
 fake.settings.release(fake.settings.runs.at(-1)!.id);
 const here=page.getByRole('group',{name:'Approval request: recursive delete'});
 const there=other.getByRole('group',{name:'Approval request: recursive delete'});
 await expect(here).toBeVisible({timeout:20000});
 await expect(there).toBeVisible({timeout:20000});
 await here.getByRole('button',{name:'Allow once'}).click();
 await expect(there.locator('.card__outcome')).toContainText('Allowed once',{timeout:20000});
 await expect(there.getByRole('button')).toHaveCount(0);
 writeOn(); fake.settings.writingHold=false;
 // A question too: picked in this tab, its card shows the pick in the other.
 fake.settings.approvals=()=>[];
 fake.settings.questions=input=>input.includes('city')?[{question:'Which city?',choices:['Cairo','Giza']}]:[];
 await expect(reply(page)).toHaveText(/Reply to: Please clean up/,{timeout:30000});
 await send(page,'Pick a city');
 await expect.poll(()=>fake.settings.runs.at(-1)?.input).toBe('Pick a city');
 await rowHolds(conversation,fake.settings.runs.at(-1)!.id);
 await other.reload();
 fake.settings.release(fake.settings.runs.at(-1)!.id);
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
 fake.settings.questions=input=>input.includes('city')?[{question:'Which city?',choices:['Cairo','Giza']}]:[];
 await send(page,'Pick a city');
 const card=page.getByRole('group',{name:'Which city?'});
 await expect(card).toBeVisible({timeout:20000});
 await expect(card.getByRole('button',{name:/Giza/})).toBeInViewport();
 await card.getByRole('button',{name:/Giza/}).click();
 await expect(reply(page)).toHaveText(/Reply to: Pick a city/,{timeout:30000});
});
