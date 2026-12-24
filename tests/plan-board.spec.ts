import { test, expect, freshSeed, laneRunAsync as query, type BrowserContext } from './fresh-seed';
import type { Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { createServerClient } from '@supabase/ssr';
import WebSocket from 'ws';
import { planBoardHostOf } from './lane.mjs';
import { signIn } from './sign-in';
import { tabUntil } from './keyboard';

// #1366 (spec #1365, ADR 0045): the Plan board Add-on, a program of its own (addons/plan-board), opens inside gtmworks's
// frame behind its gate. A Member of the Company sees its page in gtmworks's frame, signed in as they already are; the
// address follows its pages; a key pressed there reaches it; anyone else, and anything that skips the gate, gets the
// missing page; its socket closes within five seconds of the person's Role, membership or session changing.
const company='10000000-0000-0000-0000-000000000001';
const viewer='20000000-0000-0000-0000-000000000004';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
// The line (spec #1365, story 11): every live connection closed within five seconds of the change.
const line=5000;

test.describe.configure({mode:'serial'});
// A board of RS Learning with three lists (#1367, #1368), in the Add-on's own schema, where the Add-on made its tables
// when it started; the Viewer and the Manager are its Members (#1370), the Viewer acting as an Observer while a Viewer.
const board='70000000-0000-4000-8000-000000000001';
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 await query(`insert into plan_board.boards(id,company_id,name,made_by) values('${board}','${company}','Content plan','20000000-0000-0000-0000-000000000001');
  insert into plan_board.lists(company_id,board_id,name,position,created_by) values ('${company}','${board}','Ideas',2^47,'${viewer}'),('${company}','${board}','Doing',2^47+16384,'${viewer}'),('${company}','${board}','Done',2^47+32768,'${viewer}');
  insert into plan_board.members(company_id,board_id,person_id,role,added_by) values ('${company}','${board}','${viewer}','member','20000000-0000-0000-0000-000000000001'),
   ('${company}','${board}','20000000-0000-0000-0000-000000000002','member','20000000-0000-0000-0000-000000000001');`);
});

const inside=(page:Page)=>page.frameLocator('iframe');
async function signedIn(browser:import('@playwright/test').Browser,email:string,path=frame,viewport?:{width:number,height:number}) {
 const context=await browser.newContext(viewport?{viewport}:{});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page};
}

test('a Member opens the Plan board inside gtmworks\'s frame, signed in as they are, and the address follows its pages',async({browser})=>{
 const {context,page}=await signedIn(browser,'viewer@example.com');
 try {
  await expect(page).toHaveURL(frame);
  // gtmworks's own frame: its sidebar and the page's top bar; the Add-on's page inside it, told who they are.
  await expect(page.getByRole('navigation').first()).toBeVisible();
  await expect(page.locator('header.topbar h1')).toHaveText('Plan board');
  await expect(inside(page).getByRole('heading',{name:'Plan boards'})).toBeVisible();
  await inside(page).getByRole('link',{name:'Content plan'}).click();
  await expect(inside(page).getByRole('heading',{name:'Content plan'})).toBeVisible();
  await expect(page).toHaveURL(`${frame}/b/${board}`);
  await expect(inside(page).getByText('Your role on this board: Observer')).toBeVisible();
  await expect(inside(page).locator('#live')).toHaveText('Live');
  // Back, forward and reload land on the same page.
  await page.goBack();
  await expect(inside(page).getByRole('heading',{name:'Plan boards'})).toBeVisible();
  await expect(page).toHaveURL(frame);
  await page.goForward();
  await expect(inside(page).getByRole('heading',{name:'Content plan'})).toBeVisible();
  await expect(page).toHaveURL(`${frame}/b/${board}`);
  await page.reload();
  await expect(inside(page).getByRole('heading',{name:'Content plan'})).toBeVisible();
  await expect(page).toHaveURL(`${frame}/b/${board}`);
  await page.screenshot({path:test.info().outputPath('plan-board-en.png')});
  // A shared link opens the same page for another Member, and after sign-in for one who was signed out.
  const other=await signedIn(browser,'manager@example.com',`${frame}/b/${board}`);
  try {
   await expect(other.page).toHaveURL(`${frame}/b/${board}`);
   await expect(inside(other.page).getByText('Your role on this board: Member')).toBeVisible();
  } finally { await other.context.close(); }
 } finally { await context.close(); }
});

for(const size of [{name:'desktop',viewport:{width:1280,height:800}},{name:'phone',viewport:{width:390,height:844}}]) {
 test(`keyboard focus reaches the Add-on's page and a key pressed there reaches it, at ${size.name} size`,async({browser})=>{
  const {context,page}=await signedIn(browser,'viewer@example.com',`${frame}/b/${board}`,size.viewport);
  try {
   await expect(inside(page).getByRole('heading',{name:'Content plan'})).toBeVisible();
   // Opened, focus is inside the page: the shortcut answers.
   await expect.poll(()=>page.evaluate(()=>document.activeElement?.tagName)).toBe('IFRAME');
   await page.keyboard.press('?');
   await expect(inside(page).getByRole('dialog',{name:'Keyboard shortcuts'})).toBeVisible();
   await page.keyboard.press('Escape');
   await expect(inside(page).getByRole('dialog',{name:'Keyboard shortcuts'})).toBeHidden();
   // From gtmworks's frame, Tab reaches the page and its links.
   // gtmworks's top bar: a board's own head is the Work page's head row at either size (#3702, #3798), and gtmworks's head
   // row is not drawn over it, so the bar above it is where the person clicks: the shell's bar on a computer, the phone's
   // top bar (on its title, clear of its menu button) on a phone.
   const bar=size.name==='desktop'?page.locator('header.shell-top'):page.locator('header.m-top .m-title');
   await expect(bar).toBeVisible();
   await bar.click({position:{x:2,y:2}});
   await expect.poll(()=>page.evaluate(()=>document.activeElement?.tagName)).not.toBe('IFRAME');
   await tabUntil(page,async()=>await page.evaluate(()=>document.activeElement?.tagName)==='IFRAME','the Plan board\'s frame');
   await expect.poll(()=>page.evaluate(()=>document.activeElement?.tagName)).toBe('IFRAME');
   // Inside the Work page a board draws no top bar of its own (#3702): gtmworks's head and its one search box stand for
   // it. The page's first stop is its head's: the Work page's Plan tab, at either size, since on a phone too the board's
   // head holds the Work tabs (#3798).
   await expect(inside(page).locator('.top-bar')).toBeHidden();
   await expect(inside(page).getByRole('navigation',{name:'Work'}).getByRole('link',{name:'Plan'})).toBeFocused();
   await page.keyboard.press('Tab');
   expect(await page.evaluate(()=>document.activeElement?.tagName)).toBe('IFRAME');
   await page.keyboard.press('?');
   await expect(inside(page).getByRole('dialog',{name:'Keyboard shortcuts'})).toBeVisible();
  } finally { await context.close(); }
 });
}

// Whether an upgrade to a socket opens (101), or the status it was refused with.
function upgrade(url:string,cookie=''):Promise<number> {
 return new Promise(resolve=>{
  const asked=httpRequest(url,{headers:{Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Version':'13','Sec-WebSocket-Key':randomBytes(16).toString('base64'),origin:new URL(test.info().project.use.baseURL!).origin,...(cookie?{cookie}:{})}});
  asked.on('upgrade',(_answer,socket)=>{ socket.destroy(); resolve(101); });
  asked.on('response',answer=>{ answer.resume(); resolve(answer.statusCode??0); });
  asked.on('error',()=>resolve(0));
  asked.end();
 });
}
const cookieOf=async(context:BrowserContext)=>(await context.cookies()).map(({name,value})=>`${name}=${value}`).join('; ');

test('a Member of another Company, a signed-out person and a request that skips the gate each get the missing page, on a page, an API route and a socket',async({browser,request})=>{
 const origin=new URL(test.info().project.use.baseURL!).origin;
 // viewer@ is a Member of RS Learning only.
 const {context,page}=await signedIn(browser,'viewer@example.com');
 try {
  const cookie=await cookieOf(context);
  const elsewhere='/c/rs-consultations/plan';
  expect((await page.goto(elsewhere))?.status()).toBe(404);
  for(const path of [`${elsewhere}/addon`,`${elsewhere}/addon/b/${board}`,`${elsewhere}/addon/api/me`]) {
   const answer=await context.request.get(path,{maxRedirects:0});
   expect([answer.status(),await answer.text()],path).toEqual([404,'Not found']);
  }
  expect(await upgrade(`${origin}${elsewhere}/addon/live`,cookie)).toBe(404);
  expect(await upgrade(`${origin}${elsewhere}/addon/live?board=${board}`,cookie)).toBe(404);
  // Through the gate, the same person is answered: the board's socket opens for a board of their Company alone (#1369).
  expect(await upgrade(`${origin}${addon}/live`,cookie)).toBe(101);
  expect(await upgrade(`${origin}${addon}/live?board=${board}`,cookie)).toBe(101);
  for(const other of ['70000000-0000-4000-8000-00000000dead','not-a-board']) expect(await upgrade(`${origin}${addon}/live?board=${other}`,cookie),other).toBe(404);
  expect((await (await context.request.get(`${addon}/api/me`)).json()).role).toBe('viewer');
 } finally { await context.close(); }
 // Signed out: the frame sends them to sign in; the Add-on's page, API and socket are the missing page.
 for(const path of [`${addon}`,`${addon}/b/${board}`,`${addon}/api/me`]) {
  const answer=await request.get(path,{maxRedirects:0});
  expect([answer.status(),await answer.text()],path).toEqual([404,'Not found']);
 }
 expect(await upgrade(`${origin}${addon}/live`)).toBe(404);
 const signedOut=await browser.newContext();
 try {
  const visit=await signedOut.newPage();
  await visit.goto(`${frame}/b/${board}`);
  await expect(visit).toHaveURL(new RegExp(`/sign-in\\?next=%2Fc%2Frs-learning%2Fplan%2Fb%2F${board}`));
 } finally { await signedOut.close(); }
 // Straight to the Add-on's own address, skipping the gate, with a cookie or with the gate's own headers of a client's making.
 const direct=`http://${planBoardHostOf()}:8644`;
 const forged={'x-gtmworks-gate':'1'.repeat(64),'x-gtmworks-person':viewer,'x-gtmworks-company':company,'x-gtmworks-role':'owner','x-forwarded-prefix':addon};
 for(const path of ['/',`/b/${board}`,'/api/me',`/api/boards/${board}`]) for(const headers of [{},forged]) {
  const answer=await request.get(`${direct}${path}`,{headers});
  expect([answer.status(),await answer.text()],path).toEqual([404,'Not found']);
 }
 expect(await upgrade(`${direct}/live`)).toBe(404);
});

test('an open socket closes within five seconds of the person\'s Role changing, and the page opens none again',async({browser})=>{
 const {context,page}=await signedIn(browser,'viewer@example.com',`${frame}/b/${board}`);
 try {
  await expect(inside(page).locator('#live')).toHaveText('Live');
  const changed=Date.now();
  await query(`update public.members set role='contributor' where company_id='${company}' and person_id='${viewer}'`);
  await expect(inside(page).locator('#live')).toHaveText('Disconnected',{timeout:line+2000});
  expect(Date.now()-changed).toBeLessThan(line+500);
  // Nothing reopens it: for three seconds after it closed the page asks for no other socket, and shows it closed.
  const reopened=await page.waitForEvent('websocket',{predicate:socket=>socket.url().includes(`${addon}/live`),timeout:3000}).then(()=>true,()=>false);
  expect(reopened).toBe(false);
  await expect(inside(page).locator('#live')).toHaveText('Disconnected');
  // Loaded again, the page is told what the new Role lets them be on the board: a Member, no longer held to Observer.
  await page.reload();
  await expect(inside(page).getByText('Your role on this board: Member')).toBeVisible();
 } finally {
  await query(`update public.members set role='viewer' where company_id='${company}' and person_id='${viewer}'`);
  await context.close();
 }
});

// A socket of the Add-on's opened as its page opens it, with the person's cookies: /live, or a board's (#1369).
async function openSocket(context:BrowserContext,path='live') {
 const origin=new URL(test.info().project.use.baseURL!).origin;
 const url=new URL(`${addon}/${path}`,origin); url.protocol='ws:';
 const socket=new WebSocket(url.href,{headers:{cookie:await cookieOf(context),origin}});
 const live={closedAt:null as number|null};
 socket.on('close',()=>{ live.closedAt??=Date.now(); });
 socket.on('error',()=>{});
 await new Promise<void>((resolve,reject)=>{ socket.on('message',()=>resolve()); socket.on('unexpected-response',(_request,answer)=>reject(new Error(`refused with ${answer.statusCode}`))); });
 return live;
}
/** Both sockets, /live and the board's, open as the page opens them. */
const openSockets=async(context:BrowserContext)=>[await openSocket(context),await openSocket(context,`live?board=${board}`)];
async function closedWithin(context:BrowserContext,lives:Array<{closedAt:number|null}>,changed:number) {
 for(const live of lives) {
  await expect.poll(()=>live.closedAt,{timeout:line+2000}).not.toBeNull();
  expect(live.closedAt!-changed).toBeLessThan(line);
 }
 for(const path of ['live',`live?board=${board}`]) expect(await upgrade(`${new URL(test.info().project.use.baseURL!).origin}${addon}/${path}`,await cookieOf(context)),path).toBe(404);
}

test('an open socket closes within five seconds of the person\'s membership ending, and no new one opens',async({browser})=>{
 const {context}=await signedIn(browser,'viewer@example.com');
 try {
  const live=await openSockets(context);
  const changed=Date.now();
  await query(`update public.members set removed_at=now() where company_id='${company}' and person_id='${viewer}'`);
  await closedWithin(context,live,changed);
 } finally {
  await query(`update public.members set removed_at=null where company_id='${company}' and person_id='${viewer}'`);
  await context.close();
 }
});

test('an open socket closes within five seconds of the person\'s session ending, and no new one opens',async({browser})=>{
 const {context,page}=await signedIn(browser,'viewer@example.com');
 try {
  const live=await openSockets(context);
  const config=await (await page.request.get('/api/config')).json();
  const cookies=await context.cookies();
  const db=createServerClient(config.url,config.anonKey,{cookieOptions:config.cookieOptions,cookies:{getAll:()=>cookies,setAll:()=>{}}});
  const changed=Date.now();
  expect((await db.auth.signOut({scope:'local'})).error).toBeNull();
  await closedWithin(context,live,changed);
 } finally { await context.close(); }
});

test('the frame and the Add-on\'s page read left to right in English, on the dark page (ADR 0070)',async({browser})=>{
 const {context,page}=await signedIn(browser,'viewer@example.com',`${frame}/b/${board}`);
 try {
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.locator('header.topbar h1')).toHaveText('Plan board');
  // The Add-on's page is English and dark, with no direction or theme of its own to choose.
  const html=inside(page).locator('html');
  await expect(html).toHaveAttribute('lang','en');
  expect(await html.getAttribute('dir')).toBeNull();
  expect(await html.getAttribute('data-theme')).toBeNull();
  expect(await html.evaluate(element=>[getComputedStyle(element).direction,getComputedStyle(element).colorScheme])).toEqual(['ltr','dark']);
  await expect(inside(page).getByRole('heading',{name:'Content plan'})).toBeVisible();
  await expect(inside(page).getByText('Your role on this board: Observer')).toBeVisible();
  await expect(inside(page).locator('#live')).toHaveText('Live');
  // The page starts from the left: inside the Work page the board's head is the page's one row and starts with the Work
  // page's tabs (#3702); as wide as its words, it stands at the left of its
  // page, and its right edge is short of the middle.
  const back=inside(page).getByRole('navigation',{name:'Work'}).getByRole('link',{name:'Plan'});
  const [link,body]=await Promise.all([back.boundingBox(),inside(page).locator('body').boundingBox()]);
  expect(link!.x).toBeLessThan(body!.x+body!.width*0.25);
  expect(link!.x+link!.width).toBeLessThan(body!.x+body!.width/2);
  // The lists run from the left too: the first list is left of the second (#1368).
  const [first,second]=await Promise.all([0,1].map(index=>inside(page).locator('.list').nth(index).boundingBox()));
  expect(first!.x).toBeLessThan(second!.x);
  await page.keyboard.press('?');
  await expect(inside(page).getByRole('dialog',{name:'Keyboard shortcuts'})).toBeVisible();
  await page.screenshot({path:test.info().outputPath('plan-board-dark.png')});
  // The dialog is modal now, with a blanket over the page (#2362): Escape closes it, and the page is reachable again.
  await page.keyboard.press('Escape');
  await expect(inside(page).getByRole('dialog',{name:'Keyboard shortcuts'})).toBeHidden();
  // The board's name leads back to every board (#4547): the Plan tab opens the board viewed last, this one.
  await inside(page).getByRole('button',{name:'Content plan, switch boards'}).click();
  await inside(page).getByRole('link',{name:'All Plan boards'}).click();
  await expect(page).toHaveURL(frame);
  await expect(inside(page).getByRole('heading',{name:'Plan boards'})).toBeVisible();
 } finally { await context.close(); }
});
