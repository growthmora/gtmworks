import { test, expect, type Locator, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const lead='a6730000-0000-0000-0000-000000000001';

const profile=`co-${company.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.afterEach(async()=>{ await fake?.close(); });

// Sixty of the Owner's Conversations with Lead, each its own Engine session on Lead's profile (#883), the first begun
// first and the rest an hour apart, and one of the Manager's. The oldest is answered last, so it holds the newest
// message of all.
// Its rows are written before the fake Engine starts (`leadsEngine`), and again over what a first attempt left on the
// lane, so the test's retry runs it whole (#2436). Each setup names new sessions, as the Engine makes them: the server
// keeps a session the Engine once answered missing as gone, and the file's other test, and its repeats, leave the
// server's memory asking for this setup's sessions on an Engine that never held them.
async function sixtyConversations() {
 const made=randomUUID().slice(0,8);
 // The seed's general channel stays in the database (spec #921) and is no row of the list (#923): made 20 hours ago,
 // between the oldest's answer and Conversation 60, it would sort between them were it listed.
 query(`update public.channels set created_at=now()-interval '20 hours' where company_id='${company}' and kind='general'`);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','f6730000-0000-0000-0000-000000000001','Lead','General',true,'${profile}')
   on conflict (id) do update set company_id=excluded.company_id,connection_id=excluded.connection_id,name=excluded.name,speciality=excluded.speciality,is_default=true,profile=excluded.profile;
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  delete from public.conversations where company_id='${company}' and id::text like 'c6730000-%';
 end $$;`);
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at)
  select ('c6730000-0000-0000-0000-'||lpad(g::text,12,'0'))::uuid,'${company}','${owner}','${lead}','Lead','session-${made}-c6730000-0000-0000-0000-'||lpad(g::text,12,'0'),now()-interval '100 hours'+make_interval(hours=>g) from generate_series(1,60) g`);
 const id=(g:number|string)=>`c6730000-0000-0000-0000-${String(g).padStart(12,'0')}`;
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${id('ff')}','${company}','${manager}','${lead}','Lead','session-${made}-${id('ff')}')`);
 await leadsEngine();
 const now=Math.floor(Date.now()/1000);
 for(let g=1;g<=60;g++) {
  const at=now-100*3600+g*3600;
  const words=g===7?'مُــهمّة إعلانات ديسمبر':`Plan number ${String(g).padStart(2,'0')}`;
  fake.settings.sessions.set(`session-${made}-${id(g)}`,{profile,messages:[{role:'user',content:words,timestamp:at},...(g===1?[{role:'assistant',content:'The answer to the oldest',timestamp:now-60}]:[])]});
 }
 fake.settings.sessions.set(`session-${made}-${id('ff')}`,{profile,messages:[{role:'user',content:'The Manager\'s own plan',timestamp:now-60}]});
}
// The Owner reads in English, and Lead's profile is on the fake Engine, started only once every row is written: it
// answers from this worker's process, which a blocking query holds (#1229, #2436).
async function leadsEngine() {
 query(`update public.people set language='en' where id='${owner}'`);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
}

test('A person reaches every Conversation of theirs from the sidebar, newest message first, a page at a time, and finds one by its title in Arabic',async({page})=>{
 test.setTimeout(90000);
 await sixtyConversations();
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 // The sidebar keeps its twenty, the newest message first: the oldest Conversation, answered a minute ago, leads.
 // The sidebar never waits on the Engine (ADR 0030): a draw made before its read of the sixty sessions is in shows each
 // by its Agent's name, and a later draw shows them once that read is in (#2436).
 const recents=page.locator('#sb-recent .thread-item');
 await expect(async()=>{
  await page.reload();
  await expect(recents).toHaveCount(20,{timeout:2000});
  await expect(recents.first()).toHaveText(/Plan number 01/,{timeout:2000});
 }).toPass({timeout:30000});
 await expect(recents.nth(1)).toHaveText(/Plan number 60/);
 await page.locator('#sb-recent').getByRole('link',{name:'All conversations'}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations$/);
 await expect(page.getByRole('heading',{name:'All conversations'})).toBeAttached();
 const rows=page.locator('.cv-list .cv-row');
 // A page of fifty, then the rest: the sixty, never the Manager's, and no Channel (#923).
 await expect(rows).toHaveCount(50);
 await expect(rows.first()).toContainText('Plan number 01');
 await expect(rows.nth(1)).toContainText('Plan number 60');
 await expect(page.getByRole('button',{name:'Current 60'})).toHaveAttribute('aria-pressed','true');
 await page.getByRole('button',{name:'Show more'}).click();
 await expect(rows).toHaveCount(60);
 await expect(page.getByRole('button',{name:'Show more'})).toHaveCount(0);
 await expect(rows.filter({hasText:'general'})).toHaveCount(0);
 await expect(page.locator('.cv-list a[href*="/channels/"]')).toHaveCount(0);
 await expect(page.locator('.cv-list')).not.toContainText('The Manager');
 // The search reads every title, not only the rows shown, as the product's search reads Arabic.
 await page.getByRole('button',{name:'Search conversations'}).click();
 await page.getByRole('searchbox',{name:'Search conversations'}).fill('مهمه اعلانات');
 await expect(rows).toHaveCount(1);
 await expect(rows.first()).toContainText('مُــهمّة إعلانات ديسمبر');
 await page.getByRole('searchbox',{name:'Search conversations'}).fill('nothing like this');
 await expect(page.getByText('No conversation matches “nothing like this”')).toBeVisible();
 await page.getByRole('searchbox',{name:'Search conversations'}).fill('مهمه');
 await rows.first().getByRole('link').click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/c6730000-0000-0000-0000-000000000007$/);
 // The Archived list holds nothing yet.
 await page.goto('/c/rs-learning/conversations?tab=archived');
 await expect(page.getByRole('button',{name:'Archived 0'})).toHaveAttribute('aria-pressed','true');
 await expect(page.getByText('No archived conversations')).toBeVisible();
});

// #1495: the Engine's own token counts on its session list, a Turn the server holds open on the Engine's socket, and a
// Turn that waits on the person's approval (#1511). Three current Conversations of the Owner's with Lead and one archived.
test('A person filters their Conversations by status and archived, and orders them by tokens used, kept in their browser',async({page})=>{
 test.setTimeout(90000);
 const id=(g:number)=>`c1495000-0000-0000-0000-${String(g).padStart(12,'0')}`;
 const made=randomUUID().slice(0,8);
 const chats=[['Launch-week emails',48000,200],['Stockist outreach list',1000,200],['Shelf photos',8900,100],['Old spring plan',90000,0]] as const;
 // The file's first test leaves Lead and its sixty Conversations: this one starts from Lead alone. Its rows are written
 // before the fake Engine starts (`leadsEngine`).
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','f6730000-0000-0000-0000-000000000001','Lead','General',true,'${profile}')
   on conflict (id) do nothing;
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  delete from public.conversations where company_id='${company}' and person_id='${owner}';
 end $$;`);
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
  ${chats.map((_,index)=>`('${id(index+1)}','${company}','${owner}','${lead}','Lead','session-${made}-${id(index+1)}')`).join(',')}`);
 await leadsEngine();
 const now=Math.floor(Date.now()/1000);
 chats.forEach(([words,input,output],index)=>fake.settings.sessions.set(`session-${made}-${id(index+1)}`,{profile,input_tokens:input,output_tokens:output,messages:[{role:'user',content:words,timestamp:now-600*(index+1)}]}));
 fake.settings.archivedSessions.add(`${profile}:session-${made}-${id(4)}`);
 // A tool whose call asks the Engine's approval first, as a plugin's hook does: the second Conversation's Turn waits there.
 fake.settings.chat.tools.set('web_search',{approval:()=>({command:'web_search',description:'search the web',pattern_key:`web_search:${randomUUID()}`}),run:()=>({results:[]})});
 // Lead works on the first: its Turn is held at its first model call (`DELAY`) until the fake is closed. In the second
 // it waits on the person's approval of a tool call.
 type LiveChat={stored:string,running:boolean,pending:Map<string,unknown>};
 const liveOf=(stored:string)=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===stored);
 const sendIn=async(conversation:string,text:string)=>{
  await page.goto(`/c/rs-learning/conversations/${conversation}`);
  const box=page.getByLabel('Message',{exact:true});
  await expect(box).toBeVisible({timeout:20000});
  await box.fill(text); await box.press('Enter');
 };
 await signIn(page,'omar@example.com','/c/rs-learning/conversations');
 await sendIn(id(1),'DELAY 30\nREPLY Drafted.');
 await expect.poll(()=>liveOf(`session-${made}-${id(1)}`)?.running??false,{timeout:20000}).toBe(true);
 await sendIn(id(2),'CALL web_search {"query":"stockists"}\nREPLY Listed.');
 await expect.poll(()=>liveOf(`session-${made}-${id(2)}`)?.pending.size??0,{timeout:20000}).toBe(1);
 await page.goto('/c/rs-learning/conversations');
 const rows=page.locator('.cv-list .cv-row');
 const row=(words:string)=>rows.filter({hasText:words});
 // The list never waits on the Engine (ADR 0030): its sessions' archived marks are read behind it, and a later draw
 // shows them once that read is in.
 await expect(async()=>{
  await page.reload();
  await expect(rows).toHaveCount(3,{timeout:2000});
  await expect(row('Stockist outreach list')).toContainText('Waiting on you',{timeout:2000});
 }).toPass({timeout:30000});
 await expect(row('Launch-week emails')).toContainText('Running');
 await page.getByRole('button',{name:'Filter conversations'}).click();
 await page.getByRole('dialog',{name:'Filter conversations'}).getByRole('checkbox',{name:/Waiting on you/}).click();
 await expect(rows).toHaveCount(1);
 await expect(rows.first()).toContainText('Stockist outreach list');
 await expect(page.getByRole('dialog',{name:'Filter conversations'}).getByText('1 of 3 shown')).toBeVisible();
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Clear filters'}).click();
 await expect(rows).toHaveCount(3);
 // By tokens used, most first, each row with its count, as the Engine counted it.
 await page.getByRole('button',{name:'Sort: Updated'}).click();
 await page.getByRole('menuitemradio',{name:/Tokens used/}).click();
 await expect(rows.nth(0)).toContainText('48.2K tokens');
 await expect(rows.nth(1)).toContainText('9K tokens');
 await expect(rows.nth(2)).toContainText('1.2K tokens');
 // The order stays for this person in this browser, and Both adds the archived one, idle like any other at rest.
 await page.getByRole('button',{name:/^Both/}).click();
 await expect(page).toHaveURL(/\?tab=both$/);
 await expect(page.getByRole('button',{name:'Sort: Tokens used'})).toBeVisible();
 await expect(rows).toHaveCount(4);
 await expect(page.getByRole('list',{name:'Archived'}).locator('.cv-row')).toHaveText([/Old spring plan/]);
 await page.getByRole('button',{name:'Filter conversations'}).click();
 await page.getByRole('dialog',{name:'Filter conversations'}).getByRole('checkbox',{name:/Idle/}).click();
 await expect(rows).toHaveCount(2);
 await expect(rows.nth(0)).toContainText('Shelf photos');
 await expect(rows.nth(1)).toContainText('Old spring plan');
 // Show is one more choice: Current keeps the Idle filter and the order.
 await page.getByRole('button',{name:/^Current/}).click();
 await expect(page).toHaveURL(/\/conversations$/);
 await expect(rows).toHaveCount(1);
 await expect(rows.first()).toContainText('Shelf photos');
});

// #2533 (spec #2531, ADR 0053): on All conversations a right-click, a long press and Shift+F10 on a row open its ⋯ menu at
// the pointer; while Conversations are selected, the same on a selected row opens the acts on the selection, and on a row
// outside it that row's own menu, with the selection kept. Three of the Owner's Conversations with Lead, none of them at work.
const chatId=(n:number)=>`c2533000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const planNames=['Alpha plan','Bravo plan','Charlie plan'];
async function threeConversations(language:'en'|'ar') {
 const made=randomUUID().slice(0,8);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','f6730000-0000-0000-0000-000000000001','Lead','General',true,'${profile}')
   on conflict (id) do update set company_id=excluded.company_id,connection_id=excluded.connection_id,name=excluded.name,speciality=excluded.speciality,is_default=true,profile=excluded.profile;
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  delete from public.conversations where company_id='${company}' and person_id='${owner}';
 end $$;`);
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
  ${planNames.map((_,index)=>`('${chatId(index+1)}','${company}','${owner}','${lead}','Lead','session-${made}-${chatId(index+1)}')`).join(',')}`);
 await leadsEngine();
 query(`update public.people set language='${language}' where id='${owner}'`);
 const now=Math.floor(Date.now()/1000);
 planNames.forEach((words,index)=>fake.settings.sessions.set(`session-${made}-${chatId(index+1)}`,{profile,messages:[{role:'user',content:words,timestamp:now-600*(index+1)}]}));
}
const itemsOf=(menu:Locator)=>menu.locator('[role^="menuitem"]').evaluateAll(list=>list.map(one=>(one.getAttribute('aria-label')??one.querySelector('.menu__t > span:first-child')?.textContent??one.textContent??'').trim().replace(/\s+/g,' ')));
const listedRow=(page:Page,words:string)=>page.locator('.cv-list .cv-row').filter({hasText:words});
// The ⋯ menu's items of a row, then closed again.
async function dotsItems(page:Page,row:Locator) {
 await row.hover();
 await row.locator('.cv-menu button').click();
 const menu=page.getByRole('menu'); await expect(menu).toBeVisible();
 const items=await itemsOf(menu);
 await page.keyboard.press('Escape'); await expect(menu).toHaveCount(0);
 return items;
}

test('a right-click on a Conversation opens its menu at the pointer, and on a selected one the acts on the selection, which keep their Undo',async({page})=>{
 test.setTimeout(120000);
 await threeConversations('en');
 await signIn(page,'omar@example.com','/c/rs-learning/conversations');
 const rows=page.locator('.cv-list .cv-row');
 await expect(rows).toHaveCount(3,{timeout:20000});
 const menu=page.getByRole('menu');
 // Outside a selection: the row's ⋯ items, at the pointer.
 const own=await dotsItems(page,listedRow(page,'Alpha plan'));
 expect(own).toEqual(['Export the conversation','Open in a new tab','Copy link','Delete the conversation']);
 const box=(await listedRow(page,'Alpha plan').boundingBox())!;
 await listedRow(page,'Alpha plan').click({button:'right',position:{x:120,y:10}});
 await expect(menu).toBeVisible();
 expect(await itemsOf(menu)).toEqual(own);
 expect(Math.abs((await menu.boundingBox())!.x-(box.x+120))).toBeLessThan(3);
 await page.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 // Two selected: a row outside the selection keeps its own menu and the selection.
 await page.getByRole('button',{name:'Select several conversations'}).click();
 await page.getByRole('checkbox',{name:'Select Alpha plan'}).click();
 await page.getByRole('checkbox',{name:'Select Bravo plan'}).click();
 const bar=page.getByRole('region',{name:'Selecting conversations'});
 await expect(bar).toContainText('2 selected');
 await listedRow(page,'Charlie plan').click({button:'right'});
 await expect(menu).toBeVisible();
 expect(await itemsOf(menu)).toEqual(own);
 await expect(bar).toContainText('2 selected');
 await expect(page.getByRole('checkbox',{name:'Select Alpha plan'})).toHaveAttribute('aria-checked','true');
 await expect(page.getByRole('checkbox',{name:'Select Charlie plan'})).toHaveAttribute('aria-checked','false');
 await page.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 // A selected row: the acts on the selection, as the bar's own button does, every Conversation chosen.
 await listedRow(page,'Alpha plan').click({button:'right'});
 await expect(menu).toBeVisible();
 await expect(menu).toHaveAttribute('aria-label','Selecting conversations');
 expect(await itemsOf(menu)).toEqual(['Archive']);
 await expect(menu).toContainText('2 selected');
 await expect(menu.getByRole('menuitem')).toBeFocused();
 await menu.getByRole('menuitem').click();
 await expect(rows).toHaveCount(1);
 await expect(rows.first()).toContainText('Charlie plan');
 await expect(page.getByRole('region',{name:'Selecting conversations'})).toHaveCount(0);
 await page.getByRole('button',{name:'Undo'}).click();
 await expect(rows).toHaveCount(3);
 // Shift+F10 on a row's link: the selection's acts on a selected row, its own menu on another.
 await page.getByRole('button',{name:'Select several conversations'}).click();
 await page.getByRole('checkbox',{name:'Select Bravo plan'}).click();
 await listedRow(page,'Bravo plan').getByRole('link').focus();
 await page.keyboard.press('Shift+F10');
 await expect(menu).toBeVisible();
 expect(await itemsOf(menu)).toEqual(['Archive']);
 await expect(menu).toContainText('1 selected');
 await page.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 await listedRow(page,'Charlie plan').getByRole('link').focus();
 await page.keyboard.press('Shift+F10');
 await expect(menu).toBeVisible();
 expect(await itemsOf(menu)).toEqual(own);
 await expect(menu.getByRole('menuitem').first()).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(listedRow(page,'Charlie plan').getByRole('link')).toBeFocused();
 await expect(bar).toContainText('1 selected');
});

test('in Arabic the right-click menus of a row and of the selection are the ⋯ menu\'s and the bar\'s, right to left',async({page})=>{
 test.setTimeout(120000);
 await threeConversations('ar');
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/conversations');
  const rows=page.locator('.cv-list .cv-row');
  await expect(rows).toHaveCount(3,{timeout:20000});
  expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
  const menu=page.getByRole('menu');
  const row=listedRow(page,'Alpha plan');
  const own=await dotsItems(page,row);
  expect(own).toHaveLength(4);
  await row.click({button:'right'});
  await expect(menu).toBeVisible();
  expect(await menu.evaluate(element=>getComputedStyle(element).direction)).toBe('rtl');
  expect(await itemsOf(menu)).toEqual(own);
  expect(own).toEqual(expect.arrayContaining(['افتح في تبويب جديد','انسخ الرابط']));
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await page.getByRole('button',{name:'اختار كذا محادثة'}).click();
  await page.getByRole('checkbox',{name:'اختار Alpha plan'}).click();
  await page.getByRole('checkbox',{name:'اختار Bravo plan'}).click();
  // A row outside the selection: its own menu, and the selection as it was.
  await listedRow(page,'Charlie plan').click({button:'right'});
  await expect(menu).toBeVisible();
  expect(await itemsOf(menu)).toEqual(own);
  await expect(page.getByRole('checkbox',{name:'اختار Alpha plan'})).toHaveAttribute('aria-checked','true');
  await expect(page.getByRole('checkbox',{name:'اختار Bravo plan'})).toHaveAttribute('aria-checked','true');
  await expect(page.getByRole('checkbox',{name:'اختار Charlie plan'})).toHaveAttribute('aria-checked','false');
  await page.keyboard.press('Escape');
  // A selected row: the bar's act over both chosen, by Shift+F10 on its link.
  await row.getByRole('link').focus();
  await page.keyboard.press('Shift+F10');
  await expect(menu).toBeVisible();
  expect(await itemsOf(menu)).toEqual(['أرشفهم']);
  await menu.getByRole('menuitem',{name:/^أرشفهم/}).click();
  await expect(rows).toHaveCount(1);
  await expect(listedRow(page,'Charlie plan')).toHaveCount(1);
 } finally { query(`update public.people set language='en' where id='${owner}'`); }
});

test.describe('on a phone',()=>{
 test.use({hasTouch:true,viewport:{width:390,height:844},isMobile:true});
 test('a finger that rests for half a second on a row opens its menu, or the selection\'s on a selected row',async({page})=>{
  test.setTimeout(120000);
  await threeConversations('en');
  await signIn(page,'omar@example.com','/c/rs-learning/conversations');
  const rows=page.locator('.cv-list .cv-row');
  await expect(rows).toHaveCount(3,{timeout:20000});
  const own=await dotsItems(page,listedRow(page,'Alpha plan'));
  await page.getByRole('button',{name:'Select several conversations'}).click();
  await page.getByRole('checkbox',{name:'Select Alpha plan'}).tap();
  const session=await page.context().newCDPSession(page);
  const touch=(type:'touchStart'|'touchEnd',x?:number,y?:number)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y:y!}]});
  const centre=async(row:Locator)=>{ const box=(await row.boundingBox())!; return {x:box.x+box.width/2,y:box.y+box.height/2}; };
  // The page's clock stands still and its timers are the test's to run, so a half second passes at once and by no machine's speed.
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now()+60000));
  const menu=page.getByRole('menu');
  for(const [words,items] of [['Alpha plan',['Archive']],['Charlie plan',own]] as const) {
   const {x,y}=await centre(listedRow(page,words));
   await touch('touchStart',x,y);
   await page.clock.runFor(400);
   await expect(menu).toHaveCount(0);
   await page.clock.runFor(200);
   await expect(menu).toBeVisible();
   await touch('touchEnd');
   expect(await itemsOf(menu)).toEqual(items);
   await expect(page).toHaveURL(/\/conversations$/);
   // A press outside closes it, as a finger does.
   await page.locator('.cv-body').click({position:{x:2,y:2}});
   await expect(menu).toHaveCount(0);
  }
  await expect(page.getByRole('region',{name:'Selecting conversations'})).toContainText('1 selected');
 });
});
