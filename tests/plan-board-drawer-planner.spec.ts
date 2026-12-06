import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';

// #1394 (spec #1365 stories 83 to 85): a person's Drawer, their Planner and the split screen. The Drawer is a private
// place of Plan cards seen by its owner alone, a card added at its top, filtered, and moved to a board and a list; the
// Planner shows the person's dated cards and checklist items of a day, Plan my day and focus time; the split screen opens
// and closes each panel, resizes them and keeps the layout. First at the Add-on's HTTP interface through gtmworks's gate,
// then as a person sees it in the browser, in English and in Arabic.
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001', reviewer='20000000-0000-0000-0000-000000000003';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const en=JSON.parse(readFileSync('addons/plan-board/messages/en.json','utf8')) as Record<string,string>;
const ar=JSON.parse(readFileSync('addons/plan-board/messages/ar.json','utf8')) as Record<string,string>;
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame,viewport={width:1400,height:900}) {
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
type Card={id:string,name:string,position:number,labels:string[],due:string|null};
type Drawer={board:string,list:string,cards:Card[],labels:{id:string,name:string,colour:string}[]};
type Planner={cards:{id:string,name:string,due:string,complete:boolean,board:string,boardName:string,drawer:boolean}[],
 items:{id:string,name:string,due:string,checked:boolean,card:string,cardName:string,board:string}[],
 blocks:{id:string,title:string|null,start:string,end:string,card:{id:string,name:string}|null,item:{id:string,name:string}|null}[],laid?:number};
const drawerOf=async(request:APIRequestContext)=>(await call(request,'GET','me/drawer')).body as Drawer;
const day='from=2027-03-01T00:00:00.000Z&to=2027-03-02T00:00:00.000Z';
const plannerOf=async(request:APIRequestContext)=>(await call(request,'GET',`me/planner?${day}`)).body as Planner;

test('through the gate, a Member\'s Drawer is theirs alone: a card is added at its top and moved to a board and a list, and nobody else reaches it (#1394)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const administrator=await signedIn(browser,'omar@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  // Made the first time it is read, with its one list and the six labels every board starts with; the same one after.
  const first=await call(request,'GET','me/drawer');
  expect(first.status).toBe(200);
  const drawer=first.body as Drawer;
  expect(drawer).toMatchObject({cards:[]});
  expect(drawer.labels).toHaveLength(6);
  expect((await drawerOf(request)).board).toBe(drawer.board);
  expect(laneRows(`select visibility,drawer_of::text as owner from plan_board.boards where id='${drawer.board}'`)).toEqual([{visibility:'private',owner:reviewer}]);
  // A card goes in at its top.
  const one=(await call(request,'POST',`lists/${drawer.list}/cards`,{name:'Idea one',at:'top'})).body as Card;
  const two=(await call(request,'POST',`lists/${drawer.list}/cards`,{name:'Idea two',at:'top'})).body as Card;
  expect((await drawerOf(request)).cards.map(card=>card.name)).toEqual(['Idea two','Idea one']);
  // Its one list stays its one list.
  expect(await call(request,'POST',`boards/${drawer.board}/lists`,{name:'More'})).toEqual({status:400,body:{error:'drawerList'}});
  expect(await call(request,'PATCH',`lists/${drawer.list}`,{name:'Renamed'})).toEqual({status:400,body:{error:'drawerList'}});
  expect(await call(request,'PATCH',`lists/${drawer.list}`,{archived:true})).toEqual({status:400,body:{error:'drawerList'}});
  // Never among the Company's boards, its owner's or anyone's.
  expect(((await call(request,'GET','boards')).body as {id:string}[]).some(board=>board.id===drawer.board)).toBe(false);
  expect(((await call(administrator.page.request,'GET','boards')).body as {id:string}[]).some(board=>board.id===drawer.board)).toBe(false);
  // A Company Administrator, Admin of every board, does not reach it: its read, its card, its page, its activity, a join.
  expect((await call(administrator.page.request,'GET',`boards/${drawer.board}`)).status).toBe(404);
  expect((await call(administrator.page.request,'GET',`boards/${drawer.board}/activity`)).status).toBe(404);
  expect((await call(administrator.page.request,'PATCH',`cards/${one.id}`,{name:'Mine now'})).status).toBe(404);
  expect((await administrator.page.request.get(`${addon}/b/${drawer.board}`)).status()).toBe(404);
  expect((await administrator.page.request.get(`${addon}/c/${one.id}`)).status()).toBe(404);
  expect((await administrator.page.request.post(`${addon}/b/${drawer.board}/ask`,{maxRedirects:0})).status()).toBe(404);
  expect((await call(administrator.page.request,'GET','me/drawer')).body.board).not.toBe(drawer.board);
  // Nobody else is made a member of its cards: its owner alone reads it.
  expect(await call(request,'POST',`cards/${one.id}/members`,{person:owner})).toEqual({status:400,body:{error:'personInvalid'}});
  expect((await call(request,'POST',`cards/${one.id}/members`,{person:reviewer})).status).toBe(200);
  // Its owner opens its card at the card's own address, as any Plan card.
  expect((await request.get(`${addon}/c/${one.id}`)).status()).toBe(200);
  // A Company Viewer, who changes nothing, has no Drawer.
  expect(await call(viewer.page.request,'GET','me/drawer')).toEqual({status:403,body:{error:'noDrawer'}});

  // Moved to a board and a list the person may change, at the top of the list.
  const board=(await call(request,'POST','boards',{name:'Content'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const there=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Already there'})).body as Card;
  const moved=await call(request,'PATCH',`cards/${one.id}`,{board,list:ideas,position:there.position/2});
  expect(moved.status).toBe(200);
  expect(moved.body).toMatchObject({list:ideas,members:[reviewer]});
  expect((await drawerOf(request)).cards.map(card=>card.name)).toEqual(['Idea two']);
  const read=(await call(request,'GET',`boards/${board}`)).body as {lists:{cards:Card[]}[]};
  expect(read.lists[0].cards.map(card=>card.name)).toEqual(['Idea one','Already there']);
  // Now the board's, the Company Administrator reads it there.
  expect((await administrator.page.request.get(`${addon}/c/${one.id}`)).status()).toBe(200);
  // A board the person only observes is no board to move it to.
  const observed=(await call(administrator.page.request,'POST','boards',{name:'Observed'})).body.id as string;
  const seen=(await call(administrator.page.request,'POST',`boards/${observed}/lists`,{name:'Seen'})).body.id as string;
  expect((await call(administrator.page.request,'POST',`boards/${observed}/members`,{person:reviewer,role:'observer'})).status).toBe(201);
  expect((await call(request,'PATCH',`cards/${two.id}`,{board:observed,list:seen,position:1})).status).toBe(403);
  // Theirs while they may have one: made a Company Viewer, they no longer reach it, by its read, its card or the
  // Planner; made a Member again, it is theirs again as it was.
  await call(request,'PATCH',`cards/${two.id}`,{dates:{start:null,due:'2027-03-01T08:00:00.000Z',repeat:null,reminder:null}});
  const [{role}]=laneRows(`select role from public.members where company_id='${company}' and person_id='${reviewer}'`) as {role:string}[];
  try {
   query(`update public.members set role='viewer' where company_id='${company}' and person_id='${reviewer}'`);
   expect((await call(request,'GET',`boards/${drawer.board}`)).status).toBe(404);
   // A Viewer changes nothing anywhere: the write is refused before the card is looked for.
   expect((await call(request,'PATCH',`cards/${two.id}`,{name:'Still mine?'})).status).toBe(403);
   expect((await request.get(`${addon}/c/${two.id}`)).status()).toBe(404);
   expect(await call(request,'GET','me/drawer')).toEqual({status:403,body:{error:'noDrawer'}});
   expect((await plannerOf(request)).cards.some(card=>card.id===two.id)).toBe(false);
  } finally { query(`update public.members set role='${role}' where company_id='${company}' and person_id='${reviewer}'`); }
  expect((await plannerOf(request)).cards.some(card=>card.id===two.id)).toBe(true);
  expect((await drawerOf(request)).cards.map(card=>card.name)).toEqual(['Idea two']);
  await call(request,'PATCH',`cards/${two.id}`,{dates:{start:null,due:null,repeat:null,reminder:null}});
 } finally { await Promise.all([context.close(),administrator.context.close(),viewer.context.close()]); }
});

test('through the gate, the Planner shows a person\'s dated cards and items of a day, its focus time is theirs alone, and Plan my day lays half an hour for each thing due (#1394)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const other=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  const board=(await call(request,'POST','boards',{name:'Week'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'This week'})).body.id as string;
  const dates=(due:string)=>({dates:{start:null,due,repeat:null,reminder:null}});
  const mine=(await call(request,'POST',`lists/${list}/cards`,{name:'Post the reel'})).body as Card;
  await call(request,'PATCH',`cards/${mine.id}`,dates('2027-03-01T10:00:00.000Z'));
  await call(request,'POST',`cards/${mine.id}/members`,{person:reviewer});
  // Not theirs: due that day, but they are not on it.
  const theirs=(await call(request,'POST',`lists/${list}/cards`,{name:'Someone else\'s'})).body as Card;
  await call(request,'PATCH',`cards/${theirs.id}`,dates('2027-03-01T11:00:00.000Z'));
  // Theirs but another day, and theirs but archived.
  const later=(await call(request,'POST',`lists/${list}/cards`,{name:'Next week'})).body as Card;
  await call(request,'PATCH',`cards/${later.id}`,dates('2027-03-08T10:00:00.000Z'));
  await call(request,'POST',`cards/${later.id}/members`,{person:reviewer});
  const archived=(await call(request,'POST',`lists/${list}/cards`,{name:'Archived'})).body as Card;
  await call(request,'PATCH',`cards/${archived.id}`,dates('2027-03-01T09:00:00.000Z'));
  await call(request,'POST',`cards/${archived.id}/members`,{person:reviewer});
  await call(request,'PATCH',`cards/${archived.id}`,{archived:true});
  // A checklist item given to them, due that day, on the card that is not theirs.
  const steps=(await call(request,'POST',`cards/${theirs.id}/checklists`,{name:'Steps'})).body.made.id as string;
  const item=(await call(request,'POST',`checklists/${steps}/items`,{name:'Write the caption'})).body.made.id as string;
  expect((await call(request,'PATCH',`items/${item}`,{member:reviewer})).status).toBe(200);
  expect((await call(request,'PATCH',`items/${item}`,{due:'2027-03-01T12:00:00.000Z'})).status).toBe(200);
  // Their Drawer's card, due that day.
  const drawer=await drawerOf(request);
  const kept=(await call(request,'POST',`lists/${drawer.list}/cards`,{name:'Idea for later',at:'top'})).body as Card;
  await call(request,'PATCH',`cards/${kept.id}`,dates('2027-03-01T15:00:00.000Z'));
  // An item given to nobody is theirs on their Drawer's card, and nobody's on a shared board's.
  const sketch=(await call(request,'POST',`cards/${kept.id}/checklists`,{name:'Before'})).body.made.id as string;
  const unassigned=(await call(request,'POST',`checklists/${sketch}/items`,{name:'Sketch it'})).body.made.id as string;
  expect((await call(request,'PATCH',`items/${unassigned}`,{due:'2027-03-01T16:00:00.000Z'})).status).toBe(200);
  const nobodys=(await call(request,'POST',`checklists/${steps}/items`,{name:'Nobody\'s step'})).body.made.id as string;
  expect((await call(request,'PATCH',`items/${nobodys}`,{due:'2027-03-01T13:00:00.000Z'})).status).toBe(200);

  const read=await plannerOf(request);
  expect(read.cards.map(card=>[card.name,card.due,card.boardName,card.drawer])).toEqual([
   ['Post the reel','2027-03-01T10:00:00.000Z','Week',false],
   ['Idea for later','2027-03-01T15:00:00.000Z','Drawer',true],
  ]);
  expect(read.items.map(one=>[one.name,one.due,one.cardName])).toEqual([['Write the caption','2027-03-01T12:00:00.000Z','Someone else\'s'],['Sketch it','2027-03-01T16:00:00.000Z','Idea for later']]);
  expect(read.blocks).toEqual([]);
  // A stretch of time that is not one: refused.
  for(const asked of ['from=2027-03-02T00:00:00.000Z&to=2027-03-01T00:00:00.000Z','from=2027-03-01T00:00:00.000Z&to=2027-04-01T00:00:00.000Z','from=yesterday&to=today'])
   expect(await call(request,'GET',`me/planner?${asked}`)).toEqual({status:400,body:{error:'stretchInvalid'}});

  // Focus time under a title of its own, for a card, or for an item; refused when it is none or two of them, ends before
  // it starts, is longer than a day, or is for a card of a board the person does not read.
  const titled=await call(request,'POST','me/focus',{start:'2027-03-01T09:00:00.000Z',end:'2027-03-01T09:30:00.000Z',title:' Clear the desk '});
  expect(titled).toMatchObject({status:201,body:{title:'Clear the desk',start:'2027-03-01T09:00:00.000Z',end:'2027-03-01T09:30:00.000Z',card:null,item:null}});
  // A block for an item, sent with `card` null, is the item's, and names its card through it.
  const forItem=await call(request,'POST','me/focus',{start:'2027-03-01T20:00:00.000Z',end:'2027-03-01T20:30:00.000Z',card:null,item});
  expect(forItem).toMatchObject({status:201,body:{card:{id:theirs.id,name:'Someone else\'s'},item:{id:item,name:'Write the caption'}}});
  expect(laneRows(`select card_id from plan_board.focus_blocks where id='${forItem.body.id}'`)).toEqual([{card_id:null}]);
  expect((await call(request,'DELETE',`me/focus/${forItem.body.id}`)).status).toBe(200);
  const hidden=(await call(other.page.request,'POST','boards',{name:'Not yours',visibility:'private'})).body.id as string;
  const hiddenList=(await call(other.page.request,'POST',`boards/${hidden}/lists`,{name:'L'})).body.id as string;
  const hiddenCard=(await call(other.page.request,'POST',`lists/${hiddenList}/cards`,{name:'Secret'})).body.id as string;
  for(const body of [{start:'2027-03-01T13:00:00.000Z',end:'2027-03-01T13:30:00.000Z'},
   {start:'2027-03-01T13:00:00.000Z',end:'2027-03-01T13:30:00.000Z',title:'Two',card:mine.id},
   {start:'2027-03-01T13:00:00.000Z',end:'2027-03-01T12:30:00.000Z',title:'Backwards'},
   {start:'2027-03-01T13:00:00.000Z',end:'2027-03-02T13:30:00.000Z',title:'Too long'},
   {start:'2027-03-01T13:00:00.000Z',end:'2027-03-01T13:30:00.000Z',card:hiddenCard}])
   expect(await call(request,'POST','me/focus',body)).toEqual({status:400,body:{error:'focusInvalid'}});

  // Plan my day from 09:00: half an hour for each thing due that has none yet, in the order they are due, around what
  // is there already, and nothing laid twice.
  const planned=await call(request,'POST','me/plan-day',{from:'2027-03-01T00:00:00.000Z',to:'2027-03-02T00:00:00.000Z',start:'2027-03-01T09:00:00.000Z'});
  expect(planned.status).toBe(200);
  expect(planned.body.laid).toBe(4);
  expect((planned.body as Planner).blocks.map(block=>[block.start.slice(11,16),block.end.slice(11,16),block.title??block.item?.name??block.card?.name])).toEqual([
   ['09:00','09:30','Clear the desk'],['09:30','10:00','Post the reel'],['10:00','10:30','Write the caption'],['10:30','11:00','Idea for later'],['11:00','11:30','Sketch it'],
  ]);
  expect((await call(request,'POST','me/plan-day',{from:'2027-03-01T00:00:00.000Z',to:'2027-03-02T00:00:00.000Z',start:'2027-03-01T09:00:00.000Z'})).body.laid).toBe(0);
  expect(await call(request,'POST','me/plan-day',{from:'2027-03-01T00:00:00.000Z',to:'2027-03-02T00:00:00.000Z',start:'2027-03-02T09:00:00.000Z'})).toEqual({status:400,body:{error:'startInvalid'}});
  // A card marked complete needs no focus time from Plan my day: none is laid for it the next time.
  await call(request,'PATCH',`cards/${mine.id}`,{complete:true,due:'2027-03-01T10:00:00.000Z'});
  expect((await plannerOf(request)).cards.find(card=>card.id===mine.id)?.complete).toBe(true);

  // Theirs alone: another person's Planner shows none of it, and they take none of it off.
  expect((await plannerOf(other.page.request)).blocks).toEqual([]);
  expect((await call(other.page.request,'DELETE',`me/focus/${titled.body.id}`)).status).toBe(404);
  expect(await call(request,'DELETE',`me/focus/${titled.body.id}`)).toEqual({status:200,body:{removed:titled.body.id}});
  expect((await plannerOf(request)).blocks).toHaveLength(4);
  // A block names a card only while its owner reads the card's board: taken off a private board, it is untitled to them.
  expect(laneRows(`select count(*)::int as n from plan_board.focus_blocks where person_id='${reviewer}'`)).toEqual([{n:4}]);

  // A Company Viewer reads their Planner and lays their own focus time, which is theirs.
  expect((await call(viewer.page.request,'GET',`me/planner?${day}`)).status).toBe(200);
  expect((await call(viewer.page.request,'POST','me/focus',{start:'2027-03-01T09:00:00.000Z',end:'2027-03-01T10:00:00.000Z',title:'Read the plan'})).status).toBe(201);
 } finally { await Promise.all([context.close(),other.context.close(),viewer.context.close()]); }
});

test('through the gate, the split screen\'s layout is the person\'s own, kept and drawn with every page (#1394)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  expect(await call(page.request,'PUT','me/layout',{open:['planner','drawer'],widths:{drawer:300,planner:420}})).toEqual({status:200,body:{open:['drawer','planner'],widths:{drawer:300,planner:420}}});
  for(const layout of [{open:[],widths:{drawer:300,planner:420}},{open:['drawer','drawer'],widths:{drawer:300,planner:420}},{open:['calendar'],widths:{drawer:300,planner:420}},
   {open:['board'],widths:{drawer:100,planner:420}},{open:['board'],widths:{drawer:300}},{open:['board'],widths:{drawer:300.5,planner:420}},{open:['board'],widths:{drawer:300,planner:420},more:true}])
   expect(await call(page.request,'PUT','me/layout',layout)).toEqual({status:400,body:{error:'layoutInvalid'}});
  const home=await (await page.request.get(`${addon}/`)).text();
  expect(home).toContain('<script type="application/json" id="layout">{"open":["drawer","planner"],"widths":{"drawer":300,"planner":420}}</script>');
  expect(home).toContain('data-drawer="true"');
  // The Viewer keeps theirs too, and has no Drawer to open.
  expect((await call(viewer.page.request,'PUT','me/layout',{open:['planner','board'],widths:{drawer:320,planner:360}})).status).toBe(200);
  expect(await (await viewer.page.request.get(`${addon}/`)).text()).toContain('data-drawer="false"');
  // Kept apart from the colour-blind mode, which changes nothing of it.
  expect((await call(page.request,'PUT','me/settings',{colourBlind:true})).status).toBe(200);
  expect(laneRows(`select layout from plan_board.person_settings where person_id='${reviewer}'`)).toEqual([{layout:{open:['drawer','planner'],widths:{drawer:300,planner:420}}}]);
 } finally { await Promise.all([context.close(),viewer.context.close()]); }
});

const inside=(page:Page)=>page.frameLocator('iframe');
/** A database session of its own, kept open: `send` runs statements in it, `said` waits until it printed a word, and `close` ends it, rolling back what it left open. */
function session() {
 const child=spawn('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-At'],{stdio:['pipe','pipe','inherit']});
 let out='';
 child.stdout.setEncoding('utf8').on('data',part=>{ out+=part; });
 const ended=new Promise(resolve=>child.on('exit',resolve));
 return {
  send:(sql:string)=>{ child.stdin.write(`${sql}\n`); },
  said:(word:string)=>out.split('\n').includes(word),
  close:async()=>{ if(child.exitCode===null) { child.stdin.end('rollback;\n'); await ended; } },
 };
}

test('through the gate, a Drawer about to be erased takes no Plan card, whichever way it comes, and nothing is written (#1801)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const holder=session();
 let erasure='';
 try {
  const drawer=await drawerOf(request);
  const kept=(await call(request,'POST',`lists/${drawer.list}/cards`,{name:'Kept in the Drawer'})).body as Card;
  const checklist=(await call(request,'POST',`cards/${kept.id}/checklists`,{name:'Steps'})).body.checklists[0].id as string;
  const item=(await call(request,'POST',`checklists/${checklist}/items`,{name:'A step to turn into a card'})).body.checklists[0].items[0].id as string;
  // A board made before the request too: a card from it does not cross out of the erasure's reach (store/copies.mjs
  // notErasing), so only the Drawer's own refusal keeps it out.
  const board=(await call(request,'POST','boards',{name:'Going too'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const elsewhere=(await call(request,'POST',`lists/${list}/cards`,{name:'Elsewhere'})).body as Card;
  // An Administrator's request to delete the Company's Plan board data, pending, that the Add-on's worker never carries
  // out: the row is made done, held with a key-share lock (which the worker's `for update skip locked` passes by and an
  // update of its dates does not wait on), then made pending. The shared seed Company is not erased.
  erasure=execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-Atqc',
   `insert into public.addon_erasures(company_id,addon,requested_at,erased_at) values ('${company}','plan-board',now(),now()) returning id`],{encoding:'utf8'}).trim();
  holder.send(`begin; select 1 from public.addon_erasures where id=${erasure} for key share; select 'held';`);
  await expect.poll(()=>holder.said('held')).toBe(true);
  query(`update public.addon_erasures set erased_at=null,requested_at=now() where id=${erasure}`);
  const written=()=>laneRows(`select (select count(*) from plan_board.cards where board_id='${drawer.board}')::int as cards,
   (select count(*) from plan_board.activity where board_id='${drawer.board}')::int as activity`)[0];
  const before=written();
  const refused={status:409,body:{error:'erasing'}};
  // The composer's add, with the list id the page already holds; a copy, a mirror and a move into it; an item of one of
  // its cards turned into a card; and its opening.
  expect(await call(request,'POST',`lists/${drawer.list}/cards`,{name:'Too late',at:'top'})).toEqual(refused);
  expect(await call(request,'POST',`cards/${elsewhere.id}/copy`,{board:drawer.board,list:drawer.list,position:1,name:'Copied',keep:[]})).toEqual(refused);
  expect(await call(request,'POST',`cards/${elsewhere.id}/mirror`,{board:drawer.board,list:drawer.list,position:1})).toEqual(refused);
  expect(await call(request,'PATCH',`cards/${elsewhere.id}`,{board:drawer.board,list:drawer.list,position:1})).toEqual(refused);
  expect(await call(request,'POST',`items/${item}/card`)).toEqual(refused);
  expect(await call(request,'GET','me/drawer')).toEqual(refused);
  expect(written()).toEqual(before);
  expect(laneRows(`select board_id::text as board from plan_board.cards where id='${elsewhere.id}'`)).toEqual([{board}]);
 } finally {
  // Made done before the hold is let go, so the worker never erases the Company; then gone.
  if(erasure) query(`update public.addon_erasures set erased_at=now() where id=${erasure}`);
  await holder.close();
  if(erasure) query(`delete from public.addon_erasures where id=${erasure}`);
  await context.close();
 }
});

const wide={width:1920,height:1000};
const edgeOf=(inner:FrameLocator,panel:string)=>inner.locator(`.split-edge[data-panel="${panel}"]`);

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`a Member adds to their Drawer, filters it, moves a card to a board from it, plans their day and keeps the split screen they left, in ${language==='en'?'English':'Arabic'} (#1394)`,async({browser})=>{
  query(`update public.people set language='${language}' where id='${reviewer}'`);
  query(`update plan_board.person_settings set layout=null where person_id='${reviewer}'`);
  // A window wide enough for the Drawer, the Planner and the board side by side at the widths left; a narrower one is
  // the case after these.
  const {context,page}=await signedIn(browser,'reviewer@example.com',frame,wide);
  const request=page.request;
  const reel=`Reel about the open day ${language}`, carousel=`Carousel of student work ${language}`;
  try {
   // The Drawer starts empty: what the tests above put in it is archived.
   const left=await drawerOf(request);
   for(const card of left.cards) await call(request,'PATCH',`cards/${card.id}`,{archived:true});
   const board=(await call(request,'POST','boards',{name:`Split ${language}`})).body.id as string;
   const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   await call(request,'POST',`lists/${list}/cards`,{name:'First on the board'});
   await page.goto(`${frame}/b/${board}`);
   const inner=inside(page);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   const bar=inner.getByRole('navigation',{name:t.split});
   await expect(bar.getByRole('button')).toHaveText([t.drawer,t.planner,t.splitBoard]);
   await expect(bar.getByRole('button',{name:t.splitBoard})).toHaveAttribute('aria-pressed','true');
   await expect(inner.locator('#drawer-panel')).toBeHidden();

   // The Drawer opened beside the board: a card added at its top, then another, Enter keeping the composer open.
   await bar.getByRole('button',{name:t.drawer}).click();
   const drawer=inner.locator('#drawer-panel');
   await expect(drawer.getByRole('heading',{name:t.drawerTitle})).toBeVisible();
   await expect(drawer.getByText(t.drawerSaid)).toBeVisible();
   const composer=drawer.getByLabel(t.drawerAdd);
   await composer.fill(reel);
   await composer.press('Enter');
   await expect(inner.locator('#status')).toHaveText('');
   await expect(drawer.locator('.drawer-card-name')).toHaveText([reel]);
   await expect(composer).toBeFocused();
   await composer.fill(carousel);
   await composer.press('Enter');
   await expect(drawer.locator('.drawer-card-name')).toHaveText([carousel,reel]);
   // Both side by side, the board still there.
   await expect(inner.locator('#board-panel')).toBeVisible();
   await expect(inner.locator('#canvas .card',{hasText:'First on the board'})).toBeVisible();
   // Filtered by a word of a card's name.
   await drawer.getByLabel(t.drawerFilter).fill('reel');
   await expect(drawer.locator('.drawer-card-name')).toHaveText([reel]);
   await expect(drawer.getByText(fill(t.drawerShown,'1','2'))).toBeVisible();
   await drawer.getByLabel(t.drawerFilter).fill('podcast');
   await expect(drawer.getByText(t.drawerNoMatch)).toBeVisible();
   await drawer.getByLabel(t.drawerFilter).fill('');

   // Moved from the Drawer to the board's list, at its top: on the board at once, and out of the Drawer.
   await drawer.getByRole('button',{name:fill(t.drawerMoveNamed,reel)}).click();
   const move=drawer.getByRole('form',{name:fill(t.drawerMoveNamed,reel)});
   await move.getByLabel(t.drawerMoveBoard).selectOption({label:`Split ${language}`});
   await expect(move.getByLabel(t.list)).toHaveValue(list);
   await move.getByLabel(t.position).selectOption('top');
   await move.getByRole('button',{name:t.move,exact:true}).click();
   await expect(drawer.locator('.drawer-card-name')).toHaveText([carousel]);
   await expect(inner.locator('#canvas .list .card .card-name')).toHaveText([reel,'First on the board']);
   await page.screenshot({path:test.info().outputPath(`plan-board-drawer-${language}.png`)});

   // The Planner beside them: today's work, then a day with dated work, planned.
   // Due a day of this language's own (tomorrow in English, the day after in Arabic), so each run plans its own day.
   const ahead=language==='en'?1:2;
   const due=new Date(); due.setDate(due.getDate()+ahead); due.setHours(11,0,0,0);
   const moved=(await call(request,'GET',`boards/${board}`)).body.lists[0].cards[0] as Card;
   await call(request,'PATCH',`cards/${moved.id}`,{dates:{start:null,due:due.toISOString(),repeat:null,reminder:null}});
   await call(request,'POST',`cards/${moved.id}/members`,{person:reviewer});
   await bar.getByRole('button',{name:t.planner}).click();
   const planner=inner.locator('#planner-panel');
   await expect(planner.getByRole('heading',{name:t.plannerTitle})).toBeVisible();
   await expect(planner.getByText(t.plannerNothingDue)).toBeVisible();
   for(let day=0;day<ahead;day++) await planner.getByRole('button',{name:t.plannerNext}).click();
   await expect(planner.locator('.planner-due li')).toHaveCount(1);
   await expect(planner.locator('.planner-due a')).toHaveText(reel);
   await expect(planner.locator('.planner-where')).toHaveText(fill(t.plannerOnBoard,`Split ${language}`));
   await expect(planner.getByText(t.plannerNoFocus)).toBeVisible();
   await planner.getByRole('button',{name:t.plannerPlanDay}).click();
   await expect(inner.locator('#status')).toHaveText(fill(t.plannerPlanned,'1'));
   await expect(planner.locator('.planner-block')).toHaveCount(1);
   await expect(planner.locator('.planner-block a')).toHaveText(reel);
   // Focus time under a title of its own, then taken off.
   await planner.getByText(t.plannerAddFocus,{exact:true}).first().click();
   await planner.getByLabel(t.plannerFrom).fill('14:00');
   await planner.getByLabel(t.plannerTo).fill('15:00');
   await planner.getByLabel(t.plannerFor).selectOption('');
   await planner.getByLabel(t.plannerFocusTitle).fill('Answer comments');
   await planner.getByRole('button',{name:t.plannerAddFocus}).click();
   await expect(planner.locator('.planner-block')).toHaveCount(2);
   const titled=planner.locator('.planner-block',{hasText:'Answer comments'});
   await titled.getByRole('button').click();
   await expect(planner.locator('.planner-block')).toHaveCount(1);
   await page.screenshot({path:test.info().outputPath(`plan-board-split-${language}.png`)});

   // Resized with the keyboard and by dragging the edge after it; in Arabic the panel widens to the left.
   const edge=edgeOf(inner,'drawer');
   await expect(edge).toHaveAttribute('aria-valuenow','320');
   await edge.focus();
   await edge.press(language==='ar'?'ArrowLeft':'ArrowRight');
   await expect(edge).toHaveAttribute('aria-valuenow','336');
   const box=(await edge.boundingBox())!;
   await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
   await page.mouse.down();
   await page.mouse.move(box.x+box.width/2+(language==='ar'?-64:64),box.y+box.height/2,{steps:4});
   await page.mouse.up();
   await expect(edge).toHaveAttribute('aria-valuenow','400');
   // As wide as it was made, beside the Planner and the board, all three shown.
   await expect.poll(async()=>(await drawer.boundingBox())?.width).toBe(400);
   await expect(planner).toBeVisible();
   await expect(inner.locator('#board-panel')).toBeVisible();
   // The board closed, the last panel open staying open.
   await bar.getByRole('button',{name:t.splitBoard}).click();
   await expect(inner.locator('#board-panel')).toBeHidden();
   await expect.poll(async()=>(await drawer.boundingBox())?.width).toBe(400);
   await bar.getByRole('button',{name:t.drawer}).click();
   await expect(drawer).toBeHidden();
   await bar.getByRole('button',{name:t.planner}).click();
   await expect(planner).toBeVisible();
   await expect(inner.locator('#status')).toHaveText(t.splitLastPanel);
   await bar.getByRole('button',{name:t.drawer}).click();
   await expect(drawer).toBeVisible();

   // Kept: on the Company's boards and on reload, the Drawer and the Planner open as they were left, as wide.
   await expect.poll(()=>laneRows(`select layout from plan_board.person_settings where person_id='${reviewer}'`)[0]?.layout)
    .toEqual({open:['drawer','planner'],widths:{drawer:400,planner:360}});
   await page.goto(frame);
   const home=inside(page);
   await expect(home.getByRole('navigation',{name:t.split}).getByRole('button')).toHaveText([t.drawer,t.planner,t.splitBoards]);
   await expect(home.locator('#drawer-panel')).toBeVisible();
   await expect(home.locator('#planner-panel')).toBeVisible();
   await expect(home.locator('#board-panel')).toBeHidden();
   await expect.poll(async()=>(await home.locator('#drawer-panel').boundingBox())?.width).toBe(400);
   await expect(home.locator('#drawer-panel .drawer-card-name')).toHaveText([carousel]);
   // The Drawer's card opens at its own address, as a full Plan card, in the Drawer's own words.
   await home.locator('#drawer-panel .drawer-card-name').click();
   await expect(inside(page).getByRole('dialog',{name:carousel})).toBeVisible();
   await expect(inside(page).locator('#board-name')).toHaveText(t.drawer);
  } finally { await context.close(); }
 });
}

test('on a narrow window the Drawer and the Planner give way and the board keeps its room; widened, they are as wide as they were left (#1801)',async({browser})=>{
 query(`update public.people set language='en' where id='${reviewer}'`);
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1000,height:800});
 try {
  const board=(await call(page.request,'POST','boards',{name:'Narrow'})).body.id as string;
  await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'});
  expect((await call(page.request,'PUT','me/layout',{open:['drawer','planner','board'],widths:{drawer:400,planner:360}})).status).toBe(200);
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  const width=async(panel:string)=>(await inner.locator(`#${panel}-panel`).boundingBox())!.width;
  for(const panel of ['drawer','planner','board']) await expect(inner.locator(`#${panel}-panel`)).toBeVisible();
  // All three shown: the board keeps at least 280 px, and the panels are narrower than they were left, though no
  // narrower than 160 px; the widths left are kept, not the ones the window gave.
  expect(await width('board')).toBeGreaterThanOrEqual(280);
  expect(await width('drawer')).toBeLessThan(400);
  expect(await width('planner')).toBeLessThan(360);
  expect(await width('drawer')).toBeGreaterThanOrEqual(160);
  expect(await width('planner')).toBeGreaterThanOrEqual(160);
  await expect(edgeOf(inner,'drawer')).toHaveAttribute('aria-valuenow','400');
  // Widened, the panels are as wide as they were left again.
  await page.setViewportSize(wide);
  await expect.poll(()=>width('drawer')).toBe(400);
  await expect.poll(()=>width('planner')).toBe(360);
  expect(await width('board')).toBeGreaterThanOrEqual(280);
 } finally { await context.close(); }
});

test('on a phone\'s width the split screen shows one panel at a time (#1394)',async({browser})=>{
 query(`update public.people set language='en' where id='${reviewer}'`);
 query(`update plan_board.person_settings set layout=null where person_id='${reviewer}'`);
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:390,height:844});
 try {
  const inner=inside(page);
  const bar=inner.getByRole('navigation',{name:en.split});
  await expect(inner.locator('#board-panel')).toBeVisible();
  await bar.getByRole('button',{name:en.drawer}).click();
  await expect(inner.locator('#drawer-panel')).toBeVisible();
  await expect(inner.locator('#board-panel')).toBeHidden();
  await bar.getByRole('button',{name:en.planner}).click();
  await expect(inner.locator('#planner-panel')).toBeVisible();
  await expect(inner.locator('#drawer-panel')).toBeHidden();
  await expect(inner.locator('.split-edge:visible')).toHaveCount(0);
  // The panel shown is the phone's whole width, with nothing to scroll sideways.
  expect(await inner.locator('html').evaluate(root=>root.scrollWidth<=root.clientWidth)).toBe(true);
  // The panel chosen is kept: the page opened again shows it alone.
  await expect.poll(()=>laneRows(`select layout->'open' as open from plan_board.person_settings where person_id='${reviewer}'`)).toEqual([{open:['planner']}]);
  await page.reload();
  await expect(inner.locator('#planner-panel')).toBeVisible();
  await expect(inner.locator('#board-panel')).toBeHidden();
  // A layout left on a wider window with all three open shows the last of them; pressed, it is kept alone (#1801).
  expect((await call(page.request,'PUT','me/layout',{open:['drawer','planner','board'],widths:{drawer:320,planner:360}})).status).toBe(200);
  await page.reload();
  await expect(inner.locator('#board-panel')).toBeVisible();
  await expect(inner.locator('#planner-panel')).toBeHidden();
  await expect(bar.getByRole('button',{name:en.drawer})).toHaveAttribute('aria-pressed','true');
  await bar.getByRole('button',{name:en.splitBoards}).click();
  await expect(inner.locator('#board-panel')).toBeVisible();
  await expect(inner.locator('#drawer-panel')).toBeHidden();
  await expect(inner.locator('#planner-panel')).toBeHidden();
  await expect(bar.getByRole('button',{name:en.drawer})).toHaveAttribute('aria-pressed','false');
  await expect(bar.getByRole('button',{name:en.planner})).toHaveAttribute('aria-pressed','false');
  await expect.poll(()=>laneRows(`select layout->'open' as open from plan_board.person_settings where person_id='${reviewer}'`)).toEqual([{open:['board']}]);
 } finally { await context.close(); }
});
