import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { shortcuts as shortcutRows } from '../addons/plan-board/shortcuts.mjs';

// #2362 (spec #2350 story 20): a person's own pages and the keyboard shortcuts dialog are drawn as Trello draws them.
// Activity groups what they did under the day; Cards keeps its table and filters; Search its box and filters, drawn in
// Trello's settings frame with the sidebar of the person's own pages, its collapse chevron, the way back and the blue home
// top bar. Their profile and settings are gtmworks's Settings since #3420: the old addresses lead there. The shortcuts
// dialog opens with ? on any page and lists every shortcut with its keys. English and Arabic, light and dark, and no
// billing, Premium or Upgrade anywhere.
const omar='20000000-0000-0000-0000-000000000001', manager='20000000-0000-0000-0000-000000000002';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const catalogues=cataloguesOf('addons/plan-board/messages');
const inside=(page:Page)=>page.frameLocator('iframe');
const query=(sql:string)=>laneRunAsync(sql);

async function signedIn(browser:Browser) {
 const context=await browser.newContext({viewport:{width:1440,height:741}});
 const page=await context.newPage();
 await signIn(page,'manager@example.com',frame);
 return {context,page};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:await answer.json().catch(()=>null)};
}

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

for(const language of ['en','ar'] as const) for(const theme of ['light','dark'] as const) {
 const t=language==='en'?catalogues.en:catalogues.ar;
 test(`a Member's account pages and the shortcuts dialog are drawn as Trello's, in ${language==='en'?'English':'Arabic'}, ${theme} (#2362)`,async({browser})=>{
  test.setTimeout(180_000);
  await query(`update public.people set language='${language}',theme='${theme}' where id='${manager}'`);
  await query(`delete from plan_board.person_settings where person_id='${manager}'`);
  const {context,page}=await signedIn(browser);
  try {
   const inner=inside(page);
   // A board with a list and a card, the person's own acts, for the Activity page.
   const board=(await call(page.request,'POST','boards',{name:`Account ${language} ${theme}`})).body.id as string;
   const ideas=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   expect((await call(page.request,'POST',`lists/${ideas}/cards`,{name:'A card'})).status).toBe(201);

   // Your cards: the blue Trello top bar over the settings frame, the sidebar of the person's own pages 296 wide, and the page.
   await page.goto(`${frame}/cards`);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   await expect(inner.locator('html')).toHaveAttribute('data-theme',theme);
   await expect(inner.locator('.top-bar')).toHaveCSS('background-color','rgb(12, 102, 228)');
   const side=inner.locator('#st-side');
   await expect(side).toBeVisible();
   const frameWidth=await inner.locator('html').evaluate(html=>html.clientWidth);
   const sidebar=await side.evaluate(element=>element.getBoundingClientRect().toJSON());
   expect(Math.round(sidebar.width)).toBe(296);
   expect(Math.round(sidebar.x)).toBe(language==='ar'?frameWidth-296:0);
   // Only the person's own pages are left in it (#3420): the Personal Settings pages are gtmworks's Settings now.
   const personal=inner.getByRole('navigation',{name:t.yourPages});
   await expect(personal.getByRole('link')).toHaveText([t.myActivity,t.myCards,t.searchTitle]);
   await expect(personal.getByRole('link',{name:t.myCards,exact:true})).toHaveAttribute('aria-current','page');
   await expect(inner.getByRole('heading',{level:1,name:t.myCards})).toHaveCSS('font-size','24px');
   // The way back sits at the frame's top end, and the collapse chevron folds the sidebar to the page alone.
   const close=inner.getByRole('link',{name:t.close});
   await expect(close).toBeVisible();
   const closeBox=await close.boundingBox();
   expect(Math.round(closeBox!.width)).toBe(40);
   const chevron=inner.locator('#st-collapse');
   await chevron.click();
   await expect(inner.locator('#st-app')).toHaveClass(/is-collapsed/);
   await expect(chevron).toHaveAttribute('aria-expanded','false');
   await chevron.click();
   await expect(inner.locator('#st-app')).not.toHaveClass(/is-collapsed/);
   await expect(inner.getByText(/billing|premium|upgrade|الفاتورة|بريميوم|ترقية/i)).toHaveCount(0);
   // The keyboard shortcuts: ? opens Trello's dialog, every shortcut with its keys and what it does, the person's own
   // "Shortcuts enabled" switch, and Escape closes it.
   await page.keyboard.press('?');
   const dialog=inner.getByRole('dialog',{name:t.shortcutsTitle});
   await expect(dialog).toBeVisible();
   await expect(dialog.locator('.sc-row')).toHaveCount(shortcutRows.length);
   for(const [index,row] of [shortcutRows[0],shortcutRows[shortcutRows.length-1]].entries()) {
    const found=dialog.locator('.sc-row').nth(index===0?0:shortcutRows.length-1);
    await expect(found.locator('h3')).toHaveText(t[row.title]);
    await expect(found.locator('kbd')).toHaveText(row.keys.map(key=>key==='@click'?t.keyClick:key));
    await expect(found.locator('p')).toHaveText(t[row.said].split('\n'));
   }
   await expect(dialog.getByRole('checkbox',{name:t.shortcutsEnabled})).toBeChecked();
   // The label-by-number help the old list named is still there (#2362).
   await expect(dialog.getByRole('heading',{name:t.scLabelNumberTitle,exact:true})).toBeVisible();
   await page.screenshot({path:test.info().outputPath(`account-shortcuts-${language}-${theme}.png`)});
   await page.keyboard.press('Escape');
   await expect(dialog).toBeHidden();
   // gtmworks's own routes the old pages used (#2582): a body past the profile route's limit is refused before it is held
   // whole, and /support sends the person to the project's tracker.
   const huge=await page.request.put('/api/profile',{headers:{'Content-Type':'application/json'},data:JSON.stringify({person:'x',bio:'a'.repeat(20000)})});
   expect(huge.status()).toBe(413);
   const sent=await page.request.get('/support',{maxRedirects:0});
   expect(sent.status()).toBe(307);
   expect(sent.headers().location).toMatch(/\/issues\/new$/);

   // Search, drawn in the settings frame: the sidebar marks it, the box and the narrow filters are the frame's own.
   await personal.getByRole('link',{name:t.searchTitle}).click();
   await expect(personal.getByRole('link',{name:t.searchTitle})).toHaveAttribute('aria-current','page');
   await expect(inner.locator('#st-app #search-page')).toBeVisible();
   await expect(inner.getByRole('heading',{level:1,name:t.searchTitle})).toBeVisible();
   await expect(inner.locator('#search-page-q')).toBeVisible();
   await expect(inner.locator('.search-filters select').first()).toHaveCSS('height','40px');
   await inner.locator('#search-page-q').fill('A card');
   await inner.locator('#search-page-q').press('Enter');
   await expect(inner.locator('#search-cards .search-card-name')).not.toHaveCount(0);
   await page.screenshot({path:test.info().outputPath(`account-search-${language}-${theme}.png`)});

   // Activity: under the day it happened, each entry ending with its board.
   await personal.getByRole('link',{name:t.myActivity}).click();
   await expect(inner.getByRole('link',{name:t.myActivity})).toHaveAttribute('aria-current','page');
   await expect(inner.getByRole('heading',{level:1,name:t.myActivity})).toBeVisible();
   await expect(inner.locator('#my-activity > li.acc-day').first()).toHaveText(t.today);
   await page.screenshot({path:test.info().outputPath(`account-activity-${language}-${theme}.png`)});

   // Cards: its table and filters in the frame, the page marked in the sidebar.
   await personal.getByRole('link',{name:t.myCards}).click();
   await expect(inner.getByRole('link',{name:t.myCards})).toHaveAttribute('aria-current','page');
   await expect(inner.getByRole('heading',{level:1,name:t.myCards})).toBeVisible();
   await expect(inner.getByText(t.cardsSaid)).toBeVisible();
   await expect(inner.getByLabel(t.keywordLabel)).toBeVisible();
   await page.screenshot({path:test.info().outputPath(`account-cards-${language}-${theme}.png`)});
  } finally {
   await query(`update public.people set language='en',theme='device' where id='${manager}'`);
   await context.close();
  }
 });
}

// #2583: Account and Switch accounts on gtmworks's own routes. Each case signs in as a seeded person whose standing it
// needs; the last, which erases a person, runs after the others.
const scalar=(sql:string)=>laneRunAsync(sql);
const reviewer='20000000-0000-0000-0000-000000000003', multi='20000000-0000-0000-0000-000000000005';
const seededPassword='local-seed-password';
const rsLearning='10000000-0000-0000-0000-000000000001';
/** The Plan board's tables whose rows are a person's own (#2086), as the Add-on erases them (store/erase.mjs). */
const ownTables=['person_settings','saved_searches','company_views','push_subscriptions','email_settings','board_emails','notifications',
 'board_stars','board_views','card_views','calendar_links','list_watchers','board_watchers','card_watchers','join_requests','copy_requests'] as const;
/** A row of each of a person's own tables in RS Learning, about the board, list and card given. */
const ownRows=(person:string,tag:string,{board,list,card,elsewhere}:{board:string,list:string,card:string,elsewhere:string})=>`
 insert into plan_board.person_settings(company_id,person_id) values ('${rsLearning}','${person}') on conflict do nothing;
 insert into plan_board.saved_searches(company_id,person_id,query,words) values ('${rsLearning}','${person}','is:open','Open ${tag}');
 insert into plan_board.company_views(company_id,person_id) values ('${rsLearning}','${person}') on conflict do nothing;
 insert into plan_board.push_subscriptions(company_id,person_id,endpoint,p256dh,auth,language) values ('${rsLearning}','${person}','https://push.example.com/${tag}','${'A'.repeat(87)}','${'A'.repeat(22)}','en');
 insert into plan_board.email_settings(company_id,person_id) values ('${rsLearning}','${person}') on conflict do nothing;
 insert into plan_board.board_emails(company_id,board_id,person_id,token) values ('${rsLearning}','${board}','${person}','${tag.padEnd(24,'a')}');
 insert into plan_board.board_stars(company_id,board_id,person_id) values ('${rsLearning}','${board}','${person}') on conflict do nothing;
 insert into plan_board.board_views(company_id,board_id,person_id) values ('${rsLearning}','${board}','${person}') on conflict do nothing;
 insert into plan_board.card_views(company_id,card_id,person_id) values ('${rsLearning}','${card}','${person}') on conflict do nothing;
 insert into plan_board.calendar_links(company_id,board_id,person_id) values ('${rsLearning}','${board}','${person}') on conflict do nothing;
 insert into plan_board.list_watchers(company_id,list_id,person_id) values ('${rsLearning}','${list}','${person}') on conflict do nothing;
 insert into plan_board.board_watchers(company_id,board_id,person_id) values ('${rsLearning}','${board}','${person}') on conflict do nothing;
 insert into plan_board.card_watchers(company_id,board_id,card_id,person_id) values ('${rsLearning}','${board}','${card}','${person}') on conflict do nothing;
 insert into plan_board.join_requests(company_id,board_id,person_id) values ('${rsLearning}','${elsewhere}','${person}') on conflict do nothing;
 insert into plan_board.copy_requests(company_id,person_id,request_key) values ('${rsLearning}','${person}',gen_random_uuid());`;
/** How many rows of each of a person's own tables there are. */
const ownCounts=async(person:string)=>Object.fromEntries(await Promise.all(ownTables.map(async table=>[table,Number(await scalar(`select count(*) from plan_board.${table} where person_id='${person}'`))])));

test('the old Account address opens gtmworks\'s own password setting, and the new password signs the person in, and Log out of all signs every browser out (#2583, #3420)',async({browser})=>{
 test.setTimeout(120_000);
 const context=await browser.newContext({viewport:{width:1440,height:741}});
 const page=await context.newPage();
 try {
  await signIn(page,'reviewer@example.com',`${frame}/account`);
  await expect(page).toHaveURL(/\/c\/rs-learning\/settings\?section=account$/);
  const panel=page.locator('section').filter({has:page.getByRole('heading',{name:'Change password'})});
  await panel.getByLabel('New password').fill('plan-board-new-41');
  await panel.getByLabel('Confirm password').fill('plan-board-new-41');
  await panel.getByRole('button',{name:'Save password'}).click();
  await expect(panel.getByRole('status')).toHaveText('Password saved.');
  // The new password opens a new browser; the old one no longer does.
  const other=await browser.newContext();
  const second=await other.newPage();
  await signIn(second,'reviewer@example.com',`${frame}/account`,'plan-board-new-41');
  await expect(second).toHaveURL(/\/c\/rs-learning\/settings\?section=account$/);
  // Log out of all, in Settings › Your account, ends every session of the person: the second browser is signed out on its next request.
  await page.getByRole('dialog',{name:'Settings'}).getByRole('button',{name:'Log out of all',exact:true}).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await second.goto(`${frame}/account`);
  await expect(second).toHaveURL(/\/sign-in/);
  // The account routes answer a signed-out caller with 401 and read nothing.
  const out=await browser.newContext();
  expect((await out.request.get('/api/account')).status()).toBe(401);
  expect((await out.request.delete('/api/account')).status()).toBe(401);
  expect((await out.request.post('/api/account/sign-out',{data:{all:true}})).status()).toBe(401);
  await out.close();
  await other.close();
 } finally {
  await query(`update auth.users set encrypted_password=extensions.crypt('${seededPassword}',extensions.gen_salt('bf')) where id='${reviewer}'`);
  await context.close();
 }
});

test('Delete account, reached by the old Account address, refuses a Company\'s last Administrator with the reason, and erases a Contributor as a Member\'s removal does (#2583, #3420)',async({browser})=>{
 test.setTimeout(180_000);
 // gtmworks's Settings › Your account holds Delete account since #3420; the Plan board's old Account address leads there.
 const words=JSON.parse(readFileSync('lib/messages/areas/settings-account.en.json','utf8')) as Record<string,string>;
 const settingsOf=(page:Page)=>page.getByRole('dialog',{name:'Settings'});
 const deleteFrom=async(page:Page)=>{
  await expect(page).toHaveURL(/\/c\/rs-learning\/settings\?section=account$/);
  const settings=settingsOf(page);
  await settings.getByRole('button',{name:words.accountDelete,exact:true}).click();
  await settings.getByRole('button',{name:words.accountDeleteConfirm}).click();
  return settings;
 };
 const owner=await browser.newContext({viewport:{width:1440,height:741}});
 const page=await owner.newPage();
 try {
  // Omar alone administers all three Companies: the dialog says so, naming them, and nothing is deleted.
  await signIn(page,'omar@example.com',`${frame}/account`);
  const settings=await deleteFrom(page);
  await expect(settings.getByRole('alert')).toHaveText(words.accountDeleteLastOwner.replace('{0}','Aleem, R&S Consultations, and RS Learning'));
  expect(await scalar(`select count(*) from public.members where person_id='${omar}' and removed_at is null`)).toBe('3');
  expect(await scalar(`select banned_until is null from auth.users where id='${omar}'`)).toBe('t');
  await page.goto(frame);
  await expect(page).not.toHaveURL(/\/sign-in/);
 } finally { await owner.close(); }

 // The install's owner is refused too, though they are no Company's last Administrator: the line names the server command
 // that hands the install to another Administrator (#2685). Multi stands in for the owner here, and the seeded owner is put back.
 await query(`update public.install_owner set person_id='${multi}'`);
 const holder=await browser.newContext({viewport:{width:1440,height:741}});
 try {
  const page=await holder.newPage();
  await signIn(page,'multi@example.com',`${frame}/account`);
  const settings=await deleteFrom(page);
  await expect(settings.getByRole('alert')).toHaveText(words.accountDeleteInstallOwner);
  await expect(settings.getByRole('alert')).toContainText('gtmworks install-owner --email');
  expect(await scalar(`select count(*) from public.members where person_id='${multi}' and removed_at is null`)).toBe('2');
  expect(await scalar(`select banned_until is null from auth.users where id='${multi}'`)).toBe('t');
 } finally { await query(`update public.install_owner set person_id='${omar}'`); await holder.close(); }

 // A Contributor of two Companies deletes their account: every membership is removed, their sign-in is closed, every session
 // of theirs ends (a second browser too), and their username and bio are let go.
 await query(`update public.people set username='multi_one',bio='In two Companies' where id='${multi}'`);
 const mine=await browser.newContext({viewport:{width:1440,height:741}}), elsewhere=await browser.newContext();
 const person=await mine.newPage(), second=await elsewhere.newPage();
 try {
  await signIn(second,'multi@example.com','/c/aleem/home');
  await signIn(person,'multi@example.com',`${frame}/account`);
  // Their own Plan board rows (#2086), and the Manager's beside them; a shared board where they wrote a card and a comment
  // and mentioned the Manager.
  const plan=async(method:string,path:string,body?:unknown)=>(await call(person.request,method,path,body)).body;
  const board=(await plan('POST','boards',{name:'Shared work',visibility:'company'})).id as string;
  const elsewhere=(await plan('POST','boards',{name:'Elsewhere',visibility:'company'})).id as string;
  const list=(await plan('POST',`boards/${board}/lists`,{name:'Ideas'})).id as string;
  const card=(await plan('POST',`lists/${list}/cards`,{name:'Written by them'})).id as string;
  expect((await call(person.request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  expect((await call(person.request,'POST',`cards/${card}/comments`,{body:`Over to [@مدير](mention:${manager})`})).status).toBe(201);
  const about={board,list,card,elsewhere};
  // Their own rows in Aleem too, a Company of theirs with no board: erased there as well.
  const aleem='10000000-0000-0000-0000-000000000003';
  await query(`insert into plan_board.saved_searches(company_id,person_id,query,words) values ('${aleem}','${multi}','is:open','Open in Aleem');
   insert into plan_board.person_settings(company_id,person_id) values ('${aleem}','${multi}') on conflict do nothing;
   insert into plan_board.sticker_uploads(company_id,person_id,file,type) values ('${rsLearning}','${multi}',gen_random_uuid(),'image/png');`);
  // An AI act each asked on the shared card, the person's still offered to them with its cover (#1385).
  const actOf=(who:string)=>scalar(`with run as (insert into public.plan_board_acts(company_id,board_id,card_id,act,person_id) values ('${rsLearning}','${board}','${card}','cover','${who}') returning id)
   insert into plan_board.agent_acts(id,company_id,board_id,card_id,person_id,act,suggestion,suggestion_file,suggestion_type,suggestion_size,suggested_at)
   select id,'${rsLearning}','${board}','${card}','${who}','cover','{"words":"A cover"}',gen_random_uuid(),'image/png',1,now() from run`);
  await actOf(multi);
  await actOf(manager);
  expect(await scalar(`select count(*) from plan_board.boards where company_id='${aleem}'`)).toBe('0');
  await query(ownRows(multi,'multione',about)+ownRows(manager,'managerone',about)+
   `insert into plan_board.notifications(company_id,person_id,board_id,card_id,kind,actor_id) values ('${rsLearning}','${multi}','${board}','${card}','commented','${manager}'),('${rsLearning}','${manager}','${board}','${card}','commented','${multi}');`);
  const managers=await ownCounts(manager);
  expect(Object.entries(await ownCounts(multi)).filter(([,n])=>n===0)).toEqual([]);
  expect(Object.entries(managers).filter(([,n])=>n===0)).toEqual([]);
  await deleteFrom(person);
  await expect(person).toHaveURL(/\/sign-in/);
  expect(await scalar(`select count(*) from public.members where person_id='${multi}' and removed_at is null`)).toBe('0');
  expect(await scalar(`select count(*) from public.members where person_id='${multi}' and removed_at is not null`)).toBe('2');
  expect(await scalar(`select (username is null and bio is null) from public.people where id='${multi}'`)).toBe('t');
  expect(await scalar(`select banned_until is not null from auth.users where id='${multi}'`)).toBe('t');
  await second.goto('/c/aleem/home');
  await expect(second).toHaveURL(/\/sign-in/);
  // The same email and password open nothing now.
  const config=await (await person.request.get('/api/config')).json();
  const again=await person.request.post(`${config.url}/auth/v1/token?grant_type=password`,{headers:{apikey:config.anonKey,'content-type':'application/json'},data:{email:'multi@example.com',password:seededPassword}});
  expect(again.status()).toBe(400);
  expect((await again.json()).error_code).toBe('user_banned');
  // The Plan board Add-on erases their own rows in every Company within seconds (#2086), the
  // Manager's stay, and so do the card and the comment they wrote on the shared board.
  await expect.poll(()=>scalar(`select erased_at is not null from public.addon_person_erasures where person_id='${multi}' and addon='plan-board'`),{timeout:20000}).toBe('t');
  expect(await ownCounts(multi)).toEqual(Object.fromEntries(ownTables.map(table=>[table,0])));
  expect(await scalar(`select count(*) from plan_board.saved_searches where company_id='${aleem}' and person_id='${multi}'`)).toBe('0');
  // A sticker they uploaded and placed on no card goes too, its file listed for the worker.
  expect(await scalar(`select count(*) from plan_board.sticker_uploads where person_id='${multi}'`)).toBe('0');
  // So do the AI acts they asked, the Run's row and the act's (the act's row lists its cover for the worker as it goes,
  // 0024_agent_acts.sql); the Manager's stays.
  expect(await scalar(`select count(*) from public.plan_board_acts where person_id='${multi}'`)).toBe('0');
  expect(await scalar(`select count(*) from plan_board.agent_acts where person_id='${multi}'`)).toBe('0');
  expect(await scalar(`select count(*) from plan_board.agent_acts where person_id='${manager}'`)).toBe('1');
  expect(await ownCounts(manager)).toEqual(managers);
  expect(await scalar(`select count(*) from plan_board.cards where id='${card}'`)).toBe('1');
  expect(await scalar(`select count(*) from plan_board.comments where card_id='${card}' and person_id='${multi}'`)).toBe('1');
  expect(await scalar(`select count(*) from plan_board.boards where id in ('${board}','${elsewhere}')`)).toBe('2');
 } finally { await mine.close(); await elsewhere.close(); }
});
