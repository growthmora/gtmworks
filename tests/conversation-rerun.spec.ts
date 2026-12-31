import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { gate } from './hold-managed';
import { signIn } from './sign-in';
import { png } from '../docs/engine-probes/conversation-socket/attach-files.mjs';

// #1504: in their own private Conversation on the Engine's socket, the person regenerates the latest reply and edits a
// message they sent to run the Conversation again from it (the Engine's prompt.submit with truncate_before_row_id, faked
// in tests/fake-hermes-socket/turns.mjs as the probe's part 11 read it; design-reference-conversation/
// 6-acting-on-a-message.html). Every step waits on what the page shows, never a time.
const query=laneRunAsync;
const list=laneRowsAsync;
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const viewer='20000000-0000-0000-0000-000000000004';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`update public.people set language='en' where id in ('${omar}','${viewer}')`);
 await query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });
// A read a test held on its way to the page is let go when the test ends, failed or not.
const holding:ReturnType<typeof gate>[]=[];
const letGoAtEnd=(one:ReturnType<typeof gate>)=>{ holding.push(one); return one; };
test.afterEach(()=>{ for(const one of holding.splice(0)) one.release(); });

const fresh=async()=>{
 const conversation=randomUUID();
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',null)`);
 return conversation;
};
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
const replies=(page:Page)=>page.locator('.msg[data-author=agent]');
const said=(page:Page)=>page.locator('.msg[data-author=person]');
// The person's messages the Engine's session holds now: their words, and their rows.
const sessionUser=async(conversation:string)=>{
 const stored=String((await list(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
 return (fake.settings.sessions.get(stored)?.messages??[]).filter((row:{role:string})=>row.role==='user') as {content:string,row_id:number}[];
};
const sessionSaid=async(conversation:string)=>(await sessionUser(conversation)).map(row=>row.content);
// What this browser kept of the Conversation's last read, as a reload would draw it before any read lands.
const keptPage=(page:Page,conversation:string)=>page.evaluate((key:string)=>sessionStorage.getItem(key)??'',`gw-conversation:${company}:${conversation}`);
// #1914: a read of the session asked before a Regenerate or an Edit may still hold the rows the rerun cut. Its answer,
// landing after the cut's, draws none of them, as /undo's does (#1906).
const reads=(url:URL)=>url.pathname==='/api/conversations'&&url.searchParams.get('intent')==='read';
// A tab that comes back asks once a second at most: it comes back until the page asks (`asked`).
const comeBack=async(page:Page,asked:()=>boolean)=>{
 await expect.poll(async()=>{
  await page.evaluate(()=>{ window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
  return asked();
 },{timeout:20000,intervals:[200]}).toBe(true);
};
// The page has handled an answer it was given once its next frames are drawn.
const drawn=(page:Page)=>page.evaluate(()=>new Promise<void>(resolve=>{ let frames=3; const next=()=>--frames?requestAnimationFrame(next):resolve(); requestAnimationFrame(next); }));
// The page reads the session when a Turn ends, and again for the follow it starts after it, which finds no Turn, so the
// page asks no read of its own once both are in. Regenerate is offered under the last reply only on the session's own row
// of the person's last message, which a copy this page drew as it sent lacks; the follow's read is waited for after it
// (#2316).
async function threeTurns(page:Page,conversation:string) {
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 for(const [at,words] of ['First answer.','Second answer.','Third answer.'].entries()) {
  await send(page,`REPLY ${words}`);
  await expect(replies(page)).toHaveCount(at+1,{timeout:20000});
  await expect(replies(page).nth(at)).toContainText(words);
 }
 // The handler is attached as the wait is made: a follow that asks nothing settles it too, rather than rejecting unhandled.
 const follow=page.waitForEvent('request',{predicate:request=>reads(new URL(request.url())),timeout:5000}).catch(()=>{});
 await expect(replies(page).nth(2).getByRole('button',{name:'Regenerate'})).toHaveCount(1,{timeout:20000});
 await follow;

}

test('Regenerate under the latest reply asks again: one reply to the message, after a reload as before it',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 await threeTurns(page,conversation);
 // Only the latest reply offers it.
 await expect(replies(page).nth(1).getByRole('button',{name:'Regenerate'})).toHaveCount(0);
 const regenerate=replies(page).nth(2).getByRole('button',{name:'Regenerate'});
 const before=(await sessionUser(conversation)).at(-1)!.row_id;
 await replies(page).nth(2).hover();
 await regenerate.click();
 // The Engine wrote the message again on a row of its own, and the session holds it once.
 await expect.poll(async()=>(await sessionUser(conversation)).at(-1)?.row_id,{timeout:20000}).not.toBe(before);
 expect(await sessionSaid(conversation)).toEqual(['REPLY First answer.','REPLY Second answer.','REPLY Third answer.']);
 await expect(replies(page)).toHaveCount(3,{timeout:20000});
 await expect(replies(page).nth(2)).toContainText('Third answer.');
 await expect(replies(page).nth(2).getByRole('button',{name:'Regenerate'})).toBeVisible({timeout:20000});
 await page.reload();
 await expect(replies(page)).toHaveCount(3,{timeout:20000});
 await expect(said(page)).toHaveCount(3);
});

test('an earlier message edited runs the Conversation again from its new words: what came after leaves it',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 await threeTurns(page,conversation);
 const second=said(page).nth(1);
 await second.hover();
 await second.getByRole('button',{name:'Edit',exact:true}).click();
 const editor=page.getByRole('textbox',{name:/^Edit your .+ message$/});
 await expect(editor).toBeFocused();
 await expect(page.getByText('What came after it leaves the Conversation.')).toBeVisible();
 const rerun=page.getByRole('button',{name:'Rerun from this prompt'});
 await expect(rerun).toBeDisabled();
 // Esc gives the message back as it was, and the focus to its Edit.
 await editor.press('Escape');
 await expect(editor).toHaveCount(0);
 await expect(second.getByRole('button',{name:'Edit',exact:true})).toBeFocused();
 await second.getByRole('button',{name:'Edit',exact:true}).click();
 // Words copied in a document bring their addresses (#5311).
 await editor.fill('');
 await editor.evaluate(field=>{ const data=new DataTransfer(); data.setData('text/html','<a href="https://example.com/brief">The brief</a>'); data.setData('text/plain','The brief'); field.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true})); });
 await expect(editor).toHaveValue('The brief (https://example.com/brief)');
 await editor.fill('REPLY Edited answer.');
 await page.getByRole('button',{name:'Rerun from this prompt'}).click();
 await expect(replies(page)).toHaveCount(2,{timeout:20000});
 await expect(replies(page).nth(1)).toContainText('Edited answer.',{timeout:20000});
 await expect(page.getByText('Third answer.')).toHaveCount(0);
 // The Agent's view holds the new words and nothing that came after them.
 expect(await sessionSaid(conversation)).toEqual(['REPLY First answer.','REPLY Edited answer.']);
 // Pressed right after the last reply came: the page's own copy of the message it sent last is cut with it.
 await page.reload();
 await expect(replies(page)).toHaveCount(2,{timeout:20000});
 await expect(said(page)).toHaveCount(2);
 await expect(said(page).nth(1)).toContainText('Edited answer.');
});

test('an edit while a Turn runs stops it first and keeps the person\'s change',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'REPLY First answer.');
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 // A Turn the fake holds until it is stopped.
 await send(page,'DELAY 1\nREPLY Never seen.');
 await expect.poll(()=>sessionSaid(conversation),{timeout:20000}).toHaveLength(2);
 const first=said(page).nth(0);
 await first.hover();
 await first.getByRole('button',{name:'Edit',exact:true}).click();
 await page.getByRole('textbox',{name:/^Edit your .+ message$/}).fill('REPLY After the stop.');
 await page.getByRole('textbox',{name:/^Edit your .+ message$/}).press('Control+Enter');
 await expect(replies(page).last()).toContainText('After the stop.',{timeout:30000});
 await expect(page.getByText('Never seen.')).toHaveCount(0);
 await expect.poll(()=>sessionSaid(conversation),{timeout:20000}).toEqual(['REPLY After the stop.']);
 await page.reload();
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 await expect(replies(page).first()).toContainText('After the stop.');
});

// #4477: after a model switch the Engine writes its own note as a `user` row, and the session's rows again in the middle of
// the next Turn, each message on a new row with its own uid.
test('after a model switch the Engine\'s note is not drawn, the message shows once while its Turn runs, and Edit acts on its row now',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'REPLY First answer.');
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 await expect.poll(()=>sessionSaid(conversation),{timeout:20000}).toHaveLength(1);
 const stored=String((await list(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
 const rows=fake.settings.sessions.get(stored)!.messages; const last=rows.at(-1)!;
 rows.push({...last,id:last.id+500000,row_id:last.id+500000,message_uid:'note'.repeat(8),role:'user',content:'[System: The active model for this chat has changed to other-model.]',display_kind:'model_switch'});
 await send(page,'DELAY 1\nREPLY Second answer.');
 await expect.poll(()=>sessionSaid(conversation),{timeout:20000}).toHaveLength(3);
 fake.settings.chat.rewriteRows(stored);
 const note=/The active model for this chat/;
 // `page` read the session before the rewrite: it reads it again as a tab that comes back does.
 let asked=0; page.on('request',request=>{ if(reads(new URL(request.url()))) asked++; });
 await comeBack(page,()=>asked>0);
 const tab=await page.context().newPage();
 await tab.goto(`/c/pq-learning/conversations/${conversation}`);
 for(const each of [page,tab]) {
  await expect(each.locator('.msg[data-live]')).toHaveCount(1,{timeout:20000});
  await drawn(each);
  await expect(said(each)).toHaveCount(2);
  await expect(each.getByText(note)).toHaveCount(0);
 }
 await page.reload();
 await expect(page.locator('.msg[data-live]')).toHaveCount(1,{timeout:20000});
 await drawn(page);
 await expect(said(page)).toHaveCount(2);
 // The Agent still holds the note, and the rows move once more under the page: the edit names the row the page drew.
 expect((await sessionSaid(conversation)).filter(words=>note.test(words))).toHaveLength(1);
 fake.settings.chat.rewriteRows(stored);
 const second=said(page).nth(1);
 await second.hover();
 await second.getByRole('button',{name:'Edit',exact:true}).click();
 await page.getByRole('textbox',{name:/^Edit your .+ message$/}).fill('REPLY Edited answer.');
 await page.getByRole('button',{name:'Rerun from this prompt'}).click();
 await expect(replies(page).last()).toContainText('Edited answer.',{timeout:30000});
 await expect(said(page)).toHaveCount(2);
 // The same words sent again are a message of their own.
 await send(page,'REPLY Edited answer.');
 await expect(replies(page)).toHaveCount(3,{timeout:20000});
 await expect(said(page)).toHaveCount(3);
 for(const each of [page,tab]) {
  await each.reload();
  await expect(replies(each)).toHaveCount(3,{timeout:20000});
  await expect(said(each)).toHaveCount(3);
  await expect(each.getByText(note)).toHaveCount(0);
 }
 await tab.close();
});

test('someone who may not write is offered neither, and is refused',async({page,browser})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 await threeTurns(page,conversation);
 const row=(await sessionUser(conversation)).at(-1)!.row_id;
 // The same Conversation as a Viewer's own: its messages drawn, neither Regenerate nor Edit.
 await query(`update public.conversations set person_id='${viewer}' where id='${conversation}'`);
 await query(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${viewer}','${agent}') on conflict do nothing`);
 const other=await browser.newPage();
 await signIn(other,'viewer@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(replies(other)).toHaveCount(3,{timeout:20000});
 await replies(other).nth(2).hover();
 await expect(other.getByRole('button',{name:'Regenerate'})).toHaveCount(0);
 await said(other).nth(0).hover();
 await expect(other.getByRole('button',{name:'Edit',exact:true})).toHaveCount(0);
 const refused=await other.request.post('/api/conversations',{data:{company,intent:'regenerate',conversation,row,sendKey:randomUUID()}});
 expect(refused.ok()).toBe(false);
 await other.close();
 expect(await sessionSaid(conversation)).toHaveLength(3);
});

test('a message with an image runs again with its image',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await page.locator('.composer input[type=file]').setInputFiles({name:'shot.png',mimeType:'image/png',buffer:png()});
 await send(page,'REPLY Seen the image.');
 // The Agent's row is drawn working as the message is sent, before the Engine took it (#756): its words come only once
 // the Engine holds the message (#1943).
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 await expect(replies(page).nth(0)).toContainText('Seen the image.',{timeout:20000});
 const image=/\n@image:\/opt\/data\/profiles\/co-\w+\/images\/upload_\w+\.png$/;
 const [first]=await sessionUser(conversation);
 expect(first.content).toMatch(image);
 await replies(page).nth(0).hover();
 await replies(page).nth(0).getByRole('button',{name:'Regenerate'}).click();
 await expect.poll(async()=>(await sessionUser(conversation)).at(-1)?.row_id,{timeout:20000}).not.toBe(first.row_id);
 const [again]=await sessionUser(conversation);
 expect(again.content).toMatch(image);
 expect(again.content.startsWith('REPLY Seen the image.')).toBe(true);
 // An edit changes the words only: the image goes on with the new ones.
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 await said(page).nth(0).hover();
 await said(page).nth(0).getByRole('button',{name:'Edit',exact:true}).click();
 await page.getByRole('textbox',{name:/^Edit your .+ message$/}).fill('REPLY Seen it again.');
 await page.getByRole('button',{name:'Rerun from this prompt'}).click();
 await expect(replies(page).last()).toContainText('Seen it again.',{timeout:20000});
 await expect.poll(async()=>(await sessionUser(conversation)).map(row=>row.content.split('\n')[0]),{timeout:20000}).toEqual(['REPLY Seen it again.']);
 expect((await sessionUser(conversation))[0].content).toMatch(image);
});

test('a message of only an image is run again, not refused as empty',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await page.locator('.composer input[type=file]').setInputFiles({name:'shot.png',mimeType:'image/png',buffer:png()});
 await page.getByLabel('Message',{exact:true}).press('Enter');
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 // Its words, not its working row (#1943): the fake Engine's answer to a message with no REPLY line, which answers the
 // words gtmworks sends with an image alone (#1511: "Reply to: <message>", as its Runs answered).
 await expect(replies(page).nth(0)).toContainText('Reply to: What do you see in this image?',{timeout:20000});
 const [first]=await sessionUser(conversation);
 expect(first.content).toMatch(/@image:\/opt\/data\/profiles\/co-\w+\/images\/upload_\w+\.png$/);
 await replies(page).nth(0).hover();
 await replies(page).nth(0).getByRole('button',{name:'Regenerate'}).click();
 await expect.poll(async()=>(await sessionUser(conversation)).at(-1)?.row_id,{timeout:20000}).not.toBe(first.row_id);
 const again=await sessionUser(conversation);
 expect(again).toHaveLength(1);
 expect(again[0].content).toMatch(/@image:\/opt\/data\/profiles\/co-\w+\/images\/upload_\w+\.png$/);
});

// #1914: a Regenerate cuts the session and starts a new generation of reads, as /undo does. A read asked before it that
// lands after it draws none of the rows it cut.
test('a read asked before Regenerate that lands after it draws none of the rows it cut',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 await threeTurns(page,conversation);
 const cut=await said(page).nth(2).getAttribute('data-prompt');
 // A tab that comes back asks the session: the Engine answers before the Regenerate, and the answer is held until after it.
 const landing=letGoAtEnd(gate());
 let held:'waiting'|'asked'|'read'='waiting';
 await page.route(reads,async route=>{
  if(held!=='waiting') return route.continue();
  held='asked'; const response=await route.fetch(); held='read';
  await landing.wait; await route.fulfill({response});
 });
 await comeBack(page,()=>held!=='waiting');
 await expect.poll(()=>held,{timeout:20000}).toBe('read');
 const before=(await sessionUser(conversation)).at(-1)!.row_id;
 await replies(page).nth(2).hover();
 await replies(page).nth(2).getByRole('button',{name:'Regenerate'}).click();
 await expect.poll(async()=>(await sessionUser(conversation)).at(-1)?.row_id,{timeout:20000}).not.toBe(before);
 await expect(replies(page)).toHaveCount(3,{timeout:20000});
 // The cut's own read lands and draws the Engine's new row.
 expect(cut).not.toBeNull();
 await expect(said(page).nth(2)).not.toHaveAttribute('data-prompt',cut!,{timeout:20000});
 const late=page.waitForEvent('requestfinished',request=>reads(new URL(request.url())));
 landing.release(); await late; await drawn(page);
 // The row Regenerate cut is still gone: the page draws the Engine's new row, never the held read's old one.
 await expect(said(page).nth(2)).not.toHaveAttribute('data-prompt',cut!);
 await expect(replies(page)).toHaveCount(3);
 await page.unroute(reads);
});

// #1914: the same for an Edit, whose cut takes the person's later message and the reply to it.
test('a read asked before an Edit that lands after it draws none of the rows it cut',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 await threeTurns(page,conversation);
 const landing=letGoAtEnd(gate());
 let held:'waiting'|'asked'|'read'='waiting';
 await page.route(reads,async route=>{
  if(held!=='waiting') return route.continue();
  held='asked'; const response=await route.fetch(); held='read';
  await landing.wait; await route.fulfill({response});
 });
 await comeBack(page,()=>held!=='waiting');
 await expect.poll(()=>held,{timeout:20000}).toBe('read');
 const second=said(page).nth(1);
 const edited=await second.getAttribute('data-prompt');
 await second.hover();
 await second.getByRole('button',{name:'Edit',exact:true}).click();
 await page.getByRole('textbox',{name:/^Edit your .+ message$/}).fill('REPLY Edited answer.');
 await page.getByRole('button',{name:'Rerun from this prompt'}).click();
 await expect(replies(page)).toHaveCount(2,{timeout:20000});
 await expect(replies(page).nth(1)).toContainText('Edited answer.',{timeout:20000});
 // The cut's own read lands and draws the edited message on its new row.
 expect(edited).not.toBeNull();
 await expect(said(page).nth(1)).not.toHaveAttribute('data-prompt',edited!,{timeout:20000});
 const late=page.waitForEvent('requestfinished',request=>reads(new URL(request.url())));
 landing.release(); await late; await drawn(page);
 // The reply the Edit cut is gone, though the held read still holds it.
 await expect(page.getByText('Third answer.')).toHaveCount(0);
 await expect(replies(page)).toHaveCount(2);
 await page.unroute(reads);
});

// #1914: the page's last good read holds the rows before the cut, and a reload draws it until a read that lands holds
// the session. A cut asked before the reload forgets it, so a read that has not landed draws none of what the cut took.
test('after Regenerate whose read failed, a reload draws none of the rows it cut',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 await threeTurns(page,conversation);
 // The page's kept read holds the reply the cut takes; every read fails from the cut on, the reload's own included.
 await expect.poll(async()=>(await keptPage(page,conversation)).includes('Third answer.'),{timeout:20000}).toBe(true);
 let missed=0; await page.route(reads,async route=>{ await route.abort(); missed+=1; });
 const before=(await sessionUser(conversation)).at(-1)!.row_id;
 await replies(page).nth(2).hover();
 await replies(page).nth(2).getByRole('button',{name:'Regenerate'}).click();
 await expect.poll(async()=>(await sessionUser(conversation)).at(-1)?.row_id,{timeout:20000}).not.toBe(before);
 // The cut's own read failed before the reload, one miss said nowhere (#5826): the cut was asked, and its page was forgotten.
 await expect.poll(()=>missed,{timeout:20000}).toBeGreaterThan(0);
 // The Turn the Regenerate started is over: a reload while it is open draws the message it answers, which is no row the cut took.
 await expect(page.locator('.convo-status[data-live], li[data-live]')).toHaveCount(0,{timeout:20000});
 // The reload's own reads fail too, the server's read of the session as it draws the page included (#3028).
 fake.settings.messagesFail=()=>true;
 await page.reload();
 await expect(page.locator('.transcript.sk-hold')).toHaveCount(0,{timeout:20000});
 await drawn(page);
 await expect(said(page)).toHaveCount(0);
 await expect(replies(page)).toHaveCount(0);
 // A read that lands draws the session as the cut left it: three turns, the last on the Engine's new row.
 fake.settings.messagesFail=()=>false;
 await page.unroute(reads);
 let again=false; page.on('request',request=>{ if(reads(new URL(request.url()))) again=true; });
 await comeBack(page,()=>again);
 await expect(replies(page)).toHaveCount(3,{timeout:20000});
 await expect(said(page)).toHaveCount(3);
});

// #1914: a refused Regenerate cuts nothing, so it keeps a plain read and starts no new generation: a read asked before
// it that lands after still draws the session.
test('a refused Regenerate still reads the session once and starts no new generation',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 // The sidebar's poll is held for this test: while the press's send is on its way it names that send as an open Turn, and
 // the page then reads the session for it (#1947) — the sidebar's read, asked beside the refusal's (#2316).
 await page.route(url=>url.pathname==='/api/sidebar',route=>route.abort());
 await threeTurns(page,conversation);
 // Every read of the session the page asks before the refusal is answered before it and held on its way to the page; the
 // refusal's own read fails.
 const landing=letGoAtEnd(gate());
 let held=0; let heldRead=0; let failed=false; let refusing=false;
 await page.route(reads,async route=>{
  if(!refusing) { held+=1; const response=await route.fetch(); heldRead+=1; await landing.wait; return route.fulfill({response}); }
  // Only the refusal's own read fails: a read the page asks again after one fails is no second read of the refusal, and
  // one it asked before the refusal has landed by here (#2316).
  if(!failed) { failed=true; return route.abort(); }
  return route.continue();
 });
 await comeBack(page,()=>held>0);
 await expect.poll(()=>heldRead,{timeout:20000}).toBeGreaterThan(0);
 // The Engine refuses the cut: nothing is cut or sent, and the page reads the session once.
 fake.settings.chat.refuseCut=-32603;
 await replies(page).nth(2).hover();
 // Counted from the refusal's answer, as the page is given it: a read asked before it (a Turn's end, the follow after it, one
 // asked again as an older answer landed late) is not the refusal's, though the press came first (#5765).
 await page.route(url=>url.pathname==='/api/conversations'&&!url.search,async route=>{
  if(route.request().postDataJSON()?.intent!=='regenerate') return route.fallback();
  const response=await route.fetch(); refusing=true; return route.fulfill({response});
 });
 let asked=0; page.on('request',request=>{ if(refusing&&reads(new URL(request.url()))) asked+=1; });
 await replies(page).nth(2).getByRole('button',{name:'Regenerate'}).click();
 await expect(page.locator('.toast')).toContainText('this may not have run again',{timeout:20000});
 await expect.poll(()=>failed,{timeout:20000}).toBe(true);
 expect(asked,'a refused rerun reads the session once').toBe(1);
 // Missed, it is asked again by the page, and said nowhere (#5826).
 await expect.poll(()=>asked,{timeout:20000}).toBe(2);
 // The held read was asked before the refusal, which started no new generation: it still lands, and its page is drawn.
 const late=page.waitForEvent('requestfinished',request=>reads(new URL(request.url())));
 landing.release(); await late; await drawn(page);
 await expect(page.locator('[data-outcome=refresh]')).toHaveCount(0,{timeout:20000});
 await expect(replies(page)).toHaveCount(3);
 await page.unroute(reads);
});

// A message the Engine compacted out of its history is past every rewind: its Edit is off and says so, never a press that
// answers as if another tab changed the message.
test('Edit is off, with its reason, on a message the Engine compacted',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 await threeTurns(page,conversation);
 const stored=String((await list(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
 for(const row of (fake.settings.sessions.get(stored)?.messages??[]).slice(0,2) as {compacted?:number}[]) row.compacted=1;
 await page.reload();
 const off=said(page).nth(0).getByRole('button',{name:'Can’t be edited: the Agent’s Engine compacted this part of the Conversation.'});
 await expect(off).toBeDisabled({timeout:20000});
 await expect(said(page).nth(2).getByRole('button',{name:'Edit',exact:true})).toBeEnabled();
});
