import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, BrowserContext, FrameLocator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';
import { settled } from './settled';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import WebSocket from 'ws';

const catalogues=cataloguesOf('addons/plan-board/messages');

// #1379 (spec #1365 stories 53 to 56): the open Plan card's actions menu. A card is moved to another board, list and
// position; copied with the parts chosen; mirrored onto another board, where it shows the card live and only to people
// who may see that card's board; made a template, and cards made from it; shared (print, JSON, link, QR code, number,
// and its email address once the install receives email); archived, sent back and deleted from the archive; another
// card merged into it; and voted on while the board has Voting on. First at the Add-on's HTTP interface through
// gtmworks's gate, then as a person sees it in the browser, in English and in Arabic.
const reviewer='20000000-0000-0000-0000-000000000003', manager='20000000-0000-0000-0000-000000000002', viewer='20000000-0000-0000-0000-000000000004';
const company='10000000-0000-0000-0000-000000000001';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
// A person who only calls the Add-on's API, or opens one page later, signs in at gtmworks's home: the Plan board's page is of
// no use to the test until it is opened, and each fresh context would load its 54 files through the gate (#2216, #2546).
const home='/c/rs-learning/home';
const en=catalogues.en;
const ar=catalogues.ar;
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame,viewport={width:1280,height:900}) {
 const context=await browser.newContext({viewport});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
type Entry={id:number,kind:string,list:string|null,card:string|null,before:Record<string,unknown>|null,after:Record<string,unknown>|null};
const activity=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/activity`)).body as Entry[];
/** A file sent as the page sends it (#1375): its bytes as the body, its name in the upload header, its type as the request's. */
async function send(request:APIRequestContext,path:string,name:string,type:string,bytes:Buffer) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method:'POST',headers:{'content-type':type,'x-plan-board-upload':encodeURIComponent(name)},data:bytes});
 return {status:answer.status(),body:await answer.json()};
}
/** The files of a Company in the storage bucket (#1375, #1719). */
const stored=(of=company)=>laneRows(`select name from storage.objects where bucket_id='plan-board' and name like '${of}/%' order by name`).map(row=>String(row.name).split('/')[1]);
/** A PNG of one pixel. */
const pixel=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082','hex');
type Card={id:string,name:string|null,number:number,position:number,template:boolean,mirrorOf:string|null,members:string[],labels:string[],voters:string[],due:string|null,
 mirror?:{hidden:boolean,name?:string,boardName?:string,labels?:{name:string,colour:string}[]}};
type Read={lists:{id:string,name:string,cards:Card[]}[],archivedCards:(Card&{archivedAt:string})[],labels:{id:string,name:string,colour:string}[],features:{voting:boolean}};
const contents=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}`)).body as Read;
const cardIn=(read:Read,id:string)=>read.lists.flatMap(list=>list.cards).find(card=>card.id===id);

test('through the gate, a Plan card is moved to another board, copied with the parts chosen, made a template, and its number follows the board it is on (#1379)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const observer=await signedIn(browser,'manager@example.com');
 try {
  const from=(await call(request,'POST','boards',{name:'From'})).body.id as string;
  const to=(await call(request,'POST','boards',{name:'To'})).body.id as string;
  const closed=(await call(request,'POST','boards',{name:'Closed',visibility:'private'})).body.id as string;
  const watched=(await call(request,'POST','boards',{name:'Watched'})).body.id as string;
  // The manager is an Observer of Watched, and reads it, but changes nothing on it.
  expect((await call(request,'POST',`boards/${watched}/members`,{person:manager,role:'observer'})).status).toBe(201);
  const ideas=(await call(request,'POST',`boards/${from}/lists`,{name:'Ideas'})).body.id as string;
  const doing=(await call(request,'POST',`boards/${to}/lists`,{name:'Doing'})).body.id as string;
  const closedList=(await call(request,'POST',`boards/${closed}/lists`,{name:'Inside'})).body.id as string;
  const watchedList=(await call(request,'POST',`boards/${watched}/lists`,{name:'Seen'})).body.id as string;
  // Each new card of a board takes the board's next number.
  const one=(await call(request,'POST',`lists/${ideas}/cards`,{name:'One'})).body as Card;
  const two=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Two'})).body as Card;
  const there=(await call(request,'POST',`lists/${doing}/cards`,{name:'There'})).body as Card;
  expect([one.number,two.number,there.number]).toEqual([1,2,1]);
  // The boards the person may change are offered: their role on each comes with the boards.
  const boards=(await call(observer.page.request,'GET','boards')).body as {id:string,role:string|null}[];
  expect(boards.find(board=>board.id===watched)?.role).toBe('observer');
  expect(boards.find(board=>board.id===from)?.role).toBe(null);
  expect(boards.some(board=>board.id===closed)).toBe(false);
  // Two: members, a label of its own, dates and a vote.
  const video=(await call(request,'POST',`boards/${from}/labels`,{name:'Video',colour:'sky_bold'})).body.id as string;
  await call(request,'POST',`cards/${two.id}/labels`,{label:video});
  await call(request,'POST',`cards/${two.id}/members`,{person:manager});
  await call(request,'POST',`cards/${two.id}/members`,{person:reviewer});
  await call(request,'PATCH',`cards/${two.id}`,{dates:{start:null,due:'2027-03-01T10:00:00.000Z',repeat:null,reminder:60}});
  expect((await call(request,'PUT',`cards/${two.id}/vote`)).body.voters).toEqual([reviewer]);

  // Copied on its own board with its labels alone, between One and Two: its dates come with it as they are, whatever
  // parts are chosen (#1788).
  const copy=await call(request,'POST',`cards/${two.id}/copy`,{name:' Two again ',list:ideas,position:(one.position+two.position)/2,keep:['labels']});
  expect(copy.status).toBe(201);
  expect(copy.body).toMatchObject({name:'Two again',labels:[video],members:[],due:'2027-03-01T10:00:00.000Z',voters:[],template:false,number:3});
  // Copied to another board with all of it: its label is the one of its name and colour there, made there.
  const away=(await call(request,'POST',`cards/${two.id}/copy`,{name:'Two away',board:to,list:doing,position:1,keep:['labels','members']})).body as Card;
  const toLabels=(await contents(request,to)).labels.filter(label=>label.name==='Video');
  expect(toLabels).toEqual([{id:away.labels[0],name:'Video',colour:'sky_bold'}]);
  expect(away).toMatchObject({members:[manager,reviewer],due:'2027-03-01T10:00:00.000Z',number:2,voters:[]});
  expect((await activity(request,to)).find(entry=>entry.card===away.id&&entry.kind==='card.created')?.after).toEqual({name:'Two away',list:doing,position:1,copiedFrom:two.id,kept:['labels','members']});
  // To a private board: only the members who read it stay on the copy.
  const inside=(await call(request,'POST',`cards/${two.id}/copy`,{name:'Two inside',board:closed,list:closedList,position:1,keep:['members']})).body as Card;
  expect(inside.members).toEqual([reviewer]);
  // Refused: a part that is not offered, no name, a list of another board, a board the person does not read or only
  // observes, and the Observer copying out of a board they cannot change onto it.
  for(const [body,refused] of [[{name:'X',list:ideas,position:1,keep:['votes']},{status:400,body:{error:'keepInvalid'}}],
   // Dates are no longer a part to choose (#1788): they always come with the copy.
   [{name:'X',list:ideas,position:1,keep:['dates']},{status:400,body:{error:'keepInvalid'}}],
   [{name:' ',list:ideas,position:1,keep:[]},{status:400,body:{error:'nameMissing'}}],
   [{name:'X',list:doing,position:1,keep:[]},{status:400,body:{error:'listInvalid'}}],
   [{name:'X',board:'70000000-0000-4000-8000-00000000dead',list:doing,position:1,keep:[]},{status:400,body:{error:'boardInvalid'}}]] as const) {
   expect(await call(request,'POST',`cards/${two.id}/copy`,body)).toEqual(refused);
  }
  expect(await call(observer.page.request,'POST',`cards/${two.id}/copy`,{name:'X',board:watched,list:watchedList,position:1,keep:[]})).toEqual({status:403,body:{error:'readOnly'}});
  // Its checklists (#1374) are a part a copy keeps, to another board too, each item ticked or not as it is.
  const steps=(await call(request,'POST',`cards/${two.id}/checklists`,{name:'Steps'})).body.made.id as string;
  const draft=(await call(request,'POST',`checklists/${steps}/items`,{name:'Draft'})).body.made.id as string;
  await call(request,'POST',`checklists/${steps}/items`,{name:'Send'});
  await call(request,'PATCH',`items/${draft}`,{checked:true});
  const listed=(await call(request,'POST',`cards/${two.id}/copy`,{name:'Two with steps',board:to,list:doing,position:2**50,keep:['checklists']})).body as Card;
  const copied=cardIn(await contents(request,to),listed.id) as unknown as {checklists:Array<{name:string,items:Array<{name:string,checked:boolean}>}>};
  expect(copied.checklists.map(one=>({name:one.name,items:one.items.map(item=>({name:item.name,checked:item.checked}))})))
   .toEqual([{name:'Steps',items:[{name:'Draft',checked:true},{name:'Send',checked:false}]}]);
  // Whatever parts are kept, the copy has the card's description, and its image as the copy's own file (#1373).
  const pixel=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082','hex');
  const image=await (await request.fetch(`${addon}/api/cards/${two.id}/files`,{method:'POST',headers:{'content-type':'image/png','x-plan-board-upload':'dot.png'},data:pixel})).json();
  expect((await call(request,'PATCH',`cards/${two.id}`,{description:`See ![dot.png](files/${image.id})`})).status).toBe(200);
  const bare=(await call(request,'POST',`cards/${two.id}/copy`,{name:'Two bare',board:to,list:doing,position:2**51,keep:[]})).body as Card;
  const bareRead=cardIn(await contents(request,to),bare.id) as unknown as {checklists:unknown[],description:string};
  expect(bareRead.checklists).toEqual([]);
  const own=/^See !\[dot\.png\]\(files\/([0-9a-f-]{36})\)$/.exec(bareRead.description)?.[1];
  expect(own).toBeTruthy();
  expect(own).not.toBe(image.id);
  expect((await request.get(`${addon}/files/${own}`)).status()).toBe(200);

  // Made a template, and a card made from it is no template; a template is not a mirror's.
  expect((await call(request,'PATCH',`cards/${two.id}`,{template:true})).body.template).toBe(true);
  const made=(await call(request,'POST',`cards/${two.id}/copy`,{name:'From the template',list:ideas,position:2**50,keep:['labels','members']})).body as Card;
  expect(made).toMatchObject({template:false,labels:[video],members:[manager,reviewer]});
  expect((await call(request,'PATCH',`cards/${two.id}`,{template:'yes'})).body).toEqual({error:'templateInvalid'});

  // Moved to another board at a position: its label becomes the one there, its members who read that board, its dates
  // and votes stay, and it takes that board's next number. Both boards tell of it.
  const moved=await call(request,'PATCH',`cards/${two.id}`,{board:to,list:doing,position:there.position/2});
  expect(moved.status).toBe(200);
  expect(moved.body).toMatchObject({list:doing,labels:[away.labels[0]],members:[manager,reviewer],voters:[reviewer],due:'2027-03-01T10:00:00.000Z',template:true,number:5});
  const read=await contents(request,to);
  expect(read.lists[0].cards.map(card=>card.name)).toEqual(['Two away','Two','There','Two with steps','Two bare']);
  expect(cardIn(await contents(request,from),two.id)).toBeUndefined();
  const shifted={before:{board:from,list:ideas,position:two.position},after:{board:to,list:doing,position:there.position/2}};
  expect((await activity(request,from)).find(entry=>entry.kind==='card.moved')).toMatchObject({card:two.id,list:ideas,...shifted});
  expect((await activity(request,to)).find(entry=>entry.kind==='card.moved')).toMatchObject({card:two.id,list:doing,...shifted});
  // Its reminder went with it.
  expect(laneRows(`select board_id::text as board from plan_board.cards where id='${two.id}'`)).toEqual([{board:to}]);
  // To a private board, its members who do not read it come off it, and off its checklist items too (#1374).
  expect((await call(request,'PATCH',`items/${draft}`,{member:manager})).status).toBe(200);
  const send=(await call(request,'POST',`checklists/${steps}/items`,{name:'Check'})).body.made.id as string;
  expect((await call(request,'PATCH',`items/${send}`,{member:reviewer})).status).toBe(200);
  await call(request,'PATCH',`cards/${two.id}`,{board:closed,list:closedList,position:2**49});
  expect(cardIn(await contents(request,closed),two.id)?.members).toEqual([reviewer]);
  expect(laneRows(`select name,person_id::text as person from plan_board.checklist_items where checklist_id='${steps}' and person_id is not null order by name`))
   .toEqual([{name:'Check',person:reviewer}]);
  // Refused: a board the person may not change, a list not on the board named, and the Observer moving out of a board
  // they cannot change.
  expect(await call(request,'PATCH',`cards/${two.id}`,{board:'70000000-0000-4000-8000-00000000dead',list:doing,position:1})).toEqual({status:400,body:{error:'boardInvalid'}});
  expect(await call(request,'PATCH',`cards/${two.id}`,{board:to,list:closedList,position:1})).toEqual({status:400,body:{error:'listInvalid'}});
  expect(await call(request,'PATCH',`cards/${two.id}`,{board:to,name:'X'})).toEqual({status:400,body:{error:'oneChange'}});
  const seen=(await call(request,'POST',`lists/${watchedList}/cards`,{name:'Seen'})).body.id as string;
  expect(await call(observer.page.request,'PATCH',`cards/${seen}`,{board:to,list:doing,position:1})).toEqual({status:403,body:{error:'readOnly'}});
 } finally { await Promise.all([context.close(),observer.context.close()]); }
});

test('through the gate, a copy keeps its attachments and cover, its stickers, its comments and its dates, and its files outlive the source (#1788)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const managerPage=await signedIn(browser,'manager@example.com');
 const request=page.request;
 type Copy={id:string,start:string|null,due:string|null,cover:{attachment:string|null,colour:string|null,size:string}|null,
  attachments:Array<{id:string,name:string,file:string|null,url:string|null,type:string|null,size:number|null}>,
  stickers:Array<{id:string,sticker:string|null,x:number,y:number,rotate:number}>,comments:number};
 const cardInCopy=async(board:string,id:string)=>(await contents(request,board)).lists.flatMap(list=>list.cards).find(card=>card.id===id) as unknown as Copy;
 try {
  const board=(await call(request,'POST','boards',{name:'Copying'})).body.id as string;
  const other=(await call(request,'POST','boards',{name:'Copied to'})).body.id as string;
  expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const otherList=(await call(request,'POST',`boards/${other}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Source'})).body as {id:string};
  // A file and a link attached, the image made its cover at full size, a sticker turned and stood, dates, and a comment
  // by another person.
  const photo=await send(request,`cards/${card.id}/attachments`,'photo.png','image/png',pixel);
  const file=(photo.body.attachments as Copy['attachments']).find(one=>one.id===photo.body.attachment)!;
  expect(file).toMatchObject({name:'photo.png',type:'image/png',size:pixel.length});
  expect((await call(request,'POST',`cards/${card.id}/attachments`,{url:'https://example.com/brief',name:'The brief'})).status).toBe(201);
  expect((await call(request,'PUT',`cards/${card.id}/cover`,{attachment:file.id,size:'full'})).status).toBe(200);
  await call(request,'POST',`cards/${card.id}/stickers`,{sticker:'star',x:12.5,y:80,rotate:-30});
  expect((await call(request,'PATCH',`cards/${card.id}`,{dates:{start:'2027-02-01T09:00:00.000Z',due:'2027-03-01T10:00:00.000Z',repeat:null,reminder:60}})).status).toBe(200);
  const said=(await call(managerPage.page.request,'POST',`cards/${card.id}/comments`,{body:'**Ready** for the launch'})).body as {id:string,body:string,madeAt:string};
  const later=(await call(managerPage.page.request,'POST',`cards/${card.id}/comments`,{body:'And the next step'})).body as {body:string};
  // A comment imported under a name alone keeps that name as the author it copies.
  query(`insert into plan_board.comments(company_id,board_id,card_id,author_name,body) values ('${company}','${board}','${card.id}','Sara','Copied in from elsewhere')`);
  // An Agent's comment, written for the Member who mentioned it, is named by the Agent it copies.
  const agent='a1384000-0000-4000-8000-000000001788', agentBody='Nour wrote this';
  query(`insert into public.hermes_agents(id,company_id,name,is_default,profile) values
   ('${agent}','${company}','Nour',false,'ag-a1384000000040008000000000001788');
   with m as (insert into public.plan_board_mentions(company_id,board_id,card_id,comment_id,agent_id,person_id,withdrawn_at,ended_at,outcome)
    values ('${company}','${board}','${card.id}',gen_random_uuid(),'${agent}','${manager}',now(),now(),'refused') returning id)
   insert into plan_board.comments(company_id,board_id,card_id,person_id,body,agent_id,mention_id)
   select '${company}','${board}','${card.id}','${manager}','${agentBody}','${agent}',m.id from m;`);
  // Copied to another board with every part kept, its dates as they are, and each copied file its own in the storage.
  const copied=await call(request,'POST',`cards/${card.id}/copy`,{name:'Copy',board:other,list:otherList,position:1,
   keep:['checklists','labels','members','attachments','comments','stickers']});
  expect(copied.status).toBe(201);
  const copy=await cardInCopy(other,copied.body.id);
  expect(copy).toMatchObject({start:'2027-02-01T09:00:00.000Z',due:'2027-03-01T10:00:00.000Z',cover:{colour:null,size:'full'}});
  expect(copy.attachments).toHaveLength(2);
  const copiedFile=copy.attachments.find(one=>one.file)!;
  expect(copiedFile).toMatchObject({name:'photo.png',type:'image/png',size:pixel.length});
  expect(copiedFile.file).not.toBe(file.file);
  expect(copy.cover?.attachment).toBe(copiedFile.id);
  expect(copy.attachments.find(one=>one.url)).toMatchObject({url:'https://example.com/brief',name:'The brief'});
  expect(copy.stickers).toMatchObject([{sticker:'star',x:12.5,y:80,rotate:-30}]);
  // Each copied comment is written by the person who copied the card, at the copy's time, with its text, and names its
  // original author.
  const history=(await call(request,'GET',`cards/${copy.id}/history`)).body as {comments:Array<{id:string,body:string,madeAt:string,person:{id:string},copiedFrom:{id:string,name:string}|null}>};
  // The comments keep the order they had on the card, though they are all written at the copy's time.
  expect(history.comments.map(one=>one.body)).toEqual([agentBody,'Copied in from elsewhere',later.body,said.body]);
  const comment=history.comments.find(one=>one.body===said.body)!;
  expect(comment).toMatchObject({body:said.body,person:{id:reviewer},copiedFrom:{id:manager}});
  expect(comment.id).not.toBe(said.id);
  expect(comment.copiedFrom?.name).toBeTruthy();
  expect(comment.madeAt >= said.madeAt).toBe(true);
  // A name-only imported author is named as it was, with no person behind it; an Agent's comment is named by the Agent.
  expect(history.comments.find(one=>one.body==='Copied in from elsewhere')?.copiedFrom).toEqual({id:null,name:'Sara'});
  expect(history.comments.find(one=>one.body===agentBody)?.copiedFrom?.name).toBe('Nour');
  expect(copy.comments).toBe(4);
  // A copy of the copy keeps the writer it first named: the earlier copier is never shown as the author.
  const again=(await call(request,'POST',`cards/${copy.id}/copy`,{name:'Copy again',board:other,list:otherList,position:1.5,keep:['comments']})).body as Copy;
  const againHistory=(await call(request,'GET',`cards/${again.id}/history`)).body as {comments:Array<{body:string,person:{id:string},copiedFrom:{id:string|null,name:string}|null}>};
  expect(againHistory.comments.map(one=>one.body)).toEqual([agentBody,'Copied in from elsewhere',later.body,said.body]);
  expect(againHistory.comments.find(one=>one.body===said.body)).toMatchObject({person:{id:reviewer},copiedFrom:{id:manager}});
  expect(againHistory.comments.find(one=>one.body===agentBody)?.copiedFrom?.name).toBe('Nour');
  expect(againHistory.comments.find(one=>one.body==='Copied in from elsewhere')?.copiedFrom).toEqual({id:null,name:'Sara'});
  // The copy's own keep list is the card's activity.
  expect((await activity(request,other)).find(entry=>entry.card===copy.id&&entry.kind==='card.created')?.after)
   .toEqual({name:'Copy',list:otherList,position:1,copiedFrom:card.id,kept:['checklists','labels','members','attachments','comments','stickers']});
  // The copied file is read at once, from its source while the worker has not written it, then as its own (#1788).
  expect((await request.get(`${addon}/api/files/${copiedFile.file}`)).status()).toBe(200);
  await expect.poll(()=>stored().includes(copiedFile.file!),{timeout:20000}).toBe(true);
  expect(Buffer.compare(await (await request.get(`${addon}/api/files/${copiedFile.file}`)).body(),pixel)).toBe(0);
  // A part left off is not kept; a colour cover goes with the card whatever else it keeps.
  const bare=(await call(request,'POST',`cards/${card.id}/copy`,{name:'Bare',board:other,list:otherList,position:2,keep:[]})).body as Copy;
  expect(bare).toMatchObject({attachments:[],stickers:[],comments:0,cover:null,due:'2027-03-01T10:00:00.000Z'});
  const tinted=(await call(request,'POST',`lists/${otherList}/cards`,{name:'Tinted'})).body.id as string;
  expect((await call(request,'PUT',`cards/${tinted}/cover`,{colour:'teal',size:'full'})).status).toBe(200);
  const tintedCopy=(await call(request,'POST',`cards/${tinted}/copy`,{name:'Tinted copy',list:otherList,position:3,keep:[]})).body as Copy;
  expect(tintedCopy.cover).toEqual({attachment:null,colour:'teal',size:'full'});
  // The source card deleted from its archive takes its file, and only its file: the copy's file is still there, read
  // through its own attachment.
  expect((await call(request,'PATCH',`cards/${card.id}`,{archived:true})).status).toBe(200);
  expect((await call(request,'POST',`boards/${board}/archived`,{act:'delete',cards:[card.id]})).status).toBe(200);
  await expect.poll(()=>stored(),{timeout:20000}).not.toContain(file.file);
  expect(stored()).toContain(copiedFile.file);
  const served=await request.get(`${addon}/api/files/${copiedFile.file}`);
  expect(served.status()).toBe(200);
  expect(Buffer.compare(await served.body(),pixel)).toBe(0);
  expect((await request.get(`${addon}/api/files/${file.file}`)).status()).toBe(404);
 } finally { await Promise.all([context.close(),managerPage.context.close()]); }
});

test('a copy whose answer was lost and is sent again from the same form with its key makes one card (#1814)',async({browser})=>{
 const t=en;
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Lost answer'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Brief'})).body.id as string;
  await page.goto(`${frame}/c/${card}`);
  const inner=inside(page);
  const open=inner.getByRole('dialog',{name:'Brief'});
  await open.getByRole('button',{name:t.actions,exact:true}).click();
  await open.getByRole('button',{name:t.copyAction}).click();
  const copying=open.getByRole('dialog',{name:t.copyCard});
  await copying.getByRole('textbox',{name:t.cardTitle}).fill('Brief again');
  // The first copy reaches the store and commits, and its answer is lost on the way back to the page.
  let first=true;
  const keys:string[]=[];
  await page.route('**/api/cards/*/copy',async route=>{
   keys.push((route.request().postDataJSON() as {request:string}).request);
   if(!first) return route.continue();
   first=false;
   await route.fetch();
   await route.abort('connectionreset');
  });
  await copying.getByRole('button',{name:t.copyCardButton}).click();
  await expect(inner.locator('#status')).toHaveText(t.saveFailed);
  // The form is still open with the key it made: sent again, it names the first copy and makes no second.
  await expect(copying).toBeVisible();
  await copying.getByRole('button',{name:t.copyCardButton}).click();
  await expect(inner.locator('#status')).toHaveText(t.cardCopied);
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  const read=await contents(request,board);
  expect(read.lists[0].cards.filter(one=>one.name==='Brief again')).toHaveLength(1);
  expect((await activity(request,board)).filter(entry=>entry.kind==='card.created'&&entry.after?.copiedFrom===card)).toHaveLength(1);
 } finally { await context.close(); }
});

test('through the gate, a mirror shows its card live to whoever reads the card\'s board and to nobody else, and changes nothing of it (#1379)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const other=await signedIn(browser,'manager@example.com');
 try {
  const ours=(await call(request,'POST','boards',{name:'Ours',visibility:'private'})).body.id as string;
  const shared=(await call(request,'POST','boards',{name:'Shared'})).body.id as string;
  const list=(await call(request,'POST',`boards/${ours}/lists`,{name:'Ideas'})).body.id as string;
  const wall=(await call(request,'POST',`boards/${shared}/lists`,{name:'Wall'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Secret plan'})).body.id as string;
  const label=(await contents(request,ours)).labels[0];
  await call(request,'POST',`cards/${card}/labels`,{label:label.id});
  const mirror=await call(request,'POST',`cards/${card}/mirror`,{board:shared,list:wall,position:1});
  expect(mirror.status).toBe(201);
  expect(mirror.body).toMatchObject({name:null,mirrorOf:card,number:1,mirror:{hidden:false,id:card,board:ours,boardName:'Ours',name:'Secret plan',labels:[{name:'',colour:'green'}]}});
  // Its card.created entry names no card (#1688): the entry is read by everyone on the shared board.
  expect((await activity(request,shared))[0]).toMatchObject({kind:'card.created',card:mirror.body.id,after:{list:wall,position:1,mirrorOf:true}});
  expect(JSON.stringify(await activity(request,shared))).not.toContain(card);
  // An entry an earlier install wrote with the card's id is read without it.
  query(`update plan_board.activity set after=jsonb_set(after,'{mirrorOf}',to_jsonb('${card}'::text)) where board_id='${shared}' and kind='card.created'`);
  expect((await activity(request,shared))[0]).toMatchObject({kind:'card.created',after:{mirrorOf:true}});
  expect(JSON.stringify(await activity(request,shared))).not.toContain(card);
  // The manager reads the shared board, not ours: the mirror tells them nothing of the card, not even its id.
  const theirs=await call(other.page.request,'GET',`boards/${shared}`);
  expect(cardIn(theirs.body,mirror.body.id)?.mirror).toEqual({hidden:true});
  expect(cardIn(theirs.body,mirror.body.id)?.mirrorOf).toBe(true);
  expect(JSON.stringify(theirs.body)).not.toContain('Secret plan');
  expect(JSON.stringify(theirs.body)).not.toContain(card);
  const hiddenRead=(await call(other.page.request,'GET',`cards/${mirror.body.id}`)).body;
  expect(hiddenRead.mirrorOf).toBe(true);
  expect(hiddenRead.mirror).toEqual({hidden:true});
  // Live: the card renamed is the name its mirror shows.
  await call(request,'PATCH',`cards/${card}`,{name:'Open plan'});
  expect(cardIn(await contents(request,shared),mirror.body.id)?.mirror?.name).toBe('Open plan');
  // Made a member of ours, the manager sees it.
  await call(request,'POST',`boards/${ours}/members`,{person:manager,role:'member'});
  expect(cardIn((await call(other.page.request,'GET',`boards/${shared}`)).body,mirror.body.id)).toMatchObject({mirrorOf:card,mirror:{hidden:false,name:'Open plan'}});
  // A mirror has nothing of its own to change, and is not mirrored itself; it moves and is archived as any card.
  for(const [method,path,body] of [['PATCH',`cards/${mirror.body.id}`,{name:'X'}],['PATCH',`cards/${mirror.body.id}`,{template:true}],
   ['POST',`cards/${mirror.body.id}/members`,{person:reviewer}],['PUT',`cards/${mirror.body.id}/vote`,undefined],
   ['POST',`cards/${mirror.body.id}/mirror`,{list:wall,position:2}],['POST',`cards/${mirror.body.id}/copy`,{name:'X',list:wall,position:2,keep:[]}]] as const) {
   expect(await call(request,method,path,body),`${method} ${path}`).toEqual({status:400,body:{error:'mirrorCard'}});
  }
  expect((await call(request,'PATCH',`cards/${mirror.body.id}`,{position:2})).body.position).toBe(2);
  // The card deleted from the archive takes its mirror with it.
  await call(request,'PATCH',`cards/${card}`,{archived:true});
  expect(cardIn(await contents(request,shared),mirror.body.id)?.mirror).toMatchObject({hidden:false,archived:true});
  expect((await call(request,'DELETE',`cards/${card}`)).body).toEqual({id:card});
  expect(cardIn(await contents(request,shared),mirror.body.id)).toBeUndefined();
 } finally { await Promise.all([context.close(),other.context.close()]); }
});

test('through the gate, a Plan card is archived, sent back and deleted from the archive, another merged into it, voted on, and exported (#1379)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const viewer=await signedIn(browser,'viewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(request,'POST','boards',{name:'Archive'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const keep=(await call(request,'POST',`lists/${list}/cards`,{name:'Keep'})).body as Card;
  const twin=(await call(request,'POST',`lists/${list}/cards`,{name:'Twin'})).body as Card;
  const gone=(await call(request,'POST',`lists/${list}/cards`,{name:'Gone'})).body as Card;
  const [green,yellow]=(await contents(request,board)).labels;
  await call(request,'POST',`cards/${keep.id}/members`,{person:reviewer});
  await call(request,'POST',`cards/${keep.id}/labels`,{label:green.id});
  await call(request,'POST',`cards/${twin.id}/members`,{person:manager});
  await call(request,'POST',`cards/${twin.id}/labels`,{label:yellow.id});
  await call(request,'PATCH',`cards/${twin.id}`,{dates:{start:'2027-02-01T00:00:00.000Z',due:'2027-02-03T10:00:00.000Z',repeat:null,reminder:null}});
  // Voting: on for every board until the board features panel switches it (#1386); one vote each, given and taken back.
  expect((await contents(request,board)).features.voting).toBe(true);
  // A Company Member who reads the board but is not on it votes only once the board lets the Company vote (#2449).
  expect((await call(other.page.request,'PUT',`cards/${twin.id}/vote`))).toEqual({status:403,body:{error:'voteRefused'}});
  expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  expect((await call(other.page.request,'PUT',`cards/${twin.id}/vote`)).body.voters).toEqual([manager]);
  expect((await call(request,'PUT',`cards/${twin.id}/vote`)).body.voters).toEqual([manager,reviewer]);
  expect((await call(request,'PUT',`cards/${twin.id}/vote`)).body.voters).toEqual([manager,reviewer]);
  expect((await call(request,'DELETE',`cards/${twin.id}/vote`)).body.voters).toEqual([manager]);
  expect(await call(viewer.page.request,'PUT',`cards/${twin.id}/vote`)).toEqual({status:403,body:{error:'readOnly'}});
  query(`update plan_board.boards set voting=false where id='${board}'`);
  expect(await call(request,'PUT',`cards/${twin.id}/vote`)).toEqual({status:403,body:{error:'votingOff'}});
  query(`update plan_board.boards set voting=true where id='${board}'`);

  // Twin merged into Keep: its member, label and vote join Keep's, its dates come (Keep has none), and it is archived.
  const merged=await call(request,'POST',`cards/${keep.id}/merge`,{card:twin.id});
  expect(merged.body).toMatchObject({members:[reviewer,manager],labels:[green.id,yellow.id],voters:[manager],start:'2027-02-01T00:00:00.000Z',due:'2027-02-03T10:00:00.000Z'});
  let read=await contents(request,board);
  expect(read.lists[0].cards.map(card=>card.name)).toEqual(['Keep','Gone']);
  expect(read.archivedCards.map(card=>card.name)).toEqual(['Twin']);
  const [archivedTwin,mergeEntry]=(await activity(request,board)).slice(0,2);
  expect(mergeEntry).toMatchObject({kind:'card.merged',card:keep.id,after:{card:twin.id,name:'Twin',members:[manager],labels:[yellow.id],dates:true}});
  expect(archivedTwin).toMatchObject({kind:'card.archived',card:twin.id,after:{archived:true,mergedInto:keep.id}});
  for(const body of [{card:keep.id},{card:twin.id},{card:'nope'}]) expect(await call(request,'POST',`cards/${keep.id}/merge`,body)).toEqual({status:400,body:{error:'cardInvalid'}});

  // Archived, it is out of its list but opens at its address; sent back, it is where it was.
  expect(await call(request,'DELETE',`cards/${gone.id}`)).toEqual({status:404,body:{error:'notFound'}});
  expect((await call(request,'PATCH',`cards/${gone.id}`,{archived:true})).status).toBe(200);
  expect((await page.request.get(`${addon}/c/${gone.id}`)).status()).toBe(200);
  expect(await call(request,'PATCH',`cards/${gone.id}`,{name:'Changed'})).toEqual({status:404,body:{error:'notFound'}});
  // An archived card is sent back before it is copied.
  expect(await call(request,'POST',`cards/${gone.id}/copy`,{name:'Again',list,position:1,keep:[]})).toEqual({status:400,body:{error:'cardInvalid'}});
  expect((await call(request,'PATCH',`cards/${gone.id}`,{archived:false})).status).toBe(200);
  read=await contents(request,board);
  expect(read.lists[0].cards.map(card=>card.name)).toEqual(['Keep','Gone']);
  // Deleted from the archive, by a Member of the board alone: a Viewer is refused.
  await call(request,'PATCH',`cards/${gone.id}`,{archived:true});
  expect((await call(viewer.page.request,'DELETE',`cards/${gone.id}`)).status).toBe(403);
  expect(await call(request,'DELETE',`cards/${gone.id}`)).toEqual({status:200,body:{id:gone.id}});
  expect((await page.request.get(`${addon}/c/${gone.id}`)).status()).toBe(404);
  expect((await contents(request,board)).archivedCards.map(card=>card.name)).toEqual(['Twin']);
  expect((await activity(request,board)).slice(0,4).map(entry=>[entry.kind,entry.before,entry.after])).toEqual([
   ['card.deleted',{name:'Gone',number:gone.number},null],
   ['card.archived',{archived:false},{archived:true}],
   ['card.restored',{archived:true},{archived:false}],
   ['card.archived',{archived:false},{archived:true}],
  ]);

  // Its export, for whoever reads the board: the Viewer too. No email address: this install receives no email.
  const exported=await call(viewer.page.request,'GET',`cards/${keep.id}`);
  expect(exported.status).toBe(200);
  expect(exported.body).toMatchObject({id:keep.id,name:'Keep',number:keep.number,archived:false,board:{id:board,name:'Archive'},list:{id:list,name:'Ideas'},
   labels:[{id:green.id,name:'',colour:'green'},{id:yellow.id,name:'',colour:'yellow'}],members:[{id:reviewer,name:'مراجع'},{id:manager,name:'مدير'}]});
  expect(exported.body.email).toBeUndefined();
  expect(exported.body.changes).toBeUndefined();
  expect((exported.body.activity as Entry[]).map(entry=>entry.kind)).toEqual(['card.merged','card.label_added','card.member_added','card.created']);
  expect((await call(other.page.request,'GET','cards/70000000-0000-4000-8000-00000000dead')).status).toBe(404);
 } finally { await Promise.all([context.close(),viewer.context.close(),other.context.close()]); }
});

/** A board's socket opened as its page opens it, with the person's cookies: every message it says, kept as they come. */
async function boardSocket(context:BrowserContext,board:string) {
 const origin=new URL(test.info().project.use.baseURL!).origin;
 const url=new URL(`${addon}/live?board=${board}`,origin); url.protocol='ws:';
 const cookie=(await context.cookies()).map(({name,value})=>`${name}=${value}`).join('; ');
 const socket=new WebSocket(url.href,{headers:{cookie,origin}});
 const said:Array<{kind:string,entry?:Entry&{person:{id:string,name:string|null}|null}}>=[];
 socket.on('message',data=>said.push(JSON.parse(String(data))));
 socket.on('error',()=>{});
 await expect.poll(()=>said.some(one=>one.kind==='hello')).toBe(true);
 return {said,close:()=>socket.close()};
}

test('with Hide votes on, a vote names its voter to that voter alone: on the board\'s socket, in its Activity, in the card\'s history and its share read; with Hide votes off, to everyone (#3074)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com',home);
 const other=await signedIn(browser,'manager@example.com',home);
 const sockets:Array<{close:()=>void}>=[];
 try {
  const board=(await call(page.request,'POST','boards',{name:'Hidden votes'})).body.id as string;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(page.request,'POST',`lists/${list}/cards`,{name:'Idea'})).body as Card;
  expect((await call(page.request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  expect((await call(page.request,'PATCH',`boards/${board}`,{votesHidden:true})).status).toBe(200);
  const mine=await boardSocket(context,board), theirs=await boardSocket(other.context,board);
  sockets.push(mine,theirs);
  // The reviewer votes, and takes it back, and votes again.
  for(const method of ['PUT','DELETE','PUT']) expect((await call(page.request,method,`cards/${card.id}/vote`)).status).toBe(200);
  const votesOf=(socket:typeof mine)=>socket.said.filter(one=>one.kind==='change'&&/^card\.(un)?voted$/.test(one.entry!.kind)).map(one=>one.entry!);
  await expect.poll(()=>[votesOf(mine).length,votesOf(theirs).length]).toEqual([3,3]);
  // The voter reads their own votes as written; the other reads that a vote was cast and taken back, by nobody named.
  expect(votesOf(mine).map(entry=>[entry.kind,entry.person?.id])).toEqual([['card.voted',reviewer],['card.unvoted',reviewer],['card.voted',reviewer]]);
  expect(votesOf(theirs).map(entry=>[entry.kind,entry.card,entry.person])).toEqual([['card.voted',card.id,null],['card.unvoted',card.id,null],['card.voted',card.id,null]]);
  expect(JSON.stringify(votesOf(theirs))).not.toContain(reviewer);
  // The board's Activity, the card's history and its share read: the same.
  const votesIn=(entries:Entry[])=>entries.filter(entry=>/^card\.(un)?voted$/.test(entry.kind)) as Array<Entry&{person:{id:string}|null,subjectName?:string|null}>;
  const readsOf=async(request:APIRequestContext)=>[
   votesIn(await activity(request,board)),
   votesIn((await call(request,'GET',`cards/${card.id}/history`)).body.activity),
   votesIn((await call(request,'GET',`cards/${card.id}`)).body.activity),
  ];
  for(const read of await readsOf(page.request)) expect(read.map(entry=>entry.person?.id)).toEqual([reviewer,reviewer,reviewer]);
  for(const read of await readsOf(other.page.request)) {
   expect(read.map(entry=>[entry.kind,entry.person])).toEqual([['card.voted',null],['card.unvoted',null],['card.voted',null]]);
   expect(JSON.stringify(read)).not.toContain(reviewer);
  }
  // The other votes too and opens the board's Activity on its page, which holds the card's voters: the reviewer's next vote,
  // by nobody named, reads the board again for them and shows in the open Activity without a reload.
  expect((await call(other.page.request,'PUT',`cards/${card.id}/vote`)).status).toBe(200);
  await other.page.goto(`${frame}/b/${board}`);
  const theirPage=other.page.frameLocator('iframe');
  await expect(theirPage.locator('#live')).toHaveText(en.live);
  await theirPage.locator('#board-menu-button').click();
  await theirPage.locator('#menu-activity').click();
  const someoneVoted=theirPage.locator('#board-menu').getByText(fill(en.didCardVotedHidden,'','Idea').trim());
  await expect(someoneVoted).toHaveCount(2);
  for(const method of ['DELETE','PUT']) expect((await call(page.request,method,`cards/${card.id}/vote`)).status).toBe(200);
  await expect(someoneVoted).toHaveCount(3);
  // Hide votes off: everyone reads who voted, on the socket as in every read.
  expect((await call(page.request,'PATCH',`boards/${board}`,{votesHidden:false})).status).toBe(200);
  for(const read of await readsOf(other.page.request)) expect(read.map(entry=>entry.person?.id).sort()).toEqual([manager,reviewer,reviewer,reviewer,reviewer,reviewer]);
  const shown=await boardSocket(other.context,board);
  sockets.push(shown);
  expect((await call(page.request,'DELETE',`cards/${card.id}/vote`)).status).toBe(200);
  await expect.poll(()=>votesOf(shown).map(entry=>[entry.kind,entry.person?.id])).toEqual([['card.unvoted',reviewer]]);
 } finally { for(const socket of sockets) socket.close(); await Promise.all([context.close(),other.context.close()]); }
});

test('a move to another board names the board it was made from, and one whose card was moved to a third board since is refused 409 cardMoved and leaves it there (#3074)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com',home);
 const request=page.request;
 try {
  const [from,to,third]=await Promise.all(['Moved from','Moved to','Third'].map(async name=>(await call(request,'POST','boards',{name})).body.id as string));
  const [fromList,toList,thirdList]=await Promise.all([from,to,third].map(async board=>(await call(request,'POST',`boards/${board}/lists`,{name:'List'})).body.id as string));
  const card=(await call(request,'POST',`lists/${fromList}/cards`,{name:'Wanders'})).body as Card;
  // Another tab moves the card to a third board after the person opened Move on the first.
  expect((await call(request,'PATCH',`cards/${card.id}`,{board:third,list:thirdList,position:1,onBoard:from})).status).toBe(200);
  // The person's move, made from the first board, is refused, and the card stays on the third.
  expect(await call(request,'PATCH',`cards/${card.id}`,{board:to,list:toList,position:1,onBoard:from})).toEqual({status:409,body:{error:'cardMoved'}});
  expect((await contents(request,third)).lists[0].cards.map(one=>one.id)).toEqual([card.id]);
  expect((await contents(request,to)).lists[0].cards).toEqual([]);
  // Made from the board it is on, it moves.
  expect((await call(request,'PATCH',`cards/${card.id}`,{board:to,list:toList,position:1,onBoard:third})).status).toBe(200);
  expect((await contents(request,to)).lists[0].cards.map(one=>one.id)).toEqual([card.id]);
 } finally { await context.close(); }
});

const inside=(page:Page)=>page.frameLocator('iframe');

test('a visitor to a public board opens a Plan card and is offered no Share, whose routes are not a visitor\'s (#1379)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const stranger=await browser.newContext({viewport:{width:1280,height:900}});
 try {
  const board=(await call(page.request,'POST','boards',{name:'Open to all',visibility:'public'})).body.id as string;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  await call(page.request,'POST',`lists/${list}/cards`,{name:'Seen'});
  const visitor=await stranger.newPage();
  await visitor.goto(`${frame}/b/${board}`);
  const shown=inside(visitor);
  await shown.locator('#canvas .card',{hasText:'Seen'}).click();
  const open=shown.getByRole('dialog',{name:'Seen'});
  await expect(open).toBeVisible();
  await expect(open.getByRole('button',{name:en.shareAction})).toHaveCount(0);
  await expect(open.getByRole('group',{name:en.actions}).getByRole('button')).toHaveCount(0);
 } finally { await Promise.all([context.close(),stranger.close()]); }
});
const cardNames=(board:FrameLocator,list:string)=>board.locator('.list',{has:board.locator(`.list-name:text-is("${list}")`)}).locator('.card .card-name').allTextContents();

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`a Member moves, copies, mirrors, templates, shares, merges, votes on, archives and deletes a Plan card from its actions menu, in ${language==='en'?'English':'Arabic'} (#1379)`,async({browser})=>{
 // Every menu is opened from the band's ⋯ first (#2355), and a loaded runner takes three times as long as a quiet one: 19 s here, over a minute there.
 test.setTimeout(180_000);
  query(`update public.people set language='${language}' where id in ('${reviewer}','${manager}')`);
  const {context,page}=await signedIn(browser,'reviewer@example.com');
  const request=page.request;
  const other=await signedIn(browser,'manager@example.com',home);
  const commenter=await signedIn(browser,'multi@example.com',home);
  try {
   const board=(await call(request,'POST','boards',{name:`Actions ${language}`,visibility:'private'})).body.id as string;
   const elsewhere=(await call(request,'POST','boards',{name:`Elsewhere ${language}`})).body.id as string;
   const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   await call(request,'POST',`boards/${board}/lists`,{name:'Doing'});
   const wall=(await call(request,'POST',`boards/${elsewhere}/lists`,{name:'Wall'})).body.id as string;
   const cards:Record<string,string>={};
   for(const name of ['Brief','Duplicate','Leaving']) cards[name]=(await call(request,'POST',`lists/${ideas}/cards`,{name})).body.id;
   await call(request,'POST',`cards/${cards.Duplicate}/members`,{person:reviewer});
   // What a copy keeps (#1788): a label, a member, a checklist with its item, a file and a link, its image cover, a
   // sticker, dates, and a comment by someone else on the board.
   const member='20000000-0000-0000-0000-000000000005';
   expect((await call(request,'POST',`boards/${board}/members`,{person:member,role:'member'})).status).toBe(201);
   const label=(await call(request,'POST',`boards/${board}/labels`,{name:'Video',colour:'sky'})).body.id as string;
   await call(request,'POST',`cards/${cards.Brief}/labels`,{label});
   await call(request,'POST',`cards/${cards.Brief}/members`,{person:member});
   const checklist=(await call(request,'POST',`cards/${cards.Brief}/checklists`,{name:'Steps'})).body.made.id as string;
   await call(request,'POST',`checklists/${checklist}/items`,{name:'Draft'});
   const photo=await send(request,`cards/${cards.Brief}/attachments`,'photo.png','image/png',pixel);
   await call(request,'POST',`cards/${cards.Brief}/attachments`,{url:'https://example.com/brief',name:'The brief'});
   await call(request,'PUT',`cards/${cards.Brief}/cover`,{attachment:photo.body.attachment,size:'full'});
   await call(request,'POST',`cards/${cards.Brief}/stickers`,{sticker:'star',x:12.5,y:80,rotate:-30});
   await call(request,'PATCH',`cards/${cards.Brief}`,{dates:{start:'2027-02-01T09:00:00.000Z',due:'2027-03-01T10:00:00.000Z',repeat:null,reminder:60}});
   // A Custom Field's value (#2940): Copy offers it, as Trello's does, and a copy on the board keeps it only when checked.
   expect((await call(request,'PATCH',`boards/${board}/features`,{feature:'customFields',on:true})).status).toBe(200);
   const platform=(await call(request,'POST',`boards/${board}/fields`,{name:'Platform',kind:'text'})).body.fields.find((one:{name:string})=>one.name==='Platform').id as string;
   expect((await call(request,'PUT',`cards/${cards.Brief}/fields/${platform}`,{value:'Instagram'})).status).toBe(200);
   const said=(await call(commenter.page.request,'POST',`cards/${cards.Brief}/comments`,{body:'**Ready** for the launch'})).body as {id:string,body:string};
   expect(said.body).toBe('**Ready** for the launch');
   await page.goto(`${frame}/c/${cards.Brief}`);
   const inner=inside(page);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   const open=inner.getByRole('dialog',{name:'Brief'});
   await expect(open).toBeVisible();
   const menu=open.getByRole('group',{name:t.actions});
   await open.getByRole('button',{name:t.actions,exact:true}).click();
   await expect(menu.getByRole('button')).toHaveText([t.join,t.moveAction,t.copyAction,t.mirrorAction,t.makeTemplate,t.watch,t.shareAction,t.archiveCard,t.mergeAction]);

   // Voting: the board has it on; the vote shows on the card and its front.
   await open.getByRole('button',{name:t.vote,exact:true}).click();
   await expect(open.getByRole('button',{name:t.unvote})).toHaveAttribute('aria-pressed','true');
   await expect(open.getByText(fill(t.votesOne,'1'))).toBeVisible();
   await expect(inner.locator(`#canvas [data-card="${cards.Brief}"] .badge.votes`)).toHaveText('▲ 1');

   // Made a template: the badge on the card and its front; a card made from it is no template.
   await open.getByRole('button',{name:t.actions,exact:true}).click();
   await menu.getByRole('button',{name:t.makeTemplate}).click();
   // A template's row reads Convert to card (Trello's), and Create card from template is on the card's own banner.
   await expect(menu.getByRole('button',{name:t.convertToCard})).toHaveAttribute('aria-pressed','true');
   await expect(inner.locator(`#canvas [data-card="${cards.Brief}"] .badge.template`)).toHaveText(t.templateBadge);
   await expect(open.getByText(t.templateSaid)).toBeVisible();
   await open.getByRole('button',{name:t.createFromTemplate}).click();
   const fromTemplate=open.getByRole('dialog',{name:t.createFromTemplate});
   // A card made from a template offers Trello's Keep list (#1788, #2940): the parts the card has, in Trello's order, its
   // comments unchecked and its Custom Fields checked; no Stickers and no Dates.
   const keepList=[fill(t.keepChecklists,'1'),fill(t.keepLabels,'1'),fill(t.keepMembers,'1'),fill(t.keepAttachments,'2'),fill(t.keepComments,'1'),fill(t.keepFields,'1')];
   await expect(fromTemplate.locator('fieldset.keep label')).toHaveText(keepList);
   for(const part of keepList) await expect(fromTemplate.getByRole('checkbox',{name:part})).toBeChecked({checked:part!==fill(t.keepComments,'1')});
   await fromTemplate.getByRole('textbox',{name:t.cardTitle}).fill('Week 1 brief');
   await fromTemplate.getByRole('button',{name:t.createCard}).click();
   await expect.poll(()=>cardNames(inner,'Ideas')).toEqual(['Brief','Week 1 brief','Duplicate','Leaving']);
   await expect(inner.locator('#canvas .card',{hasText:'Week 1 brief'}).locator('.badge.template')).toHaveCount(0);
   const fieldsOf=async(name:string)=>((await contents(request,board)).lists.flatMap(list=>list.cards).find(one=>one.name===name) as unknown as {fields:Record<string,unknown>}).fields;
   expect(await fieldsOf('Week 1 brief')).toEqual({[platform]:'Instagram'});

   // Copied on this board with its Custom Fields unchecked: the copy has no value of them (#2940).
   await open.getByRole('button',{name:t.actions,exact:true}).click();
   await menu.getByRole('button',{name:t.copyAction}).click();
   const copyingHere=open.getByRole('dialog',{name:t.copyCard});
   await copyingHere.getByRole('textbox',{name:t.cardTitle}).fill('Brief without fields');
   await copyingHere.getByRole('checkbox',{name:fill(t.keepFields,'1')}).uncheck();
   await copyingHere.getByRole('button',{name:t.copyCardButton}).click();
   await expect(inner.locator('#status')).toHaveText(t.cardCopied);
   await expect.poll(async()=>(await contents(request,board)).lists[0].cards.some(one=>one.name==='Brief without fields')).toBe(true);
   expect(await fieldsOf('Brief without fields')).toEqual({});
   // Gone again, so the board is as the rest of this test reads it.
   const withoutFields=(await contents(request,board)).lists[0].cards.find(one=>one.name==='Brief without fields')!.id;
   expect((await call(request,'PATCH',`cards/${withoutFields}`,{archived:true})).status).toBe(200);
   expect((await call(request,'DELETE',`cards/${withoutFields}`)).status).toBe(200);
   await expect.poll(()=>cardNames(inner,'Ideas')).toEqual(['Brief','Week 1 brief','Duplicate','Leaving']);

   // Copied to the other board with Trello's Keep list offered and counted, and no Dates (#1788, #2940); its comment
   // kept, its member left off, at the top of Wall.
   await open.getByRole('button',{name:t.actions,exact:true}).click();
   await menu.getByRole('button',{name:t.copyAction}).click();
   const copying=open.getByRole('dialog',{name:t.copyCard});
   await expect(copying.getByRole('textbox',{name:t.cardTitle})).toHaveValue('Brief');
   await expect(copying.locator('fieldset.keep label')).toHaveText(keepList);
   await copying.getByRole('textbox',{name:t.cardTitle}).fill('Brief for them');
   await copying.getByRole('checkbox',{name:fill(t.keepComments,'1')}).check();
   await copying.getByRole('checkbox',{name:fill(t.keepMembers,'1')}).uncheck();
   await copying.getByRole('combobox',{name:t.boardLabel}).selectOption({label:`Elsewhere ${language}`});
   await expect(copying.getByRole('combobox',{name:t.list})).toHaveValue(wall);
   await copying.getByRole('button',{name:t.copyCardButton}).click();
   await expect(inner.locator('#status')).toHaveText(fill(t.copiedTo,`Elsewhere ${language}`));
   await expect.poll(async()=>(await contents(request,elsewhere)).lists[0].cards.map(card=>card.name)).toEqual(['Brief for them']);
   // The copy keeps its dates, its file and link, its image cover, its sticker and its comment, and the member left off.
   const copiedCard=(await contents(request,elsewhere)).lists[0].cards.find(card=>card.name==='Brief for them') as unknown as
    {id:string,due:string,members:string[],attachments:Array<{id:string,file:string|null,url:string|null}>,cover:{attachment:string|null,colour:string|null,size:string},
     stickers:Array<{sticker:string,x:number,y:number,rotate:number}>};
   expect(copiedCard.due).toBe('2027-03-01T10:00:00.000Z');
   expect(copiedCard.members).toEqual([]);
   expect(copiedCard.attachments).toHaveLength(2);
   const copiedFile=copiedCard.attachments.find(one=>one.file)!;
   expect(copiedFile.file).not.toBe(photo.body.attachments[0].file);
   expect(copiedCard.cover).toMatchObject({attachment:copiedFile.id,colour:null,size:'full'});
   expect(copiedCard.stickers).toMatchObject([{sticker:'star',x:12.5,y:80,rotate:-30}]);
   const copiedComment=((await call(request,'GET',`cards/${copiedCard.id}/history`)).body.comments as Array<{body:string,person:{id:string},copiedFrom:{id:string}|null}>)
    .find(one=>one.body==='**Ready** for the launch')!;
   expect(copiedComment.person.id).toBe(reviewer);
   expect(copiedComment.copiedFrom?.id).toBe(member);
   // The copied card, opened: its attachments and its copied comment by its original author.
   await other.page.goto(`${frame}/c/${copiedCard.id}`);
   const copiedWindow=inside(other.page).getByRole('dialog',{name:'Brief for them'});
   await expect(copiedWindow.getByRole('heading',{name:t.attachments})).toBeVisible();
   await expect(copiedWindow.getByRole('link',{name:fill(t.visitLink,'The brief')})).toBeVisible();
   await expect(copiedWindow.locator('.comment-text')).toContainText('Ready');
   await expect(copiedWindow.getByText(fill(t.copiedCommentBy,'عضو'))).toBeVisible();

   // Mirrored on the other board: there, the reviewer sees the card, live; the manager, who cannot see this private
   // board, sees only that it is a card they cannot see.
   await open.getByRole('button',{name:t.actions,exact:true}).click();
   await menu.getByRole('button',{name:t.mirrorAction}).click();
   const mirroring=open.getByRole('dialog',{name:t.mirrorCard});
   await mirroring.getByRole('combobox',{name:t.boardLabel}).selectOption({label:`Elsewhere ${language}`});
   await expect(mirroring.getByRole('combobox',{name:t.position})).toHaveValue('1');
   await mirroring.getByRole('button',{name:t.mirrorButton}).click();
   await expect(inner.locator('#status')).toHaveText(fill(t.mirroredTo,`Elsewhere ${language}`));
   const watcher=await signedIn(browser,'reviewer@example.com',`${frame}/b/${elsewhere}`);
   try {
    const theirs=inside(watcher.page);
    const mirrorFront=theirs.locator('#canvas .card.mirror');
    await expect(mirrorFront.locator('.card-name')).toHaveText('Brief');
    await expect(mirrorFront.locator('.badge.mirror')).toHaveText(fill(t.mirrorFrom,`Actions ${language}`));
    await other.page.goto(`${frame}/b/${elsewhere}`);
    await expect(inside(other.page).locator('#canvas .card.mirror .card-name')).toHaveText(t.mirrorHidden);
    await expect(inside(other.page).locator('#canvas .card.mirror')).not.toContainText('Brief');
    // Made a member of the private board, the manager sees the card there at once; taken off it, the mirror is hidden
    // again at once, their page reading the mirror's board again when who reads the card's board changes (#1688).
    expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
    await other.page.reload();
    await expect(inside(other.page).locator('#canvas .card.mirror .card-name')).toHaveText('Brief');
    expect((await call(request,'DELETE',`boards/${board}/members/${manager}`)).status).toBe(200);
    await expect(inside(other.page).locator('#canvas .card.mirror .card-name')).toHaveText(t.mirrorHidden);
    // The card renamed here: its mirror there shows the new name, without a reload.
    await open.getByRole('textbox',{name:t.cardTitle}).fill('Brief v2');
    await open.getByRole('textbox',{name:t.cardTitle}).press('Enter');
    await expect(mirrorFront.locator('.card-name')).toHaveText('Brief v2');
    // The mirror's front opens the card it shows, on its own board; the mirror at its own address shows that card with a
    // link to it.
    await mirrorFront.click();
    await expect(theirs.getByRole('dialog',{name:'Brief v2'}).getByRole('textbox',{name:t.cardTitle})).toHaveValue('Brief v2');
    await expect(theirs.locator('#board-name')).toHaveText(`Actions ${language}`);
    const mirrorId=(await contents(request,elsewhere)).lists[0].cards.find(card=>card.mirrorOf)!.id;
    await watcher.page.goto(`${frame}/c/${mirrorId}`);
    const mirrorWindow=theirs.getByRole('dialog',{name:'Brief v2'});
    await expect(mirrorWindow.getByRole('link',{name:t.openMirrored})).toHaveAttribute('href',`c/${cards.Brief}`);
   } finally { await watcher.context.close(); }
   const renamed=inner.getByRole('dialog',{name:'Brief v2'});

   // Share: its link, a QR code of it, its number, its JSON and its print.
   await renamed.getByRole('button',{name:t.actions,exact:true}).click();
   await menu.getByRole('button',{name:t.shareAction}).click();
   const sharing=renamed.getByRole('dialog',{name:t.shareCard});
   const link=new URL(`${frame}/c/${cards.Brief}`,page.url()).href;
   await expect(sharing.getByRole('textbox',{name:t.cardLink})).toHaveValue(link);
   // The QR code shows when Show QR code is pressed, and Hide QR code puts it away.
   await expect(sharing.getByRole('img',{name:t.qrCode})).toHaveCount(0);
   await sharing.getByRole('button',{name:t.showQr}).click();
   await expect(sharing.getByRole('img',{name:t.qrCode}).locator('svg path.qr-dark')).toHaveCount(1);
   await expect(sharing.getByText(fill(t.cardNumber,'1'))).toBeVisible();
   // Its footer says when it was added beside its number, as Trello's does, in the reader's language (#2940).
   const added=(await call(request,'GET',`cards/${cards.Brief}`)).body.added as string;
   expect(laneRows(`select date_trunc('milliseconds',created_at)=$$${added}$$::timestamptz as same from plan_board.cards where id='${cards.Brief}'`)).toEqual([{same:true}]);
   const addedSaid=await inner.locator('body').evaluate((_,at)=>new Intl.DateTimeFormat(document.documentElement.lang==='ar'?'ar-EG':'en',{dateStyle:'medium',timeStyle:'short'}).format(new Date(at)),added);
   await expect(sharing.locator('.card-foot')).toHaveText(`${fill(t.cardNumber,'1')}${fill(t.cardAdded,addedSaid)}`);
   // The person's own address for the card, as the lane's install receives email (#1396): the card's id, theirs, and a mark.
   await expect(sharing.getByRole('textbox',{name:t.cardEmail})).toHaveValue(/^[a-z2-7]{26}\.[a-z2-7]{26}\.[a-z2-7]{10}@in\.e2e\.example\.com$/);
   const download=page.waitForEvent('download');
   await sharing.getByRole('link',{name:t.exportJson}).click();
   const exported=JSON.parse(readFileSync(await (await download).path(),'utf8'));
   expect(exported).toMatchObject({id:cards.Brief,name:'Brief v2',number:1,template:true,voters:[reviewer],board:{id:board}});
   const pageInside=page.frames().find(one=>one.url().includes('/plan/addon/'))!;
   await pageInside.evaluate(()=>{ (window as unknown as {printed:number}).printed=0; window.print=()=>{ (window as unknown as {printed:number}).printed++; }; });
   await sharing.getByRole('button',{name:t.printCard}).click();
   expect(await pageInside.evaluate(()=>(window as unknown as {printed:number}).printed)).toBe(1);
   await page.emulateMedia({media:'print'});
   await expect(inner.locator('#canvas')).toBeHidden();
   await expect(renamed.getByRole('heading',{name:t.members})).toBeVisible();
   await expect(renamed.locator('.card-list')).toContainText('Ideas');
   await expect(menu).toBeHidden();
   await page.emulateMedia({media:'screen'});

   // Duplicate merged into it: Duplicate goes to the archive, its member comes here.
   await renamed.getByRole('button',{name:t.actions,exact:true}).click();
   await menu.getByRole('button',{name:t.mergeAction}).click();
   const merging=renamed.getByRole('dialog',{name:t.mergeCards});
   await merging.getByRole('searchbox',{name:t.searchCards}).fill('dup');
   await merging.getByRole('button',{name:/Duplicate/}).click();
   await expect.poll(()=>cardNames(inner,'Ideas')).toEqual(['Brief v2','Week 1 brief','Leaving']);
   await expect(renamed.getByRole('button',{name:fill(t.removeCardMember,'مراجع')})).toBeVisible();

   // Leaving moved to the other board, second of its three places.
   await page.goto(`${frame}/c/${cards.Leaving}`);
   const leaving=inner.getByRole('dialog',{name:'Leaving'});
   await leaving.getByRole('button',{name:t.actions,exact:true}).click();
   await leaving.getByRole('group',{name:t.actions}).getByRole('button',{name:t.moveAction}).click();
   const moving=leaving.getByRole('dialog',{name:t.moveCard});
   await moving.getByRole('combobox',{name:t.boardLabel}).selectOption({label:`Elsewhere ${language}`});
   await expect(moving.getByRole('combobox',{name:t.position}).locator('option')).toHaveCount(3);
   await moving.getByRole('combobox',{name:t.position}).selectOption('2');
   const sent=page.waitForRequest(asked=>asked.method()==='PATCH'&&asked.url().endsWith(`/api/cards/${cards.Leaving}`));
   await moving.getByRole('button',{name:t.move,exact:true}).click();
   // Made from this board, the move names it (#3074): one the card has left since is refused, not moved from there.
   expect((await sent).postDataJSON()).toMatchObject({board:elsewhere,onBoard:board});
   await expect(leaving).toHaveCount(0);
   await expect(page).toHaveURL(`${frame}/b/${board}`);
   await expect(inner.locator('#status')).toHaveText(fill(t.movedTo,`Elsewhere ${language}`));
   await expect.poll(()=>cardNames(inner,'Ideas')).toEqual(['Brief v2','Week 1 brief']);
   await expect.poll(async()=>(await contents(request,elsewhere)).lists[0].cards.map(card=>card.name??'mirror')).toEqual(['Brief for them','Leaving','mirror']);

   // Archived: it stays open saying so; sent back to the board; archived again and deleted, with a confirmation.
   await inner.locator(`#canvas [data-card="${cards.Brief}"]`).click();
   const card=inner.getByRole('dialog',{name:'Brief v2'});
   await card.getByRole('button',{name:t.actions,exact:true}).click();
   await card.getByRole('group',{name:t.actions}).getByRole('button',{name:t.archiveCard}).click();
   await expect(card.getByText(t.cardArchived)).toBeVisible();
   // Archived, nothing of it changes but its being sent back or deleted; it is still shared.
   await expect(card.getByRole('textbox',{name:t.cardTitle})).toHaveCount(0);
   await expect(card.getByRole('group',{name:t.addToCard})).toHaveCount(0);
   await card.getByRole('button',{name:t.actions,exact:true}).click();
   await expect(card.getByRole('group',{name:t.actions}).getByRole('button')).toHaveText([t.shareAction,t.sendToBoard,t.delete]);
   await page.keyboard.press('Escape');
   await expect(card.getByRole('group',{name:t.actions})).toHaveCount(0);
   await expect.poll(()=>cardNames(inner,'Ideas')).toEqual(['Week 1 brief']);
   await page.screenshot({path:test.info().outputPath(`plan-board-card-archived-${language}.png`)});
   await card.getByRole('button',{name:t.sendToBoard}).click();
   await expect(card.getByText(t.cardArchived)).toHaveCount(0);
   await expect.poll(()=>cardNames(inner,'Ideas')).toEqual(['Brief v2','Week 1 brief']);
   await card.getByRole('button',{name:t.actions,exact:true}).click();
   await card.getByRole('group',{name:t.actions}).getByRole('button',{name:t.archiveCard}).click();
   await card.getByRole('button',{name:t.delete,exact:true}).click();
   const confirm=card.getByRole('dialog',{name:t.deleteCardTitle});
   await expect(confirm.getByText(t.deleteCardSure)).toBeVisible();
   await page.screenshot({path:test.info().outputPath(`plan-board-card-delete-${language}.png`)});
   await confirm.getByRole('button',{name:t.delete,exact:true}).click();
   await expect(card).toHaveCount(0);
   await expect(inner.locator('#status')).toHaveText(t.cardDeleted);
   // Its mirror went with it; the archived Duplicate is in Archived items, and opens from there.
   await expect.poll(async()=>(await contents(request,elsewhere)).lists[0].cards.map(card=>card.name)).toEqual(['Brief for them','Leaving']);
   await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await inner.locator('#menu-archived').click();
   await inner.locator('#archive-list').getByRole('button',{name:fill(t.openCard,'Duplicate')}).click();
   await expect(inner.getByRole('dialog',{name:'Duplicate'}).getByText(t.cardArchived)).toBeVisible();
   const kinds=(await activity(request,board)).map(entry=>entry.kind);
   expect(kinds.slice(0,8)).toEqual(['card.deleted','card.archived','card.restored','card.archived','card.moved','card.archived','card.merged','card.renamed']);
   // A card just added from the composer opens with its actions, before the board is read again.
   await page.keyboard.press('Escape');
   const ideasList=inner.locator('#canvas .list',{has:inner.locator('.list-name:text-is("Ideas")')});
   await ideasList.getByRole('button',{name:`+ ${t.addCard}`}).click();
   await ideasList.getByRole('textbox',{name:t.cardName}).fill('Fresh');
   await ideasList.getByRole('textbox',{name:t.cardName}).press('Enter');
   await ideasList.getByRole('textbox',{name:t.cardName}).press('Escape');
   await expect.poll(async()=>(await contents(request,board)).lists[0].cards.map(card=>card.name)).toContain('Fresh');
   // Saved is not yet on the page: the board is busy until the add's answer, its id, is drawn (#3068, #3082); a card still
   // waiting for it does not open.
   await settled(inner.locator('#canvas'),'the board');
   await ideasList.locator('.card',{hasText:'Fresh'}).click();
   await inner.getByRole('dialog',{name:'Fresh'}).getByRole('button',{name:t.actions,exact:true}).click();
   await expect(inner.getByRole('dialog',{name:'Fresh'}).getByRole('group',{name:t.actions})).toBeVisible();
  } finally {
   query(`update public.people set language='en' where id in ('${reviewer}','${manager}')`);
   await Promise.all([context.close(),other.context.close(),commenter.context.close()]);
  }
 });
}

test('Move\'s Drawer tab puts the open card at the top of the person\'s own Drawer, taking off its members who cannot read it, and a Guest or a Viewer, who has no Drawer, sees no tab (#2940)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const guest=await browser.newContext({viewport:{width:1280,height:900}});
 let viewerContext:BrowserContext|undefined;
 try {
  const {request}=page;
  const board=(await call(request,'POST','boards',{name:'Moving to the Drawer'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'For me later'})).body.id as string;
  const guestCard=(await call(request,'POST',`lists/${list}/cards`,{name:'For the Guest'})).body.id as string;
  expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  await call(request,'POST',`cards/${card}/members`,{person:reviewer});
  await call(request,'POST',`cards/${card}/members`,{person:manager});
  // The Drawer has a card already: the one moved goes above it.
  const drawer=(await call(request,'GET','me/drawer')).body as {list:string,cards:{id:string}[]};
  const already=(await call(request,'POST',`lists/${drawer.list}/cards`,{name:'Already here'})).body.id as string;

  await page.goto(`${frame}/c/${card}`);
  const inner=inside(page);
  const open=inner.getByRole('dialog',{name:'For me later'});
  await open.getByRole('button',{name:en.actions,exact:true}).click();
  await open.getByRole('group',{name:en.actions}).getByRole('button',{name:en.moveAction}).click();
  const moving=open.getByRole('dialog',{name:en.moveCard});
  // Trello's two tabs, the board's form first; the Drawer's says it is the person's alone.
  await expect(moving.getByRole('tab')).toHaveText([en.drawer,en.boardLabel]);
  await expect(moving.getByRole('tab',{name:en.boardLabel})).toHaveAttribute('aria-selected','true');
  await expect(moving.getByRole('combobox',{name:en.boardLabel})).toBeVisible();
  await moving.getByRole('tab',{name:en.drawer}).click();
  await expect(moving.getByRole('tab',{name:en.drawer})).toHaveAttribute('aria-selected','true');
  await expect(moving.getByRole('tabpanel')).toContainText(en.drawerOnlyYou);
  await expect(moving.getByRole('combobox')).toHaveCount(0);
  const sent=page.waitForRequest(asked=>asked.method()==='PATCH'&&asked.url().endsWith(`/api/cards/${card}`));
  await moving.getByRole('button',{name:en.move,exact:true}).click();
  // Made from this board, as the board form's move is (#3074).
  expect((await sent).postDataJSON()).toMatchObject({board:(await call(request,'GET','me/drawer')).body.board,onBoard:board});
  await expect(open).toHaveCount(0);
  await expect(inner.locator('#status')).toHaveText(en.movedToDrawer);
  await expect.poll(()=>cardNames(inner,'Ideas')).toEqual(['For the Guest']);
  // At the top of the Drawer, the other member taken off it, as a move to a board they cannot read takes them off.
  await expect.poll(async()=>((await call(request,'GET','me/drawer')).body as {cards:{id:string}[]}).cards.map(one=>one.id)).toEqual([card,already]);
  const moved=((await call(request,'GET','me/drawer')).body as {cards:{id:string,members:string[]}[]}).cards[0];
  expect(moved.members).toEqual([reviewer]);

  // A Guest Member of the board: Move offers the board's form alone.
  const email='drawer.guest@example.com', password='guest-password-2940';
  const invited=await call(request,'POST',`boards/${board}/guests`,{email,role:'member'});
  expect(invited.status).toBe(201);
  const code=/^\/join#code=([a-f0-9]{64})$/.exec(invited.body.link)?.[1]??'';
  expect((await guest.request.post('/join/submit',{form:{code,name:'Drawer Guest',email,password,confirm:password,language:'en'},maxRedirects:0})).status()).toBe(303);
  expect((await call(guest.request,'GET','me/drawer')).status).toBe(403);
  const guestPage=await guest.newPage();
  await guestPage.goto(`${frame}/c/${guestCard}`);
  const theirs=inside(guestPage).getByRole('dialog',{name:'For the Guest'});
  await theirs.getByRole('button',{name:en.actions,exact:true}).click();
  await theirs.getByRole('group',{name:en.actions}).getByRole('button',{name:en.moveAction}).click();
  const guestMoving=theirs.getByRole('dialog',{name:en.moveCard});
  await expect(guestMoving.getByRole('combobox',{name:en.boardLabel})).toBeVisible();
  await expect(guestMoving.getByRole('tab')).toHaveCount(0);

  // A Company Viewer on the board, who has no Drawer either and reads it as an Observer: no Move, so no Drawer tab.
  expect((await call(request,'POST',`boards/${board}/members`,{person:viewer,role:'observer'})).status).toBe(201);
  const watching=await signedIn(browser,'viewer@example.com');
  viewerContext=watching.context;
  expect((await call(watching.page.request,'GET','me/drawer')).status).toBe(403);
  await watching.page.goto(`${frame}/c/${guestCard}`);
  const read=inside(watching.page).getByRole('dialog',{name:'For the Guest'});
  await expect(read).toBeVisible();
  await expect(read.getByRole('button',{name:en.moveAction})).toHaveCount(0);
  await expect(read.getByRole('tab',{name:en.drawer})).toHaveCount(0);
 } finally { await Promise.all([context.close(),guest.close(),viewerContext?.close()]); }
});
