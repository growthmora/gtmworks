import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { shortcuts as shortcutRows } from '../addons/plan-board/shortcuts.mjs';

// #2362 (spec #2350 story 20): a person's account pages and the keyboard shortcuts dialog are drawn as Trello draws
// them. Profile and Visibility shows the person's face, name and Role; Activity groups what they did under the day;
// Cards keeps its table and filters; Settings keeps its sections and the person's own choices, drawn in Trello's
// settings frame with the Personal Settings sidebar, its collapse chevron, the way back and the blue home top bar. The
// shortcuts dialog opens with ? on any page and lists every shortcut with its keys. English and Arabic, light and dark,
// and no billing, Premium or Upgrade anywhere.
const omar='20000000-0000-0000-0000-000000000001', manager='20000000-0000-0000-0000-000000000002';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const catalogues=cataloguesOf('addons/plan-board/messages');
const inside=(page:Page)=>page.frameLocator('iframe');
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});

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
  query(`update public.people set language='${language}',theme='${theme}' where id='${manager}'`);
  query(`delete from plan_board.person_settings where person_id='${manager}'`);
  const {context,page}=await signedIn(browser);
  try {
   const inner=inside(page);
   // A board with a list and a card, the person's own acts, for the Activity page.
   const board=(await call(page.request,'POST','boards',{name:`Account ${language} ${theme}`})).body.id as string;
   const ideas=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   expect((await call(page.request,'POST',`lists/${ideas}/cards`,{name:'A card'})).status).toBe(201);

   // Settings: the blue Trello top bar over the settings frame, the Personal Settings sidebar 296 wide, and the page.
   await page.goto(`${frame}/settings`);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   await expect(inner.locator('html')).toHaveAttribute('data-theme',theme);
   await expect(inner.locator('.top-bar')).toHaveCSS('background-color','rgb(12, 102, 228)');
   const side=inner.locator('#st-side');
   await expect(side).toBeVisible();
   const frameWidth=await inner.locator('html').evaluate(html=>html.clientWidth);
   const sidebar=await side.evaluate(element=>element.getBoundingClientRect().toJSON());
   expect(Math.round(sidebar.width)).toBe(296);
   expect(Math.round(sidebar.x)).toBe(language==='ar'?frameWidth-296:0);
   const personal=inner.getByRole('navigation',{name:t.personalSettings});
   await expect(personal.getByRole('link')).toHaveText([t.profileTab,t.myActivity,t.myCards,t.settingsTab,t.appsTab,t.aiTab,t.labsTab,t.searchTitle,t.helpTab,t.privacyTab,t.accountTab,t.switchTab]);
   await expect(personal.getByRole('link',{name:t.settingsTab,exact:true})).toHaveAttribute('aria-current','page');
   await expect(inner.getByRole('heading',{level:1,name:t.settingsTab})).toHaveCSS('font-size','24px');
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
   // Its sections, and no billing, Premium or Upgrade anywhere.
   await expect(inner.getByRole('heading',{name:t.theme})).toBeVisible();
   await expect(inner.getByRole('heading',{name:t.language})).toBeVisible();
   await expect(inner.getByRole('heading',{name:t.accessibility})).toBeVisible();
   const box=inner.getByRole('checkbox',{name:t.colourBlind});
   await expect(box).not.toBeChecked();
   await expect(box).toHaveAccessibleDescription(t.colourBlindSaid);
   await expect(inner.getByText(/billing|premium|upgrade|الفاتورة|بريميوم|ترقية/i)).toHaveCount(0);
   await page.screenshot({path:test.info().outputPath(`account-settings-${language}-${theme}.png`)});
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

   // Profile and Visibility: the person's face, name and Role, and what their boards' people see.
   await personal.getByRole('link',{name:t.profileTab}).click();
   await expect(inner.getByRole('link',{name:t.profileTab})).toHaveAttribute('aria-current','page');
   const banner=inner.locator('.prof-banner');
   await expect(banner).toContainText('مدير');
   await expect(banner.locator('.who span')).toHaveText(t.companyRoleManager);
   await expect(inner.getByText(t.profileSaid)).toBeVisible();
   await expect(inner.getByText(t.profileNote)).toBeVisible();
   await page.screenshot({path:test.info().outputPath(`account-profile-${language}-${theme}.png`)});

   // The About form (#2582): a username is required, and lowercase letters, numbers and underscores only; a bio has its
   // own limit; a save keeps both on public.people alone, and a reload shows them.
   const username=inner.getByLabel(t.profileUsername), bio=inner.getByLabel(t.profileBio);
   await expect(username).toHaveValue('');
   await inner.getByRole('button',{name:t.save,exact:true}).click();
   await expect(inner.getByText(t.usernameRequired)).toBeVisible();
   await expect(username).toHaveAttribute('aria-invalid','true');
   await username.fill('Not Valid');
   await inner.getByRole('button',{name:t.save,exact:true}).click();
   await expect(inner.getByText(t.usernameInvalid)).toBeVisible();
   await expect(inner.getByText(t.usernameRequired)).toBeHidden();
   await page.screenshot({path:test.info().outputPath(`account-profile-errors-${language}-${theme}.png`)});
   await username.fill('manager_one');
   await bio.fill('Plans the content calendar');
   await inner.getByRole('button',{name:t.save,exact:true}).click();
   await expect(inner.locator('#status')).toHaveText(t.profileSaved);
   await expect(inner.getByText(t.usernameInvalid)).toBeHidden();
   expect(query(`select username||'|'||bio from public.people where id='${manager}'`)).toContain('manager_one|Plans the content calendar');
   await page.reload();
   await expect(inner.getByLabel(t.profileUsername)).toHaveValue('manager_one');
   await expect(inner.getByLabel(t.profileBio)).toHaveValue('Plans the content calendar');
   // A name already taken by another person is refused, and the plan_board schema keeps neither field.
   query(`update public.people set username='taken_name' where id='${omar}'`);
   await inner.getByLabel(t.profileUsername).fill('taken_name');
   await inner.getByRole('button',{name:t.save,exact:true}).click();
   await expect(inner.getByText(t.usernameTaken)).toBeVisible();
   expect(query(`select username from public.people where id='${manager}'`)).toContain('manager_one');
   expect(query(`select count(*) from information_schema.columns where table_schema='plan_board' and table_name<>'people' and column_name in ('username','bio')`)).toContain(' 0');
   // The profile error: the route fails, the form keeps what was typed and says so above Save.
   await page.route('**/api/profile',route=>route.abort());
   await inner.getByLabel(t.profileUsername).fill('manager_two');
   await inner.getByRole('button',{name:t.save,exact:true}).click();
   await expect(inner.getByRole('alert').filter({hasText:t.profileSaveFailed})).toBeVisible();
   await expect(inner.getByLabel(t.profileUsername)).toHaveValue('manager_two');
   await page.screenshot({path:test.info().outputPath(`account-profile-error-${language}-${theme}.png`)});
   await page.unroute('**/api/profile');
   query(`update public.people set username=null,bio=null where id in ('${manager}','${omar}')`);

   // Privacy: its two paragraphs and the way back to Profile and Visibility.
   await personal.getByRole('link',{name:t.privacyTab}).click();
   await expect(personal.getByRole('link',{name:t.privacyTab})).toHaveAttribute('aria-current','page');
   await expect(inner.getByRole('heading',{level:1,name:t.privacyTab})).toBeVisible();
   await expect(inner.getByText(t.privacyOne)).toBeVisible();
   await expect(inner.getByText(t.privacyTwo)).toBeVisible();
   await page.screenshot({path:test.info().outputPath(`account-privacy-${language}-${theme}.png`)});
   await inner.locator('#privacy-back').click();
   await expect(personal.getByRole('link',{name:t.profileTab})).toHaveAttribute('aria-current','page');

   // Account (#2583): the person's face and name, their email from gtmworks, Change password into gtmworks's own settings, and
   // Delete account, which asks first. Switch accounts: who is signed in, the Companies to switch to, Add another account and
   // Log out of all accounts. Drawn as the reference draws them, in this language and theme.
   await personal.getByRole('link',{name:t.accountTab,exact:true}).click();
   await expect(personal.getByRole('link',{name:t.accountTab,exact:true})).toHaveAttribute('aria-current','page');
   await expect(inner.getByRole('heading',{level:1,name:t.accountTab})).toBeVisible();
   await expect(inner.locator('#account-email')).toHaveText('manager@example.com');
   await expect(inner.locator('.prof-banner .who strong')).not.toBeEmpty();
   const change=inner.getByRole('link',{name:t.changePassword});
   await expect(change).toHaveAttribute('href','/c/rs-learning/settings?section=account');
   await expect(change).toHaveAttribute('target','_top');
   await expect(inner.getByRole('button',{name:t.deleteAccount})).toHaveCSS('background-color',theme==='light'?'rgb(201, 55, 44)':'rgb(248, 113, 104)');
   await expect(inner.locator('#account-delete-dialog')).toBeHidden();
   await page.screenshot({path:test.info().outputPath(`account-account-${language}-${theme}.png`)});
   await inner.getByRole('button',{name:t.deleteAccount}).click();
   await expect(inner.getByRole('dialog')).toBeVisible();
   await expect(inner.getByText(t.deleteAccountSure)).toBeVisible();
   await page.screenshot({path:test.info().outputPath(`account-delete-${language}-${theme}.png`)});
   await inner.getByRole('button',{name:t.cancel}).click();
   await expect(inner.getByRole('dialog')).toBeHidden();
   await personal.getByRole('link',{name:t.switchTab,exact:true}).click();
   await expect(personal.getByRole('link',{name:t.switchTab,exact:true})).toHaveAttribute('aria-current','page');
   await expect(inner.getByRole('heading',{level:1,name:t.switchTab})).toBeVisible();
   await expect(inner.locator('#switch-email')).toHaveText('manager@example.com');
   await expect(inner.locator('#switch-companies .sw-company')).toHaveText(['RS Learning']);
   await expect(inner.locator('#switch-companies .sw-company')).toHaveAttribute('aria-current','true');
   await expect(inner.getByRole('button',{name:t.switchAdd})).toBeVisible();
   await expect(inner.getByRole('button',{name:t.switchLogoutAll})).toBeVisible();
   await page.screenshot({path:test.info().outputPath(`account-switch-${language}-${theme}.png`)});

   // Help: the getting-started guide, and Contact support, which opens gtmworks's own place to ask in a new tab.
   await personal.getByRole('link',{name:t.helpTab}).click();
   await expect(inner.getByRole('heading',{level:1,name:t.helpTab})).toBeVisible();
   // The reference's three rows: the guide (Continue goes to the boards), the shortcuts (their button opens the dialog) and support.
   await expect(inner.locator('.help-row')).toHaveCount(3);
   await expect(inner.getByText(t.helpGuideTitle)).toBeVisible();
   await expect(inner.getByRole('link',{name:t.continue})).toHaveAttribute('href','./');
   await inner.locator('#help-shortcuts').click();
   await expect(inner.getByRole('dialog')).toBeVisible();
   await page.keyboard.press('Escape');
   const support=inner.getByRole('link',{name:t.helpSupport});
   await expect(support).toHaveAttribute('href','/support');
   // A body past the route's own limit is refused before it is held whole.
   const huge=await page.request.put('/api/profile',{headers:{'Content-Type':'application/json'},data:JSON.stringify({person:'x',bio:'a'.repeat(20000)})});
   expect(huge.status()).toBe(413);
   const sent=await page.request.get('/support',{maxRedirects:0});
   expect(sent.status()).toBe(307);
   expect(sent.headers().location).toMatch(/\/issues\/new$/);
   await expect(support).toHaveAttribute('target','_blank');
   await expect(support).toHaveAttribute('rel',/noopener/);
   await page.screenshot({path:test.info().outputPath(`account-help-${language}-${theme}.png`)});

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
   query(`update public.people set language='en',theme='device' where id='${manager}'`);
   await context.close();
  }
 });
}

// #2583: Account and Switch accounts on gtmworks's own routes. Each case signs in as a seeded person whose standing it
// needs; the last, which erases a person, runs after the others.
const scalar=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-tAc',sql],{encoding:'utf8'}).trim();
const reviewer='20000000-0000-0000-0000-000000000003', multi='20000000-0000-0000-0000-000000000005';
const seededPassword='local-seed-password';
const rsLearning='10000000-0000-0000-0000-000000000001';
/** The Plan board's tables whose rows are a person's own (#2086), as the Add-on erases them (store/erase.mjs). */
const ownTables=['person_settings','saved_searches','company_views','focus_blocks','push_subscriptions','email_settings','board_emails','notifications',
 'board_stars','board_views','card_views','calendar_links','list_watchers','board_watchers','card_watchers','join_requests','copy_requests'] as const;
/** A row of each of a person's own tables in RS Learning, about the board, list and card given. */
const ownRows=(person:string,tag:string,{board,list,card,elsewhere}:{board:string,list:string,card:string,elsewhere:string})=>`
 insert into plan_board.person_settings(company_id,person_id) values ('${rsLearning}','${person}') on conflict do nothing;
 insert into plan_board.saved_searches(company_id,person_id,query,words) values ('${rsLearning}','${person}','is:open','Open ${tag}');
 insert into plan_board.company_views(company_id,person_id) values ('${rsLearning}','${person}') on conflict do nothing;
 insert into plan_board.focus_blocks(company_id,person_id,title,starts_at,ends_at) values ('${rsLearning}','${person}','Focus',now(),now()+interval '1 hour');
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
const ownCounts=(person:string)=>Object.fromEntries(ownTables.map(table=>[table,Number(scalar(`select count(*) from plan_board.${table} where person_id='${person}'`))]));

test('Change password opens gtmworks\'s own password setting, and the new password signs the person in (#2583)',async({browser})=>{
 test.setTimeout(120_000);
 const context=await browser.newContext({viewport:{width:1440,height:741}});
 const page=await context.newPage();
 try {
  await signIn(page,'reviewer@example.com',`${frame}/account`);
  await inside(page).getByRole('link',{name:catalogues.en.changePassword}).click();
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
  await expect(second).toHaveURL(/\/c\/rs-learning\/plan\/account$/);
  await other.close();
 } finally {
  query(`update auth.users set encrypted_password=extensions.crypt('${seededPassword}',extensions.gen_salt('bf')) where id='${reviewer}'`);
  await context.close();
 }
});

test('Switch accounts opens the Company picked, Add another account signs this browser out alone, and Log out of all accounts signs a second browser out (#2583)',async({browser})=>{
 test.setTimeout(180_000);
 const first=await browser.newContext({viewport:{width:1440,height:741}}), second=await browser.newContext();
 const page=await first.newPage(), other=await second.newPage();
 // Aleem has no Plan board in the seed, so it is turned on for the click to land on one.
 const aleem='10000000-0000-0000-0000-000000000003';
 const aleemHad=scalar(`select count(*) from public.company_addons where company_id='${aleem}' and addon='plan-board'`)!=='0';
 query(`insert into public.company_addons(company_id,addon,turned_on,changed_by) values('${aleem}','plan-board',true,'${omar}') on conflict (company_id,addon) do update set turned_on=true`);
 try {
  await signIn(other,'omar@example.com',frame);
  await signIn(page,'omar@example.com',`${frame}/switch`);
  const inner=inside(page);
  // Every Company the person belongs to, the one they are on marked, each opening that Company's Plan board.
  await expect(inner.locator('#switch-email')).toHaveText('omar@example.com');
  await expect(inner.locator('#switch-companies .sw-company')).toHaveText(['Aleem','R&S Consultations','RS Learning']);
  await expect(inner.locator('#switch-companies .sw-company[aria-current]')).toHaveText('RS Learning');
  await inner.getByRole('link',{name:'Aleem'}).click();
  await expect(page).toHaveURL(/\/c\/aleem\/plan/);
  await expect(inside(page).locator('body')).toBeVisible();
  await expect(page.getByText(/not found|404/i)).toHaveCount(0);
  // Add another account signs this browser out and opens gtmworks's sign-in; the second browser's session is not touched.
  await page.goto(`${frame}/switch`);
  await inner.getByRole('button',{name:catalogues.en.switchAdd}).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.goto(frame);
  await expect(page).toHaveURL(/\/sign-in/);
  await other.goto(frame);
  await expect(other).not.toHaveURL(/\/sign-in/);
  // Log out of all accounts ends every session of the person: the second browser is signed out on its next request.
  await signIn(page,'omar@example.com',`${frame}/switch`);
  await inner.getByRole('button',{name:catalogues.en.switchLogoutAll}).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await other.goto(frame);
  await expect(other).toHaveURL(/\/sign-in/);
  // Both routes answer a signed-out caller with 401 and read nothing.
  expect((await other.request.get('/api/account')).status()).toBe(401);
  expect((await other.request.delete('/api/account')).status()).toBe(401);
  expect((await other.request.post('/api/account/sign-out',{data:{all:true}})).status()).toBe(401);
 } finally {
  if(!aleemHad) query(`delete from public.company_addons where company_id='${aleem}' and addon='plan-board'`);
  await first.close(); await second.close();
 }
});

test('Delete account refuses a Company\'s last Administrator with the reason, and erases a Contributor as a Member\'s removal does (#2583)',async({browser})=>{
 test.setTimeout(180_000);
 const words=catalogues.en;
 const owner=await browser.newContext({viewport:{width:1440,height:741}});
 const page=await owner.newPage();
 try {
  // Omar alone administers all three Companies: the dialog says so, naming them, and nothing is deleted.
  await signIn(page,'omar@example.com',`${frame}/account`);
  const inner=inside(page);
  await expect(inner.locator('#account-email')).toHaveText('omar@example.com');
  await inner.getByRole('button',{name:words.deleteAccount}).click();
  await inner.getByRole('dialog').getByRole('button',{name:words.deleteAccount}).click();
  await expect(inner.getByRole('alert').filter({hasText:'Aleem, R&S Consultations, RS Learning'})).toHaveText(words.deleteAccountLastOwner.replace('{0}','Aleem, R&S Consultations, RS Learning'));
  expect(scalar(`select count(*) from public.members where person_id='${omar}' and removed_at is null`)).toBe('3');
  expect(scalar(`select banned_until is null from auth.users where id='${omar}'`)).toBe('t');
  await expect(inner.getByRole('dialog')).toBeVisible();
  await page.goto(frame);
  await expect(page).not.toHaveURL(/\/sign-in/);
 } finally { await owner.close(); }

 // The install's owner is refused too, though they are no Company's last Administrator: the line names the server command
 // that hands the install to another Administrator (#2685). Multi stands in for the owner here, and the seeded owner is put back.
 query(`update public.install_owner set person_id='${multi}'`);
 const holder=await browser.newContext({viewport:{width:1440,height:741}});
 try {
  const page=await holder.newPage();
  await signIn(page,'multi@example.com',`${frame}/account`);
  const inner=inside(page);
  await inner.getByRole('button',{name:words.deleteAccount}).click();
  await inner.getByRole('dialog').getByRole('button',{name:words.deleteAccount}).click();
  await expect(inner.getByRole('alert')).toHaveText(words.deleteAccountInstallOwner);
  await expect(inner.getByRole('alert')).toContainText('gtmworks install-owner --email');
  expect(scalar(`select count(*) from public.members where person_id='${multi}' and removed_at is null`)).toBe('2');
  expect(scalar(`select banned_until is null from auth.users where id='${multi}'`)).toBe('t');
 } finally { query(`update public.install_owner set person_id='${omar}'`); await holder.close(); }

 // A Contributor of two Companies deletes their account: every membership is removed, their sign-in is closed, every session
 // of theirs ends (a second browser too), and their username and bio are let go.
 query(`update public.people set username='multi_one',bio='In two Companies' where id='${multi}'`);
 const mine=await browser.newContext({viewport:{width:1440,height:741}}), elsewhere=await browser.newContext();
 const person=await mine.newPage(), second=await elsewhere.newPage();
 try {
  await signIn(second,'multi@example.com','/c/aleem/home');
  await signIn(person,'multi@example.com',`${frame}/account`);
  // Their own Plan board rows (#2086), and the Manager's beside them; a shared board where they wrote a card and a comment
  // and mentioned the Manager; their Drawer, with a card.
  const plan=async(method:string,path:string,body?:unknown)=>(await call(person.request,method,path,body)).body;
  const board=(await plan('POST','boards',{name:'Shared work',visibility:'company'})).id as string;
  const elsewhere=(await plan('POST','boards',{name:'Elsewhere',visibility:'company'})).id as string;
  const list=(await plan('POST',`boards/${board}/lists`,{name:'Ideas'})).id as string;
  const card=(await plan('POST',`lists/${list}/cards`,{name:'Written by them'})).id as string;
  expect((await call(person.request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  expect((await call(person.request,'POST',`cards/${card}/comments`,{body:`Over to [@مدير](mention:${manager})`})).status).toBe(201);
  const drawer=await plan('GET','me/drawer');
  expect((await call(person.request,'POST',`lists/${drawer.list}/cards`,{name:'Mine alone'})).status).toBe(201);
  const about={board,list,card,elsewhere};
  // Their own rows in Aleem too, a Company of theirs with no board: erased there as well.
  const aleem='10000000-0000-0000-0000-000000000003';
  query(`insert into plan_board.saved_searches(company_id,person_id,query,words) values ('${aleem}','${multi}','is:open','Open in Aleem');
   insert into plan_board.person_settings(company_id,person_id) values ('${aleem}','${multi}') on conflict do nothing;
   insert into plan_board.sticker_uploads(company_id,person_id,file,type) values ('${rsLearning}','${multi}',gen_random_uuid(),'image/png');`);
  // An AI act each asked on the shared card, the person's still offered to them with its cover (#1385).
  const actOf=(who:string)=>scalar(`with run as (insert into public.plan_board_acts(company_id,board_id,card_id,act,person_id) values ('${rsLearning}','${board}','${card}','cover','${who}') returning id)
   insert into plan_board.agent_acts(id,company_id,board_id,card_id,person_id,act,suggestion,suggestion_file,suggestion_type,suggestion_size,suggested_at)
   select id,'${rsLearning}','${board}','${card}','${who}','cover','{"words":"A cover"}',gen_random_uuid(),'image/png',1,now() from run`);
  actOf(multi);
  actOf(manager);
  expect(scalar(`select count(*) from plan_board.boards where company_id='${aleem}'`)).toBe('0');
  query(ownRows(multi,'multione',about)+ownRows(manager,'managerone',about)+
   `insert into plan_board.notifications(company_id,person_id,board_id,card_id,kind,actor_id) values ('${rsLearning}','${multi}','${board}','${card}','commented','${manager}'),('${rsLearning}','${manager}','${board}','${card}','commented','${multi}');`);
  const managers=ownCounts(manager);
  expect(Object.entries(ownCounts(multi)).filter(([,n])=>n===0)).toEqual([]);
  expect(Object.entries(managers).filter(([,n])=>n===0)).toEqual([]);
  const inner=inside(person);
  await expect(inner.locator('#account-email')).toHaveText('multi@example.com');
  await inner.getByRole('button',{name:words.deleteAccount}).click();
  await inner.getByRole('dialog').getByRole('button',{name:words.deleteAccount}).click();
  await expect(person).toHaveURL(/\/sign-in/);
  expect(scalar(`select count(*) from public.members where person_id='${multi}' and removed_at is null`)).toBe('0');
  expect(scalar(`select count(*) from public.members where person_id='${multi}' and removed_at is not null`)).toBe('2');
  expect(scalar(`select (username is null and bio is null) from public.people where id='${multi}'`)).toBe('t');
  expect(scalar(`select banned_until is not null from auth.users where id='${multi}'`)).toBe('t');
  await second.goto('/c/aleem/home');
  await expect(second).toHaveURL(/\/sign-in/);
  // The same email and password open nothing now.
  const config=await (await person.request.get('/api/config')).json();
  const again=await person.request.post(`${config.url}/auth/v1/token?grant_type=password`,{headers:{apikey:config.anonKey,'content-type':'application/json'},data:{email:'multi@example.com',password:seededPassword}});
  expect(again.status()).toBe(400);
  expect((await again.json()).error_code).toBe('user_banned');
  // The Plan board Add-on erases their own rows in every Company within seconds (#2086), their Drawer with them; the
  // Manager's stay, and so do the card and the comment they wrote on the shared board.
  await expect.poll(()=>scalar(`select erased_at is not null from public.addon_person_erasures where person_id='${multi}' and addon='plan-board'`),{timeout:20000}).toBe('t');
  expect(ownCounts(multi)).toEqual(Object.fromEntries(ownTables.map(table=>[table,0])));
  expect(scalar(`select count(*) from plan_board.saved_searches where company_id='${aleem}' and person_id='${multi}'`)).toBe('0');
  // A sticker they uploaded and placed on no card goes too, its file listed for the worker.
  expect(scalar(`select count(*) from plan_board.sticker_uploads where person_id='${multi}'`)).toBe('0');
  // So do the AI acts they asked, the Run's row and the act's (the act's row lists its cover for the worker as it goes,
  // 0024_agent_acts.sql); the Manager's stays.
  expect(scalar(`select count(*) from public.plan_board_acts where person_id='${multi}'`)).toBe('0');
  expect(scalar(`select count(*) from plan_board.agent_acts where person_id='${multi}'`)).toBe('0');
  expect(scalar(`select count(*) from plan_board.agent_acts where person_id='${manager}'`)).toBe('1');
  expect(ownCounts(manager)).toEqual(managers);
  expect(scalar(`select count(*) from plan_board.boards where drawer_of='${multi}'`)).toBe('0');
  expect(scalar(`select count(*) from plan_board.cards where name='Mine alone'`)).toBe('0');
  expect(scalar(`select count(*) from plan_board.cards where id='${card}'`)).toBe('1');
  expect(scalar(`select count(*) from plan_board.comments where card_id='${card}' and person_id='${multi}'`)).toBe('1');
  expect(scalar(`select count(*) from plan_board.boards where id in ('${board}','${elsewhere}')`)).toBe('2');
 } finally { await mine.close(); await elsewhere.close(); }
});
