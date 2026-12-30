import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import type { Browser, Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import { portOf, updateHostOf } from './lane.mjs';
import { signIn } from './sign-in';
// The version this Add-on is at, and later ones: read from its manifest, so raising it moves them all.
const [major,minor]=(JSON.parse(readFileSync('addons/plan-board/package.json','utf8')).version as string).split('.').map(Number);
const planVersion=(by:number)=>`${major}.${minor+by}.0`;

// #1367 (spec #1365, ADR 0045 item 3): an Administrator installs, removes and updates the Plan board Add-on from the
// Add-ons page of their Company's settings. The page offers gtmworks's official catalogue only; an install the server
// must carry out is a request the updater on the host takes (here played by writing what `gtmworks updater` writes, as
// postgres: scripts/get.sh), and the page follows it until it says how it ended. On an install that already runs it,
// another Company's install only turns it on. Removing keeps every board; deleting them is its own confirmed act, in the
// Activity log. Only an Administrator sees the page; the Plan board's entry shows only while it is on.
//
// The seed has the Add-on installed on the local install (scripts/web.sh runs it) and on for RS Learning only.
const aleem='10000000-0000-0000-0000-000000000003', rsLearning='10000000-0000-0000-0000-000000000001';
const consultations='10000000-0000-0000-0000-000000000002';
const omar='20000000-0000-0000-0000-000000000001';
/** The Add-on's store (addons/plan-board/db.mjs), as the Add-on runs it: its own role's connection to the lane's database. */
const storeAt=async()=>(await import(pathToFileURL(resolve('addons/plan-board/db.mjs')).href) as typeof import('../addons/plan-board/db.mjs'))
 .boardStore(`postgresql://plan_board:plan-board-local@127.0.0.1:${portOf('db')}/postgres`);
const addonsPage='/c/aleem/settings?section=addons';

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path:string) {
 const context=await browser.newContext();
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page};
}
// The Add-on's entry in the side panel, by that panel's own name: the strip of open tabs is a navigation too, and a board's tab
// there is called "Plan board" until the board's name is read (app/chat-tabs.tsx), so a board opened earlier matched as well (#5274).
const chatsPanel=(page:Page)=>page.getByRole('navigation',{name:'Chats',exact:true});
const planEntry=(page:Page,name='Plan board')=>chatsPanel(page).getByRole('link',{name,exact:true});
// A line of the Activity log, in the page itself: its rows are streamed after its head, and for a moment the streamed copy, hidden
// at the end of the document, stands beside the rows drawn from it (#5274).
const logLine=(page:Page,words:string)=>page.getByRole('main').getByText(words);
const item=(page:Page)=>page.locator('#addon-plan-board');
// Settings are a page of the frame with no context panel (#3812), and the Add-on's entry is in that panel: it is read
// once Settings are left by the rail, with no reload.
const leaveSettings=async(page:Page)=>{
 await page.locator('.shell-rail [data-place="chats"]').click();
 await expect(page.getByRole('main',{name:'Settings'})).toHaveCount(0);
};

test('on an install that already runs it, an Administrator installs the Plan board for their Company at once, with no pull, and it appears in the navigation',async({browser})=>{
 const {context,page}=await signedIn(browser,'omar@example.com',addonsPage);
 try {
  await expect(page.getByRole('heading',{name:'Add-ons',exact:true})).toBeVisible();
  // The official catalogue: the Plan board, what it does and its version, off for this Company.
  await expect(page.locator('#addon-plan-board-version')).toHaveText(`Version ${planVersion(0)}`);
  await expect(item(page)).toContainText('Plan board');
  await expect(item(page)).toContainText('Boards where your team organises its content and work, in lists of cards.');
  await expect(page.locator('#addon-plan-board-on')).toHaveText('Not installed for this company');
  await expect(planEntry(page)).toHaveCount(0);
  await page.screenshot({path:test.info().outputPath('addons-before.png')});
  await page.locator('#addon-plan-board-install').click();
  await expect(page.locator('#addon-plan-board-on')).toHaveText('On for this company');
  // No request waits for the updater: the server already runs it.
  expect(await laneRunAsync(`select state from public.install_addons where addon='plan-board'`)).toBe('idle');
  await leaveSettings(page);
  await expect(planEntry(page)).toBeVisible();
  await page.screenshot({path:test.info().outputPath('addons-installed.png')});
  // The Company's Plan board opens, and a board made there is kept in the Add-on's own schema.
  await page.goto('/c/aleem/plan');
  const inside=page.frameLocator('iframe');
  await inside.locator('#create-board-button').click();
  await inside.getByLabel('Board title').fill('Launch week');
  await inside.locator('form button.btn-primary',{hasText:'Create'}).click();
  await expect(inside.getByRole('heading',{name:'Launch week'})).toBeVisible();
  await expect(page).toHaveURL(/\/c\/aleem\/plan\/b\/[0-9a-f-]{36}$/);
  expect(await laneRunAsync(`select name from plan_board.boards where company_id='${aleem}'`)).toBe('Launch week');
  await page.goto('/c/aleem/log');
  await expect(logLine(page,'installed the add-on Plan board')).toBeVisible();
 } finally { await context.close(); }
});

test('removing it turns it off for the Company and keeps every board: its entry, its page and its open socket go, and installing again shows them as they were',async({browser})=>{
 // Its own start, so it stands alone (#5274): the Add-on on for the Company, with one board, whatever the test before left.
 await laneRunAsync(`insert into public.company_addons(company_id,addon,turned_on,changed_by) values('${aleem}','plan-board',true,'${omar}')
  on conflict(company_id,addon) do update set turned_on=true`);
 await laneRunAsync(`delete from plan_board.boards where company_id='${aleem}'`);
 await laneRunAsync(`insert into plan_board.boards(company_id,name,made_by) values('${aleem}','Launch week','${omar}')`);
 const {context,page}=await signedIn(browser,'omar@example.com','/c/aleem/plan');
 try {
  // An open board's socket closes within five seconds of the Add-on removed for the Company.
  // From the Company's boards (Home also lists it among the recently viewed, #1395). The board's own socket: every page's bell opens /live alone too (#1377), and the list page's may still be opening
  // when the board's page replaces it.
  const opened=page.waitForEvent('websocket',socket=>socket.url().includes('/c/aleem/plan/addon/live?board='));
  await page.frameLocator('iframe').locator('ul.boards').getByRole('link',{name:'Open Launch week'}).click();
  const socket=await opened;
  await expect(page.frameLocator('iframe').locator('#live')).toHaveText('Live');
  const closed=new Promise(resolve=>socket.on('close',resolve));
  const other=await context.newPage();
  await other.goto(addonsPage);
  await other.locator('#addon-plan-board-remove').click();
  await other.locator('#addon-plan-board-remove-go').click();
  const removedAt=Date.now();
  await expect(other.locator('#addon-plan-board-on')).toHaveText('Not installed for this company');
  await expect(other.locator('#addon-plan-board-kept')).toHaveText('Removing it keeps its data: installing it again brings everything back as it was.');
  await closed;
  expect(Date.now()-removedAt).toBeLessThan(5000);
  await leaveSettings(other);
  await expect(other.locator('.sidebar').getByRole('link',{name:'New chat',exact:true})).toBeVisible();
  await expect(chatsPanel(other)).toBeVisible();
  await expect(planEntry(other)).toHaveCount(0);
  // The page and the Add-on behind the gate are the missing page now.
  expect((await other.goto('/c/aleem/plan'))?.status()).toBe(404);
  expect((await other.request.get('/c/aleem/plan/addon/api/boards')).status()).toBe(404);
  // The board is kept.
  expect(await laneRunAsync(`select name from plan_board.boards where company_id='${aleem}'`)).toBe('Launch week');
  // Installed again, it shows the board as it was.
  await other.goto(addonsPage);
  await other.locator('#addon-plan-board-install').click();
  await expect(other.locator('#addon-plan-board-on')).toHaveText('On for this company');
  await leaveSettings(other);
  await expect(planEntry(other)).toBeVisible();
  await other.goto('/c/aleem/plan');
  await expect(other.frameLocator('iframe').locator('ul.boards').getByRole('link',{name:'Open Launch week'})).toBeVisible();
  await other.goto('/c/aleem/log');
  await expect(logLine(other,'removed the add-on Plan board')).toBeVisible();
 } finally { await context.close(); }
});

test('deleting the Company\'s Plan board data is its own act, confirmed with the Company\'s name typed again, and written in the Activity log',async({browser})=>{
 const {context,page}=await signedIn(browser,'omar@example.com',addonsPage);
 try {
  // While it is on there is nothing to delete: only a removed Add-on offers it.
  await expect(page.locator('#addon-plan-board-delete')).toHaveCount(0);
  await page.locator('#addon-plan-board-remove').click();
  await page.locator('#addon-plan-board-remove-go').click();
  await page.locator('#addon-plan-board-delete').click();
  const go=page.locator('#addon-plan-board-delete-go');
  await expect(page.getByText('Deletes this add-on’s data for this Company for good. It can’t be recovered.')).toBeVisible();
  await page.getByLabel('Type Aleem to confirm').fill('aleem');
  await expect(go).toBeDisabled();
  await page.getByLabel('Type Aleem to confirm').fill('Aleem');
  await page.screenshot({path:test.info().outputPath('addons-delete.png')});
  // Another Company's boards stay.
  await laneRunAsync(`insert into plan_board.boards(company_id,name,made_by) values('${rsLearning}','RS plan','${omar}')`);
  // The database lists a Company with a board for the reminders' loop, whatever made the board (#1372).
  expect(await laneRunAsync(`select count(*) from plan_board.companies where company_id='${rsLearning}'`)).toBe('1');
  // A person's own choice on this Company's boards (#1372) made before the request goes with them; one made after it,
  // like a board made after it (the Add-on installed again meanwhile), stays.
  const later='20000000-0000-0000-0000-000000000003';
  await laneRunAsync(`insert into plan_board.person_settings(company_id,person_id,colour_blind) values('${aleem}','${omar}',true)`);
  await laneRunAsync(`insert into plan_board.person_settings(company_id,person_id,colour_blind,set_at) values('${aleem}','${later}',true,now()+interval '1 hour')`);
  await laneRunAsync(`insert into plan_board.boards(company_id,name,made_by,made_at) values('${aleem}','Made later','${omar}',now()+interval '1 hour')`);
  await go.click();
  // gtmworks records it, and the Add-on deletes its own rows within a few seconds; the page reads it again until then.
  await expect(page.locator('#addon-plan-board-deleted')).toHaveText('Its data for this company is deleted.',{timeout:15000});
  expect(await laneRunAsync(`select name from plan_board.boards where company_id='${aleem}'`)).toBe('Made later');
  expect(await laneRunAsync(`select boards from public.addon_erasures where company_id='${aleem}'`)).toBe('1');
  expect(await laneRunAsync(`select person_id from plan_board.person_settings where company_id='${aleem}'`)).toBe(later);
  expect(await laneRunAsync(`select count(*) from plan_board.companies where company_id='${aleem}'`)).toBe('1');
  await laneRunAsync(`delete from plan_board.boards where company_id='${aleem}'`);
  await laneRunAsync(`delete from plan_board.person_settings where company_id='${aleem}'`);
  await page.goto('/c/aleem/log');
  await expect(logLine(page,'deleted the data of the add-on Plan board')).toBeVisible();
  await page.goto(addonsPage);
  await page.locator('#addon-plan-board-install').click();
  // Installed once the page says so: leaving before then can leave the Plan board off (#1887).
  await expect(page.locator('#addon-plan-board-on')).toHaveText('On for this company');
  await page.goto('/c/aleem/plan');
  // An empty workspace shows Trello's Create new board tile and no board tile (the plain "No Plan boards yet." is for a person who cannot make one).
  await expect(page.frameLocator('iframe').locator('#create-board-button')).toBeVisible();
  await expect(page.frameLocator('iframe').locator('ul.boards .btile-link')).toHaveCount(0);
  expect(await laneRunAsync(`select count(*) from plan_board.boards where company_id='${rsLearning}'`)).toBe('1');
 } finally { await context.close(); }
});

test('the first install on a server is a request the updater carries out, and the page follows it until it is ready; after a start that failed, Try again asks the updater again',async({browser})=>{
 // The install as it was before any Company installed the Add-on: no version on the server.
 await laneRunAsync(`delete from public.company_addons where company_id='${aleem}'; update public.install_addons set version=null, state='idle'`);
 const {context,page}=await signedIn(browser,'omar@example.com',addonsPage);
 try {
  await page.locator('#addon-plan-board-install').click();
  await expect(page.locator('#addon-plan-board-progress')).toHaveText('Waiting for the server to install it. This can take a minute.');
  expect(await laneRunAsync(`select state||' '||(requested_by='${omar}') from public.install_addons where addon='plan-board'`)).toBe('requested true');
  // The test app is a release (scripts/web.sh), whose updater carries the request out: no command to run on the server.
  await expect(page.locator('#addon-plan-board-by-source')).toHaveCount(0);
  await expect(planEntry(page)).toHaveCount(0);
  // The updater takes it, then writes how it ended.
  await laneRunAsync(`update public.install_addons set state='working', changed_at=now()`);
  await expect(page.locator('#addon-plan-board-progress')).toHaveText('Installing on the server…');
  await page.screenshot({path:test.info().outputPath('addons-installing.png')});
  await laneRunAsync(`update public.install_addons set state='done', version='${planVersion(0)}', changed_at=now()`);
  await expect(page.locator('#addon-plan-board-on')).toHaveText('On for this company');
  // No check answers here (nothing listens at the lane's update source), so the version stands alone, with no Update
  // (#4535).
  await expect(page.locator('#addon-plan-board-version')).toHaveText(`Version ${planVersion(0)}`);
  await expect(page.locator('#addon-plan-board-update')).toHaveCount(0);
  // A start that failed is said plainly, and the Administrator asks the updater again.
  await laneRunAsync(`update public.install_addons set state='failed', changed_at=now()`);
  await page.reload();
  await expect(page.locator('#addon-plan-board-progress')).toHaveText('The server could not finish. Try again, or ask whoever runs your server.');
  await page.screenshot({path:test.info().outputPath('addons-failed.png')});
  await page.getByRole('button',{name:'Try again',exact:true}).click();
  // The updater answers a request once it is recorded: written before, the request's own write puts it back to waiting
  // (#1950).
  await expect(page.locator('#addon-plan-board-progress')).toHaveText('Waiting for the server to update it.');
  expect(await laneRunAsync(`select state from public.install_addons where addon='plan-board'`)).toBe('requested');
  // The same version runs again: that says it runs, never that it is the newest (#4535).
  await laneRunAsync(`update public.install_addons set state='current', changed_at=now()`);
  await expect(page.locator('#addon-plan-board-progress')).toHaveText(`Version ${planVersion(0)} is installed and running.`);
  await expect(page.locator('#addon-plan-board-version')).toHaveText(`Version ${planVersion(0)}`);
  // Installed, its entry is in the context panel once Settings are left.
  await leaveSettings(page);
  await expect(planEntry(page)).toBeVisible();
 } finally { await context.close(); }
});

test('only an Administrator sees the Add-ons page, and the Plan board\'s entry shows only for a Company it is on for',async({browser})=>{
 await laneRunAsync(`update public.install_addons set state='idle'; update public.company_addons set turned_on=false where company_id='${aleem}'`);
 for(const email of ['manager@example.com','viewer@example.com']) {
  const {context,page}=await signedIn(browser,email,'/c/rs-learning/settings?section=addons');
  try {
   await expect(page.getByRole('heading',{name:'Add-ons',exact:true})).toHaveCount(0);
   await expect(page.getByRole('link',{name:'Add-ons'})).toHaveCount(0);
   // On for RS Learning: every Member has the entry, a Viewer too.
   await leaveSettings(page);
   await expect(planEntry(page)).toBeVisible();
  } finally { await context.close(); }
 }
 // multi@example.com is a Contributor of Aleem too, where it is off: no entry, and the page is missing.
 const {context,page}=await signedIn(browser,'multi@example.com','/c/aleem/chat');
 try {
  await expect(chatsPanel(page)).toBeVisible();
  await expect(planEntry(page)).toHaveCount(0);
  expect((await page.goto('/c/aleem/plan'))?.status()).toBe(404);
 } finally { await context.close(); }
});

// The gate keeps a socket only while the Add-on is on (lib/plan-board-gate.mjs): one asked for while it is off is refused.
test('a socket asked for while the Add-on is off for the Company is refused',async({browser})=>{
 await laneRunAsync(`update public.company_addons set turned_on=false where company_id='${aleem}'`);
 const {context,page}=await signedIn(browser,'omar@example.com','/c/aleem/chat');
 try {
  const cookies=(await context.cookies()).map(cookie=>`${cookie.name}=${cookie.value}`).join('; ');
  const origin=new URL(page.url()).origin;
  const status=await new Promise<number>(resolve=>{
   const socket=new WebSocket(`${origin.replace('http','ws')}/c/aleem/plan/addon/live`,{headers:{cookie:cookies,origin}});
   socket.on('unexpected-response',(_request,answer)=>resolve(answer.statusCode??0));
   socket.on('open',()=>{ socket.close(); resolve(101); });
   socket.on('error',()=>resolve(0));
  });
  expect(status).toBe(404);
 } finally { await context.close(); }
});

// The Add-on's own work too is for a Company it is on for alone (#1798): the poll called as the Add-on calls it records
// no reminder for a Company that is off, and records the same card's once it is on. Only the real database shows it.
test('the Add-on\'s own reminder poll records nothing for a Company the Plan board is off for, and records it once on',async()=>{
 // A Company that has never had the Plan board on: its board arrives while it is off, so only the poll's own question
 // can explain the reminder it does not record.
 await laneRunAsync(`insert into public.company_addons(company_id,addon,turned_on,changed_by) values('${consultations}','plan-board',false,'${omar}')
  on conflict (company_id,addon) do update set turned_on=false,changed_at=now()`);
 const board=await laneRunAsync(`insert into plan_board.boards(company_id,name,made_by) values('${consultations}','Quiet plan','${omar}') returning id`);
 const list=await laneRunAsync(`insert into plan_board.lists(company_id,board_id,name,position,created_by) values('${consultations}','${board}','Ideas',1,'${omar}') returning id`);
 const card=await laneRunAsync(`insert into plan_board.cards(company_id,board_id,list_id,name,position,created_by,due_at,reminder)
  values('${consultations}','${board}','${list}','Due soon',1,'${omar}',now()+interval '10 minutes',1440) returning id`);
 const store=await storeAt();
 try {
  // A day's reminder on a card due in ten minutes is due now: a poll calls it, while the Add-on is off for the Company.
  await store.remind();
  expect(await laneRunAsync(`select count(*) from plan_board.reminders where card_id='${card}'`)).toBe('0');
  // On again, the same poll records it.
  await laneRunAsync(`update public.company_addons set turned_on=true,changed_at=now() where company_id='${consultations}' and addon='plan-board'`);
  await store.remind();
  expect(await laneRunAsync(`select count(*) from plan_board.reminders where card_id='${card}'`)).toBe('1');
 } finally {
  await store.end();
  await laneRunAsync(`delete from plan_board.boards where id='${board}'`);
  await laneRunAsync(`delete from public.company_addons where company_id='${consultations}' and addon='plan-board'`);
 }
});

// #4535: Update showed with nothing to update to, and named no version. The lane's app is an old release (scripts/web.sh)
// that reads the newest one from the lane's own address, where this fake answers v9.9.9 with the Add-on it carries.
const published=(addon:()=>string)=>new Promise<Server>(done=>{
 const server=createServer((request,response)=>{
  const body=request.url==='/releases?per_page=100&page=1'?[{tag_name:'v9.9.9',published_at:new Date(Date.now()-2*86400000).toISOString()}]
   :request.url==='/v9.9.9/lib/whats-new.json'?JSON.parse(readFileSync('lib/whats-new.json','utf8'))
   :request.url==='/v9.9.9/addons/plan-board/package.json'?{version:addon()}:null;
  response.writeHead(body?200:404,{'content-type':'application/json'}).end(JSON.stringify(body));
 });
 server.listen(8643,updateHostOf(),()=>done(server));
});
test('with a newer Add-on published the row names both versions and Update opens the updates window; with none it is up to date with no Update',async({browser})=>{
 await laneRunAsync(`update public.install_addons set state='idle', version='${planVersion(0)}'; update public.company_addons set turned_on=true where company_id='${aleem}'`);
 // multi is an Administrator of Aleem, never the install owner.
 await laneRunAsync(`update public.members set role='owner' where company_id='${aleem}' and person_id='20000000-0000-0000-0000-000000000005'; update public.companies set work_mode='team' where id='${aleem}'`);
 let carries=planVersion(1);
 const source=await published(()=>carries);
 const {context,page}=await signedIn(browser,'omar@example.com',addonsPage);
 const version=page.locator('#addon-plan-board-version'), update=page.locator('#addon-plan-board-update');
 const pictures=async(name:string)=>{
  const size=page.viewportSize()!;
  await page.screenshot({path:test.info().outputPath(`${name}.png`)});
  await page.setViewportSize({width:390,height:844});
  await expect(version).toBeVisible();
  await page.screenshot({path:test.info().outputPath(`${name}-phone.png`)});
  await page.setViewportSize(size);
 };
 try {
  await expect(version).toHaveText(`Version ${planVersion(0)} → ${planVersion(1)}`);
  await pictures('addons-newer');
  await update.click();
  const window=page.getByRole('dialog',{name:'Updates'});
  await expect(window).toContainText('gtmworks v9.9.9 came out 2 days ago.');
  // Hidden until the next version, it still opens from the row.
  await window.getByRole('button',{name:'Hide until the next version'}).click();
  await expect(page.getByRole('button',{name:'Update ready (new)',exact:true})).toHaveCount(0);
  await page.reload();
  await update.click();
  await expect(window.getByRole('button',{name:'Update now'})).toBeVisible();
  await window.getByRole('button',{name:'Close'}).click();
  // No request was made of the updater: the Add-on comes with gtmworks.
  expect(await laneRunAsync(`select state from public.install_addons where addon='plan-board'`)).toBe('idle');

  const other=await signedIn(browser,'multi@example.com',addonsPage);
  try {
   await expect(other.page.locator('#addon-plan-board-version')).toHaveText(`Version ${planVersion(0)} → ${planVersion(1)}`);
   await expect(other.page.locator('#addon-plan-board-comes')).toHaveText('Comes with the gtmworks update, run by whoever runs your server.');
   await expect(other.page.locator('#addon-plan-board-update')).toHaveCount(0);
   expect((await other.page.request.get('/api/update')).status()).toBe(403);
   // The version is an Administrator's of the Company asked about: here a Company they are not one of.
   expect((await other.page.request.get(`/api/addon-update?company=${consultations}`)).status()).toBe(403);
  } finally { await other.context.close(); }

  // The update brought it: the version it went to is the one that runs, and nothing is newer.
  await laneRunAsync(`update public.install_addons set version='${planVersion(1)}' where addon='plan-board'`);
  await page.reload();
  await expect(version).toHaveText(`Version ${planVersion(1)} · Up to date`);
  await expect(update).toHaveCount(0);
  await pictures('addons-current');
  // A newer gtmworks with the same Add-on is not an update of the Add-on.
  carries=planVersion(0);
  await laneRunAsync(`update public.install_addons set version='${planVersion(0)}' where addon='plan-board'`);
  await page.reload();
  await expect(version).toHaveText(`Version ${planVersion(0)} · Up to date`);
  await expect(update).toHaveCount(0);
  await laneRunAsync(`update public.install_addons set state='failed', changed_at=now() where addon='plan-board'`);
  await page.reload();
  await expect(page.getByRole('button',{name:'Try again',exact:true})).toBeVisible();
  await expect(version).toHaveText(`Version ${planVersion(0)}`);
  await pictures('addons-failed');
 } finally {
  await laneRunAsync(`update public.install_addons set state='idle', version='${planVersion(0)}' where addon='plan-board'`);
  await context.close();
  await new Promise(resolve=>source.close(resolve));
 }
});
