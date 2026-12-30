import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

// #1674: a Plan card's file is read, copied and written exactly as its card is. At the Add-on's own HTTP interface
// through gtmworks's gate, each of the ticket's five points; then the two a person meets in the browser: an image put
// in a description that is not saved goes, and a description saved after its card moved to another board is refused.
const catalogues=cataloguesOf('addons/plan-board/messages');
const en=catalogues.en;
const company='10000000-0000-0000-0000-000000000001';
const managerId='20000000-0000-0000-0000-000000000002', multi='20000000-0000-0000-0000-000000000005';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
/** The files of the Company in the storage bucket. */
const stored=async ()=>(await laneRowsAsync(`select name from storage.objects where bucket_id='plan-board' and name like '${company}/%' order by name`)).map(row=>String(row.name).split('/')[1]);
/** The uploads the gate listed for the worker and no row took: one for every file it read and the Add-on then refused. */
const listedUploads=async ()=>Number((await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_drops where company_id='${company}' and upload`))[0].n);
/** A PNG of one pixel. */
const pixel=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082','hex');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1280,height:800}});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
/** A file sent as the page sends it: its bytes as the body, its name in the upload header. */
async function send(request:APIRequestContext,path:string,name='dot.png',bytes=pixel) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method:'POST',headers:{'content-type':'image/png','x-plan-board-upload':encodeURIComponent(name)},data:bytes});
 return {status:answer.status(),body:read(await answer.text())};
}
const served=async(request:APIRequestContext,id:string)=>(await request.get(`${addon}/files/${id}`)).status();
const filesOf=async (card:string)=>(await laneRowsAsync(`select id::text from plan_board.files where card_id='${card}' order by added_at,id`)).map(row=>String(row.id));
const inside=(page:Page)=>page.frameLocator('iframe');

test('through the gate, a card\'s files are read, copied and written as its card is (#1674)',async({browser})=>{
 const reviewer=await signedIn(browser,'reviewer@example.com');
 const manager=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const observer=await signedIn(browser,'multi@example.com');
 const signedOut=await browser.newContext();
 const request=reviewer.page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Files as cards'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Launch'})).body.id as string;
  expect((await call(request,'POST',`boards/${board}/members`,{person:managerId,role:'member'})).status).toBe(201);

  // 1. An image put on the card from a description that is not saved is discarded: of the images a draft put there, the
  // person's own its saved description does not name go, row and file; one it names, another person's, and one a saved
  // description once named (for its undo to name again) stay.
  const named=(await send(request,`cards/${card}/files`)).body.id as string;
  const dropped=(await send(request,`cards/${card}/files`)).body.id as string;
  const once=(await send(request,`cards/${card}/files`)).body.id as string;
  const made=await send(manager.page.request,`cards/${card}/files`);
  expect(made.status,JSON.stringify(made.body)).toBe(201);
  const theirs=made.body.id as string;
  await call(request,'PATCH',`cards/${card}`,{description:`![dot.png](files/${once})`});
  await call(request,'PATCH',`cards/${card}`,{description:`![dot.png](files/${named})`});
  expect((await filesOf(card)).sort()).toEqual([named,dropped,once,theirs].sort());
  const discard=(by:APIRequestContext,files:unknown)=>call(by,'POST',`cards/${card}/files/discard`,{files});
  expect(await discard(request,[named,dropped,once,theirs])).toEqual({status:200,body:{discarded:[dropped],entries:0}});
  expect((await filesOf(card)).sort()).toEqual([named,once,theirs].sort());
  expect(await served(request,dropped)).toBe(404);
  expect(await served(request,named)).toBe(200);
  await expect.poll(async ()=>(await stored()),{timeout:20000}).not.toContain(dropped);
  expect((await stored())).toEqual(expect.arrayContaining([named,once,theirs]));
  // Asked again, nothing more goes; a list that is not one is refused; a Viewer, who may not change the card, discards
  // nothing; the other person discards their own draft's image.
  expect(await discard(request,[named,once])).toEqual({status:200,body:{discarded:[],entries:0}});
  expect(await discard(request,'all')).toEqual({status:400,body:{error:'filesInvalid'}});
  expect(await discard(viewer.page.request,[theirs])).toEqual({status:403,body:{error:'readOnly'}});
  expect((await discard(manager.page.request,[theirs])).body.discarded).toEqual([theirs]);
  expect((await filesOf(card)).sort()).toEqual([named,once].sort());

  // 2. A file is read by whoever opens its card. On a public board a visitor reads an open card's image and attachment;
  // once the card is archived, or its list is, only someone signed in who reads the board does, as its archive opens.
  const attached=(await send(request,`cards/${card}/attachments`,'photo.png')).body;
  const attachment=attached.attachments.find((one:{id:string})=>one.id===attached.attachment).file as string;
  await call(request,'PATCH',`boards/${board}`,{visibility:'public'});
  const visitorReads=async(id:string)=>(await signedOut.request.get(`${addon}/api/files/${id}`)).status();
  const visitorImage=async(id:string)=>(await signedOut.request.get(`${addon}/files/${id}`)).status();
  expect([await visitorImage(named),await visitorReads(attachment)]).toEqual([200,200]);
  await call(request,'PATCH',`cards/${card}`,{archived:true});
  expect([await visitorImage(named),await visitorReads(attachment)]).toEqual([404,404]);
  // The archive itself is not the visitor's: their read of the board names no archived card; a reader's does.
  const archivedOf=async(by:APIRequestContext)=>((await by.get(`${addon}/api/boards/${board}`)).json()).then(read=>read.archivedCards.map((one:{id:string})=>one.id));
  expect([await archivedOf(signedOut.request),await archivedOf(request)]).toEqual([[],[card]]);
  expect([await served(request,named),(await request.get(`${addon}/api/files/${attachment}`)).status()]).toEqual([200,200]);
  expect(await served(viewer.page.request,named)).toBe(200);
  await call(request,'PATCH',`cards/${card}`,{archived:false});
  expect(await visitorImage(named)).toBe(200);
  await call(request,'PATCH',`lists/${list}`,{archived:true});
  expect([await visitorImage(named),await visitorReads(attachment)]).toEqual([404,404]);
  const archivedListsOf=async(by:APIRequestContext)=>((await by.get(`${addon}/api/boards/${board}`)).json()).then(read=>read.archivedLists.map((one:{id:string})=>one.id));
  expect([await archivedListsOf(signedOut.request),await archivedListsOf(request)]).toEqual([[],[list]]);
  expect(await served(request,named)).toBe(200);
  await call(request,'PATCH',`lists/${list}`,{archived:false});
  await call(request,'PATCH',`boards/${board}`,{visibility:'company'});

  // 3. A copied list copies only the files its cards still name, in a description or as an attachment: an image no
  // description names stays behind. Nothing of a file's bytes is written while the board is locked: each copy waits,
  // by its id, for gtmworks's worker to write it once the copy has committed.
  const stray=(await send(request,`cards/${card}/files`)).body.id as string;
  expect((await filesOf(card)).sort()).toEqual([named,once,stray].sort());
  const copied=(await call(request,'POST',`lists/${list}/copy`,{name:'Ideas again'})).body;
  const copy=copied.cards[0];
  const copiedFiles=(await filesOf(copy.id));
  expect(copiedFiles).toHaveLength(1);
  expect(copy.description).toBe(`![dot.png](files/${copiedFiles[0]})`);
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.attachments where card_id='${copy.id}'`))).toEqual([{n:1}]);
  expect((await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_writes w where w.company_id='${company}' and w.source='${stray}'`))).toEqual([{n:0}]);
  await expect.poll(async ()=>(await stored()).includes(copiedFiles[0]),{timeout:20000}).toBe(true);
  // A card copied alone copies the same way.
  const one=(await call(request,'POST',`cards/${card}/copy`,{name:'Launch again',list,position:2**52,keep:[]})).body.id as string;
  const oneFiles=(await filesOf(one));
  expect(oneFiles).toHaveLength(1);
  // Its file is written by the worker after the copy commits, as the list's was: waited for here, so the stored files
  // that steps 4 and 5 hold still are not changed under them by this write landing late (#3087).
  await expect.poll(async ()=>(await stored()).includes(oneFiles[0]),{timeout:20000}).toBe(true);

  // 4. An upload is refused before the gate reads any of it when the person may not write that card: a board's Observer,
  // whom the gate passes, keeps nothing even for a moment (no upload listed, nothing stored); a card that is not theirs
  // to see is the missing page. A Member's upload is read and stored as before.
  expect((await call(request,'POST',`boards/${board}/members`,{person:multi,role:'observer'})).status).toBe(201);
  const listed=(await listedUploads()), before=(await stored());
  expect(await send(observer.page.request,`cards/${card}/files`)).toEqual({status:403,body:{error:'readOnly'}});
  expect(await send(observer.page.request,`cards/${card}/attachments`)).toEqual({status:403,body:{error:'readOnly'}});
  expect(await send(observer.page.request,`cards/0b0a0000-0000-4000-8000-00000000dead/files`)).toEqual({status:404,body:{error:'notFound'}});
  expect((await listedUploads())).toBe(listed);
  expect((await stored())).toEqual(before);
  const taken=await send(request,`cards/${card}/files`);
  expect(taken.status).toBe(201);
  expect((await stored())).toEqual([...before,taken.body.id].sort());

  // 5. A save names the board the editor opened on: with the card moved to another board since, its description and an
  // image for it are refused, and nothing is written there; named from the board it is on, both are taken.
  const elsewhere=(await call(request,'POST','boards',{name:'Elsewhere'})).body.id as string;
  const there=(await call(request,`POST`,`boards/${elsewhere}/lists`,{name:'Doing'})).body.id as string;
  const moving=(await call(request,'POST',`lists/${list}/cards`,{name:'Moving'})).body.id as string;
  expect((await send(request,`cards/${moving}/files?board=${board}`)).status).toBe(201);
  expect((await call(request,'PATCH',`cards/${moving}`,{board:elsewhere,list:there,position:1})).status).toBe(200);
  const kept=(await filesOf(moving)), storedBefore=(await stored()), listedBefore=(await listedUploads());
  expect(await call(request,'PATCH',`cards/${moving}`,{description:'Draft',onBoard:board})).toEqual({status:409,body:{error:'cardMoved'}});
  expect(await send(request,`cards/${moving}/files?board=${board}`)).toEqual({status:409,body:{error:'cardMoved'}});
  expect([(await filesOf(moving)),(await stored()),(await listedUploads())]).toEqual([kept,storedBefore,listedBefore]);
  expect((await laneRowsAsync(`select description from plan_board.cards where id='${moving}'`))).toEqual([{description:''}]);
  expect((await call(request,'PATCH',`cards/${moving}`,{description:'Draft',onBoard:elsewhere})).body.description).toBe('Draft');
  expect((await send(request,`cards/${moving}/files?board=${elsewhere}`)).status).toBe(201);
 } finally {
  await Promise.all([reviewer.context.close(),manager.context.close(),viewer.context.close(),observer.context.close(),signedOut.close()]);
 }
});

test('an image put in a description that is not saved goes with the draft, and a description saved after its card moved to another board is refused, the person told (#1674)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Drafts'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Brief'})).body.id as string;
  await page.goto(`${frame}/c/${card}`);
  const inner=inside(page);
  const open=inner.getByRole('dialog',{name:'Brief'});
  // An image chosen into a new description, then the editor left with Escape: the image is no file of the card.
  await open.getByRole('button',{name:en.addDescription}).click();
  const text=open.getByRole('textbox',{name:en.description});
  const chooser=page.waitForEvent('filechooser');
  await open.getByRole('button',{name:en.commandImage}).click();
  await (await chooser).setFiles({name:'cover.png',mimeType:'image/png',buffer:pixel});
  await expect(text).toHaveValue(/!\[cover\.png\]\(files\/[0-9a-f-]{36}\)$/);
  const image=/files\/([0-9a-f-]{36})/.exec(await text.inputValue())![1];
  expect((await filesOf(card))).toEqual([image]);
  await page.keyboard.press('Escape');
  await expect(text).toHaveCount(0);
  await expect.poll(async ()=>(await filesOf(card))).toEqual([]);
  await expect.poll(async ()=>(await stored()),{timeout:20000}).not.toContain(image);
  // One kept with the description saved stays; a second taken out of the text before the save goes.
  await open.getByRole('button',{name:en.addDescription}).click();
  for(const name of ['kept.png','gone.png']) {
   const choosing=page.waitForEvent('filechooser');
   await open.getByRole('button',{name:en.commandImage}).click();
   await (await choosing).setFiles({name,mimeType:'image/png',buffer:pixel});
   await expect(text).toHaveValue(new RegExp(`!\\[${name.replace('.','\\.')}\\]\\(files/[0-9a-f-]{36}\\)$`));
   await page.keyboard.press('Enter');
  }
  const [kept,gone]=[...(await text.inputValue()).matchAll(/files\/([0-9a-f-]{36})/g)].map(([,id])=>id);
  await text.fill(`![kept.png](files/${kept})`);
  await page.keyboard.press('Control+Enter');
  await expect(text).toHaveCount(0);
  await expect.poll(async ()=>(await filesOf(card))).toEqual([kept]);
  expect(gone).toBeTruthy();

  // A draft started on this board; the card moved to another meanwhile (as another person's page moves it, unseen
  // here): saving it is refused, the person told the card moved, and nothing is written on the board it is on now.
  const elsewhere=(await call(request,'POST','boards',{name:'Public now'})).body.id as string;
  const there=(await call(request,'POST',`boards/${elsewhere}/lists`,{name:'Doing'})).body.id as string;
  await open.getByRole('button',{name:en.edit,exact:true}).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nPrivate draft');
  await query(`update plan_board.cards set board_id='${elsewhere}',list_id='${there}' where id='${card}'`);
  await page.keyboard.press('Control+Enter');
  await expect(inner.locator('#status')).toHaveText(en.descriptionCardMoved);
  expect((await laneRowsAsync(`select description from plan_board.cards where id='${card}'`))).toEqual([{description:`![kept.png](files/${kept})`}]);
  await page.screenshot({path:test.info().outputPath('plan-board-description-card-moved-en.png')});
 } finally { await context.close(); }
});
