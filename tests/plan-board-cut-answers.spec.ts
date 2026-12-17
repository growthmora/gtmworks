import { test, expect, freshSeed, laneRowsAsync } from './fresh-seed';
import http from 'node:http';
import type { APIRequestContext, Browser, Route } from '@playwright/test';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

// #3618: a Plan board write made outside the board's queue whose 2xx came and whose body the network cut was saved, and
// what it made is not known to the page. Through the lane's real gate and store, with a loopback that hands the browser
// the Add-on's own status and headers and half its JSON before closing (as tests/plan-board-comment-retry.spec.ts does,
// #3613): Copy board opens the copy read back by its name, never `b/undefined`, and Share's visibility shows the audience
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
 * A loopback server that answers each request with what it is handed: the status and headers of the Add-on's own answer,
 * its Content-Length the whole JSON's, then only the start of the JSON, and the connection closed before the rest, as a
 * network that cuts a 2xx short after its headers. The browser reads the body and fails (ERR_CONTENT_LENGTH_MISMATCH).
 */
async function cutter() {
 const handed:Array<{status:number,json:string}>=[];
 const server=http.createServer((request,response)=>{
  request.resume();
  const {status,json}=handed.shift() as {status:number,json:string};
  response.writeHead(status,{'content-type':'application/json','content-length':String(Buffer.byteLength(json))});
  response.write(json.slice(0,Math.floor(json.length/2)));
  setTimeout(()=>response.socket?.destroy(),50);
 });
 await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));
 const {port}=server.address() as import('node:net').AddressInfo;
 return {
  /** The request let through to the Add-on (where it is saved), and its answer then cut short on its way back. */
  async cut(route:Route) {
   const answer=await route.fetch();
   handed.push({status:answer.status(),json:await answer.text()});
   return route.continue({url:`http://127.0.0.1:${port}/cut`});
  },
  close:()=>new Promise<void>(done=>server.close(()=>done())),
 };
}

test('in the browser, Copy board whose 201 is cut opens the copy read back by its name, and a visibility change whose 200 is cut shows what the store saved (#3618)',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const loopback=await cutter();
 const faults:string[]=[];
 admin.page.on('pageerror',error=>faults.push(error.message));
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Cut copies',visibility:'company'})).body.id as string;
  // An older board of the copy's name: the copy read back is the newest of that name, not this one.
  const older=(await call(admin.request,'POST','boards',{name:'Cut copies, May',visibility:'company'})).body.id as string;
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

  // Copy board: the copy is saved and its 201 cut. The page reads the workspace's boards and opens the copy.
  await admin.page.route(`**/plan/addon/api/boards/${board}/copy`,route=>loopback.cut(route));
  await inner.getByRole('button',{name:en.boardMenu,exact:true}).click();
  await inner.locator('#menu-copy').click();
  await inner.locator('#copy-board-name').fill('Cut copies, May');
  await inner.locator('#copy-board-button').click();
  const copies=()=>laneRowsAsync<{id:string}>(`select id from plan_board.boards where name='Cut copies, May' and id<>'${older}'`);
  await expect.poll(async()=>(await copies()).length).toBe(1);
  const copied=(await copies())[0].id;
  await expect.poll(()=>admin.page.frames().map(one=>one.url()).find(url=>url.includes('/addon/b/'))??'').toContain(`/addon/b/${copied}`);
  await expect(inner.locator('#board-name')).toHaveText('Cut copies, May');
  expect(admin.page.frames().some(one=>one.url().includes('undefined'))).toBe(false);
  expect(faults).toEqual([]);
 } finally {
  await loopback.close();
  await admin.context.close().catch(()=>{});
 }
});
