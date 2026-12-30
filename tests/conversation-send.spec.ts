import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { creditExhaustedError, fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { settled } from './settled';

// #876: a sent message becomes one Turn on the Conversation's own Engine session (a Run until #1511), and its reply
// arrives live. The send is checked on the server, and gtmworks's web server holds the Turn on the Engine's chat socket
// and relays its events to the person's browser: the reply as it is written and each Step as it starts and ends. Nothing
// of the message, the reply or a Step is stored in gtmworks's database. The fake Engine plays a Turn as the pinned
// release does (tests/fake-hermes-socket.mjs): a message's `DELAY` line holds it until the test lets it go.
const list=async(sql:string)=>await laneRowsAsync<Record<string,unknown>>(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
const hidden=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;
let stopped=false;
const stopFake=async()=>{ if(!stopped&&fake) { stopped=true; await fake.close(); } };
// Every table of the old Conversation record a message, a reply or a Step was ever written to.
const oldRecord=['conversation_messages','conversation_attachments','conversation_notes','conversation_queued_turns','conversation_run_reservations','conversation_run_ends','conversation_run_notes','conversation_run_ran_out','conversation_run_resets','reply_cards'];
const counted=async()=>(await list(`select ${oldRecord.map(table=>`(select count(*) from public.${table}) as ${table}`).join(',')}`))[0];

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en' where id in ('${omar}','${manager}')`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${hidden}','${company}','${randomUUID()}','Hidden',false,'${profile}');
 end $$;`);
});
test.afterAll(async()=>{ await stopFake(); });
type LiveChat={live:string,stored:string,running:boolean};
const liveChats=()=>(stopped?[]:[...fake.settings.chat.live.values()]) as LiveChat[];
test.afterEach(()=>{ for(const chat of liveChats()) fake.settings.chat.release(chat.live); });

const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
// The Turns the Engine was sent these exact words for.
const turnsOf=(text:string)=>fake.settings.chat.prompts.filter((prompt:string)=>prompt===text).length;

test('in an open Conversation a message is drawn the moment it is sent, its reply arrives live, and one sent meanwhile follows it',async({page})=>{
 test.setTimeout(180000);
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar.',timestamp:2}]});
 const before=await counted();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Hi Omar\./,{timeout:20000});
 await send(page,'And the budget?\nDELAY 60');
 await expect(page.locator('.msg[data-author=person]').last()).toHaveText(/And the budget\?/,{timeout:3000});
 // Its Turn runs on the Conversation's own session, held until it is let go.
 await expect.poll(()=>liveChats().some(chat=>chat.stored===session&&chat.running),{timeout:20000}).toBe(true);
 // A second message while the first Turn works waits in the queue above the box (#1500) and is its own Turn once the
 // first ends.
 await send(page,'And the dates?');
 await expect(page.getByRole('region',{name:'Queued messages'})).toContainText('And the dates?');
 expect(turnsOf('And the dates?')).toBe(0);
 fake.settings.chat.release(liveChats().find(chat=>chat.stored===session)!.live);
 await expect(page.locator('.msg[data-author=agent]').nth(1)).toHaveText(/Reply to: And the budget\?/,{timeout:30000});
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: And the dates\?/,{timeout:30000});
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(3);
 await expect(page.locator('.msg[data-author=person]').last()).toHaveText(/And the dates\?/);
 expect(turnsOf('And the dates?')).toBe(1);
 expect(await counted()).toEqual(before);
});

// #877: a message the Engine cannot take is never lost: it stays in the box with why it was not sent and Try again. One
// sent while the Agent works waits in the queue above the box since #1500 (conversation-queue.spec.ts).
const openConversation=async(page:Page,messages:Record<string,unknown>[]=[])=>{
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
 // The session's tokens counted, so its usage line is drawn: none is drawn before the Engine counted any (#1549).
 fake.settings.sessions.set(session,{profile,messages,input_tokens:1200,output_tokens:12});
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 // The box takes a message from the start, but one sent before the transcript holds the record is drawn only once the
 // transcript arrives (#1896, app/conversation/live-store.ts), not at once. The usage line under the box is drawn from
 // that record alone, so once it shows a message sent is drawn the moment it is sent (#1109).
 await expect(page.locator('[data-usage]')).toBeVisible({timeout:20000});
 return {conversation,session};
};
const person=(page:Page)=>page.locator('.msg[data-author=person]');

test('a double press sends one message',async({page})=>{
 test.setTimeout(180000);
 await openConversation(page);
 await page.getByLabel('Message',{exact:true}).fill('Only once');
 await page.getByRole('button',{name:'Send',exact:true}).dblclick();
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Reply to: Only once/,{timeout:30000});
 // Both presses of the double press were sent at once: the transcript has settled when no read of the session is left.
 await settled(page.locator('.transcript:not(.sk-hold):not(.transcript--first)'),'the Conversation');
 await expect(person(page)).toHaveCount(1);
 expect(turnsOf('Only once')).toBe(1);
});

test('a chat opened by a press, and one just sent in, has the cursor in its box: what is typed next is there whole (#5236)',async({page})=>{
 const conversation=randomUUID(), session=`gtmworks-${randomUUID()}`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Stockists this week',timestamp:1},{role:'assistant',content:'Hi Omar.',timestamp:2}]});
 await page.setViewportSize({width:1440,height:900}); await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`); await settled(page.locator('.transcript:not(.sk-hold):not(.transcript--first)'),'the Conversation');
 const box=page.getByRole('textbox',{name:'Message',exact:true}), row=(name:string)=>page.locator('.sidebar').getByRole('link',{name:new RegExp(`^${name}`)});
 // Typed at once after the press, while the page is still opening: the "n" is the message's.
 await page.locator('.sidebar').getByRole('link',{name:'New private conversation with Lead'}).click(); await page.keyboard.type('new plan for week two');
 await expect(box).toHaveValue('new plan for week two'); await expect(page).toHaveURL(new RegExp(`/chat/${lead}$`));
 await page.getByRole('button',{name:'Send',exact:true}).click(); await page.keyboard.type('and now ');
 await page.waitForURL(/\/conversations\/[0-9a-f-]+$/); await expect(box).toBeFocused(); await page.keyboard.type('shorter');
 await expect(box).toHaveValue('and now shorter'); await expect(page.locator('.msg[data-author=person]')).toHaveCount(1);
 // A chat of the list, then back to the words left in this one.
 const first=page.url(); await row('Stockists').click(); await page.waitForURL(`**/conversations/${conversation}`); await expect(box).toBeFocused(); await page.keyboard.type('no');
 await expect(box).toHaveValue('no'); await expect(page).toHaveURL(new RegExp(`${conversation}$`));
 await row('new plan for week two').click(); await page.waitForURL(first); await expect(box).toBeFocused(); await page.keyboard.type('!');
 await expect(box).toHaveValue('and now shorter!');
 // The keyboard keeps its row, for the next one.
 await row('Stockists').focus(); await page.keyboard.press('Enter'); await page.waitForURL(`**/conversations/${conversation}`); await expect(box).toHaveValue('no');
 await expect(row('Stockists')).toBeFocused();
});

test('a press that takes its own button away leaves the cursor in the message box: a permission, an answer, a reply tried again, a Turn stopped (#5254)',async({page})=>{
 const conversation=randomUUID(), session=`gtmworks-${randomUUID()}`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar.',timestamp:2}]});
 fake.settings.chat.tools.set('publish',{approval:()=>({command:'publish the post',description:'Publish to the page',pattern_key:`publish:${randomUUID()}`}),run:()=>({published:true})});
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`); await settled(page.locator('.transcript:not(.sk-hold):not(.transcript--first)'),'the Conversation');
 const box=page.getByRole('textbox',{name:'Message',exact:true}), reply=page.locator('.msg[data-author=agent]').last();
 // What is typed after the press, "n" among it, is the next message's; the next `send` writes over it.
 const goesOn=async()=>{ await expect(box).toBeFocused(); await page.keyboard.type('new line'); await expect(box).toHaveValue('new line'); };
 await send(page,'CALL publish {}\nREPLY Published.'); await page.getByRole('button',{name:'Allow once'}).click(); await goesOn(); await expect(reply).toContainText('Published.');
 await send(page,'CALL clarify {"question":"Which plan?","choices":["Starter","Team"]}\nREPLY Noted.'); await page.getByRole('group',{name:'Which plan?'}).getByRole('button',{name:/Team/}).click(); await goesOn(); await expect(reply).toContainText('Noted.');
 await box.fill(''); await reply.hover(); await reply.getByRole('button',{name:'Regenerate'}).click(); await page.getByRole('group',{name:'Which plan?'}).getByRole('button',{name:/Starter/}).click(); await goesOn(); await expect(reply).toContainText('Noted.');
 await send(page,'A long one\nDELAY 60'); await page.getByRole('button',{name:'Stop Lead'}).click(); await goesOn();
});

test('in a chat, what is typed or pasted after the page is loaded, a press on a reply or a copy is the message\'s (#5263)',async({page})=>{
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 const conversation=randomUUID(), session=`gtmworks-${randomUUID()}`, at=`/c/pq-learning/conversations/${conversation}`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar.',timestamp:2}]});
 await signIn(page,'omar@example.com',at); await settled(page.locator('.transcript:not(.sk-hold):not(.transcript--first)'),'the Conversation');
 const box=page.getByRole('textbox',{name:'Message',exact:true}), reply=page.locator('.msg[data-author=agent]').last();
 await page.keyboard.type('now shorter'); await expect(box).toHaveValue('now shorter'); await expect(page).toHaveURL(at);
 await reply.getByText('Hi Omar.').click(); await page.keyboard.type(', please'); await expect(box).toHaveValue('now shorter, please');
 await box.fill(''); await reply.hover(); await reply.getByRole('button',{name:'Copy'}).click(); await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe('Hi Omar.');
 await page.keyboard.press('Control+v'); await expect(box).toHaveValue('Hi Omar.'); await expect(box).toBeFocused();
 await page.evaluate(async()=>{ const canvas=document.createElement('canvas'); canvas.width=canvas.height=8; const blob=await new Promise<Blob>(done=>canvas.toBlob(made=>done(made!))); await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]); });
 await reply.getByText('Hi Omar.').click(); await page.keyboard.press('Control+v'); await expect(page.locator('.composer').getByText('Pasted image')).toBeVisible();
});

test('a Conversation whose last message is the person\'s, with no Turn open, says no reply, and Try again runs it again, holding the words once',async({page})=>{
 test.setTimeout(180000);
 await openConversation(page,[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar.',timestamp:2},{role:'user',content:'Plan the week',timestamp:3}]);
 const line=page.locator('[data-outcome=no-reply]');
 await expect(line).toHaveText(/No reply/,{timeout:20000});
 await line.getByRole('button',{name:'Try again'}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Plan the week/,{timeout:30000});
 await expect(line).toHaveCount(0);
 expect(turnsOf('Plan the week')).toBe(1);
 // The words are the Conversation's already: they are drawn once, and the box is empty.
 await expect(person(page).filter({hasText:'Plan the week'})).toHaveCount(1);
 await expect(page.getByLabel('Message',{exact:true})).toHaveValue('');
 // The same after a reload.
 await page.reload();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Plan the week/,{timeout:20000});
 await expect(person(page).filter({hasText:'Plan the week'})).toHaveCount(1);
});

// #1632: Try again sends the Conversation's own stored words, which may end in a marker-shaped line written before the
// send's refusal. Such words are not a new message: the refusal is for fresh words alone, so Try again still runs them.
test('Try again on a message whose stored words end like an image marker still runs it',async({page})=>{
 test.setTimeout(180000);
 await openConversation(page,[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar.',timestamp:2},{role:'user',content:'Plan the week\n[screenshot]',timestamp:3}]);
 const line=page.locator('[data-outcome=no-reply]');
 await expect(line).toHaveText(/No reply/,{timeout:20000});
 await line.getByRole('button',{name:'Try again'}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Plan the week/,{timeout:30000});
 expect(turnsOf('Plan the week\n[screenshot]')).toBe(1);
 await expect(line).toHaveCount(0);
});

test('Try again reads past a page of tool calls with no reply, and answers the message once',async({page})=>{
 test.setTimeout(180000);
 // A Turn that failed after more than a page of calls: the newest page draws it as cut off (#1408), and Try again's check
 // has to read past it and the pages of calls to find the person's message (#980).
 const call=(id:string)=>({id,type:'function',function:{name:'web_search',arguments:JSON.stringify({query:id})}});
 const messages:Record<string,unknown>[]=[{role:'user',content:'Plan the quarter',timestamp:1}];
 for(let n=0;n<60;n++) messages.push(
  {role:'assistant',content:'',tool_calls:[call(`call_${n}`)],timestamp:2+n*2},
  {role:'tool',tool_call_id:`call_${n}`,tool_name:'web_search',content:'{"results":[]}',timestamp:3+n*2});
 await openConversation(page,messages);
 const line=page.locator('[data-outcome=cut]');
 await expect(line).toHaveText(/was cut off/,{timeout:20000});
 await expect(page.locator('[data-outcome=no-reply]')).toHaveCount(0);
 await line.getByRole('button',{name:'Try again'}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Plan the quarter/,{timeout:30000});
 expect(turnsOf('Plan the quarter')).toBe(1);
 await expect(person(page).filter({hasText:'Plan the quarter'})).toHaveCount(1);
});

test('a double press on Try again starts one Turn',async({page})=>{
 test.setTimeout(180000);
 await openConversation(page,[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar.',timestamp:2},{role:'user',content:'Ship the brief',timestamp:3}]);
 const line=page.locator('[data-outcome=no-reply]');
 await expect(line).toHaveText(/No reply/,{timeout:20000});
 // Two presses before the page can draw the first: both are sent, and the same send key answers the one Turn it started
 // (lib/conversation-start.mjs).
 await line.getByRole('button',{name:'Try again'}).evaluate(button=>{ const press=button as HTMLElement; press.click(); press.click(); });
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Ship the brief/,{timeout:30000});
 expect(turnsOf('Ship the brief'),'one message, one Turn, however fast the second press').toBe(1);
 await expect(person(page).filter({hasText:'Ship the brief'})).toHaveCount(1);
});

test('a Try again whose Turn failed starts a new Turn on the next press',async({page})=>{
 test.setTimeout(180000);
 // The first Turn on these words fails for a reason a retry cannot fix; the second runs. The page keeps one send key per
 // message only until a press is answered, so a press after the answered one's Turn failed is a new Turn, not that one.
 let failures=1;
 fake.settings.chat.failWith=(text:string)=>text==='Draft the launch'&&failures-->0?{code:'server_error',error:'The model answered with an error.'}:null;
 try {
  await openConversation(page,[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar.',timestamp:2},{role:'user',content:'Draft the launch',timestamp:3}]);
  await expect(page.locator('[data-outcome=no-reply]')).toHaveText(/No reply/,{timeout:20000});
  await page.locator('[data-outcome=no-reply]').getByRole('button',{name:'Try again'}).click();
  await expect.poll(()=>turnsOf('Draft the launch'),{timeout:20000}).toBe(1);
  const again=page.getByRole('button',{name:'Try again'}).last();
  await expect(again).toBeVisible({timeout:20000});
  await again.click();
  await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Draft the launch/,{timeout:30000});
  expect(turnsOf('Draft the launch'),'the second press is its own Turn').toBe(2);
 } finally { fake.settings.chat.failWith=null; }
});

test('a Try again whose Turn fails at once for want of credit says so again, by the Turn it started',async({page})=>{
 test.setTimeout(180000);
 // Every Turn on these words is refused for the provider's credit before any model call: the Turn may end before the
 // page's live read connects, and the page asks for it by the name the Try again's answer gave (#1511).
 fake.settings.chat.failWith=(text:string)=>text==='Plan the offer'?{code:'billing',error:creditExhaustedError}:null;
 try {
  await openConversation(page,[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar.',timestamp:2},{role:'user',content:'Plan the offer',timestamp:3}]);
  await expect(page.locator('[data-outcome=no-reply]')).toHaveText(/No reply/,{timeout:20000});
  await page.locator('[data-outcome=no-reply]').getByRole('button',{name:'Try again'}).click();
  await expect.poll(()=>turnsOf('Plan the offer'),{timeout:20000}).toBe(1);
  await expect(page.locator('[data-outcome=no-credit]')).toBeVisible({timeout:20000});
  await expect(page.locator('[data-outcome=no-reply]')).toHaveCount(0);
  // Once somebody put the account right, the same line runs it again in the chat left open, the message drawn once (#5378).
  fake.settings.chat.failWith=null;
  await page.locator('[data-outcome=no-credit]').getByRole('button',{name:'Try again'}).click();
  await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Plan the offer/,{timeout:30000});
  await expect(page.locator('.turn--user').filter({hasText:'Plan the offer'})).toHaveCount(1);
  await expect(page.locator('[data-outcome=no-credit]')).toHaveCount(0);
 } finally { fake.settings.chat.failWith=null; }
});

test('a Viewer, another Member\'s Conversation and an Agent the sender may not talk to are refused on the server, and no Turn starts',async({browser})=>{
 test.setTimeout(180000);
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
 const sentBefore=fake.settings.chat.prompts.length;
 const post=(page:Page,body:object)=>page.request.post('/api/conversations',{headers:{'Content-Type':'application/json',Origin:new URL(page.url()).origin},data:{company,sendKey:randomUUID(),message:'Hello',...body}});
 const as=async(email:string)=>{ const context=await browser.newContext(); const page=await context.newPage(); await signIn(page,email,'/c/pq-learning/home'); return {page,context}; };
 const viewer=await as('viewer@example.com');
 expect((await post(viewer.page,{conversation:randomUUID(),agent:lead})).status()).toBe(403);
 await viewer.context.close();
 const member=await as('manager@example.com');
 expect((await post(member.page,{conversation})).status(),'another Member\'s Conversation').toBe(404);
 const fresh=randomUUID();
 expect((await post(member.page,{conversation:fresh,agent:hidden})).status(),'an Agent they may not talk to').toBe(404);
 expect((await list(`select count(*)::int as n from public.conversations where id='${fresh}'`))[0].n).toBe(0);
 await member.context.close();
 expect(fake.settings.chat.prompts.length,'no Turn started').toBe(sentBefore);
});

// Last: it stops the fake Engine.
test('with the Engine stopped, the text stays in the box and nothing is drawn as sent',async({page})=>{
 test.setTimeout(180000);
 await openConversation(page,[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar.',timestamp:2}]);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Hi Omar\./,{timeout:20000});
 await stopFake();
 await send(page,'Still there?');
 const line=page.locator('.composer-error');
 await expect(line).toHaveText(/^Not sent: the agent engine didn’t answer/,{timeout:30000});
 await expect(line.getByRole('button',{name:'Try again'})).toBeVisible();
 await expect(page.getByLabel('Message',{exact:true})).toHaveValue('Still there?');
 await expect(person(page)).toHaveCount(1);
 await expect(person(page)).toHaveText(/Hello/);
});
