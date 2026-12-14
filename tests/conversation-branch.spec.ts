import { test, expect, freshSeed, laneRowsAsync, type Locator, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1491: from a reply in their own private Conversation on the Engine's socket, the person branches a new Conversation of
// their own with the same Agent, which starts with the messages up to that reply (the Engine's session.branch, faked in
// tests/fake-hermes-socket.mjs as the probe's section 11 read it). The original stays as it was; each draws where they
// part (design-reference-conversation/6-acting-on-a-message.html). Every step waits on what the page shows, never a time.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
// Reads while the fake Engine may be serving go without blocking this process (#1229, #1404).
const list=laneRowsAsync;
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
// The adoption scenario's own Agent, so its Conversation rows never reach the existing test's count under `agent`.
const designer=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`update public.people set language='en' where id='${omar}'`);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}'),
   ('${designer}','${company}','${randomUUID()}','Designer',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

const freshWith=(agentId:string,agentName:string)=>{
 const conversation=randomUUID();
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agentId}','${agentName}',null)`);
 return conversation;
};
const fresh=()=>freshWith(agent,'Ads');
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
// A stored reply only: the Agent's working live row is a `.msg[data-author=agent]` too, without `data-reply` (#2302).
const replies=(page:Page)=>page.locator('.msg[data-author=agent][data-reply]');

test('a branch whose row was lost is adopted, and the same press opens the adopted Conversation',async({page})=>{
 test.setTimeout(150000);
 // This scenario has its own Agent, so its rows never reach the existing test's count under `agent`.
 const original=freshWith(designer,'Designer');
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${original}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'REPLY First answer.');
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 // The first send holds the Engine's session on the row; the page can draw its reply before that write lands.
 const sessionOf=async()=>String((await list(`select hermes_session_id from public.conversations where id='${original}'`))[0]?.hermes_session_id??'');
 await expect.poll(sessionOf,{timeout:20000}).not.toBe('');
 const parentSession=await sessionOf();
 // The page draws a reply by the id branchConversation reads back from the session (idOf), not the Engine's row number.
 const reply=Number(await replies(page).nth(0).getAttribute('data-reply'));
 expect(Number.isSafeInteger(reply)).toBe(true);
 // The page chooses the branch id; the test asks with one of its own and keeps it. The batch answer says the new
 // Conversation's id, and its row names the Engine's session.
 const branch=randomUUID();
 const first=await page.request.post('/api/conversations',{data:{company,intent:'branch',conversation:original,reply,branch}});
 const firstBody=await first.text();
 expect(first.ok(),`${first.status()} ${firstBody}`).toBe(true);
 expect(JSON.parse(firstBody).conversation).toBe(branch);
 // The row is lost, as when the server stopped between the Engine's branch and the row's write; the worker adopts the
 // branch's Engine session under another id (#1694). The original row still holds the parent's session.
 const [branchRow]=await list(`select hermes_session_id from public.conversations where id='${branch}'`);
 const branchSession=String(branchRow.hermes_session_id);
 expect(branchSession).not.toBe(parentSession);
 query(`delete from public.conversations where id='${branch}'`);
 const adopted=randomUUID();
 query(`select public.adopt_branch_conversation('${company}','${parentSession}','${branchSession}','${adopted}')`);
 // The same press with the original branch id answers the adopted Conversation, not a refusal; the Engine answers the
 // same session, and the database answers the one row.
 const retried=await page.request.post('/api/conversations',{data:{company,intent:'branch',conversation:original,reply,branch}});
 const retriedBody=await retried.text();
 expect(retried.ok(),`${retried.status()} ${retriedBody}`).toBe(true);
 expect(JSON.parse(retriedBody).conversation).toBe(adopted);
 const [kept]=await list(`select person_id,agent_id,hermes_session_id from public.conversations where id='${adopted}'`);
 expect(kept).toMatchObject({person_id:omar,agent_id:designer,hermes_session_id:branchSession});
 expect((await list(`select count(*)::int as n from public.conversations where hermes_session_id='${branchSession}'`))[0].n).toBe(1);
 // The adopted Conversation is in the person's list, by the Engine's title for the branch.
 await page.goto('/c/rs-learning/conversations');
 await expect(page.locator(`a[href="/c/rs-learning/conversations/${adopted}"]`).first()).toBeVisible({timeout:20000});
});

test('a reply branches into a new Conversation of the person\'s own that ends at it, and the original stays as it was',async({page,browser})=>{
 test.setTimeout(150000);
 const original=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${original}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'REPLY First answer.');
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 await send(page,'REPLY Second answer.');
 await expect(replies(page)).toHaveCount(2,{timeout:20000});
 await send(page,'REPLY Third answer.');
 await expect(replies(page)).toHaveCount(3,{timeout:20000});
 const stored=String((await list(`select hermes_session_id from public.conversations where id='${original}'`))[0].hermes_session_id);

 // On a phone ⋯ opens a sheet from the bottom, whole above the composer; Escape closes it.
 await page.setViewportSize({width:390,height:844});
 const latest=replies(page).nth(2).getByRole('button',{name:/^More for Ads’s .+ reply$/});
 await latest.click();
 const sheet=page.getByRole('dialog',{name:/^More for Ads’s .+ reply$/});
 await expect(sheet.getByRole('menuitem',{name:/Branch into a new Conversation/})).toBeInViewport({ratio:1});
 await page.keyboard.press('Escape');
 await expect(sheet).toBeHidden();
 await expect(latest).toBeFocused();
 await page.setViewportSize({width:1280,height:720});
 // ⋯ under the second reply holds the one choice, with its line.
 const second=replies(page).nth(1);
 const more=second.getByRole('button',{name:/^More for Ads’s .+ reply$/});
 await expect(more).toBeVisible({timeout:20000});
 await more.click();
 const choice=page.getByRole('menuitem',{name:/Branch into a new Conversation/});
 await expect(choice).toContainText('Goes on from this reply, in a new Conversation');
 await choice.click();
 // The confirm says what the new Conversation starts with; Branch has the keyboard first, and Escape makes nothing.
 const ask=page.getByRole('dialog',{name:'Branch into a new Conversation?'});
 await expect(ask).toContainText('A new Conversation with Ads goes on from this reply. It starts with:');
 await expect(ask).toContainText(/The 4 messages up to Ads’s .+ reply/);
 await expect(ask).toContainText('This Conversation stays as it is.');
 await expect(ask.getByRole('button',{name:'Branch',exact:true})).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(ask).toBeHidden();
 expect((await list(`select count(*)::int as n from public.conversations where person_id='${omar}' and agent_id='${agent}'`))[0].n).toBe(1);
 await more.click();
 await page.getByRole('menuitem',{name:/Branch into a new Conversation/}).click();
 await page.getByRole('dialog',{name:'Branch into a new Conversation?'}).getByRole('button',{name:'Branch',exact:true}).click();

 // The new Conversation opens at once, with the note at the top, its messages up to the reply and the line after it.
 await expect(page).not.toHaveURL(new RegExp(original),{timeout:20000});
 const branch=new URL(page.url()).pathname.split('/').at(-1)!;
 await expect(page.locator('.toast')).toContainText('Branched. This is the new Conversation');
 await expect(replies(page)).toHaveCount(2,{timeout:20000});
 await expect(replies(page).nth(1)).toContainText('Second answer.');
 await expect(page.getByText('Third answer.')).toHaveCount(0);
 const note=page.locator('li[data-kind=branched]');
 await expect(note).toContainText(/Branched from .+ · at Ads’s .+ reply/,{timeout:20000});
 // It is the person's own, with the same Agent, on a session of its own, and it shows in their list.
 const [row]=await list(`select person_id,agent_id,agent_name,hermes_session_id from public.conversations where id='${branch}'`);
 expect(row).toMatchObject({person_id:omar,agent_id:agent,agent_name:'Ads'});
 expect(row.hermes_session_id).not.toBe(stored);
 await expect(page.locator(`a[href="/c/rs-learning/conversations/${branch}"]`).first()).toBeVisible({timeout:20000});
 // A message sent there is the branch's alone.
 await send(page,'REPLY In the branch.');
 await expect(replies(page)).toHaveCount(3,{timeout:20000});
 await expect(replies(page).nth(2)).toContainText('In the branch.');

 // Another Member cannot branch the person's Conversation.
 const other=await browser.newPage();
 await signIn(other,'reviewer@example.com','/c/rs-learning');
 const refused=await other.request.post('/api/conversations',{data:{company,intent:'branch',conversation:original,reply:0,branch:randomUUID()}});
 expect(refused.status()).toBe(404);
 await other.close();

 // Back in the original: all three replies, nothing from the branch, and the quiet line under the reply it came from.
 await note.getByRole('link',{name:'Open the original'}).click();
 await expect(page).toHaveURL(new RegExp(original),{timeout:20000});
 await expect(replies(page)).toHaveCount(3,{timeout:20000});
 await expect(page.getByText('In the branch.')).toHaveCount(0);
 const made=replies(page).nth(1).locator('.bnote');
 await expect(made).toContainText('A branch was made from this reply',{timeout:20000});
 await expect(replies(page).nth(0).locator('.bnote')).toHaveCount(0);
 await expect(replies(page).nth(2).locator('.bnote')).toHaveCount(0);
 await made.getByRole('link',{name:'Open the branch'}).click();
 await expect(page).toHaveURL(new RegExp(branch),{timeout:20000});
});

// #2534 (spec #2531, ADR 0053): a right-click on a reply opens that reply's own ⋯ menu at the pointer, through the opener
// the sidebar's rows use (app/more-menu.tsx), so it holds exactly the ⋯ items and an act chosen from it is the ⋯ item's own.
// The browser's own menu stays on selected text and in the box; a long press at a phone's size and Shift+F10 open it too.
const itemsOf=(menu:Locator)=>menu.locator('[role^="menuitem"]').evaluateAll(list=>list.map(one=>((one as HTMLElement).innerText??'').trim().replace(/\s+/g,' ')));
const branchItem='Branch into a new Conversation Goes on from this reply, in a new Conversation';
const moreOf=(reply:Locator)=>reply.getByRole('button',{name:/^More for Ads’s .+ reply$/});
// A conversation of two replies, the person's own words between them.
async function twoReplies(page:Page) {
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'REPLY First answer.');
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 await send(page,'REPLY Second answer.');
 await expect(replies(page)).toHaveCount(2,{timeout:20000});
 return conversation;
}

test('a right-click on a reply opens its ⋯ menu at the pointer, the browser\'s own menu stays on selected text, a person\'s message and the box, and Shift+F10 and Branch from it are the ⋯ item\'s own',async({page})=>{
 test.setTimeout(150000);
 await twoReplies(page);
 const first=replies(page).nth(0);
 // The ⋯ menu's items, read once.
 await first.hover();
 await expect(moreOf(first)).toBeVisible();
 await moreOf(first).click();
 const menu=page.getByRole('menu');
 await expect(menu).toBeVisible();
 const expected=await itemsOf(menu);
 expect(expected).toEqual([branchItem]);
 await page.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 // Whether anything of the page took a right-click over: the browser's menu stays where nothing did.
 await page.evaluate(()=>{ const log:boolean[]=[]; (window as unknown as {prevented:boolean[]}).prevented=log; document.addEventListener('contextmenu',event=>log.push(event.defaultPrevented)); });
 const answered=()=>page.evaluate(()=>(window as unknown as {prevented:boolean[]}).prevented.at(-1));
 // A plain right-click on the reply opens the menu at the pointer, inside the window, with the keyboard on its first item.
 const place=(await first.boundingBox())!;
 const at={x:place.x+40,y:place.y+12};
 await page.mouse.click(at.x,at.y,{button:'right'});
 await expect(menu).toBeVisible();
 await expect.poll(answered).toBe(true);
 expect(await itemsOf(menu)).toEqual(expected);
 const box=(await menu.boundingBox())!;
 expect(Math.abs(box.x-at.x)).toBeLessThan(3);
 const view=page.viewportSize()!;
 expect(box.y>=0&&box.y+box.height<=view.height&&box.x+box.width<=view.width).toBe(true);
 await expect(menu.getByRole('menuitem')).toBeFocused();
 // Escape closes it and gives the reply the keyboard back.
 await page.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 await expect(first.locator('button,a').first()).toBeFocused();
 // Selected text keeps the browser's menu.
 const words=first.getByText('First answer.');
 await words.evaluate(element=>{ const range=document.createRange(); range.selectNodeContents(element); const selection=getSelection()!; selection.removeAllRanges(); selection.addRange(range); });
 await words.click({button:'right'});
 await expect.poll(answered).toBe(false);
 await expect(menu).toHaveCount(0);
 await page.evaluate(()=>getSelection()!.removeAllRanges());
 // So do a person's own message, which has no ⋯, and the box.
 await page.locator('.turn--user').first().click({button:'right'});
 await expect.poll(answered).toBe(false);
 await expect(menu).toHaveCount(0);
 await page.getByLabel('Message',{exact:true}).click({button:'right'});
 await expect.poll(answered).toBe(false);
 await expect(menu).toHaveCount(0);
 // A reply that is not pressed on keeps the page: the second reply answers its own.
 await replies(page).nth(1).click({button:'right',position:{x:40,y:12}});
 await expect.poll(answered).toBe(true);
 await expect(menu).toHaveCount(1);
 await expect(menu).toHaveAttribute('aria-label',/^More for Ads’s .+ reply$/);
 await page.keyboard.press('Escape');
 // Shift+F10 on the focus inside a reply opens the same menu with the keyboard on its item.
 const copy=first.getByRole('button',{name:'Copy',exact:true});
 await copy.focus();
 await page.keyboard.press('Shift+F10');
 await expect(menu).toBeVisible();
 expect(await itemsOf(menu)).toEqual(expected);
 await expect(menu.getByRole('menuitem')).toBeFocused();
 // It opens by the part of the reply that has the focus, so a reply taller than the window still leaves it room.
 const under=(await copy.boundingBox())!; const keyed=(await menu.boundingBox())!;
 expect(Math.abs(keyed.x-under.x)).toBeLessThan(3);
 expect(Math.abs(keyed.y-(under.y+under.height))).toBeLessThan(12);
 await page.keyboard.press('Escape');
 await expect(copy).toBeFocused();
 // Branch from a right-click asks as it does from ⋯, and Escape makes nothing.
 await first.click({button:'right',position:{x:40,y:12}});
 await page.getByRole('menuitem',{name:/Branch into a new Conversation/}).click();
 const ask=page.getByRole('dialog',{name:'Branch into a new Conversation?'});
 await expect(ask).toContainText('A new Conversation with Ads goes on from this reply. It starts with:');
 await expect(ask.getByRole('button',{name:'Branch',exact:true})).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(ask).toBeHidden();
});

test('a right-click on a reply made in Arabic opens the same menu, right to left, ending at the pointer',async({page})=>{
 test.setTimeout(150000);
 await twoReplies(page);
 query(`update public.people set language='ar' where id='${omar}'`);
 try {
  await page.reload();
  expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
  const first=replies(page).nth(0);
  await expect(first).toBeVisible({timeout:20000});
  const more=first.getByRole('button',{name:/^حاجات تانية لرد/});
  await first.hover();
  await more.click();
  const menu=page.getByRole('menu');
  await expect(menu).toBeVisible();
  const expected=await itemsOf(menu);
  expect(expected).toEqual(['فرّعها في محادثة جديدة تكمّل من الرد ده، في محادثة جديدة']);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  const place=(await first.boundingBox())!;
  const at={x:place.x+place.width-60,y:place.y+12};
  await page.mouse.click(at.x,at.y,{button:'right'});
  await expect(menu).toBeVisible();
  expect(await menu.evaluate(element=>getComputedStyle(element).direction)).toBe('rtl');
  expect(await itemsOf(menu)).toEqual(expected);
  const box=(await menu.boundingBox())!;
  expect(Math.abs(box.x+box.width-at.x)).toBeLessThan(3);
  expect(box.x).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('Escape');
 } finally { query(`update public.people set language='en' where id='${omar}'`); }
});

test('a right-click on a link in a reply keeps the browser\'s own menu, in English and in Arabic, and the rest of the reply still opens its menu',async({page})=>{
 test.setTimeout(150000);
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,'REPLY Read [the guide](https://example.com/guide) first.');
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 const check=async(link:string)=>{
  const reply=replies(page).first();
  await expect(reply.getByRole('link',{name:link})).toBeVisible({timeout:20000});
  await page.evaluate(()=>{ const log:boolean[]=[]; (window as unknown as {prevented:boolean[]}).prevented=log; document.addEventListener('contextmenu',event=>log.push(event.defaultPrevented)); });
  const answered=()=>page.evaluate(()=>(window as unknown as {prevented:boolean[]}).prevented.at(-1));
  const menu=page.getByRole('menu');
  // The words' own line, at its empty end away from the link (the line is as wide as the reply, its words start at one side).
  const words=reply.locator('.bubble--agent p').first();
  const onWords=async()=>{
   const side=await words.evaluate(element=>getComputedStyle(element).direction==='rtl'?'left':'right');
   const place=(await words.boundingBox())!;
   await page.mouse.click(side==='right'?place.x+place.width-10:place.x+10,place.y+place.height/2,{button:'right'});
  };
  // A reply drawn by the server is shown before its menu listens (app/more-menu.tsx adds its listener once the page has
  // hydrated, after React's props are on it, so the wait every act takes, tests/wired.ts, cannot tell), most of all just
  // after a reload (#2799): the reply's words open its menu first, so the page is live and the link's right-click below
  // is one the menu heard and let go, not one that came before it listened.
  await expect(async()=>{ await onWords(); await expect(menu).toBeVisible({timeout:1000}); }).toPass({timeout:20000});
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  // The link keeps the browser's menu: nothing took the right-click and no menu of the reply opened.
  await reply.getByRole('link',{name:link}).click({button:'right'});
  expect(await answered()).toBe(false);
  await expect(menu).toHaveCount(0);
  // The reply's own words, away from it, still open its ⋯ menu.
  await onWords();
  await expect(menu).toBeVisible();
  expect(await answered()).toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
 };
 await check('the guide');
 query(`update public.people set language='ar' where id='${omar}'`);
 try {
  await page.reload();
  expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
  await check('the guide');
 } finally { query(`update public.people set language='en' where id='${omar}'`); }
});

test.describe('on a phone',()=>{
 test.use({hasTouch:true,viewport:{width:390,height:844},isMobile:true});
 // One protocol session holds a finger from its touch start to its end.
 const finger=async(page:Page)=>{
  const session=await page.context().newCDPSession(page);
  const send=(type:'touchStart'|'touchMove'|'touchEnd',x?:number,y?:number)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y:y!}]});
  return {down:(x:number,y:number)=>send('touchStart',x,y),move:(x:number,y:number)=>send('touchMove',x,y),up:()=>send('touchEnd')};
 };
 // Each gesture has a page of its own: a scroll's fling goes on firing scroll events, which end a long press.
 const phone=async(page:Page)=>{
  await twoReplies(page);
  const sender=replies(page).nth(0).locator('.sender');
  await sender.scrollIntoViewIfNeeded();
  const box=(await sender.boundingBox())!;
  const hand=await finger(page);
  // The page's clock stands still and its timers are the test's to run, so a half second passes at once and by no machine's speed.
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now()+60000));
  return {x:box.x+40,y:box.y+box.height/2,hand};
 };
 test('a finger that moves is a scroll and opens nothing',async({page})=>{
  test.setTimeout(150000);
  const {x,y,hand}=await phone(page);
  await hand.down(x,y);
  await hand.move(x,y+40);
  await page.clock.runFor(900);
  await hand.up();
  await expect(page.getByRole('menu')).toHaveCount(0);
 });
 test('a right-click inside the ⋯ sheet opens no second menu',async({page})=>{
  test.setTimeout(150000);
  await twoReplies(page);
  await moreOf(replies(page).nth(1)).click();
  const sheet=page.getByRole('dialog',{name:/^More for Ads’s .+ reply$/});
  await expect(sheet).toBeVisible();
  await sheet.getByRole('menuitem',{name:/Branch into a new Conversation/}).click({button:'right'});
  await expect(page.getByRole('menu')).toHaveCount(1);
  await expect(sheet.getByRole('menu')).toHaveCount(1);
 });
 test('a finger that rests for half a second opens the reply\'s menu',async({page})=>{
  test.setTimeout(150000);
  const {x,y,hand}=await phone(page);
  await hand.down(x,y);
  await page.clock.runFor(400);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.clock.runFor(200);
  const menu=page.getByRole('menu'); await expect(menu).toBeVisible();
  await hand.up();
  expect(await itemsOf(menu)).toEqual([branchItem]);
 });
});
