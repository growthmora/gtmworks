import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1509 (spec #1460, A38 to A40 and B59; design-reference-conversation: 2-commands-skills-search): what follows a command
// completes, from the Engine's `complete.slash`, only for a command the person's Role may run; a command with an
// attachment is not sent; "?" alone in the box opens the quick help with only the commands the person may run; Esc with a
// list open closes the list and leaves the Turn running, and Esc in the chat stops it; and the typed /steer, /queue,
// /retry and /undo do what their buttons do, with their notices. The fake Engine answers as the pinned one did
// (docs/engine-probes/conversation-socket.md, part 14). No step waits a fixed time: a Turn is held at its DELAY until the
// test releases it, and an answer read is waited for by its response.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const contributor='20000000-0000-0000-0000-000000000003';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en' where id in ('${omar}','${manager}','${contributor}')`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${contributor}','${agent}'),('${company}','${manager}','${agent}') on conflict do nothing;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

const fresh=async(person:string,session:string|null=null)=>{
 const conversation=randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${person}','${agent}','Ads',${session?`'${session}'`:'null'})`);
 return conversation;
};
type LiveChat={stored:string,live:string,running:boolean};
const liveOf=(stored:string)=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===stored)!;
// The database is read and written without blocking this worker, which also serves the fake Engine (#1930, #1229, #2659).
const storedOf=async(conversation:string)=>String((await laneRowsAsync<{hermes_session_id:string|null}>(`select hermes_session_id from public.conversations where id='${conversation}'`))[0]?.hermes_session_id);
const running=async(conversation:string)=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } };
const release=async(conversation:string)=>fake.settings.chat.release(liveOf(await storedOf(conversation)).live);
// The person's words the Engine's session holds, in its order.
const sentToEngine=async(conversation:string)=>(fake.settings.sessions.get(await storedOf(conversation))?.messages??[]).filter((row:{role?:string})=>row.role==='user').map((row:{content?:unknown})=>String(row.content));
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const send=async(page:Page,text:string)=>{ await box(page).fill(text); await box(page).press('Enter'); };
const commands=(page:Page)=>page.getByRole('listbox',{name:'Commands and Skills'});
const after=(page:Page,name:string)=>page.getByRole('listbox',{name:`After ${name}`});
const stopButton=(page:Page)=>page.getByRole('button',{name:'Stop Ads'});
const noteOf=(page:Page,name:string)=>page.locator(`li.turn--note[data-command="${name}"]`);
const replies=(page:Page)=>page.locator('.msg[data-author=agent]:not([data-live])');
// A command typed and sent: Esc closes the list of commands first, so Enter sends rather than picks.
const run=async(page:Page,typed:string)=>{
 await box(page).fill(typed);
 if(typed.startsWith('/')&&!typed.includes(' ')) { await expect(commands(page)).toBeVisible({timeout:20000}); await box(page).press('Escape'); await expect(commands(page)).toHaveCount(0); }
 await box(page).press('Enter');
};
// The box is ready for a command once "/" lists the commands its reader may run.
const commandsReady=async(page:Page)=>{
 await expect(box(page)).toBeVisible({timeout:20000});
 await box(page).fill('/');
 await expect(commands(page).getByRole('option',{name:/\/help$/})).toBeVisible({timeout:20000});
 await box(page).fill('');
};
// What follows a command, typed, and the box's read of it answered.
const arguments_=async(page:Page,typed:string)=>{
 const answered=page.waitForResponse(response=>response.url().includes('/api/conversation-commands')&&response.request().method()==='POST'&&response.request().postDataJSON()?.intent==='complete'&&response.request().postDataJSON()?.text===typed);
 await box(page).fill(typed);
 return (await (await answered).json()) as {items:{text:string}[]};
};
const options=(page:Page,name:string)=>after(page,name).getByRole('option');
// A command the Role does not run offers nothing after it: once a later command's arguments are drawn, none of its were
// (the box drops an answer to words no longer typed), and the server, asked directly, answers none.
const notOffered=async(page:Page,typed:string)=>{
 await box(page).fill(typed);
 const read=await page.request.post('/api/conversation-commands',{data:{company,conversation:new URL(page.url()).pathname.split('/').at(-1)!,intent:'complete',text:typed}});
 expect((await read.json()).items??[]).toEqual([]);
 await expect(after(page,typed.trim())).toHaveCount(0);
 await arguments_(page,'/skills ');
 await expect(options(page,'/skills').first()).toBeVisible({timeout:20000});
 await expect(after(page,typed.trim())).toHaveCount(0);
};

test('what follows a command completes only for the commands the person\'s Role holds',async({browser})=>{
 test.setTimeout(150000);
 // A Contributor: /skills offers its writer's subcommands only; /personality is a Manager's, so the Engine is asked nothing.
 const contributorPage=await (await browser.newContext()).newPage();
 await signIn(contributorPage,'reviewer@example.com',`/c/rs-learning/conversations/${await fresh(contributor)}`);
 await commandsReady(contributorPage);
 const skills=await arguments_(contributorPage,'/skills ');
 expect(skills.items.map(item=>item.text)).toEqual(['search','browse','inspect','audit']);
 await expect(options(contributorPage,'/skills')).toHaveText([/^search/,/^browse/,/^inspect/,/^audit/],{timeout:20000});
 await expect(after(contributorPage,'/skills')).toContainText('Pick one, or write your own and send.');
 // /personality is a Manager's: the box does not ask, the server would answer nothing, and the Engine is asked nothing.
 const asked=(fake.settings.chat.completed as string[]).length;
 await notOffered(contributorPage,'/personality ');
 expect((fake.settings.chat.completed as string[]).slice(asked),'a command the Role does not run asks the Engine nothing').not.toContain('/personality ');
 // A Manager: /skills offers the Manager's own too, but not a locked one; the letters typed narrow it; /personality
 // offers the Engine's names, and one picked is written after the command.
 const managerPage=await (await browser.newContext()).newPage();
 await signIn(managerPage,'manager@example.com',`/c/rs-learning/conversations/${await fresh(manager)}`);
 await commandsReady(managerPage);
 // A command picked from "/" asks for what can follow it at once, as typing its space does (#1918).
 await box(managerPage).fill('/perso');
 await commands(managerPage).getByRole('option',{name:/\/personality$/}).click();
 await expect(box(managerPage)).toHaveValue('/personality ');
 await expect(options(managerPage,'/personality').filter({hasText:/^helpful/})).toBeVisible({timeout:20000});
 const managed=await arguments_(managerPage,'/skills ');
 expect(managed.items.map(item=>item.text)).toEqual(['search','browse','inspect','install','audit','pending','approve','reject','diff']);
 await expect(options(managerPage,'/skills')).toHaveCount(9,{timeout:20000});
 expect((await arguments_(managerPage,'/skills ap')).items.map(item=>item.text)).toEqual(['approve']);
 await expect(options(managerPage,'/skills')).toHaveText([/^approve/],{timeout:20000});
 const personalities=await arguments_(managerPage,'/personality ');
 expect(personalities.items.map(item=>item.text)).toContain('helpful');
 await options(managerPage,'/personality').filter({hasText:/^helpful/}).click();
 await expect(managerPage.getByLabel('Message',{exact:true})).toHaveValue('/personality helpful ');
 // Opening "+" while arguments are still being read keeps its menu: the read is dropped, never drawn in its place (#1918).
 // Each held read is answered to the page before the menu is looked at again and before the route is removed: on a slow
 // Engine its own read (route.fetch) is still on its way when the test lets it go, and a route removed then is sent on
 // by Playwright itself, so its answer later met a route already handled (#3154, #3301).
 let release=()=>{}; const held=new Promise<void>(resolve=>{ release=resolve; });
 const answered:Promise<void>[]=[];
 let asking=false; const commandsRoute=(url:URL)=>url.pathname==='/api/conversation-commands';
 await managerPage.route(commandsRoute,route=>{
  const body=route.request().method()==='POST'?route.request().postDataJSON() as {intent?:string}|null:null;
  if(body?.intent!=='complete') return route.continue();
  asking=true;
  const answer=(async()=>{ const response=await route.fetch(); await held; await route.fulfill({response}); })();
  answered.push(answer);
  return answer;
 });
 await box(managerPage).fill('/personality ');
 await expect.poll(()=>asking,{timeout:20000}).toBe(true);
 await managerPage.locator('.composer__btn[aria-haspopup="menu"]').click();
 const menu=managerPage.getByRole('menu',{name:'More'});
 await expect(menu).toBeVisible({timeout:20000});
 release();
 await Promise.all(answered);
 await expect(menu).toBeVisible({timeout:20000});
 await expect(after(managerPage,'/personality')).toHaveCount(0);
 await managerPage.unroute(commandsRoute);
 await menu.getByRole('menuitem').first().focus();
 await managerPage.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 // A command no Role here may run completes for none.
 await notOffered(managerPage,'/reasoning ');
});

test('"?" in an empty box opens the quick help with only what the person may run; Esc closes it and keeps the "?"',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'reviewer@example.com',`/c/rs-learning/conversations/${await fresh(contributor)}`);
 await commandsReady(page);
 await box(page).fill('?');
 const help=page.getByRole('dialog',{name:'Quick help'});
 await expect(help.locator('[data-command="/help"]')).toBeVisible({timeout:20000});
 for(const name of ['/cron','/config','/personality','/update']) await expect(help.locator(`[data-command="${name}"]`)).toHaveCount(0);
 await expect(help).toContainText('Ctrl');
 await box(page).press('Escape');
 await expect(help).toHaveCount(0);
 await expect(box(page)).toHaveValue('?');
 // Words with it are a message, not the help; "?" alone again opens it, and a command pressed is written in the box.
 await box(page).fill('What is next?');
 await expect(help).toHaveCount(0);
 // The Arabic "؟" opens it too, and Esc on one of its own buttons closes it and gives the box back.
 await box(page).fill('؟');
 await help.locator('[data-command="/help"]').focus();
 await page.keyboard.press('Escape');
 await expect(help).toHaveCount(0);
 await expect(box(page)).toHaveValue('؟');
 await expect(box(page)).toBeFocused();
 await box(page).fill('?');
 await help.locator('[data-command="/help"]').click();
 await expect(box(page)).toHaveValue('/help ');
 await expect(help).toHaveCount(0);
});

test('a command with an attachment is not sent: the box says why, and the server refuses one sent anyway',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh(omar);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 await page.locator('.composer__file-input').setInputFiles({name:'brief.png',mimeType:'image/png',buffer:Buffer.from('89504e470d0a1a0a','hex')});
 // The "/" list's read is done before the catalogue is made to fail below: it must fail the POST's read alone.
 const listed=page.waitForResponse(response=>response.url().includes('/api/conversation-commands')&&response.request().method()==='GET');
 await box(page).fill('/version');
 await listed;
 await expect(page.getByText('A command cannot be sent with an attachment.')).toBeVisible({timeout:20000});
 await expect(page.getByRole('button',{name:'Send',exact:true})).toBeDisabled();
 const before=(fake.settings.chat.ran as unknown[]).length;
 const refused=await page.request.post('/api/conversations',{data:{company,conversation,agent,sendKey:randomUUID(),message:'/version',links:['https://example.com/brief']}});
 expect(refused.status()).toBe(400);
 expect((await refused.json()).error).toBe('commandWithAttachment');
 expect((fake.settings.chat.ran as unknown[]).length,'the Engine ran nothing').toBe(before);
 // A catalogue that cannot be read cannot say whether the words name a command: with a link, nothing is sent (#1918).
 const sentBefore=(fake.settings.chat.submitted as unknown[]).length;
 fake.settings.chat.failCatalog=1;
 const unread=await page.request.post('/api/conversations',{data:{company,conversation,agent,sendKey:randomUUID(),message:'/personality helpful',links:['https://example.com/brief']}});
 expect(unread.status()).toBe(502);
 expect((await unread.json()).error).toBe('conversationHermesFailed');
 expect((fake.settings.chat.submitted as unknown[]).length,'nothing reaches the Engine').toBe(sentBefore);
 // A same-key retry of a send Hermes took answers its Turn, though the live catalogue knows the name now (#1918).
 const retried={company,conversation,agent,sendKey:randomUUID(),message:'/launch-report for March',links:['https://example.com/brief']};
 const taken=await page.request.post('/api/conversations',{data:retried});
 expect(taken.status()).toBe(200);
 fake.settings.skills.set(profile,new Map([...(fake.settings.skills.get(profile)??[]),['launch-report','---\nname: launch-report\n---\n']]));
 const again=await page.request.post('/api/conversations',{data:retried});
 expect(again.status()).toBe(200);
 expect((await again.json()).again).toBe(true);
 expect((fake.settings.chat.submitted as {text:string}[]).filter(row=>row.text==='@url:https://example.com/brief\n\n/launch-report for March').length,'the Turn went once').toBe(1);
 fake.settings.skills.get(profile)?.delete('launch-report');
 // Words that name no command go with the link as words.
 const sent=await page.request.post('/api/conversations',{data:{company,conversation,agent,sendKey:randomUUID(),message:'/brunch ideas REPLY noted',links:['https://example.com/brief']}});
 expect(sent.status()).toBe(200);
});

test('Esc with a list open closes the list and the Turn goes on; Esc in the chat stops the Turn',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh(omar);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 await send(page,'Write the ad copy.\nDELAY 60\nREPLY never seen');
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(true);
 await expect(stopButton(page)).toBeVisible({timeout:20000});
 await box(page).fill('/');
 await expect(commands(page)).toBeVisible({timeout:20000});
 await box(page).press('Escape');
 await expect(commands(page)).toHaveCount(0);
 await expect(box(page)).toHaveValue('/');
 expect(await running(conversation),'Esc on the list leaves the Turn running').toBe(true);
 await expect(stopButton(page)).toBeVisible();
 // In the box with no list open, Esc stops the Turn, as Stop does.
 await box(page).fill('');
 await box(page).press('Escape');
 await expect(stopButton(page)).toHaveCount(0,{timeout:20000});
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(false);
 // With the focus on the chat itself, not in a field, Esc stops the Turn too.
 await send(page,'Write it again.\nDELAY 60\nREPLY never seen');
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(true);
 await expect(stopButton(page)).toBeVisible({timeout:20000});
 await box(page).evaluate(field=>(field as HTMLTextAreaElement).blur());
 await page.keyboard.press('Escape');
 await expect(stopButton(page)).toHaveCount(0,{timeout:20000});
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(false);
});

test('the typed /steer, /queue, /retry and /undo do what their buttons do, with their notices',async({page})=>{
 test.setTimeout(180000);
 // Nothing to run again in a Conversation with no message.
 const empty=await fresh(omar);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${empty}`);
 await commandsReady(page);
 await run(page,'/retry');
 await expect(noteOf(page,'/retry')).toContainText('Nothing to retry.',{timeout:20000});
 // /steer with nothing running: the words wait as the next message, which is sent.
 await run(page,'/steer Start the launch plan.\nREPLY The plan is started.');
 await expect(noteOf(page,'/steer')).toContainText('No reply is running, so it waits as the next message.',{timeout:20000});
 await expect(replies(page).last()).toContainText('The plan is started.',{timeout:20000});

 const conversation=await fresh(omar);
 await page.goto(`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 await send(page,'Write the ad copy.\nDELAY 60\nCALL skills_list {}\nREPLY never seen');
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(true);
 await expect(stopButton(page)).toBeVisible({timeout:20000});
 // /steer while the Turn runs: into it, as Steer sends it; with no words it asks for them.
 await run(page,'/steer');
 await expect(page.getByText('Write what you want after /steer.')).toBeVisible({timeout:20000});
 await run(page,'/steer Make it shorter.\nREPLY Copy written.');
 await expect(noteOf(page,'/steer').last()).toContainText('Steered: it lands after the current step. “Make it shorter.',{timeout:20000});
 await expect(page.locator('.steer-in')).toBeVisible({timeout:20000});
 // /queue: the words wait in the queue above the box; with none, it says how many wait.
 await run(page,'/queue Now the headline.\nDELAY 60\nREPLY Headline written.');
 await expect(noteOf(page,'/queue').last()).toContainText('Queued: “Now the headline.',{timeout:20000});
 await expect(page.getByRole('region',{name:'Queued messages'})).toContainText('1 queued');
 await run(page,'/queue');
 await expect(noteOf(page,'/queue').last()).toContainText('1 queued message',{timeout:20000});
 // /retry and /undo wait for the reply to end, as the Engine refuses them then.
 await run(page,'/retry');
 await expect(noteOf(page,'/retry').last()).toContainText('/retry waits for the reply to end. Stop it first, then run /retry again.',{timeout:20000});
 await run(page,'/undo');
 await expect(noteOf(page,'/undo').last()).toContainText('/undo waits for the reply to end. Stop it first, then run /undo again.',{timeout:20000});
 // The Turn ends; the queued message is the next Turn, held in its turn.
 await release(conversation);
 await expect(replies(page).filter({hasText:'Copy written.'})).toHaveCount(1,{timeout:20000});
 await expect.poll(async()=>(await sentToEngine(conversation)).some(words=>words.startsWith('Now the headline.')),{timeout:20000}).toBe(true);
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(true);
 await release(conversation);
 await expect(replies(page).filter({hasText:'Headline written.'})).toHaveCount(1,{timeout:20000});
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(false);
 // /retry runs the last message again, as Regenerate does: the Engine holds no second copy of it.
 const asked=await sentToEngine(conversation);
 await run(page,'/retry');
 // With no Turn begun, what the page answered instead says why (#4413).
 const answered=async()=>`no Turn; under /retry: ${JSON.stringify(await noteOf(page,'/retry').allTextContents())}, in the box: ${JSON.stringify(await box(page).inputValue())}, said: ${JSON.stringify(await page.locator('.toast, .composer-error, [data-outcome]').allTextContents())}`;
 await expect.poll(async()=>await running(conversation)?'a Turn':await answered(),{timeout:20000}).toBe('a Turn');
 expect(await sentToEngine(conversation)).toEqual(asked);
 await release(conversation);
 await expect(replies(page).filter({hasText:'Headline written.'})).toHaveCount(1,{timeout:20000});
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(false);
 // /undo takes the last message and its reply back: the message is in the box, the thread no longer shows them.
 await run(page,'/undo');
 await expect(noteOf(page,'/undo').last()).toContainText('Took back your last message and its reply.',{timeout:20000});
 await expect(box(page)).toHaveValue('Now the headline.\nDELAY 60\nREPLY Headline written.');
 await expect(replies(page).filter({hasText:'Headline written.'})).toHaveCount(0,{timeout:20000});
 expect((await sentToEngine(conversation)).some(words=>words.startsWith('Now the headline.'))).toBe(false);
});

// #1930: 150 turns on a session, the person scrolled back a page, so the older pages' cursor (100) is past the newest
// page's; the newest page's read and the older pages' reads go through `onRead`, by their offset.
const scrolledBack=async(page:Page,onRead:(offset:string)=>Promise<'go'|'fail'>)=>{
 const session=`gtmworks-${randomUUID()}`; const conversation=await fresh(omar,session);
 const start=Math.floor(Date.now()/1000)-100000;
 const messages=Array.from({length:150},(_,n)=>[{role:'user',content:`Message ${n}`,timestamp:start+n*2},{role:'assistant',content:`Reply ${n}`,finish_reason:'stop',timestamp:start+n*2+1}]).flat();
 fake.settings.sessions.set(session,{profile,messages});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 const drawn=page.getByRole('list',{name:'Messages'});
 const scrollBack=async()=>{
  const transcript=page.locator('.transcript:not(.sk-hold):not(.transcript--first)');
  await expect(transcript).toBeWired({timeout:20000});
  await transcript.evaluate(element=>{ element.scrollTop=0; element.dispatchEvent(new Event('scroll')); });
 };
 await expect(drawn.getByText('Reply 149',{exact:true})).toBeVisible({timeout:20000});
 await scrollBack();
 await expect(drawn.getByText('Message 101',{exact:true})).toBeVisible({timeout:20000});
 await page.route(url=>url.pathname==='/api/conversations'&&url.searchParams.get('intent')==='read',async route=>{
  if(await onRead(new URL(route.request().url()).searchParams.get('offset')??'')==='fail') await route.abort(); else await route.continue();
 });
 return {drawn,scrollBack};
};
// The rows just before the cut's page are drawn, each once, and none of the page before the cut is left.
const contiguous=async(drawn:ReturnType<Page['getByRole']>)=>{
 await expect(drawn.getByText('Reply 123',{exact:true})).toBeVisible({timeout:20000});
 await expect(drawn.getByText('Reply 149',{exact:true})).toHaveCount(0);
 for(let n=99;n<=148;n++) await expect(drawn.getByText(`Message ${n}`,{exact:true})).toHaveCount(1);
};
const hold=()=>{ let open=()=>{}; const held=new Promise<void>(resolve=>{ open=resolve; }); return {held,open}; };

test('after /undo, scrolling back while the cut is still being read skips no row (#1930)',async({page})=>{
 test.setTimeout(150000);
 // The cut's own read is held, and so is any older page read meanwhile: one read from the cursor before the cut counts
 // rows the cut took.
 const cut=hold(); const older=hold();
 let cutAsked=false; const olderOffsets:string[]=[];
 const {drawn,scrollBack}=await scrolledBack(page,async offset=>{
  if(offset==='0') { cutAsked=true; await cut.held; } else { olderOffsets.push(offset); await older.held; }
  return 'go';
 });
 await run(page,'/undo');
 await expect(noteOf(page,'/undo').last()).toContainText('Took back your last message and its reply.',{timeout:20000});
 await expect.poll(()=>cutAsked,{timeout:20000}).toBe(true);
 await scrollBack();
 // The cut's read lands and its page is drawn; only then whatever older read was asked.
 cut.open();
 await expect(drawn.getByText('Reply 149',{exact:true})).toHaveCount(0,{timeout:20000});
 await expect(drawn.getByText('Message 101',{exact:true})).toHaveCount(0,{timeout:20000});
 await expect(drawn.getByText('Reply 148',{exact:true})).toBeVisible();
 older.open();
 // The scroll asked while the cut was owed is read from the cut page's cursor once it lands, with no second scroll.
 await contiguous(drawn);
 expect(olderOffsets,'no older page is read from the cursor before the cut').toEqual(['50']);
});

test('after /undo whose read failed, a scroll back reads the newest page again, then the page before it (#1930)',async({page})=>{
 test.setTimeout(150000);
 // The cut's own read fails: the page before the cut stays drawn, and the cut stays owed. So does every read of the newest
 // page until that was looked at: the page asks again by itself a few seconds later, and on a busy machine that read
 // would land first.
 let failNewest=false; let failed=0; const reads:string[]=[];
 const {drawn,scrollBack}=await scrolledBack(page,async offset=>{
  reads.push(offset);
  if(offset==='0'&&failNewest) { failed++; return 'fail'; }
  return 'go';
 });
 failNewest=true; reads.length=0;
 await run(page,'/undo');
 await expect(noteOf(page,'/undo').last()).toContainText('Took back your last message and its reply.',{timeout:20000});
 await expect.poll(()=>failed,{timeout:20000}).toBeGreaterThan(0);
 await expect(drawn.getByText('Message 101',{exact:true})).toBeVisible();
 failNewest=false;
 // A scroll with nothing being read reads the newest page itself, and then the older page from that page's cursor.
 await scrollBack();
 await contiguous(drawn);
 expect(reads.filter(offset=>offset!=='0'),'no older page is read from the cursor before the cut').toEqual(['50']);
});

// #1906: a read of the session asked before /undo may still hold the rows /undo took. Its answer, landing after the cut's,
// draws none of them; and a cut whose own read failed is owed to the next read, which draws it.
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
const answered=async(page:Page,conversation:string,words:string)=>{
 await send(page,`${words}\nREPLY Answered ${words}`);
 await expect(replies(page).filter({hasText:`Answered ${words}`})).toHaveCount(1,{timeout:20000});
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(false);
};

test('a read asked before /undo that lands after it draws none of the rows /undo took',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh(omar);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 await answered(page,conversation,'First.');
 await answered(page,conversation,'Second.');
 // A tab that comes back asks the session: the Engine answers before /undo, and the answer is held until after it.
 let open:()=>void=()=>{}; const gate=new Promise<void>(resolve=>{ open=resolve; });
 let held:'waiting'|'asked'|'read'='waiting';
 await page.route(reads,async route=>{
  if(held!=='waiting') return route.continue();
  held='asked'; const response=await route.fetch(); held='read';
  await gate; await route.fulfill({response});
 });
 await comeBack(page,()=>held!=='waiting');
 await expect.poll(()=>held,{timeout:20000}).toBe('read');
 await run(page,'/undo');
 await expect(noteOf(page,'/undo').last()).toContainText('Took back your last message and its reply.',{timeout:20000});
 await expect(replies(page).filter({hasText:'Answered Second.'})).toHaveCount(0,{timeout:20000});
 const late=page.waitForEvent('requestfinished',request=>reads(new URL(request.url())));
 open(); await late; await drawn(page);
 await expect(replies(page).filter({hasText:'Answered Second.'})).toHaveCount(0);
 await expect(replies(page).filter({hasText:'Answered First.'})).toHaveCount(1);
 await page.unroute(reads);
});

test('a cut whose read failed is drawn by the next read, even when /undo leaves nothing',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh(omar);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 await answered(page,conversation,'Only.');
 // The cut's own read fails: the reply stays drawn for now.
 let failed=false;
 await page.route(reads,async route=>{ if(failed) return route.continue(); failed=true; await route.abort(); });
 await run(page,'/undo');
 await expect(noteOf(page,'/undo').last()).toContainText('Took back your last message and its reply.',{timeout:20000});
 await expect.poll(()=>failed,{timeout:20000}).toBe(true);
 await page.unroute(reads);
 // The next read that lands is read as that cut: the session holds nothing now, so nothing is drawn.
 let again=false; page.on('request',request=>{ if(reads(new URL(request.url()))) again=true; });
 await comeBack(page,()=>again);
 await expect(replies(page).filter({hasText:'Answered Only.'})).toHaveCount(0,{timeout:20000});
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(0);
});

// #1914: the page's last good read holds the rows before the cut, and a reload draws it until a read that lands holds
// the session. A cut asked before the reload forgets it, so a read that has not landed draws none of what the cut took.
test('after /undo whose read failed, a reload draws none of the rows it took',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh(omar);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await commandsReady(page);
 await answered(page,conversation,'Only.');
 // The page's kept read holds the message the cut takes; every read fails from the cut on, the reload's own included.
 const kept=()=>page.evaluate((key:string)=>sessionStorage.getItem(key)??'',`gw-conversation:${company}:${conversation}`);
 await expect.poll(async()=>(await kept()).includes('Answered Only.'),{timeout:20000}).toBe(true);
 await page.route(reads,async route=>{ await route.abort(); });
 await run(page,'/undo');
 await expect(noteOf(page,'/undo').last()).toContainText('Took back your last message and its reply.',{timeout:20000});
 // The cut's own read failed before the reload: the cut was asked, and its page was forgotten.
 await expect(page.locator('[data-outcome=refresh]')).toBeVisible({timeout:20000});
 await page.reload();
 // The browser's kept page, if any, is drawn under the placeholder: once the placeholder is gone, what is drawn is
 // what the page turned it into.
 await expect(page.locator('.transcript.sk-hold')).toHaveCount(0,{timeout:20000});
 await drawn(page);
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(0);
 await expect(replies(page)).toHaveCount(0);
 // A read that lands holds the session as the cut left it: still nothing.
 await page.unroute(reads);
 let again=false; page.on('request',request=>{ if(reads(new URL(request.url()))) again=true; });
 await comeBack(page,()=>again);
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(0);
});
