import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1478 (spec #1460, A7, A8, A9): what a person wrote and did not send is kept in their own browser for each Conversation
// and each Team chat, and is back when they switch chats, reload or open a second tab, with "Restored your unsent
// message" and Undo; an attachment the browser no longer holds is named; sending clears it; another Member signing in on
// the same browser profile finds none of it. Nothing of it reaches the database. No step waits a fixed time. A
// Conversation's message is a Turn on the Engine's chat socket (#1511), each read in what the Engine's Turns were sent.
const query=(sql:string)=>laneRunAsync(sql);
const list=(sql:string)=>laneRowsAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`update public.people set language='en' where id in ('${omar}','20000000-0000-0000-0000-000000000002')`);
 await query(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

// A Conversation already on the Engine, with one exchange in its session.
const conversationOnEngine=async()=>{
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar.',timestamp:2}]});
 return conversation;
};
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const restoredLine=(page:Page)=>page.locator('.composer__ctx').filter({hasText:'Restored your unsent message'});
// The box takes the person's words only once its code has arrived (#1417): the kept draft is read then.
const ready=async(page:Page)=>{ await expect(box(page)).toHaveAttribute('data-early-enter-taken',''); };
const openConversation=async(page:Page,conversation:string)=>{
 await page.goto(`/c/pq-learning/conversations/${conversation}`);
 await expect(page.locator('.msg[data-author=agent]').first()).toHaveText(/Hi Omar\./,{timeout:20000});
 await ready(page);
};

test('text written in a Conversation is back after switching to another and back, a reload and in a second tab; sending clears it',async({page})=>{
 test.setTimeout(120000);
 const first=await conversationOnEngine(); const second=await conversationOnEngine();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${first}`);
 await openConversation(page,first);
 await box(page).fill('Start with the three Instagram posts');
 // Another Conversation opens on its own, empty box.
 await openConversation(page,second);
 await expect(box(page)).toHaveValue('');
 await expect(restoredLine(page)).toHaveCount(0);
 await openConversation(page,first);
 await expect(box(page)).toHaveValue('Start with the three Instagram posts');
 await expect(restoredLine(page)).toBeVisible();
 await expect(restoredLine(page).getByRole('button',{name:'Undo'})).toBeVisible();
 await page.reload(); await ready(page);
 await expect(box(page)).toHaveValue('Start with the three Instagram posts');
 await expect(restoredLine(page)).toHaveCount(1);
 const tab=await page.context().newPage();
 await openConversation(tab,first);
 await expect(box(tab)).toHaveValue('Start with the three Instagram posts');
 await expect(restoredLine(tab)).toBeVisible();
 await tab.close();
 // Nothing of it is stored on the server.
 expect(await list(`select id from public.conversations where id='${first}' and to_jsonb(conversations)::text like '%Instagram posts%'`)).toEqual([]);
 // Sending clears the draft: the next open of the Conversation starts empty.
 const starts=fake.settings.chat.prompts.length;
 await box(page).press('Enter');
 await expect.poll(()=>fake.settings.chat.prompts.slice(starts)).toEqual(['Start with the three Instagram posts']);
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Reply to: Start with the three Instagram posts'})).toBeVisible({timeout:20000});
 await page.reload(); await ready(page);
 await expect(box(page)).toHaveValue('');
 await expect(restoredLine(page)).toHaveCount(0);
});

test('a message the Engine took whose answer was lost, sent again from its restored draft, starts one Turn',async({page})=>{
 test.setTimeout(120000);
 const conversation=await conversationOnEngine();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await openConversation(page,conversation);
 // The post reaches the server and is taken; no answer reaches the page, however often it asks (#4240).
 let first:{run?:string}|null=null; let cut=true;
 await page.route('**/api/conversations',async route=>{
  if(!cut||route.request().method()!=='POST') return route.fallback();
  const taken=await route.fetch(); first??=await taken.json() as {run?:string}; await route.abort('failed');
 });
 // The Turns the Engine was sent; a replay under the same key adds none.
 const created=fake.settings.chat.prompts.length;
 await box(page).fill('Draft the Friday post');
 await box(page).press('Enter');
 await expect.poll(()=>first?.run).toBeTruthy();
 await expect(page.getByRole('alert').filter({hasText:'Maybe sent: the answer was lost.'})).toBeVisible({timeout:20000});
 await expect(box(page)).toHaveValue('Draft the Friday post');
 // Back after a reload, the words are the unsent draft; sent again unchanged, they are the same message, and the server
 // answers with the Turn it already started.
 cut=false;
 await page.reload(); await ready(page);
 await expect(box(page)).toHaveValue('Draft the Friday post');
 await expect(restoredLine(page)).toBeVisible();
 const again=page.waitForResponse(response=>response.url().endsWith('/api/conversations')&&response.request().method()==='POST');
 await box(page).press('Enter');
 expect((await (await again).json() as {run?:string}).run).toBe(first!.run);
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Reply to: Draft the Friday post'})).toHaveCount(1,{timeout:20000});
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Draft the Friday post'})).toHaveCount(1);
 expect(fake.settings.chat.prompts.slice(created)).toEqual(['Draft the Friday post']);
});

// #4176: a page closed while the message was on its way lost it, files and all.
test('a message with a file still being sent when the page closes is back in the box with its file, and sent again starts one Turn',async({page})=>{
 test.setTimeout(120000);
 const conversation=await conversationOnEngine();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await openConversation(page,conversation);
 // The request is held on its way, as a slow upload is, and dies with the page: the server never has it.
 let left=()=>{}; const going=new Promise<void>(resolve=>{ left=resolve; });
 await page.route('**/api/conversations',route=>{ if(route.request().method()==='POST') { left(); return; } return route.continue(); });
 const starts=fake.settings.chat.prompts.length;
 await page.locator('.composer input[type=file]').setInputFiles({name:'dvořák.csv',mimeType:'text/csv',buffer:Buffer.from('week,spend\n1,100\n')});
 await box(page).fill('Read the report'); await box(page).press('Enter');
 await going;
 const asked=page.waitForEvent('dialog'); page.once('dialog',dialog=>void dialog.accept());
 await page.goto('about:blank');
 expect((await asked).type()).toBe('beforeunload');
 await page.unrouteAll({behavior:'ignoreErrors'});
 await openConversation(page,conversation);
 await expect(box(page)).toHaveValue('Read the report');
 // One line or the other, by whether the browser told the page of the cut before it left: it is back either way.
 await expect(page.locator('.composer__ctx')).toContainText(/Maybe sent as the page closed|Restored your unsent message/);
 await expect(page.locator('.att-row')).toContainText('dvořák.csv');
 expect(fake.settings.chat.prompts.slice(starts)).toEqual([]);
 await box(page).press('Enter');
 await expect.poll(()=>fake.settings.chat.prompts.slice(starts).filter((said:string)=>said.includes('Read the report')).length,{timeout:20000}).toBe(1);
 // The Engine has the message before the page has its answer, and a reload in between rightly brings it back as maybe
 // sent: the box is free once the answer is in (#5920).
 await expect(box(page)).toHaveAttribute('aria-busy','false',{timeout:20000});
 await page.reload(); await ready(page);
 await expect(box(page)).toHaveValue('');
});

// #4240: one answer lost on the way is asked for again, and the person never reads that the message did not go.
for(const [where,path] of [['a Conversation',null],['a new chat','/c/pq-learning/chat']] as const) test(`a message in ${where} whose first answer is lost is one Turn, with no word that it was not sent`,async({page})=>{
 test.setTimeout(120000);
 const at=path??`/c/pq-learning/conversations/${await conversationOnEngine()}`;
 await signIn(page,'omar@example.com',at); await ready(page);
 const keys:string[]=[]; const said=`Answer lost once in ${where}`;
 await page.route('**/api/conversations',async route=>{
  if(route.request().method()!=='POST') return route.fallback();
  keys.push((route.request().postDataJSON() as {sendKey:string}).sendKey);
  if(keys.length>1) return route.fallback();
  await route.fetch(); await route.abort('failed');
 });
 const starts=fake.settings.chat.prompts.length;
 await box(page).fill(said); await box(page).press('Enter');
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:`Reply to: ${said}`})).toHaveCount(1,{timeout:20000});
 await expect(page.locator('.msg[data-author=person]').filter({hasText:said})).toHaveCount(1);
 await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}$/);
 await expect(box(page)).toHaveValue('');
 await expect(page.locator('.composer-error')).toHaveCount(0);
 expect(keys).toEqual([keys[0],keys[0]]);
 expect(fake.settings.chat.prompts.slice(starts)).toEqual([said]);
});

// #4239: the first message of a new chat is kept as every other box's is.
test('words and an image written in a new chat are back after leaving it and after a reload, and sending clears them',async({page})=>{
 test.setTimeout(120000);
 // A new chat's box takes any file (#4894), so the image is drawn as its tile, as a Conversation's is.
 const tile=page.locator('.composer .att').filter({hasText:'brief.png'}).locator('img');
 await signIn(page,'omar@example.com','/c/pq-learning/chat'); await ready(page);
 await page.locator('.composer input[type=file]').setInputFiles({name:'brief.png',mimeType:'image/png',buffer:Buffer.from([137,80,78,71,13,10,26,10])});
 await box(page).fill('Plan the winter launch');
 await expect(tile).toBeVisible();
 await page.goto('/c/pq-learning/home');
 for(const back of [()=>page.goto('/c/pq-learning/chat'),()=>page.reload()]) {
  await back(); await ready(page);
  await expect(box(page)).toHaveValue('Plan the winter launch');
  await expect(restoredLine(page)).toBeVisible();
  await expect(tile).toBeVisible();
 }
 // Another new chat, a new Agent's, is another box.
 await page.goto('/c/pq-learning/chat?new=agent'); await ready(page);
 await expect(box(page)).toHaveValue('');
 await page.goto('/c/pq-learning/chat'); await ready(page);
 await expect(tile).toBeVisible();
 await box(page).press('Enter');
 await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}$/,{timeout:20000});
 await page.goto('/c/pq-learning/chat'); await ready(page);
 await expect(box(page)).toHaveValue('');
 await expect(page.locator('.composer .att')).toHaveCount(0);
});

test('a new chat\'s first message whose answer was lost, sent again after a reload, is one Conversation and one Turn',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/pq-learning/chat'); await ready(page);
 let first:{run?:string}|null=null; let cut=true;
 await page.route('**/api/conversations',async route=>{
  if(!cut||route.request().method()!=='POST') return route.fallback();
  const taken=await route.fetch(); first??=await taken.json() as {run?:string}; await route.abort('failed');
 });
 const before=(await list(`select id from public.conversations where company_id='${company}'`)).length;
 const starts=fake.settings.chat.prompts.length;
 await box(page).fill('Name the spring campaign'); await box(page).press('Enter');
 await expect.poll(()=>first?.run).toBeTruthy();
 await expect(page.getByRole('alert').filter({hasText:'Maybe sent: the answer was lost.'})).toBeVisible({timeout:20000});
 await expect(box(page)).toHaveValue('Name the spring campaign');
 cut=false;
 await page.reload(); await ready(page);
 await expect(box(page)).toHaveValue('Name the spring campaign');
 await box(page).press('Enter');
 await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}$/,{timeout:20000});
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Reply to: Name the spring campaign'})).toHaveCount(1,{timeout:20000});
 expect((await list(`select id from public.conversations where company_id='${company}'`)).length).toBe(before+1);
 expect(fake.settings.chat.prompts.slice(starts)).toEqual(['Name the spring campaign']);
});

test('Undo empties the box; an image the browser no longer holds is named and the words stay',async({page})=>{
 test.setTimeout(120000);
 const conversation=await conversationOnEngine();
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await openConversation(page,conversation);
 await box(page).fill('The new can shot');
 await page.locator('input[type=file]').setInputFiles({name:'can-shot.png',mimeType:'image/png',buffer:Buffer.from([137,80,78,71,13,10,26,10])});
 // An existing Conversation's box takes any file, drawn as its tile (#1494, #1511).
 await expect(page.locator('.composer .att').filter({hasText:'can-shot.png'})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>localStorage.getItem('gtmworks:unsent'))).toContain('can-shot.png');
 // The image itself is in the browser's database, its write finished, before the page goes (CodeRabbit on #1575).
 await expect.poll(()=>page.evaluate(()=>new Promise<string[]>(done=>{
  // Opened as the app opens it, so a read that comes first makes the same database.
  const opening=indexedDB.open('gtmworks-unsent',1);
  opening.onupgradeneeded=()=>{ opening.result.createObjectStore('files'); };
  opening.onerror=()=>done([]);
  opening.onsuccess=()=>{
   const db=opening.result;
   const read=db.transaction('files').objectStore('files').getAll();
   read.onsuccess=()=>{ db.close(); done((read.result as {files:File[]}[]).flatMap(row=>row.files.map(file=>file.name))); };
   read.onerror=()=>{ db.close(); done([]); };
  };
 }))).toEqual(['can-shot.png']);
 // The image itself comes back with a reload.
 await page.reload(); await ready(page);
 await expect(page.locator('.composer .att').filter({hasText:'can-shot.png'})).toBeVisible();
 // The browser lets its stored files go: the words come back, and the image is named.
 await page.evaluate(()=>new Promise(done=>{ const gone=indexedDB.deleteDatabase('gtmworks-unsent'); gone.onsuccess=gone.onerror=gone.onblocked=()=>done(null); }));
 await page.reload(); await ready(page);
 await expect(box(page)).toHaveValue('The new can shot');
 await expect(page.locator('.composer__ctx--lost')).toHaveText(/1 attachment was not restored: can-shot\.png\. Attach it again\./);
 await expect(page.locator('.composer__ctx--lost').getByRole('button',{name:'Attach a file'})).toBeVisible();
 // Undo empties the box, and the next open finds nothing.
 await restoredLine(page).getByRole('button',{name:'Undo'}).click();
 await expect(box(page)).toHaveValue('');
 await expect(page.locator('.composer__ctx--done')).toHaveText('Draft cleared');
 await page.reload(); await ready(page);
 await expect(box(page)).toHaveValue('');
 await expect(restoredLine(page)).toHaveCount(0);
});

test('the Team chat keeps its words the same way, and another Member signing in on the same browser sees none of it',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await ready(page);
 await box(page).fill('For the whole team: the launch moves to Monday');
 await page.reload(); await ready(page);
 await expect(box(page)).toHaveValue('For the whole team: the launch moves to Monday');
 await expect(restoredLine(page)).toBeVisible();
 // Omar's session ends; Nour signs in on the same browser profile and opens the same Team chat.
 await page.context().clearCookies();
 await signIn(page,'manager@example.com',`/c/pq-learning/team/${lead}`);
 await ready(page);
 await expect(box(page)).toHaveValue('');
 await expect(restoredLine(page)).toHaveCount(0);
 expect(await page.evaluate(()=>localStorage.getItem('gtmworks:unsent')??'')).not.toContain('launch moves');
});

test('with browser storage blocked the Conversation still writes and sends, and keeps nothing',async({browser})=>{
 test.setTimeout(120000);
 const conversation=await conversationOnEngine();
 const context=await browser.newContext();
 await context.addInitScript(()=>{
  const blocked=()=>{ throw new DOMException('The operation is insecure.','SecurityError'); };
  Object.defineProperty(window,'localStorage',{configurable:true,get:blocked});
  Object.defineProperty(window,'indexedDB',{configurable:true,get:blocked});
 });
 const page=await context.newPage();
 const failures:string[]=[]; page.on('pageerror',error=>failures.push(error.message));
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await openConversation(page,conversation);
 await box(page).fill('Kept nowhere');
 await page.reload(); await ready(page);
 await expect(box(page)).toHaveValue('');
 await expect(restoredLine(page)).toHaveCount(0);
 const starts=fake.settings.chat.prompts.length;
 await box(page).fill('Sent anyway'); await box(page).press('Enter');
 await expect.poll(()=>fake.settings.chat.prompts.slice(starts)).toEqual(['Sent anyway']);
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Reply to: Sent anyway'})).toBeVisible({timeout:20000});
 expect(failures.filter(message=>/insecure|unsent/i.test(message))).toEqual([]);
 await context.close();
});
