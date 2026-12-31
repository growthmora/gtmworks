import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Locator, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { holdsPage } from './held-page';
import { signIn } from './sign-in';
import { moveServerClockOn } from './server-time';

// #1500: the queue above the box. A message sent while a Turn runs waits in the person's own browser (as Hermes Desktop
// keeps its queue on the pinned Engine's socket, whose own queue merges text messages into one Turn and has no method to
// list, edit or remove one) and is handed to the Engine as its own Turn once the one before it ends. The panel says
// "N queued" with each message's words in sending order; a message is edited in the box, deleted with Undo, sent next,
// held while a reply waits to be continued, and paused by Stop until Resume; a reload shows the same queue.
// A Turn of the fake Engine holds on `DELAY` until the test releases it, and a rate limit's retry on `LIMIT` until its
// reset, so no step here waits a fixed time.
const query=(sql:string)=>laneRunAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`do $$ begin
  update public.people set language='en' where id='${omar}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

type LiveChat={stored:string,live:string,running:boolean,queue:unknown[]};
const liveOf=(stored:string)=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===stored)!;
// Read without blocking the worker: the fake Engine answers from this process, and a blocking read while the page's send
// or its transcript's first read waits on it starves them (#1404, #1896).
const storedOf=async(conversation:string)=>String((await laneRowsAsync<{hermes_session_id:string|null}>(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
const fresh=async()=>{
 const conversation=randomUUID();
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',null)`);
 return conversation;
};
// The words the person sent that the Engine's session holds, in its order.
const sentToEngine=(stored:string)=>(fake.settings.sessions.get(stored)?.messages??[]).filter((row:{role?:string})=>row.role==='user').map((row:{content?:unknown})=>String(row.content));
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const send=async(page:Page,text:string)=>{ await box(page).fill(text); await box(page).press('Enter'); };
const panel=(page:Page)=>page.getByRole('region',{name:'Queued messages'});
const opened=async(page:Page)=>{ const toggle=panel(page).locator('.queue__toggle'); if(await toggle.getAttribute('aria-expanded')!=='true') await toggle.click(); };
const queued=(page:Page)=>panel(page).locator('.qrow__text');
const replies=(page:Page)=>page.locator('.msg[data-author=agent]');
// A Turn that holds until the test lets it go, with the messages sent meanwhile queued behind it.
const holding=async(page:Page,conversation:string)=>{
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await send(page,'DELAY 60\nREPLY first answer');
 await expect.poll(async()=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 await expect(page.getByRole('button',{name:'Stop Ads'})).toBeVisible({timeout:20000});
 return await storedOf(conversation);
};
const release=(stored:string)=>fake.settings.chat.release(liveOf(stored).live);

test('two messages sent during a Turn show as "2 queued" in the order sent, are still there after a reload, and each runs as its own Turn in that order',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 const stored=await holding(page,conversation);
 await send(page,'REPLY second answer');
 await send(page,'REPLY third answer');
 // Collapsed, the head says how many and the next one's words.
 await expect(panel(page).locator('.queue__head')).toContainText('2 queued');
 await expect(panel(page).locator('.queue__next')).toHaveText('REPLY second answer');
 await opened(page);
 await expect(queued(page)).toHaveText(['REPLY second answer','REPLY third answer']);
 // The Send button says what it does while a Turn runs.
 await box(page).fill('more');
 await expect(page.getByRole('button',{name:'Queue for its own Turn'})).toBeVisible();
 await box(page).fill('');
 // Nothing of it reached the Engine: it waits in this browser, not drawn in the thread as a message.
 expect(liveOf(stored).queue).toHaveLength(0);
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer']);
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(1,{timeout:20000});
 // A reload shows the same queue.
 await page.reload();
 await opened(page);
 await expect(queued(page)).toHaveText(['REPLY second answer','REPLY third answer'],{timeout:20000});
 release(stored);
 await expect(replies(page)).toHaveText([/first answer/,/second answer/,/third answer/],{timeout:40000});
 await expect(panel(page)).toHaveCount(0);
 // Each was its own Turn, in the order sent, never merged into one.
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer','REPLY second answer','REPLY third answer']);
 await expect(page.locator('.msg[data-author=person]')).toHaveText([/first answer/,/second answer/,/third answer/]);
});

test('a queued message edited in the box runs with its new words; a deleted one never runs, and Undo brings one back in its place',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 const stored=await holding(page,conversation);
 await send(page,'REPLY to be edited');
 await send(page,'REPLY to be deleted');
 await send(page,'REPLY deleted then kept');
 await opened(page);
 // Words already in the box are set aside while the queued message is edited, and come back after.
 await box(page).fill('words of my own');
 await panel(page).getByRole('button',{name:'Edit queued message 1'}).click();
 await expect(box(page)).toHaveValue('REPLY to be edited');
 await expect(page.getByText('Editing queued message')).toBeVisible();
 await expect(panel(page).locator('.qrow').first()).toContainText('Editing');
 // A reload while editing brings back the person's own unsent words, never the queued message.
 await page.reload();
 await expect(box(page)).toHaveValue('words of my own',{timeout:20000});
 await opened(page);
 await panel(page).getByRole('button',{name:'Edit queued message 1'}).click();
 await expect(box(page)).toHaveValue('REPLY to be edited');
 await box(page).fill('REPLY edited words');
 await page.getByRole('button',{name:'Save queued message'}).click();
 await expect(box(page)).toHaveValue('words of my own');
 await expect(page.getByText('Editing queued message')).toHaveCount(0);
 await box(page).fill('');
 // Delete asks nothing; Undo puts the row back where it was.
 await panel(page).getByRole('button',{name:'Remove queued message 3'}).click();
 await expect(panel(page).getByText('Queued message removed')).toBeVisible();
 await panel(page).getByRole('button',{name:'Undo'}).click();
 await panel(page).getByRole('button',{name:'Remove queued message 2'}).click();
 await expect(queued(page)).toHaveText(['REPLY edited words','REPLY deleted then kept']);
 release(stored);
 await expect(replies(page)).toHaveText([/first answer/,/edited words/,/deleted then kept/],{timeout:40000});
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer','REPLY edited words','REPLY deleted then kept']);
});

test('"Send next" runs the chosen message before the others',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 const stored=await holding(page,conversation);
 await send(page,'REPLY one');
 await send(page,'REPLY two');
 await send(page,'REPLY three');
 await opened(page);
 await panel(page).getByRole('button',{name:'More for queued message 3'}).click();
 const menu=panel(page).getByRole('menu',{name:'Queued message 3'});
 await expect(menu.getByRole('menuitem',{name:/Send next/})).toHaveText('Send next');
 await menu.getByRole('menuitem',{name:/Send next/}).click();
 await expect(queued(page)).toHaveText(['REPLY three','REPLY one','REPLY two']);
 await expect(panel(page).locator('.qrow').first()).toContainText('Next');
 release(stored);
 await expect(replies(page)).toHaveText([/first answer/,/three/,/one/,/two/],{timeout:40000});
 expect(sentToEngine(stored).slice(1)).toEqual(['REPLY three','REPLY one','REPLY two']);
});

test('Stop pauses the queue: nothing queued runs until Resume, and "Send next" sends one alone while the rest stay paused',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 const stored=await holding(page,conversation);
 await send(page,'REPLY after stop one');
 await send(page,'REPLY after stop two');
 await send(page,'REPLY after stop three');
 await page.getByRole('button',{name:'Stop Ads'}).click();
 await expect(page.getByText('Ads was stopped before replying')).toBeVisible({timeout:20000});
 await expect(panel(page)).toContainText('Paused');
 await expect.poll(()=>liveOf(stored).running).toBe(false);
 // The Turn has ended and the page has read the session again: nothing queued was handed on.
 await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0,{timeout:20000});
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer']);
 // Paused, it stays paused after a reload.
 await page.reload();
 await expect(panel(page)).toContainText('Paused',{timeout:20000});
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer']);
 // Nothing runs, and an edit of one of them holds the page back from loading itself (#5814): it is kept nowhere until it is saved.
 await opened(page); await expect.poll(()=>holdsPage(page)).toBe(false);
 await panel(page).getByRole('button',{name:'Edit queued message 1'}).click(); await expect.poll(()=>holdsPage(page)).toBe(true);
 await page.locator('.composer__ctx').getByRole('button',{name:'Cancel'}).click(); await expect.poll(()=>holdsPage(page)).toBe(false);
 // Send next with nothing running sends that one now; the rest stay paused.
 await panel(page).getByRole('button',{name:'More for queued message 3'}).click();
 const menu=panel(page).getByRole('menu',{name:'Queued message 3'});
 await expect(menu.getByRole('menuitem',{name:/Send next/})).toContainText('Sends now; the rest stay paused');
 await menu.getByRole('menuitem',{name:/Send next/}).click();
 await expect(replies(page).last()).toHaveText(/after stop three/,{timeout:20000});
 await expect(queued(page)).toHaveText(['REPLY after stop one','REPLY after stop two']);
 await expect(panel(page)).toContainText('Paused');
 expect(sentToEngine(stored).slice(1)).toEqual(['REPLY after stop three']);
 await panel(page).getByRole('button',{name:'Resume'}).click();
 await expect(replies(page)).toHaveText([/stopped before replying/,/after stop three/,/after stop one/,/after stop two/],{timeout:40000});
 await expect(panel(page)).toHaveCount(0);
});

test('what is written after a Stop goes at once, and during its Turn right after it, while the messages the Stop paused wait for Resume',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 const stored=await holding(page,conversation);
 await send(page,'REPLY from before one');
 await send(page,'REPLY from before two');
 await page.getByRole('button',{name:'Stop Ads'}).click();
 await expect(page.getByText('Ads was stopped before replying')).toBeVisible({timeout:20000});
 await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0,{timeout:20000});
 // Nothing runs: the message goes at once, with no press on the queue.
 await send(page,'DELAY 60\nREPLY another way');
 await expect.poll(()=>sentToEngine(stored).slice(1),{timeout:20000}).toEqual(['DELAY 60\nREPLY another way']);
 await expect(page.getByRole('button',{name:'Stop Ads'})).toBeVisible({timeout:20000});
 // One more while it works is marked Next beside the paused ones, after a reload too, and goes as the Turn ends.
 await send(page,'REPLY and then this');
 await expect(panel(page).locator('.queue__toggle')).toHaveText(/3 queued.*Paused.*Next.*REPLY and then this/);
 await page.reload();
 await expect(panel(page).locator('.queue__toggle')).toHaveText(/3 queued.*Paused.*Next.*REPLY and then this/,{timeout:20000});
 release(stored);
 await expect(replies(page)).toHaveText([/stopped before replying/,/another way/,/and then this/],{timeout:40000});
 await opened(page);
 await expect(queued(page)).toHaveText(['REPLY from before one','REPLY from before two']);
 await expect(panel(page)).toContainText('Paused');
 await panel(page).getByRole('button',{name:'Resume'}).click();
 await expect(replies(page).last()).toHaveText(/from before two/,{timeout:40000});
 expect(sentToEngine(stored).slice(2)).toEqual(['REPLY and then this','REPLY from before one','REPLY from before two']);
 await expect(panel(page)).toHaveCount(0);
});

test('a message sent while a reply waits for its rate limit\'s reset is held, then sent once that reply ends',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 // The lane's server clock moved on, as an earlier spec on the lane moves it (conversation-list, conversation-archive): the
 // fake Engine keeps the lane's time, so the reset it names is still 12 s ahead of the server's now and the retry waits
 // for it (#3153), not read as already past.
 await moveServerClockOn(16000);
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await send(page,'LIMIT 12\nREPLY after the reset');
 const retry=page.locator('[data-outcome="retry-at"]');
 await expect(retry).toBeVisible({timeout:20000});
 await send(page,'REPLY held message');
 await expect(panel(page).locator('.queue__head')).toContainText('1 held');
 await expect(panel(page).locator('.queue__head')).toContainText('Sends when Ads finishes this reply');
 await opened(page);
 await expect(panel(page).locator('.qrow')).toContainText('Held');
 // The retry was not let go for it: the reply that waited comes first, then the held message's.
 await expect(replies(page)).toHaveText([/after the reset/,/held message/],{timeout:40000});
 expect(sentToEngine(await storedOf(conversation)).filter(words=>words==='REPLY held message')).toHaveLength(1);
});

test('a message with a file goes to the Engine\'s own queue, and after a reload still waits behind the reply in progress until its Turn runs',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 const stored=await holding(page,conversation);
 // A file is not kept in the browser's queue: the message goes to the Engine at once, which runs it after this Turn.
 await page.locator('.composer input[type=file]').setInputFiles({name:'week1.csv',mimeType:'text/csv',buffer:Buffer.from('week,spend\n1,100\n')});
 await send(page,'REPLY read the file');
 await expect.poll(()=>liveOf(stored).queue.length,{timeout:20000}).toBe(1);
 await expect(panel(page)).toHaveCount(0);
 const waiting=page.locator('.msg[data-author=person]').filter({hasText:'REPLY read the file'});
 await expect(waiting).toContainText('It’ll read this after the current reply',{timeout:20000});
 // A reload draws it as still waiting, never as answered above the reply in progress.
 await page.reload();
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(waiting).toContainText('It’ll read this after the current reply',{timeout:20000});
 await expect(page.getByRole('button',{name:'Stop Ads'})).toBeVisible({timeout:20000});
 release(stored);
 await expect(replies(page)).toHaveText([/first answer/,/read the file/],{timeout:30000});
 await expect(waiting).not.toContainText('It’ll read this after the current reply');
 expect(sentToEngine(stored)).toHaveLength(2);
});

test('"Steer with this" takes a queued message out of the line and sends it into the running Turn; the rest stay queued',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await send(page,'Write the ad copy.\nDELAY 60\nCALL skills_list {}\nREPLY never seen');
 await expect.poll(async()=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 await expect(page.getByRole('button',{name:'Stop Ads'})).toBeVisible({timeout:20000});
 const stored=await storedOf(conversation);
 await send(page,'Make it shorter.\nREPLY Shorter copy, as asked.');
 await send(page,'REPLY later answer');
 await expect(panel(page).locator('.queue__head')).toContainText('2 queued');
 await opened(page);
 await panel(page).getByRole('button',{name:'More for queued message 1'}).click();
 const menu=panel(page).getByRole('menu',{name:'Queued message 1'});
 await expect(menu.getByRole('menuitem',{name:/Steer with this/})).toHaveText('Steer with this');
 await menu.getByRole('menuitem',{name:/Steer with this/}).click();
 // It shows as a steer on its way; one stays queued.
 await expect(page.locator('.steer-in')).toContainText('Make it shorter.',{timeout:20000});
 await expect(panel(page).locator('.queue__head')).toContainText('1 queued');
 await expect(queued(page)).toHaveText(['REPLY later answer']);
 release(stored);
 // The reply answers the steer, and the message still queued runs as its own Turn after.
 await expect(replies(page).filter({hasText:'Shorter copy, as asked.'})).toHaveCount(1,{timeout:30000});
 await expect(replies(page).last()).toContainText('later answer',{timeout:30000});
 await expect(panel(page)).toHaveCount(0);
 const kept=(fake.settings.sessions.get(stored) as {messages:{role:string,display_kind?:string}[]}).messages;
 expect(kept.filter(row=>row.role==='user').map(row=>row.display_kind??'message')).toEqual(['message','steer','message']);
});

test('a queued message on its way to the Engine when the page reloads, which never arrived, is kept "Maybe sent" and runs once when sent next',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 const stored=await holding(page,conversation);
 await send(page,'REPLY after the reload');
 await expect(panel(page).locator('.queue__head')).toContainText('1 queued');
 // Its hand-off is held on its way, as on a slow network, and the page is reloaded meanwhile.
 let handed=()=>{}; const reached=new Promise<void>(resolve=>{ handed=resolve; });
 await page.route('**/api/conversations',async route=>{
  if(route.request().method()==='POST'&&route.request().postDataJSON()?.idle===true) { handed(); return; }
  await route.continue();
 });
 release(stored);
 await reached;
 // Drawn as sent, with the Agent shown working on it, while the hand-off is on its way.
 await expect(replies(page).filter({hasText:'first answer'})).toHaveCount(1,{timeout:30000});
 await expect(page.locator('.msg[data-author=person]').last()).toContainText('REPLY after the reload');
 await expect(panel(page)).toHaveCount(0);
 await reopened(page,()=>page.unrouteAll({behavior:'ignoreErrors'}));
 await expect(box(page)).toBeVisible({timeout:20000});
 // Asked again, the server does not know its key: the first asking may yet arrive, so it is not sent on its own.
 await maybeSent(page,'REPLY after the reload');
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer']);
 await sendNext(page);
 await expect(replies(page)).toHaveText([/first answer/,/after the reload/],{timeout:30000});
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer','REPLY after the reload']);
 await expect(queued(page)).toHaveCount(0);
});

// The server takes a queued message's hand-off and its answer never reaches the page: the page cuts the request off once
// the server has it, and cuts off every later hand-off too (`asked` counts them), so it can be reloaded before any other.
const answerLost=async(page:Page,words:string)=>{
 const conversation=await fresh();
 const stored=await holding(page,conversation);
 await send(page,words);
 await expect(panel(page).locator('.queue__head')).toContainText('1 queued');
 let taken=()=>{}; const reached=new Promise<void>(resolve=>{ taken=resolve; });
 const handOffs={asked:0,key:''};
 await page.route('**/api/conversations',async route=>{
  const request=route.request();
  const body=request.method()==='POST'?request.postDataJSON() as {idle?:boolean,sendKey?:string}|null:null;
  if(body?.idle===true) {
   if(handOffs.asked++===0) { handOffs.key=body.sendKey??''; await route.fetch(); taken(); }
   await route.abort(); return;
  }
  await route.continue();
 });
 release(stored);
 await reached;
 await expect.poll(()=>sentToEngine(stored),{timeout:30000}).toEqual(['DELAY 60\nREPLY first answer',words]);
 return {stored,handOffs};
};

test('a queued message the Engine took whose answer was lost is asked again under its own key after a reload, and runs once',async({page})=>{
 test.setTimeout(120000);
 const {stored,handOffs}=await answerLost(page,'REPLY taken once');
 // While the server remembers the send key, the key says: the server answers the Turn it started, and starts none. The
 // page the reload replaced may ask too, when the Turn ended before the reload: every ask carries that one key, so the
 // server answers the one Turn to each and starts no second. A count of them says nothing a person was promised.
 const asks:{idle?:boolean,again?:boolean,sendKey?:string}[]=[];
 page.on('request',request=>{
  if(request.method()!=='POST'||!request.url().endsWith('/api/conversations')) return;
  const body=request.postDataJSON() as {idle?:boolean,again?:boolean,sendKey?:string}|null;
  if(body?.idle===true) asks.push(body);
 });
 await page.unrouteAll({behavior:'ignoreErrors'});
 await page.reload();
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(replies(page)).toHaveText([/first answer/,/taken once/],{timeout:30000});
 // The page draws the message as queued while it asks again, so the panel is looked for after the ask: before it, none is drawn yet.
 await expect.poll(()=>asks.length,{timeout:30000}).toBeGreaterThan(0);
 await expect(panel(page)).toHaveCount(0);
 expect(asks.map(body=>body.sendKey)).toEqual(asks.map(()=>handOffs.key));
 expect(asks.map(body=>body.again)).toEqual(asks.map(()=>true));
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer','REPLY taken once']);
});

// The page left and opened again. Left first, so a hand-off the test holds on its way dies with it and never arrives
// (`next` then lets go of what held it), and the page gone hands nothing on meanwhile.
const reopened=async(page:Page,next:()=>unknown=()=>{})=>{
 const url=page.url();
 await page.goto('about:blank');
 await next();
 await page.goto(url);
};
const maybeSent=async(page:Page,words:string)=>{
 await expect(panel(page).locator('.queue__head')).toContainText('1 queued',{timeout:30000});
 await opened(page);
 await expect(panel(page).locator('.qrow').filter({hasText:words}).getByText('Maybe sent')).toBeVisible();
};
const sendNext=async(page:Page)=>{
 await panel(page).getByRole('button',{name:'More for queued message 1'}).click();
 await page.getByRole('menuitem',{name:/Send next/}).click();
};

// #4175: nothing woke a queue whose Turn ended while the page was off its network.
test('a message queued while the network is down as the reply ends is sent, once, when the page is back online, with no reload',async({page,context})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 const stored=await holding(page,conversation);
 await send(page,'REPLY after the network');
 await expect(panel(page).locator('.queue__head')).toContainText('1 queued');
 await context.setOffline(true);
 release(stored);
 await expect.poll(()=>liveOf(stored).running,{timeout:20000}).toBe(false);
 await expect(page.locator('.chat')).toContainText('No connection',{timeout:20000});
 await expect(panel(page).locator('.queue__head')).toContainText('1 queued');
 await context.setOffline(false);
 await expect(replies(page)).toHaveText([/first answer/,/after the network/],{timeout:40000});
 await expect(panel(page)).toHaveCount(0);
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer','REPLY after the network']);
});

test('past the server\'s memory of its send key, a queued message the Engine took whose answer was lost is not sent again: it is kept "Maybe sent", and Send next sends it anew',async({page})=>{
 test.setTimeout(120000);
 const {stored}=await answerLost(page,'REPLY taken long ago');
 // Asked again past the ten minutes the server keeps keys, or after it restarted, it no longer knows the key (here the
 // request's key is one it never saw), and cannot say whether it took the message.
 await reopened(page,async()=>{
  await page.unrouteAll({behavior:'ignoreErrors'});
  await page.route('**/api/conversations',async route=>{
   const body=route.request().method()==='POST'?route.request().postDataJSON():null;
   if(body?.idle===true&&body.again===true) { await route.continue({postData:JSON.stringify({...body,sendKey:randomUUID()})}); return; }
   await route.continue();
  });
 });
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(replies(page)).toHaveText([/first answer/,/taken long ago/],{timeout:30000});
 await maybeSent(page,'REPLY taken long ago');
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer','REPLY taken long ago']);
 // Send next goes under a new key, so it is sent, never answered with a Turn the old one started.
 await sendNext(page);
 await expect.poll(()=>sentToEngine(stored),{timeout:30000}).toEqual(['DELAY 60\nREPLY first answer','REPLY taken long ago','REPLY taken long ago']);
 await expect(queued(page)).toHaveCount(0);
});

test('a queued message cut off before the server is kept "Maybe sent" when another device sent the same words: they never stand for it, and Send next sends it',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 const stored=await holding(page,conversation);
 await send(page,'REPLY said again later');
 await expect(panel(page).locator('.queue__head')).toContainText('1 queued');
 let handed=(body:Record<string,unknown>)=>{ void body; }; const reached=new Promise<Record<string,unknown>>(resolve=>{ handed=resolve; });
 await page.route('**/api/conversations',async route=>{
  if(route.request().method()==='POST'&&route.request().postDataJSON()?.idle===true) { handed(route.request().postDataJSON()); return; }
  await route.continue();
 });
 release(stored);
 const body=await reached;
 const elsewhere:Record<string,unknown>={...body,sendKey:randomUUID()}; delete elsewhere.idle;
 expect((await page.request.post('/api/conversations',{data:elsewhere})).ok()).toBe(true);
 await expect.poll(()=>sentToEngine(stored),{timeout:30000}).toEqual(['DELAY 60\nREPLY first answer','REPLY said again later']);
 await expect.poll(()=>liveOf(stored)?.running,{timeout:30000}).toBe(false);
 // The page held on its way leaves first, so its hand-off never arrives.
 await reopened(page,()=>page.unrouteAll({behavior:'ignoreErrors'}));
 await expect(box(page)).toBeVisible({timeout:20000});
 // The same words in the session may be this message or another device's: it is neither sent nor dropped, and the
 // person sends it.
 await maybeSent(page,'REPLY said again later');
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer','REPLY said again later']);
 await sendNext(page);
 await expect.poll(()=>sentToEngine(stored),{timeout:30000}).toEqual(['DELAY 60\nREPLY first answer','REPLY said again later','REPLY said again later']);
 await expect(replies(page)).toHaveText([/first answer/,/said again later/,/said again later/],{timeout:30000});
 await expect(queued(page)).toHaveCount(0);
});

// #2534 (spec #2531, ADR 0053): a right-click on a queued message opens its ⋯ menu at the pointer, through the opener the
// sidebar's rows use (app/more-menu.tsx): the same items, Steer with this chosen only while the Agent works, and an act
// chosen from it is the ⋯ item's own, Delete's Undo included. The box keeps the browser's own menu; a long press at a phone's
// size and Shift+F10 on the row open it too.
const itemsOf=(menu:Locator)=>menu.locator('[role^="menuitem"]').evaluateAll(list=>list.map(one=>({text:((one as HTMLElement).innerText??'').trim().replace(/\s+/g,' '),off:one.getAttribute('aria-disabled')==='true'})));
const row=(page:Page,number:number)=>panel(page).locator('.qrow').nth(number-1);

test('a right-click on a queued message opens its ⋯ menu at the pointer with the ⋯ items, Steer with this only while the Agent works, and its acts are the ⋯ items\'',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 const stored=await holding(page,conversation);
 await send(page,'REPLY first queued');
 await send(page,'REPLY second queued');
 await send(page,'REPLY third queued');
 await opened(page);
 await expect(queued(page)).toHaveCount(3);
 // The ⋯ menu's items, read once.
 await panel(page).getByRole('button',{name:'More for queued message 2'}).click();
 const menu=panel(page).getByRole('menu',{name:'Queued message 2'});
 await expect(menu).toBeVisible();
 const expected=await itemsOf(menu);
 expect(expected.map(one=>one.text)).toEqual(['Steer with this','Send next','Edit','Remove']);
 expect(expected.map(one=>one.off)).toEqual([false,false,false,false]);
 await page.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 // Whether anything of the page took a right-click over: the browser's menu stays where nothing did.
 await page.evaluate(()=>{ const log:boolean[]=[]; (window as unknown as {prevented:boolean[]}).prevented=log; document.addEventListener('contextmenu',event=>log.push(event.defaultPrevented)); });
 const answered=()=>page.evaluate(()=>(window as unknown as {prevented:boolean[]}).prevented.at(-1));
 // A plain right-click on the row opens it at the pointer, inside the window, with the keyboard on its first item.
 const place=(await row(page,2).boundingBox())!;
 const at={x:place.x+90,y:place.y+place.height/2};
 await page.mouse.click(at.x,at.y,{button:'right'});
 const opens=page.getByRole('menu',{name:'Queued message 2'});
 await expect(opens).toBeVisible();
 await expect.poll(answered).toBe(true);
 expect(await itemsOf(opens)).toEqual(expected);
 const placed=(await opens.boundingBox())!;
 expect(Math.abs(placed.x-at.x)).toBeLessThan(3);
 const view=page.viewportSize()!;
 expect(placed.y>=0&&placed.y+placed.height<=view.height&&placed.x+placed.width<=view.width).toBe(true);
 await expect(opens.getByRole('menuitem').first()).toBeFocused();
 // Escape closes it; a second right-click on another row moves it, so one menu is open.
 await page.keyboard.press('Escape');
 await expect(opens).toHaveCount(0);
 await row(page,2).click({button:'right',position:{x:90,y:10}});
 // The menu opened below the pointer covers the row under it: the next row is pressed at its left edge, outside the menu.
 await row(page,3).click({button:'right',position:{x:12,y:10}});
 await expect(page.getByRole('menu')).toHaveCount(1);
 await expect(page.getByRole('menu')).toHaveAttribute('aria-label','Queued message 3');
 await page.keyboard.press('Escape');
 // The box keeps the browser's own menu.
 await box(page).click({button:'right'});
 await expect.poll(answered).toBe(false);
 await expect(page.getByRole('menu')).toHaveCount(0);
 // Shift+F10 on the focus inside the row opens it too.
 await row(page,1).locator('.qrow__body').focus();
 await page.keyboard.press('Shift+F10');
 await expect(page.getByRole('menu',{name:'Queued message 1'})).toBeVisible();
 await expect(page.getByRole('menu').getByRole('menuitem').first()).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(row(page,1).locator('.qrow__body')).toBeFocused();
 // Send next from a right-click is the ⋯ item's own: it marks the message Next and puts it first.
 await row(page,3).click({button:'right',position:{x:90,y:10}});
 await page.getByRole('menuitem',{name:/Send next/}).click();
 await expect(queued(page)).toHaveText(['REPLY third queued','REPLY first queued','REPLY second queued']);
 await expect(row(page,1)).toContainText('Next');
 // Delete from a right-click asks nothing, and Undo puts the row back where it was.
 await row(page,2).click({button:'right',position:{x:90,y:10}});
 await page.getByRole('menuitem',{name:'Remove'}).click();
 await expect(panel(page).getByText('Queued message removed')).toBeVisible();
 await expect(queued(page)).toHaveText(['REPLY third queued','REPLY second queued']);
 await panel(page).getByRole('button',{name:'Undo'}).click();
 await expect(queued(page)).toHaveText(['REPLY third queued','REPLY first queued','REPLY second queued']);
 // Edit from a right-click is the ⋯ item's: the message opens in the box, and then its own row is the one being edited,
 // whose Steer with this, Send next and Edit are shown and not chosen.
 await row(page,3).click({button:'right',position:{x:90,y:10}});
 await page.getByRole('menuitem',{name:'Edit'}).click();
 await expect(box(page)).toHaveValue('REPLY second queued');
 await row(page,3).click({button:'right',position:{x:90,y:10}});
 const editing=await itemsOf(page.getByRole('menu',{name:'Queued message 3'}));
 expect(editing.map(one=>one.off)).toEqual([true,true,true,false]);
 await page.keyboard.press('Escape');
 // The Turn goes on and answers; the message being edited waits for its person, as it does from ⋯.
 release(stored);
 await expect(replies(page).first()).toContainText('first answer',{timeout:40000});
});

test('a right-click on a queued message offers Steer with this only while the Agent works, and Steer from it sends it into the Turn',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await send(page,'Write the ad copy.\nDELAY 60\nCALL skills_list {}\nREPLY never seen');
 await expect.poll(async()=>{ try { return liveOf(await storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 await expect(page.getByRole('button',{name:'Stop Ads'})).toBeVisible({timeout:20000});
 const stored=await storedOf(conversation);
 await send(page,'Make it shorter.\nREPLY Shorter copy, as asked.');
 await send(page,'REPLY later answer');
 await expect(panel(page).locator('.queue__head')).toContainText('2 queued');
 await opened(page);
 await row(page,1).click({button:'right',position:{x:90,y:10}});
 const menu=page.getByRole('menu',{name:'Queued message 1'});
 await expect(menu.getByRole('menuitem',{name:/Steer with this/})).toHaveText('Steer with this');
 await expect(menu.getByRole('menuitem',{name:/Steer with this/})).not.toHaveAttribute('aria-disabled','true');
 await menu.getByRole('menuitem',{name:/Steer with this/}).click();
 await expect(page.locator('.steer-in')).toContainText('Make it shorter.',{timeout:20000});
 await expect(panel(page).locator('.queue__head')).toContainText('1 queued');
 release(stored);
 await expect(replies(page).filter({hasText:'Shorter copy, as asked.'})).toHaveCount(1,{timeout:30000});
 await expect(replies(page).last()).toContainText('later answer',{timeout:30000});
});

test('with no Turn running a queued message\'s right-click menu shows Steer with this and does not choose it',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 const stored=await holding(page,conversation);
 await send(page,'REPLY only queued');
 await page.getByRole('button',{name:'Stop Ads'}).click();
 await expect(page.getByText('Ads was stopped before replying')).toBeVisible({timeout:20000});
 await expect.poll(()=>liveOf(stored).running).toBe(false);
 await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0,{timeout:20000});
 await expect(panel(page)).toContainText('Paused');
 await opened(page);
 await row(page,1).click({button:'right',position:{x:90,y:10}});
 const menu=page.getByRole('menu',{name:'Queued message 1'});
 const steer=menu.getByRole('menuitem',{name:/Steer with this/});
 await expect(steer).toHaveAttribute('aria-disabled','true');
 await expect(steer).toContainText('Only while Ads works');
 // Pressed, it is shown and not chosen: the menu stays and nothing is sent.
 await steer.click({force:true});
 await expect(menu).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(queued(page)).toHaveText(['REPLY only queued']);
});

test.describe('on a phone',()=>{
 test.use({hasTouch:true,viewport:{width:390,height:844},isMobile:true});
 // One protocol session holds a finger from its touch start to its end.
 const finger=async(page:Page)=>{
  const session=await page.context().newCDPSession(page);
  const touch=(type:'touchStart'|'touchMove'|'touchEnd',x?:number,y?:number)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y:y!}]});
  return {down:(x:number,y:number)=>touch('touchStart',x,y),move:(x:number,y:number)=>touch('touchMove',x,y),up:()=>touch('touchEnd')};
 };
 // Each gesture has a page of its own: a scroll's fling goes on firing scroll events, which end a long press.
 const phone=async(page:Page)=>{
  const conversation=await fresh();
  const stored=await holding(page,conversation);
  await send(page,'REPLY first queued');
  await send(page,'REPLY second queued');
  await opened(page);
  await expect(queued(page)).toHaveCount(2);
  const place=(await row(page,2).boundingBox())!;
  const hand=await finger(page);
  // The page's clock stands still and its timers are the test's to run, so a half second passes at once and by no machine's speed.
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now()+60000));
  return {x:place.x+place.width/2,y:place.y+place.height/2,hand,stored};
 };
 test('a finger that moves is a scroll and opens nothing',async({page})=>{
  test.setTimeout(150000);
  const {x,y,hand,stored}=await phone(page);
  await hand.down(x,y);
  await hand.move(x,y+40);
  await page.clock.runFor(900);
  await hand.up();
  await expect(page.getByRole('menu')).toHaveCount(0);
  release(stored);
 });
 test('a finger that rests for half a second opens the queued message\'s menu',async({page})=>{
  test.setTimeout(150000);
  const {x,y,hand,stored}=await phone(page);
  await hand.down(x,y);
  await page.clock.runFor(400);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.clock.runFor(200);
  const menu=page.getByRole('menu',{name:'Queued message 2'}); await expect(menu).toBeVisible();
  await hand.up();
  expect((await itemsOf(menu)).map(one=>one.text)).toEqual(['Steer with this','Send next','Edit','Remove']);
  // The row's preview did not open with the lift.
  await expect(row(page,2).locator('.qrow__text.is-open')).toHaveCount(0);
  release(stored);
 });
});
