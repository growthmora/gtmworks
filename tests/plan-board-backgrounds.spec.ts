import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dbContainerOf, photosHostOf } from './lane.mjs';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// #1382 (spec #1365 stories 19, 20 and 97): a board's background, its print and export, and the install's photo library.
// A background is a colour or a gradient, an uploaded image, or a photo of the photo library with its photographer's
// credit; the library is found with the install owner's key, which the browser suite's app is given
// (playwright.config.ts) and which only gtmworks's gate reads, against a fake library on the lane's own address
// (tests/lane.mjs photosHostOf). A board is printed, exported as JSON and as CSV, and its link shown as a QR code. First at
// the Add-on's HTTP interface through gtmworks's gate, then as a person sees it in the browser, in English and in Arabic.
// Without the key the library is not offered: tests/plan-board-backgrounds.test.mjs (photoLibrary, and the gate's word).
const reviewer='20000000-0000-0000-0000-000000000003';
const company='10000000-0000-0000-0000-000000000001';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const en=catalogues.en;
const ar=catalogues.ar;
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
// Aleem, another Company, with the Add-on on too (#1367): through its own gate, multi@example.com reaches nothing of RS
// Learning's boards (multi is a Member of both, so RS Learning's gate would let it in).
const theirs='/c/aleem/plan/addon';
const theirGateOn=()=>query(`insert into public.company_addons(company_id,addon,turned_on) values ('10000000-0000-0000-0000-000000000003','plan-board',true)
 on conflict (company_id,addon) do update set turned_on=true`);
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');

// The fake photo library: its API as Unsplash's answers it, and its images, on the lane's own address. It remembers who
// asked what, with which key.
const library=`http://${photosHostOf()}:8645`;
const photographers:Record<string,string>={sea1:'Mona Ali',sea2:'Karim Saad',new1:'Laila Fawzy'};
const described=(id:string)=>({id,urls:{regular:`${library}/i/${id}.png`,small:`${library}/i/${id}-small.png`},
 links:{html:`${library}/photos/${id}`,download_location:`${library}/photos/${id}/download?ixid=e2e`},
 user:{name:photographers[id],links:{html:`${library}/@${id}-by`}}});
const asked:Array<{path:string,key:string}>=[];
let fake:Server;
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=createServer((request,response)=>{
  const url=new URL(request.url??'/',library);
  asked.push({path:`${url.pathname}${url.search}`,key:String(request.headers.authorization??'')});
  const json=(body:unknown)=>response.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(body));
  if(url.pathname.startsWith('/i/')) return response.writeHead(200,{'content-type':'image/png'}).end(png);
  if(request.headers.authorization!=='Client-ID e2e-photos-key') return response.writeHead(401).end();
  if(url.pathname==='/search/photos') return json({total_pages:1,results:url.searchParams.get('query')==='sea'?[described('sea1'),described('sea2')]:[]});
  if(url.pathname==='/photos') return json([described('new1')]);
  const one=/^\/photos\/([a-z0-9]+)(\/download)?$/.exec(url.pathname);
  if(one&&photographers[one[1]]) return json(one[2]?{url:`${library}/i/${one[1]}.png`}:described(one[1]));
  response.writeHead(404).end();
 });
 await new Promise<void>(resolve=>fake.listen(8645,photosHostOf(),()=>resolve()));
});
test.afterAll(async()=>{ await new Promise(resolve=>fake?.close(resolve)); });

async function signedIn(browser:Browser,email:string,path=frame,viewport={width:1280,height:900}) {
 const context=await browser.newContext({viewport,acceptDownloads:true});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown,headers:Record<string,string>={}) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:{...(body===undefined?{}:{'content-type':'application/json'}),...headers},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text()),headers:answer.headers()};
}
const stored=()=>laneRows(`select name from storage.objects where bucket_id='plan-board' and name like '${company}/%'`).map(row=>String(row.name).split('/')[1]);
/** A file replaced goes from storage: listed to be deleted (public.plan_board_file_drops), the lane's worker deletes it and
 * takes it off the list, on a pass every 5 s (worker/index.mjs). A read of the list alone met the pass that emptied it
 * (#1887), so what is read is the file gone, which only its listing brings. */
const goes=(file:string)=>expect.poll(()=>stored().includes(file),{timeout:15000}).toBe(false);
type Entry={kind:string,before:{background:unknown}|null,after:{background:unknown}|null};

test('through the gate, a board\'s background is a colour, an uploaded image or a library photo with its credit, changed by its Members alone (#1382)',async({browser,playwright})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const other=await signedIn(browser,'multi@example.com','/c/aleem/home');
 const visitor=await playwright.request.newContext({baseURL:new URL(page.url()).origin});
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Grounds',visibility:'public'})).body.id as string;
  expect((await call(request,'GET',`boards/${board}`)).body.background).toBe(null);
  // A colour, then a gradient; the same again writes nothing; one not of the palette is refused.
  expect(await call(request,'PUT',`boards/${board}/background`,{colour:'teal'})).toMatchObject({status:200,body:{id:board,background:{colour:'teal'}}});
  await call(request,'PUT',`boards/${board}/background`,{colour:'ocean'});
  await call(request,'PUT',`boards/${board}/background`,{colour:'ocean'});
  expect((await call(request,'PUT',`boards/${board}/background`,{colour:'#ff0000'})).body).toEqual({error:'colourInvalid'});
  // A copy of the board keeps its colour or gradient.
  const copy=(await call(request,'POST',`boards/${board}/copy`,{name:'Grounds copy'})).body.id as string;
  expect((await call(request,'GET',`boards/${copy}`)).body.background).toEqual({colour:'ocean'});
  const entries=()=>call(request,'GET',`boards/${board}/activity`).then(answer=>(answer.body as Entry[]).filter(entry=>entry.kind==='board.background'));
  expect((await entries()).map(entry=>[entry.before?.background,entry.after?.background])).toEqual([[{colour:'teal'},{colour:'ocean'}],[null,{colour:'teal'}]]);

  // An uploaded image is kept in the Company's folder of the install's storage, and read by whoever reads the board: a
  // Viewer, a visitor to this public board; another Company gets the missing page.
  const upload=(bytes:Buffer,type:string,on=request)=>on.fetch(`${addon}/api/boards/${board}/background`,{method:'POST',headers:{'content-type':type,'x-plan-board-upload':'ground.png'},data:bytes});
  const first=await upload(png,'image/png');
  expect(first.status()).toBe(200);
  const image=(await first.json()).background.image as string;
  expect(stored()).toContain(image);
  for(const [reader,status] of [[viewer.page.request,200],[visitor,200]] as const) expect((await reader.get(`${addon}/api/files/${image}`)).status(),String(status)).toBe(status);
  theirGateOn();
  expect((await other.page.request.get(`${theirs}/api/files/${image}`)).status()).toBe(404);
  // Not an image: refused, and nothing kept; a Viewer stores nothing.
  expect((await upload(Buffer.from('<svg/>'),'image/svg+xml')).status()).toBe(400);
  expect((await upload(png,'image/png',viewer.page.request)).status()).toBe(403);
  // A second upload replaces the first, whose file is listed to be deleted and goes from storage.
  const second=(await (await upload(png,'image/png')).json()).background.image as string;
  expect(second).not.toBe(image);
  await goes(image);
  expect(stored()).toContain(second);

  // The photo library, searched through the gate with the install owner's key, which no answer carries.
  const found=await call(request,'GET','photos?q=sea');
  expect(found.status).toBe(200);
  expect(found.body.photos.map((photo:{id:string,by:string})=>[photo.id,photo.by])).toEqual([['sea1','Mona Ali'],['sea2','Karim Saad']]);
  expect(found.body.photos[0].byLink).toBe(`${library}/@sea1-by?utm_source=gtmworks&utm_medium=referral`);
  expect(JSON.stringify(found.body)).not.toContain('e2e-photos-key');
  expect(asked.at(-1)).toEqual({path:'/search/photos?query=sea&page=1&per_page=18&orientation=landscape&content_filter=high',key:'Client-ID e2e-photos-key'});
  expect((await call(request,'GET','photos')).body.photos.map((photo:{id:string})=>photo.id)).toEqual(['new1']);
  // A visitor searches nothing, nor a Viewer, who may set no background with what it finds.
  expect((await visitor.get(`${addon}/api/photos?q=sea`)).status()).toBe(404);
  const searched=asked.length;
  expect(await call(viewer.page.request,'GET','photos?q=sea')).toMatchObject({status:403,body:{error:'readOnly'}});
  expect(asked.length).toBe(searched);
  // Chosen by its id: the gate reads it from the library, the Add-on keeps it with its credit, and the library is told
  // it was used. The uploaded image before it goes from storage.
  const chosen=await call(request,'PUT',`boards/${board}/background`,undefined,{'x-plan-board-photo':'sea2'});
  expect(chosen.status).toBe(200);
  expect(chosen.body.background.photo).toMatchObject({id:'sea2',by:'Karim Saad',image:`${library}/i/sea2.png`,link:`${library}/photos/sea2?utm_source=gtmworks&utm_medium=referral`});
  expect(asked.some(one=>one.path==='/photos/sea2/download?ixid=e2e')).toBe(true);
  await goes(second);
  expect((await entries())[0].after?.background).toMatchObject({photo:{id:'sea2',by:'Karim Saad'}});
  // A photo the library has not, a forged photo in the gate's own header, and a Viewer's choice are refused; the library
  // is not asked for the Viewer.
  expect((await call(request,'PUT',`boards/${board}/background`,undefined,{'x-plan-board-photo':'nothere'})).body).toEqual({error:'photoInvalid'});
  const forged=Buffer.from(JSON.stringify({id:'x',image:'https://evil.example/x.png',thumb:'https://evil.example/x.png',link:'https://evil.example',by:'Evil',byLink:'https://evil.example'})).toString('base64url');
  expect((await call(request,'PUT',`boards/${board}/background`,{colour:'red'},{'x-gtmworks-photo':forged})).body.background).toEqual({colour:'red'});
  // Nor is a photo a page writes in the body kept: a body names a colour alone.
  expect((await call(request,'PUT',`boards/${board}/background`,{photo:JSON.parse(Buffer.from(forged,'base64url').toString())})).body).toEqual({error:'colourInvalid'});
  const before=asked.length;
  expect((await call(viewer.page.request,'PUT',`boards/${board}/background`,undefined,{'x-plan-board-photo':'sea1'})).status).toBe(403);
  expect((await call(viewer.page.request,'PUT',`boards/${board}/background`,{colour:'teal'})).status).toBe(403);
  expect(asked.length).toBe(before);
  // Taken off: the board has gtmworks's own ground again.
  expect((await call(request,'DELETE',`boards/${board}/background`)).body).toEqual({id:board,background:null});
  expect((await entries())[0].after?.background).toBe(null);
 } finally {
  await visitor.dispose();
  await Promise.all([context.close(),viewer.context.close(),other.context.close()]);
 }
});

test('through the gate, a Plan card\'s cover is a photo of the install\'s library, read by the gate with its owner\'s key and kept with its credit (#1775)',async({browser,playwright})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const other=await signedIn(browser,'multi@example.com','/c/aleem/home');
 const visitor=await playwright.request.newContext({baseURL:new URL(page.url()).origin});
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Card covers',visibility:'public'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Launch poster'})).body.id as string;
  // The card's cover is a photo the gate reads from the library, which is told it was used, as its terms ask.
  const askedBefore=asked.length;
  const chosen=await call(request,'PUT',`cards/${card}/cover`,undefined,{'x-plan-board-photo':'sea1'});
  expect(chosen.status).toBe(200);
  expect(chosen.body.cover).toEqual({attachment:null,colour:null,size:'half',
   photo:{id:'sea1',image:`${library}/i/sea1.png`,thumb:`${library}/i/sea1-small.png`,link:`${library}/photos/sea1?utm_source=gtmworks&utm_medium=referral`,
    by:'Mona Ali',byLink:`${library}/@sea1-by?utm_source=gtmworks&utm_medium=referral`}});
  expect(asked.slice(askedBefore).map(one=>one.path)).toEqual(['/photos/sea1','/photos/sea1/download?ixid=e2e']);
  // The cover is read with the card, on the board and at the card's own address.
  type CoverEntry={kind:string,card:string|null,before:{cover:unknown}|null,after:{cover:unknown}|null};
  const entries=async()=>(await call(request,'GET',`boards/${board}/activity`)).body as CoverEntry[];
  expect((await entries())[0].after?.cover).toMatchObject({photo:{id:'sea1',by:'Mona Ali'}});
  const read=(await call(request,'GET',`boards/${board}`)).body as {lists:Array<{cards:Array<{id:string,cover:unknown}>}>};
  expect(read.lists.flatMap(one=>one.cards).find(one=>one.id===card)?.cover).toMatchObject({photo:{id:'sea1',by:'Mona Ali'}});
  // Its size changes with the photo kept; a colour or an attachment replaces it.
  expect((await call(request,'PUT',`cards/${card}/cover`,{size:'full'})).body.cover).toMatchObject({photo:{id:'sea1'},size:'full'});
  expect((await call(request,'PUT',`cards/${card}/cover`,{colour:'teal'})).body.cover).toEqual({attachment:null,colour:'teal',size:'full'});
  expect((await call(request,'PUT',`cards/${card}/cover`,undefined,{'x-plan-board-photo':'sea2'})).body.cover).toMatchObject({photo:{id:'sea2',by:'Karim Saad'},size:'full'});
  // The same photo again writes nothing.
  const kept=(await entries()).length;
  await call(request,'PUT',`cards/${card}/cover`,undefined,{'x-plan-board-photo':'sea2'});
  expect((await entries()).length).toBe(kept);
  // A photo the library has not, a photo a page writes in the body, and a Viewer's choice are refused; the library is
  // not asked for the Viewer, who changes nothing.
  const notFoundPhoto=await call(request,'PUT',`cards/${card}/cover`,undefined,{'x-plan-board-photo':'nothere'});
  expect([notFoundPhoto.status,notFoundPhoto.body]).toEqual([400,{error:'photoInvalid'}]);
  const forged={id:'x',image:'https://evil.example/x.png',thumb:'https://evil.example/x.png',link:'https://evil.example',by:'Evil',byLink:'https://evil.example'};
  const pagePhoto=await call(request,'PUT',`cards/${card}/cover`,{photo:forged});
  expect([pagePhoto.status,pagePhoto.body]).toEqual([400,{error:'photoInvalid'}]);
  const before=asked.length;
  const viewerPhoto=await call(viewer.page.request,'PUT',`cards/${card}/cover`,undefined,{'x-plan-board-photo':'sea1'});
  expect([viewerPhoto.status,viewerPhoto.body]).toEqual([403,{error:'readOnly'}]);
  expect(asked.length).toBe(before);
  // Another Company gets the missing page, and so does a visitor, who reads the public board alone.
  theirGateOn();
  expect((await other.page.request.fetch(`${theirs}/api/cards/${card}/cover`,{method:'PUT',headers:{'x-plan-board-photo':'sea1'}})).status()).toBe(404);
  expect((await visitor.fetch(`${addon}/api/cards/${card}/cover`,{method:'PUT',headers:{'x-plan-board-photo':'sea1'}})).status()).toBe(404);
  // A Viewer reads the cover with the board.
  expect((await call(viewer.page.request,'GET',`boards/${board}`)).status).toBe(200);
  // Taken off: the card has no cover; its entry says so.
  expect((await call(request,'DELETE',`cards/${card}/cover`)).body.cover).toBeNull();
  expect((await entries())[0].after?.cover).toBe(null);
 } finally {
  await visitor.dispose();
  await Promise.all([context.close(),viewer.context.close(),other.context.close()]);
 }
});

test('through the gate, a copied board\'s uploaded background is a file of its own, and deleting either board leaves the other\'s image (#1774)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 /** A board's background image as it reads. */
 const ground=async(id:string)=>(await call(request,'GET',`boards/${id}`)).body.background.image as string;
 /** A board closed, then deleted for good. */
 const erased=async(id:string)=>{
  expect((await call(request,'PATCH',`boards/${id}`,{closed:true})).status).toBe(200);
  expect((await call(request,'DELETE',`boards/${id}`)).status).toBe(200);
 };
 const file=(id:string)=>request.get(`${addon}/api/files/${id}`).then(answer=>answer.status());
 try {
  const source=(await call(request,'POST','boards',{name:'Grounds source'})).body.id as string;
  const upload=await request.post(`${addon}/api/boards/${source}/background`,{headers:{'content-type':'image/png','x-plan-board-upload':'ground.png'},data:png});
  expect(upload.status()).toBe(200);
  const image=(await upload.json()).background.image as string;
  expect(stored()).toContain(image);
  // A copy gets a file of its own, in the Company's folder, written by gtmworks's worker: deleting the copy deletes its
  // file alone, and the board it was copied from keeps its image.
  const copy=(await call(request,'POST',`boards/${source}/copy`,{name:'Grounds copied'})).body.id as string;
  const copied=await ground(copy);
  expect(copied).not.toBe(image);
  // Read at once, before the worker writes it: answered from the file it is copied from, then from its own (#1774).
  expect(await file(copied)).toBe(200);
  await expect.poll(()=>stored().includes(copied),{timeout:15000}).toBe(true);
  expect(await file(copied)).toBe(200);
  await erased(copy);
  await goes(copied);
  expect(stored()).toContain(image);
  expect(await file(image)).toBe(200);
  // And deleting the board a copy was made from deletes its own file, the copy keeping its image.
  const kept=(await call(request,'POST',`boards/${source}/copy`,{name:'Grounds kept'})).body.id as string;
  const keptImage=await ground(kept);
  expect(keptImage).not.toBe(image);
  expect(await file(keptImage)).toBe(200);
  await expect.poll(()=>stored().includes(keptImage),{timeout:15000}).toBe(true);
  await erased(source);
  await goes(image);
  expect(stored()).toContain(keptImage);
  expect(await file(keptImage)).toBe(200);
  expect(await ground(kept)).toBe(keptImage);
 } finally { await context.close(); }
});

test('through the gate, a board is exported as JSON and as CSV by whoever reads it, holding what they may see (#1382)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const other=await signedIn(browser,'multi@example.com','/c/aleem/home');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Plan: June'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'=1+1 launch, "teaser"'})).body;
  await call(request,'POST',`cards/${card.id}/members`,{person:reviewer});
  await call(request,'POST',`cards/${card.id}/comments`,{body:'Looks good'});
  // A list archived with its card: both exports still hold the card.
  const old=(await call(request,'POST',`boards/${board}/lists`,{name:'Old'})).body.id as string;
  const shelved=(await call(request,'POST',`lists/${old}/cards`,{name:'Shelved'})).body.id as string;
  await call(request,'PATCH',`lists/${old}`,{archived:true});
  const json=await call(request,'GET',`boards/${board}/export.json`);
  expect(json.status).toBe(200);
  expect(json.headers['content-disposition']).toBe(`attachment; filename*=UTF-8''Plan-June.json`);
  expect(json.body).toMatchObject({id:board,name:'Plan: June',lists:[{id:list,name:'Ideas',cards:[{id:card.id,number:1,members:[reviewer]}]}]});
  expect(json.body.activity.map((entry:{kind:string})=>entry.kind)).toEqual(['list.archived','card.created','list.created','comment.added','card.member_added','card.created','list.created','board.created']);
  expect(json.body.archivedLists).toMatchObject([{id:old,name:'Old',cards:[{id:shelved,name:'Shelved'}]}]);
  expect(json.body.you).toBeUndefined();
  const csv=await request.get(`${addon}/api/boards/${board}/export.csv`);
  expect([csv.status(),csv.headers()['content-type'],csv.headers()['content-disposition']]).toEqual([200,'text/csv; charset=utf-8',`attachment; filename*=UTF-8''Plan-June.csv`]);
  const text=(await csv.body()).toString('utf8');
  const origin=new URL(page.url()).origin;
  expect(text.startsWith('﻿Card ID,Card number,Card name,Card link,')).toBe(true);
  expect(text).toContain(`${card.id},1,"'=1+1 launch, ""teaser""",${origin}${frame}/c/${card.id},,Ideas,,مراجع`);
  // Its checklist items done and in all, attachments, comments and votes.
  expect(text.split('\r\n').find(line=>line.startsWith(card.id))?.endsWith(',0,0,0,1,0')).toBe(true);
  expect(text).toContain(`${shelved},2,Shelved,${origin}${frame}/c/${shelved},,Old,`);
  // A Viewer reads the board, so exports it; another Company gets the missing page.
  expect((await call(viewer.page.request,'GET',`boards/${board}/export.json`)).status).toBe(200);
  theirGateOn();
  for(const kind of ['json','csv']) expect((await other.page.request.get(`${theirs}/api/boards/${board}/export.${kind}`)).status(),kind).toBe(404);
 } finally { await Promise.all([context.close(),viewer.context.close(),other.context.close()]); }
});

// ---------- in the browser ----------
const inside=(page:Page)=>page.frameLocator('iframe');

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`a Member changes a board's background to a colour, a gradient, an upload and a library photo, prints it, exports it and shows its QR code, in ${language==='en'?'English':'Arabic'} (#1382)`,async({browser})=>{
  query(`update public.people set language='${language}' where id='${reviewer}'`);
  const {context,page}=await signedIn(browser,'reviewer@example.com');
  const watcher=await signedIn(browser,'omar@example.com');
  const request=page.request;
  try {
   const board=(await call(request,'POST','boards',{name:`Grounds ${language}`})).body.id as string;
   const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   await call(request,'POST',`lists/${list}/cards`,{name:'Teaser'});
   await page.goto(`${frame}/b/${board}`);
   await watcher.page.goto(`${frame}/b/${board}`);
   const inner=inside(page), theirs=inside(watcher.page);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   await expect(inner.locator('#live')).toHaveAttribute('data-live','open');
   await expect(theirs.locator('#live')).toHaveAttribute('data-live','open');
   const body=inner.locator('body');

   // Change background: a colour, reaching the other page as it happens, then a gradient.
   await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
   const menu=inner.getByRole('dialog',{name:t.boardMenu,exact:true});
   await menu.getByRole('button',{name:t.boardBackground}).click();
   const panel=inner.locator('#board-menu');
   await panel.getByRole('button',{name:t.backgroundColours}).click();
   await panel.getByRole('radio',{name:t.colourTeal}).click();
   await expect(body).toHaveAttribute('data-ground-colour','teal');
   await expect(panel.getByRole('radio',{name:t.colourTeal})).toHaveAttribute('aria-checked','true');
   await expect(theirs.locator('body')).toHaveAttribute('data-ground-colour','teal');
   await panel.getByRole('radio',{name:t.gradientDusk}).click();
   await expect(body).toHaveAttribute('data-ground-colour','dusk');
   await expect(theirs.locator('body')).toHaveAttribute('data-ground-colour','dusk');
   // A background another sets while the Photos panel is open is drawn in it, and a search being typed keeps its words,
   // its focus and its caret.
   await inner.locator('#board-menu-back').click();
   await panel.getByRole('button',{name:t.photos,exact:true}).click();
   // The newest photos finish loading first, so only the background change's own redraw is left to keep the caret.
   await expect(panel.getByRole('link',{name:'Laila Fawzy'})).toBeVisible();
   const typed=panel.getByRole('searchbox',{name:t.searchPhotos});
   await typed.fill('coast');
   await typed.evaluate((element:HTMLInputElement)=>element.setSelectionRange(2,2));
   expect((await call(watcher.page.request,'PUT',`boards/${board}/background`,{colour:'green'})).status).toBe(200);
   await expect(body).toHaveAttribute('data-ground-colour','green');
   await expect(typed).toHaveValue('coast');
   await expect(typed).toBeFocused();
   expect(await typed.evaluate((element:HTMLInputElement)=>[element.selectionStart,element.selectionEnd])).toEqual([2,2]);
   await typed.fill('');

   // An image of their own.
   await inner.locator('#board-menu-back').click();
   await panel.locator('#background-file').setInputFiles({name:'ground.png',mimeType:'image/png',buffer:png});
   await expect(inner.locator('#status')).toHaveText(t.backgroundUploaded);
   await expect(body).toHaveAttribute('data-ground','image');
   await expect.poll(()=>body.evaluate(element=>getComputedStyle(element).backgroundImage)).toContain('/api/files/');

   // The photo library: its newest at first, then a search; each photo names whom it is by.
   await panel.getByRole('button',{name:t.photos,exact:true}).click();
   await expect(panel.getByRole('link',{name:'Laila Fawzy'})).toBeVisible();
   await panel.getByRole('searchbox',{name:t.searchPhotos}).fill('sea');
   await panel.getByRole('button',{name:t.search,exact:true}).click();
   const photos=panel.getByRole('list',{name:t.photos});
   await expect(photos.getByRole('link')).toHaveText(['Mona Ali','Karim Saad']);
   await expect(photos.getByRole('link',{name:'Mona Ali'})).toHaveAttribute('href',`${library}/@sea1-by?utm_source=gtmworks&utm_medium=referral`);
   await expect(panel.getByText(t.photosFrom)).toBeVisible();
   await photos.getByRole('radio',{name:fill(t.usePhotoBy,'Mona Ali')}).click();
   await expect(inner.locator('#status')).toHaveText(fill(t.photoChosen,'Mona Ali'));
   await expect.poll(()=>body.evaluate(element=>getComputedStyle(element).backgroundImage)).toContain(`${library}/i/sea1.png`);
   // Its credit at the board's foot, for everyone on it.
   const credit=inner.locator('#board-credit');
   await expect(credit).toContainText(fill(t.photoBy,'Mona Ali',t.photoLibraryName));
   await expect(credit.getByRole('link',{name:t.photoLibraryName})).toHaveAttribute('href',`${library}/?utm_source=gtmworks&utm_medium=referral`);
   await expect(theirs.locator('#board-credit')).toContainText('Mona Ali');
   await page.screenshot({path:test.info().outputPath(`plan-board-background-photo-${language}.png`)});
   // After a reload it is still there.
   await page.reload();
   await expect(inside(page).locator('#board-credit')).toContainText('Mona Ali');
   await expect(inside(page).locator('body')).toHaveAttribute('data-ground','image');

   // The Activity panel says each change.
   const again=inside(page);
   await again.getByRole('button',{name:t.boardMenu,exact:true}).click();
   const menuAgain=again.getByRole('dialog',{name:t.boardMenu,exact:true});
   await menuAgain.getByRole('button',{name:t.activityTitle}).click();
   const activity=again.getByRole('dialog',{name:t.activityTitle});
   await expect(activity).toContainText(fill(t.didBoardBackgroundPhoto,'مراجع','','','Mona Ali'));
   await expect(activity).toContainText(fill(t.didBoardBackgroundImage,'مراجع'));
   await expect(activity).toContainText(fill(t.didBoardBackground,'مراجع','','',t.gradientDusk));
   await again.getByRole('button',{name:new RegExp(t.back)}).click();

   // Print, export and share: the board's link and a QR code of it, its JSON and its CSV, and its print.
   await menuAgain.getByRole('button',{name:t.printExport}).click();
   const share=again.getByRole('dialog',{name:t.printExport});
   const link=new URL(`${frame}/b/${board}`,page.url()).href;
   await expect(share.getByRole('textbox',{name:t.boardLink})).toHaveValue(link);
   await share.getByRole('button',{name:t.showQr}).click();
   const qr=again.getByRole('dialog',{name:t.qrCodeTitle});
   await expect(qr.getByRole('img',{name:t.qrCodeBoard}).locator('svg path.qr-dark')).toHaveCount(1);
   await expect(qr.getByText(t.qrSaid)).toBeVisible();
   await expect(qr.getByRole('button',{name:t.download})).toBeVisible();
   await again.locator('#board-menu-back').click();
   await expect(share).toBeVisible();
   let download=page.waitForEvent('download');
   await share.getByRole('link',{name:t.exportJson}).click();
   const json=JSON.parse(readFileSync(await (await download).path(),'utf8'));
   expect(json).toMatchObject({id:board,name:`Grounds ${language}`,background:{photo:{id:'sea1',by:'Mona Ali'}},lists:[{name:'Ideas',cards:[{name:'Teaser'}]}]});
   download=page.waitForEvent('download');
   await share.getByRole('link',{name:t.exportCsv}).click();
   const saved=await download;
   expect(saved.suggestedFilename()).toBe(`Grounds-${language}.csv`);
   const csv=readFileSync(await saved.path(),'utf8');
   expect(csv.split('\r\n')[0]).toBe(`﻿${['csvCard','csvNumber','csvName','csvLink','csvDescription','csvList','csvLabels','csvMembers','csvStart','csvDue','csvComplete','csvArchived','csvChecklistDone','csvChecklistTotal','csvAttachments','csvComments','csvVotes'].map(name=>t[name]).join(',')}`);
   expect(csv).toContain(`,Teaser,${new URL(page.url()).origin}${frame}/c/`);
   const pageInside=page.frames().find(one=>one.url().includes('/plan/addon/'))!;
   await pageInside.evaluate(()=>{ (window as unknown as {printed:number}).printed=0; window.print=()=>{ (window as unknown as {printed:number}).printed++; }; });
   await share.getByRole('button',{name:t.printBoard}).click();
   expect(await pageInside.evaluate(()=>(window as unknown as {printed:number}).printed)).toBe(1);
   await expect(share).toBeHidden();
   // A list longer than the screen prints whole, through its last card.
   for(let n=1;n<=30;n++) await call(request,'POST',`lists/${list}/cards`,{name:`Long ${n}`});
   await expect(again.locator('#canvas .card',{hasText:'Long 30'})).toHaveCount(1);
   await page.emulateMedia({media:'print'});
   const cards=again.locator('#canvas .list',{hasText:'Ideas'}).locator('.cards');
   expect(await cards.evaluate(element=>element.scrollHeight<=element.clientHeight+1)).toBe(true);
   expect(await again.locator('#canvas .list',{hasText:'Ideas'}).evaluate(element=>element.getBoundingClientRect().height>window.innerHeight)).toBe(true);
   await expect(again.locator('#board-name')).toBeVisible();
   await expect(again.locator('#canvas .list-name',{hasText:'Ideas'})).toBeVisible();
   await expect(again.locator('#canvas .card',{hasText:'Teaser'})).toBeVisible();
   await expect(again.locator('#board-menu-button')).toBeHidden();
   await expect(again.locator('#board-credit')).toBeHidden();
   await expect.poll(()=>again.locator('body').evaluate(element=>getComputedStyle(element).backgroundImage)).toBe('none');
   await page.emulateMedia({media:'screen'});

   // Taken off again.
   await again.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await menuAgain.getByRole('button',{name:t.boardBackground}).click();
   await again.locator('#board-menu').getByRole('button',{name:t.removeBackground}).click();
   await expect(again.locator('body')).toHaveAttribute('data-ground','none');
   await expect(again.locator('#board-credit')).toBeHidden();
   await expect(theirs.locator('body')).toHaveAttribute('data-ground','none');
  } finally {
   query(`update public.people set language='en' where id='${reviewer}'`);
   await Promise.all([context.close(),watcher.context.close()]);
  }
 });
}

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`a Member sets a Plan card's cover from the photo library, with its credit on the open card, in ${language==='en'?'English':'Arabic'} (#1775)`,async({browser})=>{
  query(`update public.people set language='${language}' where id='${reviewer}'`);
  const {context,page}=await signedIn(browser,'reviewer@example.com');
  const request=page.request;
  try {
   const board=(await call(request,'POST','boards',{name:`Card covers ${language}`})).body.id as string;
   const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Launch poster'})).body.id as string;
   await page.goto(`${frame}/c/${card}`);
   const inner=inside(page);
   const open=inner.getByRole('dialog',{name:'Launch poster'});
   await expect(open).toBeVisible();
   const front=inner.locator(`#canvas [data-card="${card}"]`);
   await open.getByRole('button',{name:t.cover,exact:true}).first().click();
   const popover=open.getByRole('dialog',{name:t.cover});
   // The library's newest is shown as the Cover popover opens, then a search; each photo names whom it is by.
   await expect(popover.getByRole('link',{name:'Laila Fawzy'})).toBeVisible();
   await popover.getByRole('searchbox',{name:t.searchPhotos}).fill('sea');
   await popover.getByRole('button',{name:t.search,exact:true}).click();
   // The search's redraw keeps the focus on the button pressed, never taking it to the search box.
   await expect(popover.getByRole('button',{name:t.search,exact:true})).toBeFocused();
   const photos=popover.getByRole('list',{name:t.photos});
   await expect(photos.getByRole('link')).toHaveText(['Mona Ali','Karim Saad']);
   await expect(photos.getByRole('link',{name:'Mona Ali'})).toHaveAttribute('href',`${library}/@sea1-by?utm_source=gtmworks&utm_medium=referral`);
   await photos.getByRole('radio',{name:fill(t.usePhotoBy,'Mona Ali')}).click();
   await expect(inner.locator('#status')).toHaveText(fill(t.coverPhotoChosen,'Mona Ali'));
   // The photo on the card's front, and under it on the open card its credit, linked back to the library.
   await expect(front.locator('.card-cover img')).toHaveAttribute('src',`${library}/i/sea1.png`);
   const credit=open.locator('.card-window-cover .photo-credit');
   await expect(credit).toContainText(fill(t.photoBy,'Mona Ali',t.photoLibraryName));
   await expect(credit.getByRole('link',{name:t.photoLibraryName})).toHaveAttribute('href',`${library}/?utm_source=gtmworks&utm_medium=referral`);
   // Made full with the photo kept.
   await popover.getByRole('radio',{name:t.coverFull}).click();
   await expect(front).toHaveClass(/cover-full/);
   await expect(open.locator('.card-window-cover img')).toHaveAttribute('src',`${library}/i/sea1.png`);
   // Still there after the page is read again.
   await page.reload();
   await expect(inside(page).getByRole('dialog',{name:'Launch poster'}).locator('.card-window-cover .photo-credit')).toContainText(fill(t.photoBy,'Mona Ali',t.photoLibraryName));
   await expect(inside(page).locator(`#canvas [data-card="${card}"]`)).toHaveClass(/cover-full/);
  } finally {
   query(`update public.people set language='en' where id='${reviewer}'`);
   await context.close();
  }
 });
}

test('a Viewer reads a board\'s background and its credit, prints and exports it, and is offered no change of it (#1382)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  const board=(await call(page.request,'POST','boards',{name:'Seen'})).body.id as string;
  await call(page.request,'PUT',`boards/${board}/background`,undefined,{'x-plan-board-photo':'sea2'});
  await viewer.page.goto(`${frame}/b/${board}`);
  const inner=inside(viewer.page);
  await expect(inner.locator('#board-credit')).toContainText(fill(en.photoBy,'Karim Saad',en.photoLibraryName));
  await inner.getByRole('button',{name:en.boardMenu,exact:true}).click();
  const menu=inner.getByRole('dialog',{name:en.boardMenu});
  await expect(menu.getByRole('button',{name:en.printExport})).toBeVisible();
  await expect(menu.getByRole('button',{name:en.boardBackground})).toHaveCount(0);
 } finally { await Promise.all([context.close(),viewer.context.close()]); }
});

// #2458: Create new board offers the install's library photos beside its colours and gradients while the photo key is set
// (as on this lane); the board is made with the photo chosen as its background, read from the library by the gate.
for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`a Member makes a board in Create new board with a library photo as its background, in ${language==='en'?'English':'Arabic'} (#2458)`,async({browser})=>{
  query(`update public.people set language='${language}' where id='20000000-0000-0000-0000-000000000003'`);
  const {context,page}=await signedIn(browser,'reviewer@example.com');
  try {
   await page.goto(frame);
   const home=inside(page);
   await home.locator('#create-board-button').click();
   const pop=home.locator('#create-board');
   await expect(pop.locator('#create-photos')).toBeVisible();
   await pop.getByRole('radio',{name:fill(t.usePhotoBy,'Laila Fawzy')}).click();
   await expect(pop.getByRole('radio',{name:fill(t.usePhotoBy,'Laila Fawzy')})).toHaveAttribute('aria-checked','true');
   await pop.locator('#board-name').fill(`Photo board ${language}`);
   await pop.screenshot({path:test.info().outputPath(`create-board-photo-${language}.png`)});
   await pop.getByRole('button',{name:t.create,exact:true}).click();
   await expect(home.locator('#board-name')).toHaveText(`Photo board ${language}`);
   const id=/\/b\/([0-9a-f-]{36})/.exec(page.frames().map(one=>one.url()).find(url=>/\/b\//.test(url))??'')?.[1];
   expect(id).toBeTruthy();
   const read=(await call(page.request,'GET',`boards/${id}`)).body;
   expect(read.background.photo).toMatchObject({id:'new1',by:'Laila Fawzy'});
  } finally { await context.close(); }
 });
}
