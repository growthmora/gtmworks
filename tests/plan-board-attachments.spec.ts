import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import zlib from 'node:zlib';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// #1375 (spec #1365, stories 45 to 47): a Plan card's attachments, its cover and its stickers. First at the Add-on's own
// HTTP interface through gtmworks's gate, where a file is kept in the install's storage under its Company and read only by
// people who may see its board; then as a person attaches, views, covers and sticks in the browser, in English.
const reviewer='20000000-0000-0000-0000-000000000003';
const company='10000000-0000-0000-0000-000000000001';
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
const en=catalogues.en;
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

// Files made here: a one-pixel PNG, a one-page PDF and a text file.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const pdf=Buffer.from(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj
trailer<</Root 1 0 R>>
%%EOF
`);
const text=Buffer.from('Notes for the launch.\n');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame,viewport={width:1280,height:900}) {
 const context=await browser.newContext({viewport});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown,prefix=addon) {
 const answer=await request.fetch(`${prefix}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
/** A file sent as the page sends it: its bytes as the body, its name in the upload header, its type as the request's. */
async function send(request:APIRequestContext,path:string,name:string,type:string,bytes:Buffer,prefix=addon,failOnStatusCode?:boolean) {
 const answer=await request.fetch(`${prefix}/api/${path}`,{failOnStatusCode,method:'POST',headers:{'content-type':type,'x-plan-board-upload':encodeURIComponent(name)},data:bytes});
 return {status:answer.status(),body:read(await answer.text())};
}
/** The files of a Company in the storage bucket. */
const stored=async (of=company)=>(await laneRowsAsync(`select name from storage.objects where bucket_id='plan-board' and name like '${of}/%' order by name`)).map(row=>String(row.name).split('/')[1]);
type Entry={kind:string,card:string|null,before:unknown,after:unknown};
const activity=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/activity`)).body as Entry[];

test('through the gate, files go to the install\'s storage under the Company, are read only by people who may see the board, and attachments are renamed, deleted and made the cover',async({browser,playwright})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const other=await signedIn(browser,'multi@example.com','/c/alder/home');
 const visitor=await playwright.request.newContext({baseURL:new URL(page.url()).origin});
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Attachments'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
  const before=(await stored());
  // A file is kept in the Company's folder of the storage, by a new id; the card names it, its type and size.
  const photo=await send(request,`cards/${card}/attachments`,'Launch photo.png','image/png',png);
  expect(photo.status).toBe(201);
  const attached=photo.body.attachments.find((one:{id:string})=>one.id===photo.body.attachment);
  expect(attached).toMatchObject({name:'Launch photo.png',type:'image/png',size:png.length,url:null,by:reviewer});
  expect((await stored())).toEqual([...before,attached.file].sort());
  // Nothing of the file is in the Engine's or the Add-on's tables: only its id.
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.attachments where file='${attached.file}'`))).toEqual([{n:1}]);
  // It is read through the gate: an image in place, or saved with `?download`.
  let file=await request.get(`${addon}/api/files/${attached.file}`);
  expect([file.status(),file.headers()['content-type'],file.headers()['content-disposition']]).toEqual([200,'image/png',`inline; filename*=UTF-8''Launch%20photo.png`]);
  expect(Buffer.compare(await file.body(),png)).toBe(0);
  expect(file.headers()['x-content-type-options']).toBe('nosniff');
  expect(file.headers()['cache-control']).toBe('private, max-age=31536000, immutable');
  file=await request.get(`${addon}/api/files/${attached.file}?download`);
  expect([file.headers()['content-disposition'],file.headers()['cache-control']]).toEqual([`attachment; filename*=UTF-8''Launch%20photo.png`,'private, no-store']);
  // A PDF opens in place too; any other file is saved, never shown as a page of gtmworks.
  const brief=await send(request,`cards/${card}/attachments`,'Brief.pdf','application/pdf',pdf);
  const briefFile=brief.body.attachments.find((one:{id:string})=>one.id===brief.body.attachment).file;
  file=await request.get(`${addon}/api/files/${briefFile}`);
  expect([file.headers()['content-type'],file.headers()['content-disposition'],file.headers()['cache-control']]).toEqual(['application/pdf',`inline; filename*=UTF-8''Brief.pdf`,'private, no-store']);
  const notes=await send(request,`cards/${card}/attachments`,'notes.html','text/html',text);
  const notesFile=notes.body.attachments.find((one:{id:string})=>one.id===notes.body.attachment).file;
  file=await request.get(`${addon}/api/files/${notesFile}`);
  expect([file.headers()['content-type'],file.headers()['content-disposition']]).toEqual(['application/octet-stream',`attachment; filename*=UTF-8''notes.html`]);
  expect(file.headers()['content-security-policy']).toContain('sandbox');
  // A link, with its display text, or its address when it has none; an address that is no web address is refused.
  const link=await call(request,'POST',`cards/${card}/attachments`,{url:'https://example.com/brief',name:'  The brief  '});
  expect(link.status).toBe(201);
  expect(link.body.attachments.find((one:{id:string})=>one.id===link.body.attachment)).toMatchObject({name:'The brief',url:'https://example.com/brief',file:null,type:null,size:null});
  const bare=await call(request,'POST',`cards/${card}/attachments`,{url:'https://example.com/plan'});
  expect(bare.body.attachments.find((one:{id:string})=>one.id===bare.body.attachment).name).toBe('https://example.com/plan');
  for(const url of ['javascript:alert(1)','ftp://example.com/x','',' ',42]) expect(await call(request,'POST',`cards/${card}/attachments`,{url}),String(url)).toEqual({status:400,body:{error:'linkInvalid'}});
  // Renamed; a name is needed and is at most 256 letters.
  expect((await call(request,'PATCH',`attachments/${link.body.attachment}`,{name:'Final brief'})).body.attachments.find((one:{id:string})=>one.id===link.body.attachment).name).toBe('Final brief');
  expect(await call(request,'PATCH',`attachments/${link.body.attachment}`,{name:'  '})).toEqual({status:400,body:{error:'nameMissing'}});
  expect(await call(request,'PATCH',`attachments/${link.body.attachment}`,{name:'x'.repeat(257)})).toEqual({status:400,body:{error:'nameTooLong'}});
  // A file past 10 MiB is refused and nothing of it is kept.
  const large=await send(request,`cards/${card}/attachments`,'large.bin','application/octet-stream',Buffer.alloc(10*1024*1024+1));
  expect([large.status,large.body]).toEqual([413,{error:'fileTooLarge'}]);
  expect((await stored()).length).toBe(before.length+3);

  // The cover: an image attachment, at half size first, then full; a colour in its place; an upload made the cover.
  const cover=await call(request,'PUT',`cards/${card}/cover`,{attachment:photo.body.attachment});
  expect(cover.body.cover).toEqual({attachment:photo.body.attachment,colour:null,size:'half'});
  expect((await call(request,'PUT',`cards/${card}/cover`,{size:'full'})).body.cover).toEqual({attachment:photo.body.attachment,colour:null,size:'full'});
  expect((await call(request,'PUT',`cards/${card}/cover`,{colour:'teal'})).body.cover).toEqual({attachment:null,colour:'teal',size:'full'});
  expect(await call(request,'PUT',`cards/${card}/cover`,{attachment:brief.body.attachment})).toEqual({status:400,body:{error:'notImage'}});
  expect(await call(request,'PUT',`cards/${card}/cover`,{attachment:link.body.attachment})).toEqual({status:400,body:{error:'notImage'}});
  expect(await call(request,'PUT',`cards/${card}/cover`,{colour:'gold'})).toEqual({status:400,body:{error:'colourInvalid'}});
  expect(await call(request,'PUT',`cards/${card}/cover`,{size:'large'})).toEqual({status:400,body:{error:'sizeInvalid'}});
  const upload=await send(request,`cards/${card}/attachments?cover=true`,'cover.png','image/png',png);
  expect(upload.body.cover).toEqual({attachment:upload.body.attachment,colour:null,size:'full'});
  // A file that is no image is no cover, and is not kept.
  const kept=(await stored());
  expect(await send(request,`cards/${card}/attachments?cover=true`,'notes.txt','text/plain',text)).toEqual({status:400,body:{error:'notImage'}});
  await expect.poll(async ()=>(await stored())).toEqual(kept);
  // Removed.
  expect((await call(request,'DELETE',`cards/${card}/cover`)).body.cover).toBeNull();
  await call(request,'PUT',`cards/${card}/cover`,{attachment:photo.body.attachment});

  // Who reads the files: a Viewer of the Company (who changes nothing, and stores nothing), nobody of another Company,
  // and a visitor only once the board is public.
  expect((await viewer.page.request.get(`${addon}/api/files/${attached.file}`)).status()).toBe(200);
  expect(await send(viewer.page.request,`cards/${card}/attachments`,'mine.png','image/png',png)).toEqual({status:403,body:{error:'readOnly'}});
  expect(await call(viewer.page.request,'PATCH',`attachments/${photo.body.attachment}`,{name:'Mine'})).toEqual({status:403,body:{error:'readOnly'}});
  expect(await call(viewer.page.request,'DELETE',`attachments/${photo.body.attachment}`)).toEqual({status:403,body:{error:'readOnly'}});
  expect(await call(viewer.page.request,'PUT',`cards/${card}/cover`,{colour:'red'})).toEqual({status:403,body:{error:'readOnly'}});
  await expect.poll(async ()=>(await stored())).toEqual(kept);
  await query(`insert into public.company_addons(company_id,addon,turned_on) values ('10000000-0000-0000-0000-000000000003','plan-board',true)
   on conflict (company_id,addon) do update set turned_on=true`);
  expect((await other.page.request.get(`/c/alder/plan/addon/api/files/${attached.file}`)).status()).toBe(404);
  expect((await send(other.page.request,`cards/${card}/attachments`,'theirs.png','image/png',png,'/c/alder/plan/addon')).status).toBe(404);
  expect((await stored('10000000-0000-0000-0000-000000000003'))).toEqual([]);
  expect((await visitor.get(`${addon}/api/files/${attached.file}`)).status()).toBe(404);
  expect((await call(request,'PATCH',`boards/${board}`,{visibility:'public'})).status).toBe(200);
  expect((await visitor.get(`${addon}/api/files/${attached.file}`)).status()).toBe(200);
  expect((await visitor.fetch(`${addon}/api/cards/${card}/attachments`,{method:'POST',headers:{'content-type':'image/png','x-plan-board-upload':'v.png'},data:png})).status()).toBe(404);
  // Nor is a file read by an id no attachment or sticker names.
  expect((await request.get(`${addon}/api/files/0b0a0000-0000-4000-8000-00000000dead`)).status()).toBe(404);

  // Deleted: the attachment, its cover, and its file in the storage.
  const deleted=await call(request,'DELETE',`attachments/${photo.body.attachment}`);
  expect(deleted.body.cover).toBeNull();
  expect(deleted.body.attachments.map((one:{id:string})=>one.id)).not.toContain(photo.body.attachment);
  expect((await request.get(`${addon}/api/files/${attached.file}`)).status()).toBe(404);
  // Its file was listed with the row's delete; the worker deletes it and takes it off the list.
  await expect.poll(async ()=>(await stored()),{timeout:20000}).not.toContain(attached.file);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_drops where company_id='${company}'`)),{timeout:20000}).toEqual([{n:0}]);

  const kinds=(await activity(request,board)).filter(entry=>entry.card===card).map(entry=>entry.kind);
  expect(kinds.slice(0,14)).toEqual(['card.cover_changed','card.attachment_deleted','card.cover_changed','card.cover_changed','card.cover_changed',
   'card.attachment_added','card.cover_changed','card.cover_changed','card.cover_changed','card.attachment_renamed','card.attachment_added',
   'card.attachment_added','card.attachment_added','card.attachment_added']);
 } finally { await Promise.all([context.close(),viewer.context.close(),other.context.close(),visitor.dispose()]); }
});

test('through the gate, stickers of gtmworks\'s own set and a person\'s uploads are placed, moved, turned and taken off, and an upload deleted goes from every card',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const manager=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Stickers'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Stuck'})).body.id as string;
  expect((await call(request,'POST',`boards/${board}/members`,{person:'20000000-0000-0000-0000-000000000002',role:'member'})).status).toBe(201);
  // gtmworks's own sticker, by its name, where it stands and how far it is turned.
  const star=await call(request,'POST',`cards/${card}/stickers`,{sticker:'star',x:40,y:50,rotate:10});
  expect(star.status).toBe(201);
  expect(star.body.stickers).toEqual([{id:star.body.sticker,sticker:'star',file:null,x:40,y:50,rotate:10}]);
  expect((await request.get(`${addon}/stickers/star.svg`)).headers()['content-type']).toContain('image/svg+xml');
  for(const [body,reason] of [[{sticker:'unicorn',x:1,y:1},'stickerInvalid'],[{sticker:'star',x:101,y:1},'placeInvalid'],[{sticker:'star',x:1,y:-1},'placeInvalid'],
   [{sticker:'star',x:1,y:1,rotate:181},'placeInvalid'],[{x:1,y:1},'stickerInvalid']] as const) {
   expect(await call(request,'POST',`cards/${card}/stickers`,body),JSON.stringify(body)).toEqual({status:400,body:{error:reason}});
  }
  // Moved and turned.
  const moved=await call(request,'PATCH',`stickers/${star.body.sticker}`,{x:12.5,y:80});
  expect(moved.body.stickers[0]).toMatchObject({x:12.5,y:80,rotate:10});
  expect((await call(request,'PATCH',`stickers/${star.body.sticker}`,{rotate:-30})).body.stickers[0]).toMatchObject({x:12.5,y:80,rotate:-30});
  // A file is sent only where one is taken: anywhere else the gate refuses it and keeps nothing.
  const none=(await stored());
  for(const path of [`cards/${card}/stickers`,`boards/${board}/labels`,`cards/${card}`]) {
   expect(await send(request,path,'stray.png','image/png',png),path).toEqual({status:400,body:{error:'noFileHere'}});
  }
  expect((await stored())).toEqual(none);
  // A person's upload: an image alone, theirs to place; another person neither places nor deletes it.
  const before=(await stored());
  expect(await send(request,'me/stickers','sticker.txt','text/plain',text)).toEqual({status:400,body:{error:'notImage'}});
  await expect.poll(async ()=>(await stored())).toEqual(before);
  const mine=await send(request,'me/stickers','sticker.png','image/png',png);
  expect(mine.status).toBe(201);
  expect((await stored())).toEqual([...before,mine.body.file].sort());
  expect((await call(request,'GET','me/stickers')).body).toEqual([{id:mine.body.id,file:mine.body.file,type:'image/png'}]);
  expect((await call(manager.page.request,'GET','me/stickers')).body).toEqual([]);
  expect(await call(manager.page.request,'POST',`cards/${card}/stickers`,{upload:mine.body.id,x:5,y:5})).toEqual({status:400,body:{error:'stickerInvalid'}});
  expect((await call(manager.page.request,'DELETE',`me/stickers/${mine.body.id}`)).status).toBe(404);
  const placed=await call(request,'POST',`cards/${card}/stickers`,{upload:mine.body.id,x:60,y:30,rotate:0});
  expect(placed.body.stickers[1]).toEqual({id:placed.body.sticker,sticker:null,file:mine.body.file,x:60,y:30,rotate:0});
  // Whoever reads the board sees the sticker's image.
  expect((await viewer.page.request.get(`${addon}/api/files/${mine.body.file}`)).status()).toBe(200);
  // A Viewer places, moves and uploads nothing.
  expect(await call(viewer.page.request,'POST',`cards/${card}/stickers`,{sticker:'heart',x:5,y:5})).toEqual({status:403,body:{error:'readOnly'}});
  expect(await call(viewer.page.request,'PATCH',`stickers/${star.body.sticker}`,{x:5})).toEqual({status:403,body:{error:'readOnly'}});
  expect(await send(viewer.page.request,'me/stickers','v.png','image/png',png)).toEqual({status:403,body:{error:'readOnly'}});
  // Taken off.
  expect((await call(request,'DELETE',`stickers/${star.body.sticker}`)).body.stickers.map((one:{id:string})=>one.id)).toEqual([placed.body.sticker]);
  // An upload deleted goes from every card it was on, and from the storage.
  expect((await call(request,'DELETE',`me/stickers/${mine.body.id}`)).body).toEqual({id:mine.body.id});
  expect((await call(request,'GET',`boards/${board}`)).body.lists[0].cards[0].stickers).toEqual([]);
  await expect.poll(async ()=>(await stored()),{timeout:20000}).toEqual(before);
  expect((await call(request,'GET','me/stickers')).body).toEqual([]);
  // At most 30 on one card.
  for(let index=0;index<30;index++) await call(request,'POST',`cards/${card}/stickers`,{sticker:'heart',x:index,y:index});
  expect(await call(request,'POST',`cards/${card}/stickers`,{sticker:'heart',x:1,y:1})).toEqual({status:409,body:{error:'tooManyStickers'}});
  const kinds=(await activity(request,board)).map(entry=>entry.kind);
  expect(kinds.slice(30,36)).toEqual(['card.sticker_removed','card.sticker_removed','card.sticker_placed','card.sticker_moved','card.sticker_moved','card.sticker_placed']);
 } finally { await Promise.all([context.close(),manager.context.close(),viewer.context.close()]); }
});

test('a copied list keeps its cards\' attachments, covers and stickers, each file copied as the copy\'s own (#1655)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Copied files'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Launch'})).body.id as string;
  const coloured=(await call(request,'POST',`lists/${list}/cards`,{name:'Coloured'})).body.id as string;
  await call(request,'PUT',`cards/${coloured}/cover`,{colour:'teal'});
  // A cover that is a library photo (#1775), kept as the row holds it: no file of the install's to copy.
  const photographed=(await call(request,'POST',`lists/${list}/cards`,{name:'Photographed'})).body.id as string;
  await query(`update plan_board.cards set cover_photo='{"id":"sea1","image":"https://images.example/sea1.png","thumb":"https://images.example/sea1-small.png","link":"https://library.example/photos/sea1","by":"Mona Ali","byLink":"https://library.example/@mona"}' where id='${photographed}'`);
  // A photo, a PDF and a link, the photo the card's cover at full size; a sticker of gtmworks's and one person's upload.
  const photo=await send(request,`cards/${card}/attachments`,'Launch photo.png','image/png',png);
  const photoFile=(photo.body.attachments as Array<{id:string,file:string}>).find(one=>one.id===photo.body.attachment)!.file;
  const brief=await send(request,`cards/${card}/attachments`,'Brief.pdf','application/pdf',pdf);
  const briefFile=(brief.body.attachments as Array<{id:string,file:string}>).find(one=>one.id===brief.body.attachment)!.file;
  await call(request,'POST',`cards/${card}/attachments`,{url:'https://example.com/brief',name:'The brief'});
  await call(request,'PUT',`cards/${card}/cover`,{attachment:photo.body.attachment,size:'full'});
  const star=await call(request,'POST',`cards/${card}/stickers`,{sticker:'star',x:40,y:50,rotate:10});
  const mine=await send(request,'me/stickers','sticker.png','image/png',png);
  const placed=await call(request,'POST',`cards/${card}/stickers`,{upload:mine.body.id,x:60,y:30});

  // Copied: the card with its attachments, its cover and its stickers.
  expect((await call(request,'POST',`lists/${list}/copy`,{name:'Ideas again'})).status).toBe(201);
  const read=(await call(request,'GET',`boards/${board}`)).body;
  const copiedList=read.lists.find((one:{id:string,name:string})=>one.id!==list&&one.name==='Ideas again');
  const copy=copiedList.cards.find((one:{name:string})=>one.name==='Launch') as
   {id:string,attachments:Array<{id:string,name:string,file:string|null,url:string|null}>,cover:{attachment:string,colour:string|null,size:string},
    stickers:Array<{id:string,sticker:string|null,file:string|null,x:number,y:number,rotate:number}>};
  expect(copiedList.cards.find((one:{name:string})=>one.name==='Coloured').cover).toEqual({attachment:null,colour:'teal',size:'half'});
  // A library photo cover comes with the copy too, with its credit (#1775), and needs no file of its own.
  expect(copiedList.cards.find((one:{name:string})=>one.name==='Photographed').cover).toMatchObject({attachment:null,colour:null,size:'half',photo:{id:'sea1',by:'Mona Ali'}});
  const copiedPhoto=copy.attachments.find(one=>one.name==='Launch photo.png')!;
  const copiedBrief=copy.attachments.find(one=>one.name==='Brief.pdf')!;
  // Each file is the copy's own in the storage, and reads at once: from its source until the worker has written it.
  expect(copiedPhoto.file).not.toBe(photoFile);
  expect(copiedBrief.file).not.toBe(briefFile);
  expect(copy.attachments.find(one=>one.name==='The brief')).toMatchObject({file:null,url:'https://example.com/brief'});
  for(const [file,bytes] of [[copiedPhoto.file,png],[copiedBrief.file,pdf]] as const) {
   const answer=await request.get(`${addon}/api/files/${file}`);
   expect([answer.status(),Buffer.from(await answer.body()).equals(bytes)]).toEqual([200,true]);
  }
  // Its cover is the copy's own attachment, at the size it was; its stickers stand and turn as they did, in new rows.
  expect(copy.cover).toEqual({attachment:copiedPhoto.id,colour:null,size:'full'});
  expect(copy.stickers.map(one=>[one.sticker,one.file,one.x,one.y,one.rotate])).toEqual([
   ['star',null,40,50,10],[null,mine.body.file,60,30,0]]);
  expect(copy.stickers.map(one=>one.id)).not.toEqual([star.body.sticker,placed.body.sticker]);
  // The worker writes each copy's file, and nothing waits.
  await expect.poll(async()=>{ const files=await stored(); return [copiedPhoto.file,copiedBrief.file].every(file=>file!==null&&files.includes(file)); },{timeout:20000}).toBe(true);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_writes where company_id='${company}'`)),{timeout:20000}).toEqual([{n:0}]);

  // The source card deleted from its archive takes its attachments' files, and none of the copy's: it has its own.
  await call(request,'PATCH',`cards/${card}`,{archived:true});
  expect((await call(request,'POST',`boards/${board}/archived`,{act:'delete',cards:[card]})).body.cards).toEqual([card]);
  await expect.poll(async ()=>(await stored()),{timeout:20000}).not.toContain(photoFile);
  expect((await stored())).toEqual(expect.arrayContaining([copiedPhoto.file,copiedBrief.file]));
  const kept=await request.get(`${addon}/api/files/${copiedPhoto.file}`);
  expect([kept.status(),Buffer.from(await kept.body()).equals(png)]).toEqual([200,true]);
 } finally { await context.close(); }
});

test('a Company\'s Plan board data deleted takes the files of its rows with it, and keeps the files of a board made after the request',async({browser})=>{
 const alder='10000000-0000-0000-0000-000000000003', at='/c/alder/plan/addon';
 await query(`insert into public.company_addons(company_id,addon,turned_on) values ('${alder}','plan-board',true) on conflict (company_id,addon) do update set turned_on=true`);
 const {context,page}=await signedIn(browser,'multi@example.com','/c/alder/home');
 const request=page.request;
 try {
  const cardOn=async(name:string)=>{
   const board=(await call(request,'POST','boards',{name},at)).body.id as string;
   const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'},at)).body.id as string;
   return {board,card:(await call(request,'POST',`lists/${list}/cards`,{name:'One'},at)).body.id as string};
  };
  const old=await cardOn('Going');
  const oldFile=(await send(request,`cards/${old.card}/attachments`,'old.png','image/png',png,at)).body.attachments[0].file as string;
  const sticker=(await send(request,'me/stickers','sticker.png','image/png',png,at)).body.file as string;
  const kept=await cardOn('Staying');
  const keptFile=(await send(request,`cards/${kept.card}/attachments`,'kept.png','image/png',png,at)).body.attachments[0].file as string;
  expect((await stored(alder))).toEqual([oldFile,sticker,keptFile].sort());
  // The request's cutoff falls between the two boards: the first goes with its file, and the sticker uploaded before it.
  await query(`insert into public.addon_erasures(company_id,addon,requested_at) select '${alder}','plan-board',made_at-interval '1 microsecond'
   from plan_board.boards where id='${kept.board}'`);
  await expect.poll(async ()=>(await stored(alder)),{timeout:20000}).toEqual([keptFile]);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_drops where company_id='${alder}'`)),{timeout:20000}).toEqual([{n:0}]);
  expect((await request.get(`${at}/api/files/${keptFile}`)).status()).toBe(200);
  expect((await call(request,'GET',`boards/${old.board}`,undefined,at)).status).toBe(404);
 } finally {
  await query(`delete from public.addon_erasures where company_id='${alder}' and addon='plan-board'`);
  await context.close();
 }
});

test('a Plan card deleted from the archive, and a closed board deleted, take their attachments\' files with them',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const cardOn=async(name:string)=>{
   const board=(await call(request,'POST','boards',{name})).body.id as string;
   const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   const card=(await call(request,'POST',`lists/${list}/cards`,{name:'One'})).body.id as string;
   const file=(await send(request,`cards/${card}/attachments`,'one.png','image/png',png)).body.attachments[0].file as string;
   return {board,list,card,file};
  };
  // A card archived, then deleted for good from the board's archive (#1381): its file is listed, and the worker deletes it.
  const archived=await cardOn('Archive');
  // A link names no file, and lists none.
  expect((await call(request,'POST',`cards/${archived.card}/attachments`,{url:'https://example.com'})).status).toBe(201);
  await call(request,'POST',`lists/${archived.list}/archive-cards`,{which:'all'});
  expect((await stored())).toContain(archived.file);
  expect((await call(request,'POST',`boards/${archived.board}/archived`,{act:'delete',cards:[archived.card]})).body.cards).toEqual([archived.card]);
  await expect.poll(async ()=>(await stored()),{timeout:15000}).not.toContain(archived.file);
  // A closed board deleted (#1381): its cards' files go with it.
  const closed=await cardOn('Closed');
  expect((await call(request,'PATCH',`boards/${closed.board}`,{closed:true})).status).toBe(200);
  expect((await call(request,'DELETE',`boards/${closed.board}`)).status).toBe(200);
  await expect.poll(async ()=>(await stored()),{timeout:15000}).not.toContain(closed.file);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_drops where file in ('${archived.file}','${closed.file}')`)),{timeout:15000}).toEqual([{n:0}]);
 } finally { await context.close(); }
});

test('a file the Add-on has not taken ten minutes after it was stored is deleted by the worker, and the Add-on then refuses it rather than name a file that is gone',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 // While this session holds the board, the Add-on's transaction attaching the file waits, as one slow past its answer does.
 const holding=spawn('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-qAt']);
 let waiting:ReturnType<typeof send>|undefined;
 try {
  const board=(await call(request,'POST','boards',{name:'Slow'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Waiting'})).body.id as string;
  holding.stdin.write(`begin;\nselect id from plan_board.boards where id='${board}' for update;\nselect 'held';\n`);
  await new Promise<void>(resolve=>holding.stdout.on('data',chunk=>{ if(String(chunk).includes('held')) resolve(); }));
  waiting=send(request,`cards/${card}/attachments`,'slow.png','image/png',png);
  // The gate lists the file, then stores it (lib/plan-board-files.mjs, listUpload before the write); the Add-on waits on
  // the board. The row can be read before the write lands, so the wait is for both.
  const listedAndStored=async ()=>{
   const listed=(await laneRowsAsync(`select file from public.plan_board_file_drops where company_id='${company}' and upload`)) as {file:string}[];
   const kept=await stored();
   return listed.map(row=>row.file).filter(one=>kept.includes(one));
  };
  await expect.poll(listedAndStored,{timeout:10000}).toHaveLength(1);
  const [file]=await listedAndStored();
  // Ten minutes on, the worker takes it and deletes it.
  await query(`update public.plan_board_file_drops set asked_at=now()-interval '11 minutes' where company_id='${company}' and file='${file}'`);
  await expect.poll(async ()=>(await stored()),{timeout:15000}).not.toContain(file);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_drops where file='${file}'`)),{timeout:15000}).toEqual([{n:0}]);
  // Let go, the Add-on finds the file gone and makes no row for it.
  holding.stdin.end();
  expect(await waiting).toEqual({status:409,body:{error:'fileGone'}});
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.attachments where file='${file}'`))).toEqual([{n:0}]);
 } finally {
  holding.kill();
  // The upload's answer is read before its context closes, so a step that failed above is the one reported.
  await Promise.allSettled([waiting]);
  await context.close();
 }
});

test('a file whose answer the gate gave up on is kept when the Add-on\'s transaction commits after it, and its row names it',async({browser})=>{
 test.setTimeout(120000);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const holding=spawn('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-qAt']);
 try {
  const board=(await call(request,'POST','boards',{name:'Late'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Committed late'})).body.id as string;
  holding.stdin.write(`begin;\nselect id from plan_board.boards where id='${board}' for update;\nselect 'held';\n`);
  await new Promise<void>(resolve=>holding.stdout.on('data',chunk=>{ if(String(chunk).includes('held')) resolve(); }));
  // The gate waits 30 seconds for the Add-on's answer, then answers 503: whether the file was taken is not known.
  const answered=await send(request,`cards/${card}/attachments`,'late.png','image/png',png,addon,false);
  expect(answered.status).toBe(503);
  const [{file}]=(await laneRowsAsync(`select file from public.plan_board_file_drops where company_id='${company}' and upload`)) as {file:string}[];
  expect((await stored())).toContain(file);
  // Let go, the Add-on's transaction commits: the file it took off the list stays, named by its row.
  holding.stdin.end();
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from plan_board.attachments where file='${file}'`)),{timeout:10000}).toEqual([{n:1}]);
  expect((await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_drops where file='${file}'`))).toEqual([{n:0}]);
  // A file listed now is deleted by the worker's next pass: once it is gone, that pass, after the commit, has left the
  // committed file alone, and it is still read.
  await query(`insert into public.plan_board_file_drops(company_id,file) values ('${company}','0b0a0000-0000-4000-8000-00000000c0de')`);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_drops where file='0b0a0000-0000-4000-8000-00000000c0de'`)),{timeout:15000}).toEqual([{n:0}]);
  expect((await stored())).toContain(file);
  expect((await request.get(`${addon}/api/files/${file}`)).status()).toBe(200);
 } finally {
  holding.kill();
  await context.close();
 }
});

test('a sticker uploaded while a request to delete the Company\'s Plan board data has not committed stays, and so does its file',async({browser})=>{
 const alder='10000000-0000-0000-0000-000000000003', at='/c/alder/plan/addon';
 await query(`insert into public.company_addons(company_id,addon,turned_on) values ('${alder}','plan-board',true) on conflict (company_id,addon) do update set turned_on=true`);
 const {context,page}=await signedIn(browser,'multi@example.com','/c/alder/home');
 const holding=spawn('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-qAt']);
 try {
  // The request is made and not yet committed; its cutoff is when its transaction began.
  holding.stdin.write(`begin;\ninsert into public.addon_erasures(company_id,addon,requested_at) values ('${alder}','plan-board',now());\nselect 'held';\n`);
  await new Promise<void>(resolve=>holding.stdout.on('data',chunk=>{ if(String(chunk).includes('held')) resolve(); }));
  const sticker=await send(page.request,'me/stickers','sticker.png','image/png',png,at);
  expect(sticker.status).toBe(201);
  holding.stdin.end('commit;\n');
  // The Add-on erases what was made before the request; the sticker, made after its cutoff, stays with its file.
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from public.addon_erasures where company_id='${alder}' and erased_at is not null`)),{timeout:15000}).toEqual([{n:1}]);
  // A file listed now is deleted by the worker's next pass: once it is gone, that pass has left the sticker alone.
  await query(`insert into public.plan_board_file_drops(company_id,file) values ('${alder}','0b0a0000-0000-4000-8000-00000000beef')`);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_drops where company_id='${alder}'`)),{timeout:15000}).toEqual([{n:0}]);
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.sticker_uploads where file='${sticker.body.file}'`))).toEqual([{n:1}]);
  expect((await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_drops where file='${sticker.body.file}'`))).toEqual([{n:0}]);
  expect((await stored(alder))).toContain(sticker.body.file);
  expect((await page.request.get(`${at}/api/files/${sticker.body.file}`)).status()).toBe(200);
 } finally {
  holding.kill();
  await query(`delete from public.addon_erasures where company_id='${alder}' and addon='plan-board'`);
  await context.close();
 }
});

// ---------- in the browser ----------
const inside=(page:Page)=>page.frameLocator('iframe');

test(`a Member attaches by choosing, dragging and pasting, adds a link, views an image and a PDF, sets a cover and places stickers`,async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:`Covers en`})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
  await page.goto(`${frame}/c/${card}`);
  const inner=inside(page);
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  const open=inner.getByRole('dialog',{name:'Launch post'});
  await expect(open).toBeVisible();
  const attachments=open.locator('.attachments .attachment:not(.sending)');

  // Chosen from the Attachment popover.
  await open.getByRole('button',{name:en.attachmentAction,exact:true}).click();
  const popover=open.getByRole('dialog',{name:en.attachTitle});
  await expect(popover.getByRole('button',{name:en.chooseFile})).toBeVisible();
  await popover.locator('input[type=file]').setInputFiles({name:'photo.png',mimeType:'image/png',buffer:png});
  await expect(attachments).toHaveCount(1);
  await expect(open.getByRole('heading',{name:en.attachments})).toBeVisible();
  // Dragged onto the open card.
  await open.evaluate((box,bytes)=>{
   const moved=new DataTransfer();
   moved.items.add(new File([new Uint8Array(bytes)],'brief.pdf',{type:'application/pdf'}));
   box.dispatchEvent(new DragEvent('dragover',{dataTransfer:moved,bubbles:true,cancelable:true}));
   box.dispatchEvent(new DragEvent('drop',{dataTransfer:moved,bubbles:true,cancelable:true}));
  },[...pdf]);
  await expect(attachments).toHaveCount(2);
  // Pasted while the card is open.
  await inner.locator('.card-window').evaluate((box,bytes)=>{
   const pasted=new DataTransfer();
   pasted.items.add(new File([new Uint8Array(bytes)],'notes.txt',{type:'text/plain'}));
   box.dispatchEvent(new ClipboardEvent('paste',{clipboardData:pasted,bubbles:true,cancelable:true}));
  },[...text]);
  await expect(attachments).toHaveCount(3);
  // A link, its preview shown as it is typed, with its display text.
  await open.getByRole('button',{name:en.attachmentAction,exact:true}).click();
  await popover.getByLabel(en.linkAddress).fill('https://www.example.com/brief');
  await popover.getByLabel(en.linkDisplay).fill('Launch brief');
  await expect(popover.locator('.link-preview')).toContainText('Launch brief');
  await expect(popover.locator('.link-preview')).toContainText('example.com');
  await popover.getByRole('button',{name:en.insert}).click();
  await expect(attachments).toHaveCount(4);
  const linkName=open.getByRole('link',{name:fill(en.visitLink,'Launch brief')});
  await expect(linkName).toHaveAttribute('href','https://www.example.com/brief');
  await expect(linkName).toHaveAttribute('rel','noopener noreferrer');
  // Renamed.
  await open.getByRole('button',{name:fill(en.editAttachment,'notes.txt')}).click();
  // Its name is chosen whole, so the new one is typed over it (#5218).
  await expect(open.getByRole('dialog',{name:en.editAttachmentTitle}).getByLabel(en.attachmentName)).toBeFocused();
  await open.getByRole('dialog',{name:en.editAttachmentTitle}).getByLabel(en.attachmentName).pressSequentially('Launch notes.txt');
  await open.getByRole('dialog',{name:en.editAttachmentTitle}).getByRole('button',{name:en.save}).click();
  await expect(open.getByRole('link',{name:fill(en.downloadAttachment,'Launch notes.txt')}).first()).toBeVisible();

  // The image and the PDF open in the viewer, one after the other.
  // Its name opens it (its thumbnail too, #3613: the Viewer's test and the tall image's below).
  await open.getByRole('button',{name:fill(en.openAttachment,'photo.png')}).and(open.locator('.attachment-name')).click();
  const viewer=inner.getByRole('dialog',{name:'photo.png'});
  await expect(viewer.locator('img')).toBeVisible();
  await expect.poll(()=>viewer.locator('img').evaluate((image:HTMLImageElement)=>image.naturalWidth)).toBe(1);
  await expect(viewer).toContainText(fill(en.viewerOf,'2','2'));
  // The viewer is modal: Tab goes round its own controls, and the card behind it is out of reach.
  for(let press=0;press<6;press++) await page.keyboard.press('Tab');
  expect(await viewer.evaluate(box=>box.contains(document.activeElement))).toBe(true);
  await expect(inner.locator('.card-window > .card-body')).toHaveJSProperty('inert',true);
  await viewer.getByRole('button',{name:en.previous}).click();
  const pdfViewer=inner.getByRole('dialog',{name:'brief.pdf'});
  await expect(pdfViewer.locator('iframe')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pdfViewer).toHaveCount(0);
  await expect(open).toBeVisible();

  // The cover: the image made the cover, then full size, then a colour, then removed, then the image again.
  const front=inner.locator(`#canvas [data-card="${card}"]`);
  await open.getByRole('button',{name:en.makeCover}).click();
  await expect(front.locator('.card-cover img')).toBeVisible();
  await expect(front).toHaveClass(/cover-half/);
  await open.getByRole('button',{name:en.cover,exact:true}).first().click();
  const coverPopover=open.getByRole('dialog',{name:en.cover});
  await coverPopover.getByRole('radio',{name:en.coverFull}).click();
  await expect(front).toHaveClass(/cover-full/);
  // A picture across the whole front: the card's name reads over a shade.
  await expect(front.locator('.card-name')).toHaveCSS('background-image',/^linear-gradient/);
  await coverPopover.getByRole('radio',{name:en.colourTeal}).click();
  await expect(front.locator('.card-name')).toHaveCSS('background-image','none');
  await expect(front).toHaveAttribute('data-cover-colour','teal');
  await expect(front.locator('.card-cover img')).toHaveCount(0);
  await coverPopover.getByRole('button',{name:en.removeCover}).click();
  await expect(front).not.toHaveClass(/has-cover/);
  await coverPopover.locator('input[type=file]').setInputFiles({name:'cover.png',mimeType:'image/png',buffer:png});
  await expect(front.locator('.card-cover img')).toBeVisible();
  await expect(attachments).toHaveCount(5);
  await page.keyboard.press('Escape');

  // Stickers: one of gtmworks's own placed, turned, and an upload placed.
  await open.getByRole('button',{name:en.cardAdd,exact:true}).click();
  await open.getByRole('button',{name:en.stickers,exact:true}).click();
  const stickers=open.getByRole('dialog',{name:en.stickers});
  await stickers.getByRole('button',{name:fill(en.placeSticker,en.stickerStar)}).click();
  await expect(front.locator('img.sticker')).toHaveCount(1);
  await expect.poll(async()=>(await call(request,'GET',`boards/${board}`)).body.lists[0].cards[0].stickers.length).toBe(1);
  const placed=(await call(request,'GET',`boards/${board}`)).body.lists[0].cards[0].stickers[0];
  await stickers.getByRole('button',{name:fill(en.turnRight,en.stickerStar)}).click();
  await expect.poll(async()=>(await call(request,'GET',`boards/${board}`)).body.lists[0].cards[0].stickers[0].rotate).toBe(((placed.rotate+15+540)%360)-180);
  // Moved without dragging: a step right and a step down.
  await stickers.getByRole('button',{name:fill(en.moveRight,en.stickerStar)}).click();
  await stickers.getByRole('button',{name:fill(en.moveDown,en.stickerStar)}).click();
  await expect.poll(async()=>{ const one=(await call(request,'GET',`boards/${board}`)).body.lists[0].cards[0].stickers[0]; return [one.x,one.y]; })
   .toEqual([Math.min(100,placed.x+5),Math.min(100,placed.y+5)]);
  await stickers.locator('input[type=file]').setInputFiles({name:'mine.png',mimeType:'image/png',buffer:png});
  await stickers.getByRole('button',{name:fill(en.placeSticker,fill(en.yourSticker,'1'))}).click();
  await expect(front.locator('img.sticker')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(open).toHaveCount(0);

  // The card front: its cover, its attachments badge, its stickers.
  await expect(front.getByRole('img',{name:fill(en.attachmentsBadge,'5')})).toBeVisible();
  await expect(front.locator('.card-name')).toHaveText('Launch post');
  // A sticker dragged on the front moves there, measured from the front's left edge whichever way the page reads, so it
  // stands where it was put for everyone.
  // The page's own stickers have their saved ids (a press on one still on its way moves nothing): the front is read, not the
  // store, which never holds a pending id (#2546).
  await expect(front.locator('img.sticker[data-sticker^="pending-"]')).toHaveCount(0);
  // The one placed last is on top, so it is the one under the pointer.
  const sticker=front.locator('img.sticker').last();
  const draggedId=await sticker.getAttribute('data-sticker');
  const box=(await front.boundingBox())!;
  const from=(await sticker.boundingBox())!;
  await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
  await page.mouse.down();
  const toX=box.x+box.width*0.2;
  for(let step=1;step<=8;step++) await page.mouse.move(from.x+from.width/2+(toX-from.x-from.width/2)*step/8,box.y+box.height*0.5);
  await page.mouse.up();
  await expect.poll(async()=>Math.round((await call(request,'GET',`boards/${board}`)).body.lists[0].cards[0].stickers.find((one:{id:string})=>one.id===draggedId).x)).toBe(20);
  // The drag did not open the card.
  await expect(inner.getByRole('dialog')).toHaveCount(0);
  await page.screenshot({path:test.info().outputPath(`plan-board-cover-stickers-en.png`)});
  // After a reload, everything is where it was put.
  await page.reload();
  const again=inside(page).locator(`#canvas [data-card="${card}"]`);
  await expect(again.locator('.card-cover img')).toBeVisible();
  await expect(again.locator('img.sticker')).toHaveCount(2);
  await expect(again.getByRole('img',{name:fill(en.attachmentsBadge,'5')})).toBeVisible();

  // Deleted, after the person confirms.
  await again.click();
  const reopened=inside(page).getByRole('dialog',{name:'Launch post'});
  await reopened.getByRole('button',{name:fill(en.deleteAttachment,'brief.pdf')}).click();
  await reopened.getByRole('dialog',{name:en.deleteAttachmentTitle}).getByRole('button',{name:en.deleteButton}).click();
  await expect(reopened.locator('.attachments .attachment')).toHaveCount(4);
  await expect.poll(async()=>(await call(request,'GET',`boards/${board}`)).body.lists[0].cards[0].attachments.length).toBe(4);
 } finally {
  await context.close();
 }
});

test('a Viewer sees a card\'s attachments, cover and stickers, opens the viewer, and is offered nothing that changes them',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(page.request,'POST','boards',{name:'Seen'})).body.id as string;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(page.request,'POST',`lists/${list}/cards`,{name:'Looked at'})).body.id as string;
  const photo=(await send(page.request,`cards/${card}/attachments?cover=true`,'photo.png','image/png',png)).body;
  await call(page.request,'POST',`cards/${card}/stickers`,{sticker:'heart',x:50,y:50});
  const viewer=await signedIn(browser,'viewer@example.com',`${frame}/c/${card}`);
  try {
   const inner=inside(viewer.page);
   const open=inner.getByRole('dialog',{name:'Looked at'});
   await expect(open.locator('.attachments .attachment')).toHaveCount(1);
   for(const name of [en.attachmentAction,en.stickers,en.makeCover,en.removeCover]) await expect(open.getByRole('button',{name,exact:true})).toHaveCount(0);
   await expect(open.getByRole('button',{name:fill(en.deleteAttachment,'photo.png')})).toHaveCount(0);
   // The picture opens the viewer as its name does (#3613): both are buttons named the same.
   await expect(open.getByRole('button',{name:fill(en.openAttachment,'photo.png')})).toHaveCount(2);
   await open.locator('.attachment .thumb').click();
   await expect(inner.getByRole('dialog',{name:'photo.png'}).locator('img')).toBeVisible();
   await viewer.page.keyboard.press('Escape');
   await viewer.page.keyboard.press('Escape');
   const front=inner.locator(`#canvas [data-card="${card}"]`);
   await expect(front.locator('.card-cover img')).toBeVisible();
   await expect(front.locator('img.sticker')).toHaveCount(1);
   expect(photo.cover.attachment).toBe(photo.attachment);
  } finally { await viewer.context.close(); }
 } finally { await context.close(); }
});

/** A PNG of one colour, `width` by `height`, made here (#3613): a portrait design as Omar's launch cards are. */
function plainPng(width:number,height:number,padding=0) {
 const crcTable=Array.from({length:256},(_,n)=>{ let c=n; for(let k=0;k<8;k++) c=c&1?0xedb88320^(c>>>1):c>>>1; return c>>>0; });
 const crc=(bytes:Buffer)=>{ let c=0xffffffff; for(const byte of bytes) c=crcTable[(c^byte)&0xff]^(c>>>8); return (c^0xffffffff)>>>0; };
 const chunk=(type:string,data:Buffer)=>{ const head=Buffer.alloc(4); head.writeUInt32BE(data.length); const typed=Buffer.concat([Buffer.from(type,'ascii'),data]);
  const tail=Buffer.alloc(4); tail.writeUInt32BE(crc(typed)); return Buffer.concat([head,typed,tail]); };
 const header=Buffer.alloc(13); header.writeUInt32BE(width,0); header.writeUInt32BE(height,4); header[8]=8; header[9]=2;
 const row=Buffer.concat([Buffer.from([0]),Buffer.alloc(width*3,0x5a)]);
 const pixels=zlib.deflateSync(Buffer.concat(Array(height).fill(row)));
 const text=padding?chunk('tEXt',Buffer.concat([Buffer.from('Comment\0','ascii'),Buffer.alloc(padding,0x61)])):Buffer.alloc(0);
 return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',header),text,chunk('IDAT',pixels),chunk('IEND',Buffer.alloc(0))]);
}

// #3613 (Omar reviewing PQ Learning's launch cards): a portrait image's thumbnail opens the viewer, and the viewer shows it
// whole, inside the screen and above Previous and Next.
test('a tall image\'s thumbnail opens the viewer, which shows it whole above its steps',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(page.request,'POST','boards',{name:'Portrait'})).body.id as string;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Launch'})).body.id as string;
  const card=(await call(page.request,'POST',`lists/${list}/cards`,{name:'Story design'})).body.id as string;
  expect((await send(page.request,`cards/${card}/attachments`,'story.png','image/png',plainPng(1080,1920))).status).toBe(201);
  // A second file, so the viewer has its steps.
  expect((await send(page.request,`cards/${card}/attachments`,'square.png','image/png',png)).status).toBe(201);
  await page.goto(`${frame}/c/${card}`);
  const inner=inside(page);
  const open=inner.getByRole('dialog',{name:'Story design'});
  const row=open.locator('.attachments .attachment').filter({hasText:'story.png'});
  const thumb=row.locator('.thumb');
  await expect(thumb).toHaveRole('button');
  await expect(thumb).toHaveAccessibleName(fill(en.openAttachment,'story.png'));
  await thumb.click();
  const viewer=inner.getByRole('dialog',{name:'story.png'});
  const image=viewer.locator('.viewer-body img');
  await expect.poll(()=>image.evaluate((one:HTMLImageElement)=>one.complete&&one.naturalHeight)).toBe(1920);
  const shown=await image.boundingBox(), previous=await viewer.getByRole('button',{name:en.previous}).boundingBox();
  const frameBox=await page.locator('iframe').boundingBox();
  if(!shown||!previous||!frameBox) throw new Error('the viewer is not drawn');
  expect(shown.y).toBeGreaterThanOrEqual(frameBox.y);
  expect(shown.y+shown.height).toBeLessThanOrEqual(previous.y);
  expect(shown.y+shown.height).toBeLessThanOrEqual(frameBox.y+frameBox.height);
  // Whole: drawn at its own shape, 9 by 16, not cut.
  expect(Math.abs(shown.width/shown.height-1080/1920)).toBeLessThan(0.02);
  // And by keyboard: the thumbnail is a stop of its own that opens it.
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await thumb.focus();
  await page.keyboard.press('Enter');
  await expect(viewer).toBeVisible();
 } finally { await context.close(); }
});

// On a phone the five tools beside a file left its name some 45px, so every file read as its first letters. A name that fits
// the card's width is whole, with its tools under it and inside the screen, upright, small and on its side.
test('on a phone an attachment\'s name is read whole, its tools under it',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:360,height:640});
 try {
  const board=(await call(page.request,'POST','boards',{name:'Ramadan'})).body.id as string;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Launch'})).body.id as string;
  const card=(await call(page.request,'POST',`lists/${list}/cards`,{name:'Story design'})).body.id as string;
  const name='Final product picture 2.png';
  expect((await send(page.request,`cards/${card}/attachments`,name,'image/png',png)).status).toBe(201);
  await page.goto(`${frame}/c/${card}`);
  const row=inside(page).getByRole('dialog',{name:'Story design'}).locator('.attachments .attachment');
  const said=row.locator('.attachment-name');
  await expect(said).toHaveText(name);
  // The widths of a small phone, a phone, a phone on its side, and the card's two columns at their narrowest.
  for(const size of [{width:360,height:640},{width:390,height:844},{width:844,height:390},{width:1000,height:700}]) {
   await page.setViewportSize(size);
   await expect.poll(()=>said.evaluate(one=>one.scrollWidth-one.clientWidth),`the name at ${size.width}`).toBeLessThanOrEqual(0);
   const last=await row.locator('.act').last().boundingBox(), text=await row.locator('.attachment-text').boundingBox();
   if(!last||!text) throw new Error('the row is not drawn');
   expect(last.y).toBeGreaterThanOrEqual(text.y+text.height);
   expect(last.x+last.width).toBeLessThanOrEqual(size.width);
  }
 } finally { await context.close(); }
});

// #3916: a board of 20 covered cards, each cover a ~1 MB PNG, opens with the small WebP front copies, under 1 MB of
// cover bytes in all, and the browser's copy of each answers on a reload with nothing transferred.
test('a board of 20 covered cards transfers only small WebP cover copies on open, and nothing on a reload (#3916)',async({browser})=>{
 test.setTimeout(120000);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Cover loading'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const cover=plainPng(1080,1920,1024*1024);
  expect(cover.length).toBeGreaterThan(1_000_000);
  for(let at=0;at<20;at++) {
   const card=(await call(request,'POST',`lists/${list}/cards`,{name:`Covered ${at+1}`})).body.id as string;
   expect((await send(request,`cards/${card}/attachments?cover=true`,`cover-${at+1}.png`,'image/png',cover)).status).toBe(201);
  }
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  const covers=inner.locator('#canvas .card-cover img');
  const coversLoaded=()=>inner.locator('html').evaluate(()=>[...document.querySelectorAll('#canvas .card-cover img')]
   .filter(image=>{ const box=image.getBoundingClientRect(); return box.width>0&&box.bottom>0&&box.top<innerHeight; })
   .every(image=>(image as HTMLImageElement).complete&&(image as HTMLImageElement).naturalWidth===480));
  const settle=async()=>{ await expect.poll(coversLoaded).toBe(true); await page.waitForLoadState('networkidle'); };
  await expect(covers.first()).toBeVisible();
  await settle();
  await expect.poll(()=>covers.first().evaluate((image:HTMLImageElement)=>image.complete&&image.naturalWidth)).toBe(480);
  await expect.poll(async()=>[await covers.first().getAttribute('loading'),await covers.first().getAttribute('decoding')]).toEqual(['lazy','async']);
  await expect.poll(()=>covers.first().getAttribute('src')).toMatch(/\?front$/);
  const frontEntries=()=>inner.locator('html').evaluate(()=>performance.getEntriesByType('resource')
   .filter(entry=>new URL(entry.name).pathname.includes('/api/files/'))
   .map(entry=>({url:new URL(entry.name).pathname+new URL(entry.name).search,transfer:(entry as PerformanceResourceTiming).transferSize})));
  // Every cover asked for its small front copy, small enough that no original was sent.
  await expect.poll(async()=>(await frontEntries()).length).toBeGreaterThan(0);
  const first=await frontEntries();
  expect(first.every(entry=>entry.url.endsWith('?front'))).toBe(true);
  expect(first.reduce((sum,entry)=>sum+entry.transfer,0)).toBeLessThan(1_000_000);
  // A reload draws them from the browser's copy, with no bytes over the network.
  await page.reload();
  await expect(covers.first()).toBeVisible();
  await settle();
  await expect.poll(async()=>(await frontEntries()).length).toBeGreaterThan(0);
  const again=await frontEntries();
  expect(again.every(entry=>entry.transfer===0),JSON.stringify(again)).toBe(true);
 } finally { await context.close(); }
});

// #2551 (from #2356): the open card's Attachment › Recent, its Power-Ups popover and its Automation popover, each read from
// what the Plan board keeps: the cards and boards the person opened and the links they attached, newest first and only what
// they read; the board's built-in features with on or off, each that is on opening its part of the card and Stickers its
// popover; the card's buttons, run from there, and the board's rules that act on the card. A Viewer has neither bar button.
test(`a Member attaches a recent card, board or link, opens the card's Power-Ups and Automation popovers, and a Viewer is offered neither (#2551)`,async({browser},testInfo)=>{
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 const page=await context.newPage();
 await signIn(page,'reviewer@example.com',frame);
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:`Recent en`})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const seen=(await call(request,'POST',`lists/${list}/cards`,{name:`Brief seen en`})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:`Launch plan en`})).body.id as string;
  const other=(await call(request,'POST',`lists/${list}/cards`,{name:'Linked before'})).body.id as string;
  // A name longer than the popover is wide, as people's names for things are.
  const kit='Press kit en with every photo, logo and price list of the autumn roast for the partner shops';
  await call(request,'POST',`cards/${other}/attachments`,{url:'https://example.com/press-kit',name:kit});
  // A private board of another person, which the Member opened once and then left: never offered.
  const hidden=(await call(request,'POST','boards',{name:`Left en`,visibility:'private'})).body.id as string;
  expect((await request.get(`${addon}/b/${hidden}`)).status()).toBe(200);
  await query(`delete from plan_board.members where board_id='${hidden}'; update plan_board.boards set made_by='20000000-0000-0000-0000-000000000001' where id='${hidden}'`);
  // A card button and a rule that acts on the card's comments; a rule on another list's cards does not act on it.
  const doneList=(await call(request,'POST',`boards/${board}/lists`,{name:'Done'})).body.id as string;
  expect((await call(request,'POST',`boards/${board}/rules`,{name:'Mark it done',trigger:{kind:'button',on:'card',icon:'check',zone:'UTC'},actions:[{do:'complete',on:true}]})).status).toBe(201);
  expect((await call(request,'POST',`boards/${board}/rules`,{name:'Done on comment',trigger:{kind:'card',event:'commentPosted',list:null},actions:[{do:'complete',on:true}]})).status).toBe(201);
  expect((await call(request,'POST',`boards/${board}/rules`,{name:'Only in Done',trigger:{kind:'card',event:'commentPosted',list:doneList},actions:[{do:'complete',on:true}]})).status).toBe(201);
  await page.goto(`${frame}/c/${seen}`);
  const inner=inside(page);
  await expect(inner.getByRole('dialog',{name:`Brief seen en`})).toBeVisible();
  await page.goto(`${frame}/c/${card}`);
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  const open=inner.getByRole('dialog',{name:`Launch plan en`});
  await expect(open).toBeVisible();

  // Attachment › Recent: the card opened, the boards viewed and the link attached, newest first; the board left is not there.
  await open.getByRole('button',{name:en.attachmentAction,exact:true}).click();
  const popover=open.getByRole('dialog',{name:en.attachTitle});
  const recent=popover.locator('.recent-picks .recent-pick');
  await expect(popover.getByRole('heading',{name:en.recentAttachTitle})).toBeVisible();
  await expect(recent.first()).toBeVisible();
  await expect.poll(()=>recent.locator('.recent-name').allTextContents()).toEqual(expect.arrayContaining([`Brief seen en`,`Recent en`,kit]));
  await expect.poll(async()=>(await recent.locator('.recent-name').allTextContents()).filter(one=>[`Brief seen en`,kit].includes(one)),'newest first').toEqual([`Brief seen en`,kit]);
  const names=await recent.locator('.recent-name').allTextContents();
  expect(names).not.toContain(`Left en`);
  expect(names).not.toContain(`Launch plan en`);
  // The long name is cut in its own row: every field and button of the popover stays inside it.
  const sides=await popover.evaluate(node=>{ const box=node.getBoundingClientRect(); return [...node.querySelectorAll('input:not([type=file]),button')].filter(one=>one.getBoundingClientRect().width).every(one=>one.getBoundingClientRect().right<=box.right+1); });
  expect(sides).toBe(true);
  await testInfo.attach(`recent-en-dark`,{body:await page.screenshot(),contentType:'image/png'});
  await popover.getByRole('button',{name:fill(en.recentAttach,`Brief seen en`)}).click();
  await expect(open.locator('.attachments .attachment')).toHaveCount(1);
  const attached=(await call(request,'GET',`boards/${board}`)).body.lists.flatMap((one:{cards:Array<{id:string,attachments:Array<{url:string|null,name:string}>}>})=>one.cards).find((one:{id:string})=>one.id===card);
  expect(attached.attachments[0].url).toMatch(new RegExp(`/c/${seen}$`));
  // The picked card goes by its address: its title is not copied onto this card for readers who may not read it.
  expect(attached.attachments[0].name).not.toContain('Brief seen');

  // Power-Ups: each built-in feature with on or off; Custom Fields is on and opens its popover; Stickers opens theirs.
  expect((await call(request,'PATCH',`boards/${board}/features`,{feature:'customFields',on:true})).status).toBe(200);
  expect((await call(request,'PATCH',`boards/${board}/features`,{feature:'map',on:false})).status).toBe(200);
  await page.goto(`${frame}/c/${card}`);
  await open.locator('[data-focus="nav-pu"]').click();
  const powerUps=open.getByRole('dialog',{name:en.powerUps});
  await expect(powerUps.locator('[data-focus="pu-customFields"]')).toHaveAttribute('data-on','true');
  await expect(powerUps.locator('[data-focus="pu-map"]')).toHaveAttribute('data-on','false');
  await expect(powerUps.getByRole('button',{name:en.cardPowerUpsDirectory})).toBeVisible();
  await testInfo.attach(`power-ups-en-dark`,{body:await page.screenshot(),contentType:'image/png'});
  await powerUps.locator('[data-focus="pu-stickers"]').click();
  await expect(open.getByRole('dialog',{name:en.stickers})).toBeVisible();
  await page.keyboard.press('Escape');

  // Automation: the card's button runs on it; the rule on its comments is listed, the one on another list's is not.
  await open.locator('[data-focus="nav-auto"]').click();
  const automation=open.getByRole('dialog',{name:en.automation});
  await expect(automation.getByText('Done on comment')).toBeVisible();
  await expect(automation.getByText('Only in Done')).toHaveCount(0);
  await expect(automation.getByRole('button',{name:en.cardAutomationPages})).toBeVisible();
  await testInfo.attach(`automation-en-dark`,{body:await page.screenshot(),contentType:'image/png'});
  await automation.getByRole('button',{name:'Mark it done'}).click();
  await expect.poll(async()=>(await call(request,'GET',`boards/${board}`)).body.lists.flatMap((one:{cards:Array<{id:string,complete:boolean}>})=>one.cards).find((one:{id:string})=>one.id===card)?.complete).toBe(true);

  // A Viewer of the Company has no Power-Ups or Automation button on the card.
  const viewer=await signedIn(browser,'viewer@example.com',`${frame}/c/${card}`);
  try {
   const seenBy=inside(viewer.page).getByRole('dialog',{name:`Launch plan en`});
   await expect(seenBy).toBeVisible();
   await expect(seenBy.locator('[data-focus="nav-pu"], [data-focus="nav-auto"]')).toHaveCount(0);
  } finally { await viewer.context.close(); }
 } finally { await context.close(); }
});
