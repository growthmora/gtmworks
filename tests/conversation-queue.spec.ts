import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1500: the queue above the box. A message sent while a Turn runs waits in the person's own browser (as Hermes Desktop
// keeps its queue on the pinned Engine's socket, whose own queue merges text messages into one Turn and has no method to
// list, edit or remove one) and is handed to the Engine as its own Turn once the one before it ends. The panel says
// "N queued" with each message's words in sending order; a message is edited in the box, deleted with Undo, sent next,
// held while a reply waits to be continued, and paused by Stop until Resume; a reload shows the same queue.
// A Turn of the fake Engine holds on `DELAY` until the test releases it, and a rate limit's retry on `LIMIT` until its
// reset, so no step here waits a fixed time.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>JSON.parse(query(sql)) as Record<string,unknown>[]|{rows:Record<string,unknown>[]};
const list=(sql:string)=>{ const read=rows(sql); return Array.isArray(read)?read:read.rows; };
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
 query(`do $$ begin
  update public.people set language='en' where id='${omar}';
  update public.companies set conversation_socket=true where id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

type LiveChat={stored:string,live:string,running:boolean,queue:unknown[]};
const liveOf=(stored:string)=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===stored)!;
const storedOf=(conversation:string)=>String(list(`select hermes_session_id from public.conversations where id='${conversation}'`)[0].hermes_session_id);
const fresh=()=>{
 const conversation=randomUUID();
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',null)`);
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
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await send(page,'DELAY 60\nREPLY first answer');
 await expect.poll(()=>{ try { return liveOf(storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 await expect(page.getByRole('button',{name:'Stop Ads'})).toBeVisible({timeout:20000});
 return storedOf(conversation);
};
const release=(stored:string)=>fake.settings.chat.release(liveOf(stored).live);

test('two messages sent during a Turn show as "2 queued" in the order sent, are still there after a reload, and each runs as its own Turn in that order',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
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
 const conversation=fresh();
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
 await panel(page).getByRole('button',{name:'Delete queued message 3'}).click();
 await expect(panel(page).getByText('Queued message deleted')).toBeVisible();
 await panel(page).getByRole('button',{name:'Undo'}).click();
 await panel(page).getByRole('button',{name:'Delete queued message 2'}).click();
 await expect(queued(page)).toHaveText(['REPLY edited words','REPLY deleted then kept']);
 release(stored);
 await expect(replies(page)).toHaveText([/first answer/,/edited words/,/deleted then kept/],{timeout:40000});
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer','REPLY edited words','REPLY deleted then kept']);
});

test('"Send next" runs the chosen message before the others',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 const stored=await holding(page,conversation);
 await send(page,'REPLY one');
 await send(page,'REPLY two');
 await send(page,'REPLY three');
 await opened(page);
 await panel(page).getByRole('button',{name:'More for queued message 3'}).click();
 const menu=panel(page).getByRole('menu',{name:'Queued message 3'});
 await expect(menu.getByRole('menuitem',{name:/Send next/})).toContainText('Goes right after this Turn');
 await menu.getByRole('menuitem',{name:/Send next/}).click();
 await expect(queued(page)).toHaveText(['REPLY three','REPLY one','REPLY two']);
 await expect(panel(page).locator('.qrow').first()).toContainText('Next');
 release(stored);
 await expect(replies(page)).toHaveText([/first answer/,/three/,/one/,/two/],{timeout:40000});
 expect(sentToEngine(stored).slice(1)).toEqual(['REPLY three','REPLY one','REPLY two']);
});

test('Stop pauses the queue: nothing queued runs until Resume, and "Send next" sends one alone while the rest stay paused',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 const stored=await holding(page,conversation);
 await send(page,'REPLY after stop one');
 await send(page,'REPLY after stop two');
 await send(page,'REPLY after stop three');
 await page.getByRole('button',{name:'Stop Ads'}).click();
 await expect(page.getByText('Ads stopped before replying')).toBeVisible({timeout:20000});
 await expect(panel(page)).toContainText('Paused');
 await expect.poll(()=>liveOf(stored).running).toBe(false);
 // The Turn has ended and the page has read the session again: nothing queued was handed on.
 await expect(page.getByRole('button',{name:'Stop Ads'})).toHaveCount(0,{timeout:20000});
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer']);
 // Paused, it stays paused after a reload.
 await page.reload();
 await expect(panel(page)).toContainText('Paused',{timeout:20000});
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer']);
 // Send next with nothing running sends that one now; the rest stay paused.
 await opened(page);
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

test('a message sent while a reply waits for its rate limit\'s reset is held, then sent once that reply ends',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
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
 expect(sentToEngine(storedOf(conversation)).filter(words=>words==='REPLY held message')).toHaveLength(1);
});

test('a message with a file goes to the Engine\'s own queue, and after a reload still waits behind the reply in progress until its Turn runs',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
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
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await send(page,'Write the ad copy.\nDELAY 60\nCALL skills_list {}\nREPLY never seen');
 await expect.poll(()=>{ try { return liveOf(storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 await expect(page.getByRole('button',{name:'Stop Ads'})).toBeVisible({timeout:20000});
 const stored=storedOf(conversation);
 await send(page,'Make it shorter.\nREPLY Shorter copy, as asked.');
 await send(page,'REPLY later answer');
 await expect(panel(page).locator('.queue__head')).toContainText('2 queued');
 await opened(page);
 await panel(page).getByRole('button',{name:'More for queued message 1'}).click();
 const menu=panel(page).getByRole('menu',{name:'Queued message 1'});
 await expect(menu.getByRole('menuitem',{name:/Steer with this/})).toContainText('Sends it into this Turn now');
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

test('a queued message on its way to the Engine when the page reloads is sent again under its own key and runs once',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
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
 await expect(replies(page)).toHaveText([/first answer/,/after the reload/],{timeout:30000});
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer','REPLY after the reload']);
});

// The server takes a queued message's hand-off and its answer never reaches the page: the page cuts the request off once
// the server has it, and cuts off every later hand-off too (`asked` counts them), so it can be reloaded before any other.
const answerLost=async(page:Page,words:string)=>{
 const conversation=fresh();
 const stored=await holding(page,conversation);
 await send(page,words);
 await expect(panel(page).locator('.queue__head')).toContainText('1 queued');
 let taken=()=>{}; const reached=new Promise<void>(resolve=>{ taken=resolve; });
 const handOffs={asked:0};
 await page.route('**/api/conversations',async route=>{
  if(route.request().method()==='POST'&&route.request().postDataJSON()?.idle===true) {
   if(handOffs.asked++===0) { await route.fetch(); taken(); }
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
 const {stored}=await answerLost(page,'REPLY taken once');
 await page.unrouteAll({behavior:'ignoreErrors'});
 // While the server remembers the send key, the key says: the server answers the Turn it started, and starts none.
 let again=0;
 page.on('request',request=>{ if(request.method()==='POST'&&request.url().endsWith('/api/conversations')&&request.postDataJSON()?.idle===true) again++; });
 await page.reload();
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(replies(page)).toHaveText([/first answer/,/taken once/],{timeout:30000});
 await expect(panel(page)).toHaveCount(0);
 expect(again).toBe(1);
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer','REPLY taken once']);
});

// The page left and opened again. Left first, so a hand-off the test holds on its way dies with it and never arrives
// (`next` then lets go of what held it), and the page gone hands nothing on meanwhile. `later`: opened as if its
// hand-off began longer ago than the server remembers send keys (as after a long Turn), set before the page's own code
// reads the queue.
const reopened=async(page:Page,next:()=>unknown=()=>{},later=false)=>{
 const url=page.url();
 await page.goto('about:blank');
 await next();
 if(later) await page.addInitScript(()=>{
  const raw=localStorage.getItem('gtmworks:queued'); if(!raw) return;
  const kept=JSON.parse(raw);
  for(const queue of Object.values(kept.queues) as {entries:{since?:number}[]}[]) for(const entry of queue.entries) if(entry.since!==undefined) entry.since=0;
  localStorage.setItem('gtmworks:queued',JSON.stringify(kept));
 });
 await page.goto(url);
};
const openedLater=(page:Page,next:()=>unknown=()=>{})=>reopened(page,next,true);
const maybeSent=async(page:Page,words:string)=>{
 await expect(panel(page).locator('.queue__head')).toContainText('1 queued',{timeout:30000});
 await opened(page);
 await expect(panel(page).locator('.qrow').filter({hasText:words}).getByText('Maybe sent')).toBeVisible();
};

test('past the server\'s memory of its send key, a queued message the Engine took whose answer was lost is not sent again: it is kept "Maybe sent", and Send next sends it anew',async({page})=>{
 test.setTimeout(120000);
 const {stored}=await answerLost(page,'REPLY taken long ago');
 // Asked again past the ten minutes the server keeps keys, it no longer knows the key (here the request's key is one it
 // never saw), and cannot say whether it took the message.
 await openedLater(page,async()=>{
  await page.unrouteAll({behavior:'ignoreErrors'});
  await page.route('**/api/conversations',async route=>{
   const body=route.request().method()==='POST'?route.request().postDataJSON():null;
   if(body?.idle===true&&typeof body.ago==='number') { await route.continue({postData:JSON.stringify({...body,sendKey:randomUUID()})}); return; }
   await route.continue();
  });
 });
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(replies(page)).toHaveText([/first answer/,/taken long ago/],{timeout:30000});
 await maybeSent(page,'REPLY taken long ago');
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer','REPLY taken long ago']);
 // Send next goes under a new key, so it is sent, never answered with a Turn the old one started.
 await panel(page).getByRole('button',{name:'More for queued message 1'}).click();
 await page.getByRole('menuitem',{name:/Send next/}).click();
 await expect.poll(()=>sentToEngine(stored),{timeout:30000}).toEqual(['DELAY 60\nREPLY first answer','REPLY taken long ago','REPLY taken long ago']);
 await expect(queued(page)).toHaveCount(0);
});

test('a queued message cut off before the server is still sent after a reload when the same words were sent meanwhile from another device',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 const stored=await holding(page,conversation);
 await send(page,'REPLY said twice');
 await expect(panel(page).locator('.queue__head')).toContainText('1 queued');
 let handed=(body:Record<string,unknown>)=>{ void body; }; const reached=new Promise<Record<string,unknown>>(resolve=>{ handed=resolve; });
 await page.route('**/api/conversations',async route=>{
  if(route.request().method()==='POST'&&route.request().postDataJSON()?.idle===true) { handed(route.request().postDataJSON()); return; }
  await route.continue();
 });
 release(stored);
 const body=await reached;
 // Another device of the person's sends the same words, under its own send key, while this hand-off never arrives.
 const elsewhere:Record<string,unknown>={...body,sendKey:randomUUID()}; delete elsewhere.idle;
 const other=await page.request.post('/api/conversations',{data:elsewhere});
 expect(other.ok()).toBe(true);
 await expect.poll(()=>sentToEngine(stored),{timeout:30000}).toEqual(['DELAY 60\nREPLY first answer','REPLY said twice']);
 await expect.poll(()=>liveOf(stored)?.running,{timeout:30000}).toBe(false);
 await reopened(page,()=>page.unrouteAll({behavior:'ignoreErrors'}));
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect.poll(()=>sentToEngine(stored),{timeout:30000}).toEqual(['DELAY 60\nREPLY first answer','REPLY said twice','REPLY said twice']);
 await expect(replies(page)).toHaveText([/first answer/,/said twice/,/said twice/],{timeout:30000});
 await expect(panel(page)).toHaveCount(0);
});

test('past the server\'s memory of its send key, a queued message cut off before the server is kept "Maybe sent" when another device sent the same words, and Send next sends it',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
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
 await openedLater(page,()=>page.unrouteAll({behavior:'ignoreErrors'}));
 await expect(box(page)).toBeVisible({timeout:20000});
 // Past the key's memory the same words in the session may be this message or another device's: it is neither sent nor
 // dropped, and the person sends it.
 await maybeSent(page,'REPLY said again later');
 expect(sentToEngine(stored)).toEqual(['DELAY 60\nREPLY first answer','REPLY said again later']);
 await panel(page).getByRole('button',{name:'More for queued message 1'}).click();
 await page.getByRole('menuitem',{name:/Send next/}).click();
 await expect.poll(()=>sentToEngine(stored),{timeout:30000}).toEqual(['DELAY 60\nREPLY first answer','REPLY said again later','REPLY said again later']);
 await expect(replies(page)).toHaveText([/first answer/,/said again later/,/said again later/],{timeout:30000});
 await expect(queued(page)).toHaveCount(0);
});

test('a queued message cut off before the server, with the same words as one sent earlier, is still sent after a reload',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await send(page,'REPLY the same words');
 await expect(replies(page)).toHaveText([/the same words/],{timeout:30000});
 await send(page,'DELAY 60\nREPLY first answer');
 await expect.poll(()=>{ try { return liveOf(storedOf(conversation))?.running===true; } catch { return false; } },{timeout:20000}).toBe(true);
 const stored=storedOf(conversation);
 await send(page,'REPLY the same words');
 await expect(panel(page).locator('.queue__head')).toContainText('1 queued');
 // Its hand-off never reaches the server; the words the session already holds from before are not this message.
 let handed=()=>{}; const reached=new Promise<void>(resolve=>{ handed=resolve; });
 await page.route('**/api/conversations',async route=>{
  if(route.request().method()==='POST'&&route.request().postDataJSON()?.idle===true) { handed(); return; }
  await route.continue();
 });
 release(stored);
 await reached;
 await reopened(page,()=>page.unrouteAll({behavior:'ignoreErrors'}));
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(replies(page)).toHaveText([/the same words/,/first answer/,/the same words/],{timeout:30000});
 expect(sentToEngine(stored)).toEqual(['REPLY the same words','DELAY 60\nREPLY first answer','REPLY the same words']);
});
