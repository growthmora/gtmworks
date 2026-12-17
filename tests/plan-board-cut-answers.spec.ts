import { test, expect, freshSeed, laneRowsAsync } from './fresh-seed';
import http from 'node:http';
import type { APIRequestContext, Browser, Route } from '@playwright/test';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

// #3618: a Plan board write made outside the board's queue whose 2xx came and whose body the network cut was saved, and
// what it made is not known to the page. Through the lane's real gate and store, with a loopback that hands the browser
// the Add-on's own status and headers and half its JSON before closing (as tests/plan-board-comment-retry.spec.ts does,
// #3613): Copy board opens the copy its 201 named in its header, never `b/undefined` nor an older board of its name, and
// Share's visibility shows the audience
// the store saved, never a failure. Synthetic people of the seed alone, the lane's own database.
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const en=cataloguesOf('addons/plan-board/messages').en;
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1400,height:900}});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:await answer.json().catch(()=>null)};
}

/**
 * A loopback server that answers each request with what it is handed: the status and headers of the Add-on's own answer
 * (the board a 201 made, `x-plan-board-made`, among them), its Content-Length the whole JSON's, then only the start of
 * the JSON, and the connection closed before the rest, as a network that cuts a 2xx short after its headers. The browser
 * reads the body and fails (ERR_CONTENT_LENGTH_MISMATCH).
 */
async function cutter() {
 const handed:Array<{status:number,json:string,made:string|undefined}>=[];
 const server=http.createServer((request,response)=>{
  request.resume();
  const {status,json,made}=handed.shift() as {status:number,json:string,made:string|undefined};
  response.writeHead(status,{'content-type':'application/json','content-length':String(Buffer.byteLength(json)),...(made?{'x-plan-board-made':made}:{})});
  response.write(json.slice(0,Math.floor(json.length/2)));
  setTimeout(()=>response.socket?.destroy(),50);
 });
 await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));
 const {port}=server.address() as import('node:net').AddressInfo;
 return {
  /**
   * The request let through to the Add-on (where it is saved), and its answer then cut short on its way back; `meanwhile`
   * runs after it is saved and before the page has its answer.
   */
  async cut(route:Route,meanwhile:()=>Promise<unknown>=async()=>{}) {
   const answer=await route.fetch();
   await meanwhile();
   handed.push({status:answer.status(),json:await answer.text(),made:answer.headers()['x-plan-board-made']});
   return route.continue({url:`http://127.0.0.1:${port}/cut`});
  },
  close:()=>new Promise<void>(done=>server.close(()=>done())),
 };
}

test('in the browser, Copy board whose 201 is cut opens the copy its answer named, not a newer board of its name, and a visibility change whose 200 is cut shows what the store saved (#3618)',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const loopback=await cutter();
 const faults:string[]=[];
 admin.page.on('pageerror',error=>faults.push(error.message));
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Cut copies',visibility:'company'})).body.id as string;
  // Boards of the copy's name made by someone else: one before the copy, and one after it is saved and before its cut
  // answer reaches the page (CodeRabbit on #3620). The page opens the copy its 201 named, neither of these.
  const others:string[]=[];
  const another=async()=>{ others.push((await call(admin.request,'POST','boards',{name:'Cut copies, May',visibility:'company'})).body.id as string); };
  await another();
  await admin.page.goto(`${frame}/b/${board}`);
  const inner=admin.page.frameLocator('iframe');

  // Share's visibility: the PATCH is saved and its 200 cut. The button shows the audience saved, nothing failed.
  let cuts=0;
  await admin.page.route(`**/plan/addon/api/boards/${board}`,route=>{
   if(route.request().method()==='PATCH'&&cuts>0) { cuts--; return loopback.cut(route); }
   return route.continue();
  });
  cuts=1;
  await inner.locator('#visibility-button').click();
  await inner.locator('#visibility-menu [data-visibility="public"]').click();
  await expect(inner.locator('#visibility-button')).toHaveAttribute('aria-busy','false');
  await expect(inner.locator('#visibility-button')).toHaveText(fill(en.visibilityIs,en.visibilityPublic));
  expect(cuts).toBe(0);
  await expect(inner.getByText(en.saveFailed)).toHaveCount(0);
  expect(await laneRowsAsync(`select visibility from plan_board.boards where id='${board}'`)).toEqual([{visibility:'public'}]);

  // Copy board: the copy is saved, another board of its name is made, and the copy's 201 is cut after its headers.
  await admin.page.route(`**/plan/addon/api/boards/${board}/copy`,route=>loopback.cut(route,another));
  await inner.getByRole('button',{name:en.boardMenu,exact:true}).click();
  await inner.locator('#menu-copy').click();
  await inner.locator('#copy-board-name').fill('Cut copies, May');
  await inner.locator('#copy-board-button').click();
  await expect.poll(()=>others.length).toBe(2);
  const copies=()=>laneRowsAsync<{id:string}>(`select id from plan_board.boards where name='Cut copies, May' and id not in ('${others.join("','")}')`);
  await expect.poll(async()=>(await copies()).length).toBe(1);
  const copied=(await copies())[0].id;
  await expect.poll(()=>admin.page.frames().some(one=>one.url().includes(`/addon/b/${copied}`))).toBe(true);
  await expect(inner.locator('#board-name')).toHaveText('Cut copies, May');
  expect(admin.page.frames().some(one=>one.url().includes('undefined'))).toBe(false);
  expect(faults).toEqual([]);
 } finally {
  await loopback.close();
  await admin.context.close().catch(()=>{});
 }
});
