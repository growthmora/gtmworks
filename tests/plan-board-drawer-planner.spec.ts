import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Page } from '@playwright/test';
import { holdErasure } from './plan-board-erasure';
import { settled } from './settled';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// #1394 (spec #1365 stories 83 to 85): a person's Drawer, their Planner and the split screen. The Drawer is a private
// place of Plan cards seen by its owner alone, a card added at its top, filtered, and moved to a board and a list; the
// Planner shows the person's dated cards and checklist items of a day, Plan my day and focus time; the split screen opens
// and closes each panel, resizes them and keeps the layout. First at the Add-on's HTTP interface through gtmworks's gate,
// then as a person sees it in the browser, in English and in Arabic.
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001', reviewer='20000000-0000-0000-0000-000000000003';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const en=catalogues.en;
const ar=catalogues.ar;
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
  expect((await laneRowsAsync(`select visibility,drawer_of::text as owner from plan_board.boards where id='${drawer.board}'`))).toEqual([{visibility:'private',owner:reviewer}]);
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
  const [{role}]=(await laneRowsAsync(`select role from public.members where company_id='${company}' and person_id='${reviewer}'`)) as {role:string}[];
  try {
   await query(`update public.members set role='viewer' where company_id='${company}' and person_id='${reviewer}'`);
   expect((await call(request,'GET',`boards/${drawer.board}`)).status).toBe(404);
   // A Viewer changes nothing anywhere: the write is refused before the card is looked for.
   expect((await call(request,'PATCH',`cards/${two.id}`,{name:'Still mine?'})).status).toBe(403);
   expect((await request.get(`${addon}/c/${two.id}`)).status()).toBe(404);
   expect(await call(request,'GET','me/drawer')).toEqual({status:403,body:{error:'noDrawer'}});
   expect((await plannerOf(request)).cards.some(card=>card.id===two.id)).toBe(false);
  } finally { await query(`update public.members set role='${role}' where company_id='${company}' and person_id='${reviewer}'`); }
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
  expect((await laneRowsAsync(`select card_id from plan_board.focus_blocks where id='${forItem.body.id}'`))).toEqual([{card_id:null}]);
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
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.focus_blocks where person_id='${reviewer}'`))).toEqual([{n:4}]);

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
  expect((await laneRowsAsync(`select layout from plan_board.person_settings where person_id='${reviewer}'`))).toEqual([{layout:{open:['drawer','planner'],widths:{drawer:300,planner:420}}}]);
 } finally { await Promise.all([context.close(),viewer.context.close()]); }
});

const inside=(page:Page)=>page.frameLocator('iframe');
test('through the gate, a Drawer\'s cards are sorted and archived as on any board, and its one list stays as it is (#1808)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const drawer=await drawerOf(request);
  for(const card of drawer.cards) await call(request,'PATCH',`cards/${card.id}`,{archived:true});
  const made:Card[]=[];
  for(const name of ['Cherry','apple','Banana']) made.push((await call(request,'POST',`lists/${drawer.list}/cards`,{name,at:'top'})).body as Card);
  const [cherry,apple]=made;
  expect((await drawerOf(request)).cards.map(card=>card.name)).toEqual(['Banana','apple','Cherry']);

  // Sorted by name, then by due date (the cards with one first).
  expect((await call(request,'POST',`lists/${drawer.list}/sort`,{by:'name',board:drawer.board})).status).toBe(200);
  expect((await drawerOf(request)).cards.map(card=>card.name)).toEqual(['apple','Banana','Cherry']);
  for(const card of [cherry,apple]) await call(request,'PATCH',`cards/${card.id}`,{dates:{start:null,due:'2027-04-01T08:00:00.000Z',repeat:null,reminder:null}});
  expect((await call(request,'POST',`lists/${drawer.list}/sort`,{by:'due',board:drawer.board})).status).toBe(200);
  expect((await drawerOf(request)).cards.map(card=>card.name)).toEqual(['apple','Cherry','Banana']);

  // Its one list itself is not renamed, archived, moved, copied, coloured, limited, pinned, collapsed or watched, and
  // its cards have no other list of it to go to.
  const board=(await call(request,'POST','boards',{name:'Beside the Drawer'})).body.id as string;
  const inbox=(await call(request,'POST',`boards/${board}/lists`,{name:'Inbox'})).body.id as string;
  for(const [method,path,body] of [
   ['PATCH',`lists/${drawer.list}`,{name:'Renamed'}],['PATCH',`lists/${drawer.list}`,{archived:true}],
   ['PATCH',`lists/${drawer.list}`,{position:5}],['PATCH',`lists/${drawer.list}`,{board,position:1}],
   ['POST',`lists/${drawer.list}/copy`,{name:'Another'}],['PATCH',`lists/${drawer.list}`,{colour:'teal'}],
   ['PATCH',`lists/${drawer.list}`,{cardLimit:3}],['PATCH',`lists/${drawer.list}`,{pinned:true}],
   ['PATCH',`lists/${drawer.list}`,{collapsed:true}],['PATCH',`lists/${drawer.list}`,{watching:true}],
   ['POST',`lists/${drawer.list}/move-cards`,{list:inbox}],
  ] as const) expect(await call(request,method,path,body),`${method} ${path} ${JSON.stringify(body)}`).toEqual({status:400,body:{error:'drawerList'}});

  // The complete cards archived, then all the rest.
  const done=(await drawerOf(request)).cards.find(card=>card.name==='apple') as Card;
  await call(request,'PATCH',`cards/${apple.id}`,{complete:true,due:done.due});
  expect((await call(request,'POST',`lists/${drawer.list}/archive-cards`,{which:'complete',board:drawer.board})).body).toEqual({cards:[apple.id]});
  expect((await drawerOf(request)).cards.map(card=>card.name)).toEqual(['Cherry','Banana']);
  expect((await call(request,'POST',`lists/${drawer.list}/archive-cards`,{which:'all',board:drawer.board})).body.cards).toHaveLength(2);
  expect((await drawerOf(request)).cards).toEqual([]);
 } finally { await context.close(); }
});

test('a Drawer card\'s page offers only its cards\' acts on the list menu, and they sort and archive them (#1808)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const drawer=await drawerOf(request);
  for(const card of drawer.cards) await call(request,'PATCH',`cards/${card.id}`,{archived:true});
  const made:Card[]=[];
  for(const name of ['Cherry','apple','Banana']) made.push((await call(request,'POST',`lists/${drawer.list}/cards`,{name,at:'top'})).body as Card);
  await query(`update public.people set language='en' where id='${reviewer}'`);
  await page.goto(`${frame}/c/${made[0].id}`);
  const inner=page.frameLocator('iframe');
  await expect(inner.getByRole('dialog').first()).toBeVisible();
  await page.keyboard.press('Escape');
  const names=()=>inner.locator('#canvas .list .card .card-name');
  await expect(names()).toHaveText(['Banana','apple','Cherry']);
  const menu=async()=>{ await inner.locator('.list-menu-button').click(); return inner.getByRole('menu'); };
  // Only add a card, sort, and archive all or the complete cards: nothing that changes the list itself.
  const open=await menu();
  await expect(open.getByRole('menuitem')).toHaveText([en.menuAddCard,en.sortBy,en.archiveAllCards,en.archiveCompleteCards]);
  await expect(open.getByRole('menuitemcheckbox')).toHaveCount(0);
  await open.getByRole('menuitem',{name:en.sortBy}).click();
  await inner.getByRole('dialog',{name:en.sortBy.replace(/…$/,'')}).getByRole('button',{name:en.sortName}).click();
  await expect(names()).toHaveText(['apple','Banana','Cherry']);
  await expect(inner.locator('#status')).toHaveText('');
  expect((await drawerOf(request)).cards.map(card=>card.name)).toEqual(['apple','Banana','Cherry']);
  await (await menu()).getByRole('menuitem',{name:en.archiveAllCards}).click();
  await inner.getByRole('dialog',{name:en.archiveAllCards.replace(/…$/,'')}).getByRole('button',{name:en.archiveCardsButton}).click();
  await expect(names()).toHaveCount(0);
  await expect(inner.locator('#status')).toHaveText('');
  await expect.poll(async()=>(await drawerOf(request)).cards.length).toBe(0);
 } finally { await context.close(); }
});

test('a Drawer panel open on a Drawer card\'s page follows the board beside it: a card renamed, sorted, archived or added there shows without reopening the panel (#1815)',async({browser})=>{
 await query(`update public.people set language='en' where id='${reviewer}'`);
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1400,height:900});
 const request=page.request;
 try {
  // Its panel open beside its card's page, with three cards in a known order, and a board to move one to.
  expect((await call(request,'PUT','me/layout',{open:['drawer','board'],widths:{drawer:320,planner:360}})).status).toBe(200);
  const drawer=await drawerOf(request);
  for(const card of drawer.cards) await call(request,'PATCH',`cards/${card.id}`,{archived:true});
  for(const name of ['Cherry','apple','Banana']) await call(request,'POST',`lists/${drawer.list}/cards`,{name,at:'top'});
  const cards=(await drawerOf(request)).cards;
  const target=(await call(request,'POST','boards',{name:'Target'})).body.id as string;
  const inbox=(await call(request,'POST',`boards/${target}/lists`,{name:'Inbox'})).body.id as string;
  // The panel's wait for a burst of changes runs on the test's clock, so the test never sleeps for it.
  await page.clock.install();
  await page.goto(`${frame}/c/${cards[0].id}`);
  const inner=inside(page);
  const panel=inner.locator('#drawer-panel');
  const shown=()=>panel.locator('.drawer-card-name');
  await expect(panel).toBeVisible();
  await expect(shown()).toHaveText(['Banana','apple','Cherry']);
  // Renamed on the open card's page: the panel shows the new name with the card still open.
  const title=inner.getByRole('textbox',{name:en.cardTitle});
  await title.fill('Zucchini');
  await title.press('Enter');
  await expect(shown()).toHaveText(['Zucchini','apple','Cherry']);
  await expect(inner.getByRole('dialog',{name:'Zucchini'})).toBeVisible();
  // The open card covers the split with its backdrop: close it to reach the panel's move form.
  await inner.getByRole('button',{name:en.closeCard}).click();
  // A change beside a move form open keeps it and what was chosen; the panel catches up once it closes.
  const moving=fill(en.drawerMoveNamed,'apple');
  await panel.getByRole('button',{name:moving}).click();
  const form=panel.getByRole('form',{name:moving});
  await form.getByLabel(en.drawerMoveBoard).selectOption({label:'Target'});
  await expect(form.getByLabel(en.list)).toHaveValue(inbox);
  await form.getByLabel(en.position).selectOption('bottom');
  await call(request,'PATCH',`cards/${cards[1].id}`,{name:'apricot'});
  await expect(inner.locator(`#canvas [data-card="${cards[1].id}"] .card-title-text`)).toHaveText('apricot');
  // Past the panel's own wait for a burst of changes, on the test's clock: without keeping the form, it would be drawn
  // again by now with its choices lost.
  await page.clock.fastForward(500);
  await expect(form.getByLabel(en.drawerMoveBoard)).toHaveValue(target);
  await expect(form.getByLabel(en.list)).toHaveValue(inbox);
  await expect(form.getByLabel(en.position)).toHaveValue('bottom');
  await form.getByRole('button',{name:en.cancel}).click();
  await page.clock.fastForward(500);
  await expect(shown()).toHaveText(['Zucchini','apricot','Cherry']);
  // Sorted from the list menu on the page: the panel follows the order.
  await inner.locator('.list-menu-button').click();
  await inner.getByRole('menu').getByRole('menuitem',{name:en.sortBy}).click();
  await inner.getByRole('dialog',{name:en.sortBy.replace(/…$/,'')}).getByRole('button',{name:en.sortName}).click();
  await expect(shown()).toHaveText(['apricot','Cherry','Zucchini']);
  // Archived from the list menu: they leave the panel too.
  await inner.locator('.list-menu-button').click();
  await inner.getByRole('menu').getByRole('menuitem',{name:en.archiveAllCards}).click();
  await inner.getByRole('dialog',{name:en.archiveAllCards.replace(/…$/,'')}).getByRole('button',{name:en.archiveCardsButton}).click();
  await expect(panel.getByText(en.drawerEmpty)).toBeVisible();
  await expect(shown()).toHaveCount(0);
  // Added from the board's composer: in the panel at once.
  const list=inner.locator('#canvas .list').first();
  await list.getByRole('button',{name:`+ ${en.addCard}`}).click();
  await list.getByRole('textbox',{name:en.cardName}).fill('Delta');
  await list.getByRole('textbox',{name:en.cardName}).press('Enter');
  await list.getByRole('textbox',{name:en.cardName}).press('Escape');
  await expect(shown()).toHaveText(['Delta']);
  // The panel was never closed and opened again.
  await expect(panel).toBeVisible();
 } finally {
  const left=await drawerOf(request);
  for(const card of left.cards) await call(request,'PATCH',`cards/${card.id}`,{archived:true});
  await context.close();
 }
});

test('a Drawer card\'s page shows its name and no Share, Join board, role or visibility, in English and in Arabic (#1810)',async({browser})=>{
 // A layout left by a test before it may keep the board's panel closed, which hides the shared board's own tools.
 await query(`update plan_board.person_settings set layout=null where person_id='${reviewer}'`);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const drawer=await drawerOf(request);
  for(const card of drawer.cards) await call(request,'PATCH',`cards/${card.id}`,{archived:true});
  const card=(await call(request,'POST',`lists/${drawer.list}/cards`,{name:'Mine alone',at:'top'})).body as Card;
  for(const [language,t] of [['en',en],['ar',ar]] as const) {
   await query(`update public.people set language='${language}' where id='${reviewer}'`);
   await page.goto(`${frame}/c/${card.id}`);
   const inner=inside(page);
   await expect(inner.getByRole('dialog').first()).toBeVisible();
   await page.keyboard.press('Escape');
   await expect(inner.locator('#board-name')).toHaveText(t.drawer);
   // Its owner is already in it and nobody else is invited: no role, Share, Join board, ask to join or visibility.
   for(const now of ['#your-role','#share-button','#join-button','#ask-button','#visibility-button','#visibility-text'])
    await expect(inner.locator(now)).toHaveCount(0);
   // The board's own controls, which act on its cards, are drawn; its menu offers no visibility either.
   await expect(inner.locator('#board-menu-button')).toBeVisible();
   await expect(inner.locator('.list-menu-button')).toBeVisible();
   await inner.locator('#board-menu-button').click();
   await expect(inner.locator('.board-menu')).toBeVisible();
   await expect(inner.locator('#menu-visibility')).toHaveCount(0);
   await page.keyboard.press('Escape');
  }
  // A board that is not a Drawer keeps them.
  await query(`update public.people set language='en' where id='${reviewer}'`);
  const board=(await call(request,'POST','boards',{name:'Still shared'})).body.id as string;
  await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'});
  await page.goto(`${frame}/b/${board}`);
  const shared=inside(page);
  await expect(shared.locator('#your-role')).toHaveText(fill(en.yourRole,en.roleAdmin));
  await expect(shared.locator('#share-button')).toBeVisible();
  await expect(shared.locator('#visibility-button')).toBeVisible();
  await shared.locator('#board-menu-button').click();
  await expect(shared.locator('#menu-visibility')).toBeVisible();
 } finally {
  await query(`update public.people set language='en' where id='${reviewer}'`);
  await context.close();
 }
});

const edgeOf=(inner:FrameLocator,panel:string)=>inner.locator(`.split-edge[data-panel="${panel}"]`);

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`a Member adds to their Drawer, filters it, moves a card to a board from it, plans their day and keeps the split screen they left, in ${language==='en'?'English':'Arabic'} (#1394)`,async({browser})=>{
  await query(`update public.people set language='${language}' where id='${reviewer}'`);
  await query(`update plan_board.person_settings set layout=null where person_id='${reviewer}'`);
  // Wide enough for the Drawer, the Planner and the board side by side at the widths the journey sets.
  const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1800,height:900});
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
   await settled(inner.locator('#canvas'),'the board');
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   const bar=inner.getByRole('navigation',{name:t.split});
   await expect(bar.getByRole('button')).toHaveText([t.drawer,t.planner,t.splitBoard,t.switchBoards]);
   await expect(bar.getByRole('button',{name:t.splitBoard,exact:true})).toHaveAttribute('aria-pressed','true');
   await expect(inner.locator('#drawer-panel')).toBeHidden();

   // The Drawer opened beside the board: a card added at its top, then another, Enter keeping the composer open.
   await bar.getByRole('button',{name:t.drawer}).click();
   const drawer=inner.locator('#drawer-panel');
   // Its read answered and drawn before it is checked (#2890), so the empty Drawer's heading is never drawn mid-check
   // (#2491). Exact: that heading, "Nothing in your Drawer.", holds the title's words too.
   await settled(drawer,'the Drawer');
   await expect(drawer.getByRole('heading',{name:t.drawerTitle,exact:true})).toBeVisible();
   await expect(drawer.getByText(t.drawerSaid)).toBeVisible();
   await drawer.getByRole('button',{name:t.addCard,exact:true}).click();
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
   // Filtered by a word of a card's name, from the filter popover.
   await drawer.getByRole('button',{name:t.filterTitle,exact:true}).click();
   await drawer.getByLabel(t.drawerFilter).fill('reel');
   await expect(drawer.locator('.drawer-card-name')).toHaveText([reel]);
   await expect(drawer.getByText(fill(t.drawerShown,'1','2'))).toBeVisible();
   await drawer.getByLabel(t.drawerFilter).fill('podcast');
   await expect(drawer.getByText(t.drawerNoMatch)).toBeVisible();
   await drawer.getByLabel(t.drawerFilter).fill('');
   await drawer.getByLabel(t.drawerFilter).press('Escape');
   await expect(drawer.getByLabel(t.drawerFilter)).toBeHidden();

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
   await settled(planner,'the Planner');
   await expect(planner).toHaveAccessibleName(t.plannerTitle);
   await expect(planner.locator('.planner-day h3')).toContainText(t.plannerToday);
   await expect(planner.getByText(t.plannerNothingDue)).toBeVisible();
   for(let day=0;day<ahead;day++) await planner.getByRole('button',{name:t.plannerNext}).click();
   await settled(planner,'the Planner');
   await expect(planner.locator('.planner-due li')).toHaveCount(1);
   await expect(planner.locator('.planner-due a')).toHaveCount(1);
   await expect(planner.locator('.planner-due a .planner-name')).toHaveText(reel);
   await expect(planner.locator('.planner-where')).toHaveText(fill(t.plannerInList,`Split ${language}`,'Ideas'));
   await expect(planner.getByText(t.plannerNoFocus)).toBeVisible();
   await planner.getByRole('button',{name:t.plannerPlanDay}).click();
   await expect(inner.locator('#status')).toHaveText(fill(t.plannerPlanned,'1'));
   await expect(planner.locator('.planner-block')).toHaveCount(1);
   await expect(planner.locator('.planner-block a')).toHaveText(reel);
   // Focus time under a title of its own, then taken off.
   await planner.getByText(t.plannerAddFocus,{exact:true}).first().click();
   await planner.getByLabel(t.plannerFrom).fill('14:00');
   await planner.getByLabel(t.plannerTo,{exact:true}).fill('15:00');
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
   await expect(edge).toHaveAttribute('aria-valuenow','274');
   await edge.focus();
   await edge.press(language==='ar'?'ArrowLeft':'ArrowRight');
   await expect(edge).toHaveAttribute('aria-valuenow','290');
   const box=(await edge.boundingBox())!;
   await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
   await page.mouse.down();
   await page.mouse.move(box.x+box.width/2+(language==='ar'?-64:64),box.y+box.height/2,{steps:4});
   await page.mouse.up();
   await expect(edge).toHaveAttribute('aria-valuenow','354');
   await expect.poll(async()=>(await drawer.boundingBox())?.width).toBe(354);
   // The board closed, the last panel open staying open.
   await bar.getByRole('button',{name:t.splitBoard,exact:true}).click();
   await expect(inner.locator('#board-panel')).toBeHidden();
   await bar.getByRole('button',{name:t.drawer}).click();
   await expect(drawer).toBeHidden();
   await bar.getByRole('button',{name:t.planner}).click();
   await expect(planner).toBeVisible();
   await expect(inner.locator('#status')).toHaveText(t.splitLastPanel);
   await bar.getByRole('button',{name:t.drawer}).click();
   await expect(drawer).toBeVisible();

   // Kept: on the Company's boards and on reload, the Drawer and the Planner open as they were left, as wide.
   await expect.poll(async ()=>(await laneRowsAsync(`select layout from plan_board.person_settings where person_id='${reviewer}'`))[0]?.layout)
    .toEqual({open:['drawer','planner'],widths:{drawer:354,planner:402}});
   await page.goto(frame);
   const home=inside(page);
   await settled(home.locator('#drawer-panel'),'the Drawer');
   await settled(home.locator('#planner-panel'),'the Planner');
   await expect(home.getByRole('navigation',{name:t.split}).getByRole('button')).toHaveText([t.drawer,t.planner,t.splitBoards]);
   await expect(home.locator('#drawer-panel')).toBeVisible();
   await expect(home.locator('#planner-panel')).toBeVisible();
   await expect(home.locator('#board-panel')).toBeHidden();
   await expect.poll(async()=>(await home.locator('#drawer-panel').boundingBox())?.width).toBe(354);
   await expect(home.locator('#drawer-panel .drawer-card-name')).toHaveText([carousel]);
   // The Drawer's card opens at its own address, as a full Plan card, in the Drawer's own words.
   await home.locator('#drawer-panel .drawer-card-name').click();
   await expect(inside(page).getByRole('dialog',{name:carousel})).toBeVisible();
   await expect(inside(page).locator('#board-name')).toHaveText(t.drawer);
  } finally { await context.close(); }
 });
}

// The approved split screen (design-reference-plan-board/c/inbox-planner.html, #2359): the Drawer as Trello's Inbox at 274
// wide on its blue wash, the Planner at 402, the board between 16 px margins with all three rounded 12, the bottom bar 8
// above the page, and Switch boards 400 wide. Measured at 1440 wide by 741 high, in English and Arabic, light and dark.
test('the Inbox, the Planner and Switch boards are drawn at Trello\'s sizes in every state, in English and Arabic, light and dark (#2359)',async({browser})=>{
 test.setTimeout(240000);
 const states=async(page:Page,open:string[],widths={drawer:274,planner:402})=>{
  await query(`insert into plan_board.person_settings(company_id,person_id,layout) values('${company}','${reviewer}','${JSON.stringify({open,widths})}')
   on conflict (company_id,person_id) do update set layout=excluded.layout`);
  await page.reload();
 };
 const box=async(page:Page,selector:string)=>(await page.locator(selector).first().boundingBox())!;
 const near=(got:number,want:number,what:string)=>expect(Math.abs(got-want),`${what}: ${got} against ${want}`).toBeLessThanOrEqual(2);
 const style=async(page:Page,selector:string,property:string)=>page.locator(selector).first().evaluate((element,property)=>(getComputedStyle(element) as unknown as Record<string,string>)[property],property);
 for(const [language,t] of [['en',en],['ar',ar]] as const) {
  await query(`update public.people set language='${language}',theme='device' where id='${reviewer}'`);
  await query(`update plan_board.person_settings set layout=null where person_id='${reviewer}'`);
  const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1440,height:741});
  const request=page.request;
  let dueCard: string | undefined;
  try {
   // A board of its own with a card due today, and an Inbox card, so both panels have something to draw.
   const board=(await call(request,'POST','boards',{name:`Split sizes ${language}`})).body.id as string;
   const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   const card=(await call(request,'POST',`lists/${list}/cards`,{name:'A card due today'})).body.id as string;
   dueCard=card;
   const due=new Date(); due.setHours(11,0,0,0);
   await call(request,'PATCH',`cards/${card}`,{dates:{start:null,due:due.toISOString(),repeat:null,reminder:null}});
   await call(request,'POST',`cards/${card}/members`,{person:reviewer});
   const drawer=(await call(request,'GET','me/drawer')).body as {list:string};
   for(const one of ((await call(request,'GET','me/drawer')).body as {cards:{id:string}[]}).cards) await call(request,'PATCH',`cards/${one.id}`,{archived:true});
   await call(request,'POST',`lists/${drawer.list}/cards`,{name:'An Inbox card',at:'top'});
   await page.goto(`${addon}/b/${board}`);
   for(const theme of ['light','dark'] as const) {
    await page.emulateMedia({colorScheme:theme});
    await states(page,['drawer','planner','board']);
    await expect(page.locator('.split')).toHaveCount(1);
    const split=await box(page,'.split'), drawerBox=await box(page,'#drawer-panel'), plannerBox=await box(page,'#planner-panel'), boardBox=await box(page,'#board-panel');
    near(split.y,48,'the split starts under the 48 px top bar'); near(split.height,693,'the split fills the page under the bar');
    const mirrored=language==='ar';
    near(drawerBox.x,mirrored?1150:16,'the Inbox is 16 from the page\'s start'); near(drawerBox.y,52,'the Inbox is 4 under the top bar');
    near(drawerBox.width,274,'the Inbox is 274 wide'); near(plannerBox.x,mirrored?736:302,'the Planner follows the Inbox and its edge');
    near(plannerBox.width,402,'the Planner is 402 wide'); near(boardBox.x,mirrored?16:716,'the board follows the Planner and its edge');
    near(boardBox.width,708,'the board takes the room left'); near(drawerBox.height,673,'the panels fill the split');
    expect(await style(page,'#drawer-panel','borderRadius')).toBe('12px');
    expect(await style(page,'#planner-panel','borderRadius')).toBe('12px');
    near((await box(page,'#drawer-panel .pane-head')).height,56,'the Inbox head is 56 high');
    near((await box(page,'#planner-panel .pane-head')).height,56,'the Planner head is 56 high');
    near((await box(page,'.drawer-add > button')).height,36,'Add a card is 36 high');
    near((await box(page,'.drawer-card')).width,258,'an Inbox card fills the panel between its 8 px sides');
    near((await box(page,'.planner-card')).height,54,'a Planner card is 54 high');
    near((await box(page,'.split-bar')).height,44,'the bar is 44 high');
    near((await box(page,'.split-toggle[aria-pressed="true"]')).height,32,'a bar button is 32 high');
    // The Inbox's wash is Trello's light blue in the light theme and its deep blue in the dark one.
    expect(await style(page,'#drawer-panel','backgroundColor')).toBe(theme==='light'?'rgb(238, 244, 254)':'rgb(28, 43, 66)');
    expect(await style(page,'#drawer-panel','backgroundImage')).toContain('linear-gradient');
   }
   await page.emulateMedia({colorScheme:'light'});
   // The Planner beside the board alone, and the Inbox beside it alone, take the full height at their own widths.
   await states(page,['planner','board']);
   near((await box(page,'#planner-panel')).x,language==='ar'?1022:16,'the Planner stands at the page\'s start'); near((await box(page,'#board-panel')).x,language==='ar'?16:430,'the board follows it');
   await states(page,['drawer','board']);
   near((await box(page,'#drawer-panel')).x,language==='ar'?1150:16,'the Inbox stands at the page\'s start'); near((await box(page,'#drawer-panel')).width,274,'the Inbox keeps its width');
   // In Arabic the whole split is mirrored: the Inbox stands on the page's right.
   if(language==='ar') {
    const gutter=await page.evaluate(()=>document.documentElement.clientWidth-document.getElementById('drawer-panel')!.getBoundingClientRect().right);
    near(gutter,16,'the Inbox mirrors to the page\'s right');
   }
   // Each alone takes the whole width.
   await states(page,['drawer']);
   near((await box(page,'#drawer-panel')).width,1408,'the Inbox alone fills the page'); near((await box(page,'#drawer-panel')).x,16,'the Inbox alone keeps its 16 px margin');
   await states(page,['planner']);
   near((await box(page,'#planner-panel')).width,1408,'the Planner alone fills the page');
   // The board alone is Trello's full-bleed board: no frame, and Switch boards opens over the bar at 400 wide.
   await states(page,['board']);
   await expect(page.locator('.split')).toHaveClass(/is-solo/);
   near((await box(page,'#board-panel')).width,1440,'the board alone fills the page');
   await page.getByRole('button',{name:t.switchBoards}).click();
   const panel=page.locator('#switcher');
   await expect(panel).toBeVisible();
   near((await box(page,'#switcher')).width,400,'Switch boards is 400 wide');
   near((await box(page,'#switcher .switch-head')).height,48,'its head is 48 high');
   near((await box(page,'#switcher .switch-search input')).height,36,'its search is 36 high');
   near((await box(page,'#switcher .switch-row')).height,48,'a board row is 48 high');
   const thumb=await box(page,'#switcher .switch-thumb'); near(thumb.width,40,'a board tile is 40 wide'); near(thumb.height,32,'a board tile is 32 high');
   await page.keyboard.press('Escape');
   await expect(panel).toBeHidden();
   // The Planner by the hour: Trello's day, 48 px to the hour, the day's card in its slot.
   await states(page,['planner','board']);
   await page.getByRole('button',{name:t.plannerView}).click();
   await page.getByRole('menuitemradio',{name:t.plannerDay}).click();
   await expect(page.locator('.planner-hour')).toHaveCount(16);
   near((await box(page,'.planner-hour')).height,48,'an hour is 48 high');
   await expect(page.locator('.planner-hour .planner-card')).toHaveText(/A card due today/);
  } finally {
   // Each language's due-today card goes: otherwise the next language's Planner draws both and the day's assertions hide
   // or count the wrong card (CodeRabbit, #2359).
   if(dueCard) await call(request,'PATCH',`cards/${dueCard}`,{archived:true}).catch(()=>{});
   await context.close();
  }
 }
});

test('on a narrow window the Drawer and the Planner give way and the board keeps its room, their widths kept as left (#1394, #1801)',async({browser})=>{
 await query(`update public.people set language='en' where id='${reviewer}'`);
 await query(`insert into plan_board.person_settings(company_id,person_id,layout) values('${company}','${reviewer}','{"open":["drawer","planner","board"],"widths":{"drawer":400,"planner":360}}')
  on conflict (company_id,person_id) do update set layout=excluded.layout`);
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1000,height:800});
 try {
  const inner=inside(page);
  await expect(inner.locator('#drawer-panel')).toBeVisible();
  await expect(inner.locator('#planner-panel')).toBeVisible();
  expect((await inner.locator('#board-panel').boundingBox())!.width).toBeGreaterThanOrEqual(280);
  expect((await inner.locator('#drawer-panel').boundingBox())!.width).toBeLessThan(400);
  // The width left is kept, not the one drawn: the edge still says 400.
  await expect(edgeOf(inner,'drawer')).toHaveAttribute('aria-valuenow','400');
 } finally { await context.close(); }
});

test('on a phone\'s width the split screen shows one panel at a time (#1394)',async({browser})=>{
 await query(`update public.people set language='en' where id='${reviewer}'`);
 await query(`update plan_board.person_settings set layout=null where person_id='${reviewer}'`);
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
  await expect.poll(async ()=>(await laneRowsAsync(`select layout->'open' as open from plan_board.person_settings where person_id='${reviewer}'`))).toEqual([{open:['planner']}]);
  await page.reload();
  await expect(inner.locator('#planner-panel')).toBeVisible();
  await expect(inner.locator('#board-panel')).toBeHidden();
  // A layout left on a wider window with several panels open shows one of them; pressing it keeps it, alone.
  await query(`update plan_board.person_settings set layout='{"open":["drawer","board"],"widths":{"drawer":320,"planner":360}}' where person_id='${reviewer}'`);
  await page.reload();
  await expect(inner.locator('#board-panel')).toBeVisible();
  await bar.getByRole('button',{name:en.splitBoards,exact:true}).click();
  await expect(inner.locator('#board-panel')).toBeVisible();
  await expect.poll(async ()=>(await laneRowsAsync(`select layout->'open' as open from plan_board.person_settings where person_id='${reviewer}'`))).toEqual([{open:['board']}]);
 } finally { await context.close(); }
});

test('through the gate, a Drawer is in none of the Company\'s collections, and one about to be erased takes no card (#1394, #1801, #1811)',async({browser})=>{
 const {context,page}=await signedIn(browser,'omar@example.com');
 const request=page.request;
 // The request stays pending while the Drawer is asked to take a card, as when a person writes in the moment between an
 // Administrator's erasure and the eraser's turn (#1801).
 let hold: Awaited<ReturnType<typeof holdErasure>>|undefined;
 try {
  const drawer=(await call(request,'GET','me/drawer')).body as Drawer;
  const collection=(await call(request,'POST','collections',{name:'Launch'})).body as {id:string};
  expect((await call(request,'PUT',`collections/${collection.id}/boards/${drawer.board}`)).status).toBe(400);
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.collection_boards where board_id='${drawer.board}'`))).toEqual([{n:0}]);
  // A card of the Drawer with a checklist item, made before the request: the item turned into a card is the other way a
  // card is made on a Drawer (#1811).
  const kept=(await call(request,'POST',`lists/${drawer.list}/cards`,{name:'Before the request',at:'top'})).body as Card;
  const steps=(await call(request,'POST',`cards/${kept.id}/checklists`,{name:'Steps'})).body.made.id as string;
  const step=(await call(request,'POST',`checklists/${steps}/items`,{name:'Turn me into a card'})).body.made.id as string;
  hold=await holdErasure(company);
  const added=await call(request,'POST',`lists/${drawer.list}/cards`,{name:'Too late',at:'top'});
  expect(added).toMatchObject({status:409,body:{error:'erasing'}});
  expect((await call(request,'GET','me/drawer')).status).toBe(409);
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.cards where name='Too late'`))).toEqual([{n:0}]);
  const converted=await call(request,'POST',`items/${step}/card`);
  expect(converted).toMatchObject({status:409,body:{error:'erasing'}});
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.cards where name='Turn me into a card'`))).toEqual([{n:0}]);
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.checklist_items where id='${step}'`))).toEqual([{n:1}]);
 } finally {
  await hold?.dispose();
  await context.close();
 }
});

// #2597 and #2598 (design-reference-plan-board/c/inbox-planner.html): the Planner's days ahead beside its one-day views,
// an Inbox card dragged onto a board list or a Planner day (and put back when the store refuses), no calendar banner
// (decision 0179: no calendar is connected), the weekends setting kept per person, and Switch boards'
// Recent boards and Your Workspaces with only boards the person may see. In English and Arabic, light and dark, and the
// days ahead on a phone.
test('the Planner\'s days ahead and its settings, an Inbox card dragged to a list or a day, and Switch boards\' sections (#2597, #2598)',async({browser})=>{
 test.setTimeout(240000);
 const localDate=(at:Date)=>`${at.getFullYear()}-${String(at.getMonth()+1).padStart(2,'0')}-${String(at.getDate()).padStart(2,'0')}`;
 const settings=async ()=>(await laneRowsAsync(`select planner_weekends as weekends from plan_board.person_settings where person_id='${reviewer}'`));
 const administrator=await signedIn(browser,'omar@example.com');
 const hidden=(await call(administrator.page.request,'POST','boards',{name:'Not the reviewer\'s'})).body.id as string;
 expect((await call(administrator.page.request,'PATCH',`boards/${hidden}`,{visibility:'private'})).status).toBe(200);
 await administrator.context.close();
 for(const [language,t] of [['en',en],['ar',ar]] as const) {
  await query(`update public.people set language='${language}',theme='device' where id='${reviewer}'`);
  await query(`insert into plan_board.person_settings(company_id,person_id,layout) values('${company}','${reviewer}','{"open":["drawer","planner","board"],"widths":{"drawer":274,"planner":402}}')
   on conflict (company_id,person_id) do update set layout=excluded.layout,planner_weekends=true`);
  const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1440,height:900});
  const request=page.request;
  // Each language's dated cards go at its end, so the next language's days ahead hold only its own.
  const dated:string[]=[];
  try {
   // Settings are the person's own, through the gate: refused unless each is yes or no.
   expect((await call(request,'GET','me/planner/settings')).body).toEqual({weekends:true});
   for(const body of [{},{weekends:'no'},{weekends:true,colour:true},{bannerDismissed:true}]) expect((await call(request,'PUT','me/planner/settings',body)).status).toBe(400);
   // The Planner reads three weeks and a day, but Plan my day still lays blocks over a week and a day at most (a stretch
   // with nothing due in it, so no block is laid).
   expect((await call(request,'GET','me/planner?from=2031-06-01T00:00:00.000Z&to=2031-06-23T00:00:00.000Z')).status).toBe(200);
   expect((await call(request,'POST','me/plan-day',{from:'2031-06-01T00:00:00.000Z',to:'2031-06-09T00:00:00.000Z',start:'2031-06-08T23:59:00.000Z'})).status).toBe(200);
   expect(await call(request,'POST','me/plan-day',{from:'2031-06-01T00:00:00.000Z',to:'2031-06-09T00:00:01.000Z',start:'2031-06-08T23:59:00.000Z'})).toEqual({status:400,body:{error:'stretchInvalid'}});
   // A board with a list and a card due in three days, another board viewed before it, and three Inbox cards.
   const other=(await call(request,'POST','boards',{name:`Viewed before ${language}`})).body.id as string;
   const board=(await call(request,'POST','boards',{name:`Days ahead ${language}`})).body.id as string;
   const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   await call(request,'POST',`lists/${list}/cards`,{name:'Already here'});
   const later=(await call(request,'POST',`lists/${list}/cards`,{name:'Due later'})).body.id as string;
   const inThree=new Date(); inThree.setDate(inThree.getDate()+3); inThree.setHours(10,0,0,0);
   await call(request,'PATCH',`cards/${later}`,{dates:{start:null,due:inThree.toISOString(),repeat:null,reminder:null}});
   await call(request,'POST',`cards/${later}/members`,{person:reviewer});
   dated.push(later);
   const drawer=await drawerOf(request);
   for(const one of drawer.cards) await call(request,'PATCH',`cards/${one.id}`,{archived:true});
   const toList=(await call(request,'POST',`lists/${drawer.list}/cards`,{name:'Inbox to a list',at:'top'})).body.id as string;
   const toDay=(await call(request,'POST',`lists/${drawer.list}/cards`,{name:'Inbox to a day',at:'top'})).body.id as string;
   dated.push(toDay);
   const refused=(await call(request,'POST',`lists/${drawer.list}/cards`,{name:'Starts later',at:'top'})).body.id as string;
   const tenOn=new Date(); tenOn.setDate(tenOn.getDate()+10); tenOn.setHours(9,0,0,0);
   await call(request,'PATCH',`cards/${refused}`,{dates:{start:tenOn.toISOString(),due:null,repeat:null,reminder:null}});
   // One that another tab moves to a shared board while it is carried (#3074), and that board's list.
   const leaves=(await call(request,'POST',`lists/${drawer.list}/cards`,{name:'Leaves meanwhile',at:'top'})).body.id as string;
   const otherList=(await call(request,'POST',`boards/${other}/lists`,{name:'Shared'})).body.id as string;
   await page.goto(`${addon}/b/${other}`);
   await page.goto(`${addon}/b/${board}`);
   const planner=page.locator('#planner-panel');
   // No calendar is connected, so Trello's calendar banner is not drawn (decision 0179); the Planner in light and dark.
   await expect(planner.locator('.planner-day')).toHaveCount(1);
   await expect(planner.locator('.planner-banner')).toHaveCount(0);
   for(const theme of ['light','dark'] as const) {
    await page.emulateMedia({colorScheme:theme});
    await page.screenshot({path:test.info().outputPath(`planner-${language}-${theme}.png`)});
   }
   await page.emulateMedia({colorScheme:'light'});
   const more=planner.locator('.planner-more');
   // The one-day List still shows the day; the days ahead show three weeks from it, each day with its cards.
   await expect(planner.locator('.planner-day h3')).toContainText(t.plannerToday);
   await planner.getByRole('button',{name:t.plannerView}).click();
   await page.getByRole('menuitemradio',{name:t.plannerDays}).click();
   await expect(planner.locator('.planner-ahead .planner-day')).toHaveCount(21);
   await expect(planner.locator(`.planner-day[data-day="${localDate(inThree)}"] .planner-card`)).toHaveText(/Due later/);
   await expect(planner.locator('.planner-day').first().getByText(t.plannerNothingToday)).toBeVisible();
   await expect(planner.getByRole('button',{name:t.plannerNextWeek})).toBeVisible();
   // The weekends setting, from the ⋯: kept for the person, and the days ahead leave Saturdays and Sundays out. The ⋯
   // opens the settings and closes them again.
   await planner.getByRole('button',{name:t.plannerMore}).click();
   await expect(more).toHaveAccessibleName(t.plannerSettings);
   await planner.getByRole('button',{name:t.plannerMore}).click();
   await expect(more).toBeHidden();
   await planner.getByRole('button',{name:t.plannerMore}).click();
   await more.getByLabel(t.plannerShowWeekends).uncheck();
   await expect.poll(settings).toEqual([{weekends:false}]);
   const weekdays=Array.from({length:21},(_,n)=>{ const at=new Date(); at.setDate(at.getDate()+n); return at; }).filter(at=>at.getDay()!==0&&at.getDay()!==6).map(localDate);
   await expect(planner.locator('.planner-ahead .planner-day')).toHaveCount(weekdays.length);
   await page.keyboard.press('Escape');
   await page.reload();
   await planner.getByRole('button',{name:t.plannerView}).click();
   await page.getByRole('menuitemradio',{name:t.plannerDays}).click();
   await expect(planner.locator('.planner-ahead .planner-day')).toHaveCount(weekdays.length);
   expect(await planner.locator('.planner-ahead .planner-day').evaluateAll(days=>days.map(one=>(one as HTMLElement).dataset.day))).toEqual(weekdays);

   // Dragging: carried by the pointer onto a place, and let go there.
   const drag=async(card:string,to:import('@playwright/test').Locator,bottom=false)=>{
    await to.scrollIntoViewIfNeeded();
    const from=(await page.locator(`.drawer-card[data-card="${card}"] .drawer-card-name`).boundingBox())!, at=(await to.boundingBox())!;
    await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
    await page.mouse.down();
    await page.mouse.move(from.x+from.width/2+10,from.y+from.height/2+10,{steps:3});
    await page.mouse.move(at.x+at.width/2,bottom?at.y+at.height-12:at.y+Math.min(at.height/2,40),{steps:10});
    await expect(to).toHaveClass(/inbox-drop-target/);
    await page.mouse.up();
   };
   // Onto a Planner day: the card has that due date, at noon, and stays in the Inbox.
   const second=planner.locator(`.planner-day[data-day="${weekdays[1]}"]`);
   await drag(toDay,second);
   await expect(second.locator('.planner-card',{hasText:'Inbox to a day'})).toHaveCount(1);
   const given=(await drawerOf(request)).cards.find(one=>one.id===toDay)!;
   expect(localDate(new Date(given.due!))).toBe(weekdays[1]);
   expect(new Date(given.due!).getHours()).toBe(12);
   // A day before the card's start is refused: the card keeps no due date and the person is told.
   await drag(refused,planner.locator(`.planner-day[data-day="${weekdays[0]}"]`));
   await expect(page.locator('#status')).toHaveText(t.saveFailed);
   expect((await drawerOf(request)).cards.find(one=>one.id===refused)?.due).toBeNull();
   await expect(page.locator(`.drawer-card[data-card="${refused}"]`)).toBeVisible();
   // The refusal reads the Drawer and the Planner again: the next drag starts on the cards that read draws.
   await settled(page.locator('#drawer-panel'),'the Drawer');
   await settled(planner,'the Planner');
   // Moved to a shared board in another tab while it is carried, it is let go on a day (#3074): the drop is the Drawer's,
   // so it is refused there, its due date is not set on that board, and the Drawer says so and reads itself again without it.
   const third=planner.locator(`.planner-day[data-day="${weekdays[2]}"]`);
   await third.scrollIntoViewIfNeeded();
   const lifted=(await page.locator(`.drawer-card[data-card="${leaves}"] .drawer-card-name`).boundingBox())!, onto=(await third.boundingBox())!;
   await page.mouse.move(lifted.x+lifted.width/2,lifted.y+lifted.height/2);
   await page.mouse.down();
   await page.mouse.move(lifted.x+lifted.width/2+10,lifted.y+lifted.height/2+10,{steps:3});
   await page.mouse.move(onto.x+onto.width/2,onto.y+Math.min(onto.height/2,40),{steps:10});
   await expect(third).toHaveClass(/inbox-drop-target/);
   expect((await call(request,'PATCH',`cards/${leaves}`,{board:other,list:otherList,position:1,onBoard:drawer.board})).status).toBe(200);
   await page.mouse.up();
   await expect(page.locator('#status')).toHaveText(fill(t.drawerCardLeft,'Leaves meanwhile'));
   await expect(page.locator(`.drawer-card[data-card="${leaves}"]`)).toHaveCount(0);
   const elsewhere=(await call(request,'GET',`boards/${other}`)).body as {lists:{cards:{id:string,due:string|null}[]}[]};
   expect(elsewhere.lists[0].cards.map(one=>[one.id,one.due])).toEqual([[leaves,null]]);
   // Escape while carrying puts the card down where it was: nothing is saved.
   const ideas=page.locator(`#canvas .list[data-list="${list}"]`);
   const start=(await page.locator(`.drawer-card[data-card="${toList}"] .drawer-card-name`).boundingBox())!, over=(await ideas.boundingBox())!;
   await page.mouse.move(start.x+start.width/2,start.y+start.height/2);
   await page.mouse.down();
   await page.mouse.move(over.x+over.width/2,over.y+over.height-12,{steps:10});
   await expect(ideas).toHaveClass(/inbox-drop-target/);
   await page.keyboard.press('Escape');
   await expect(ideas).not.toHaveClass(/inbox-drop-target/);
   await page.mouse.up();
   await expect(page.locator(`.drawer-card[data-card="${toList}"]`)).toBeVisible();
   await expect(ideas.locator('.card')).toHaveCount(2);
   // Onto a board list: the card is on that list, at the end, and leaves the Inbox.
   await drag(toList,page.locator(`#canvas .list[data-list="${list}"]`),true);
   await expect(page.locator(`#canvas .list[data-list="${list}"] .card`)).toHaveCount(3);
   await expect(page.locator(`.drawer-card[data-card="${toList}"]`)).toHaveCount(0);
   const read=(await call(request,'GET',`boards/${board}`)).body as {lists:{id:string,cards:{id:string,name:string}[]}[]};
   expect(read.lists.find(one=>one.id===list)!.cards.map(one=>one.name)).toEqual(['Already here','Due later','Inbox to a list']);
   await page.screenshot({path:test.info().outputPath(`planner-days-${language}.png`)});

   // Switch boards: Recent boards, the board viewed before first after this one, and the Company with only boards the person may see.
   await query(`update plan_board.person_settings set layout='{"open":["board"],"widths":{"drawer":274,"planner":402}}' where person_id='${reviewer}'`);
   await page.reload();
   const seen=((await call(request,'GET','boards')).body as {id:string}[]).map(one=>one.id);
   expect(seen).not.toContain(hidden);
   for(const theme of ['light','dark'] as const) {
    await page.emulateMedia({colorScheme:theme});
    await page.getByRole('button',{name:t.switchBoards}).click();
    const switcher=page.locator('#switcher');
    await expect(switcher.locator('.sec-h')).toContainText([t.switchRecent,t.yourWorkspaces]);
    await expect(switcher.locator('.switch-ws')).toHaveText(/RS Learning/);
    const recent=(await call(request,'GET','me/recent-boards')).body as {company:string,boards:{id:string}[]};
    expect(recent.company).toBe('RS Learning');
    expect(recent.boards.slice(0,2).map(one=>one.id)).toEqual([board,other]);
    const listed=await switcher.locator('.switch-star').evaluateAll(stars=>stars.map(star=>(star as HTMLElement).dataset.board));
    expect(listed.slice(0,2)).toEqual([board,other]);
    expect(listed).not.toContain(hidden);
    expect(new Set(listed)).toEqual(new Set(seen));
    await page.screenshot({path:test.info().outputPath(`switch-boards-${language}-${theme}.png`)});
    await page.keyboard.press('Escape');
    await expect(switcher).toBeHidden();
   }
   await page.emulateMedia({colorScheme:'light'});

   // On a phone, the days ahead fit its width.
   await query(`update plan_board.person_settings set layout='{"open":["planner"],"widths":{"drawer":274,"planner":402}}' where person_id='${reviewer}'`);
   await page.setViewportSize({width:390,height:844});
   await page.reload();
   await planner.getByRole('button',{name:t.plannerView}).click();
   await page.getByRole('menuitemradio',{name:t.plannerDays}).click();
   await expect(planner.locator('.planner-ahead .planner-day').first()).toBeVisible();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
   const days=await planner.locator('.planner-days').evaluate(element=>element.scrollWidth<=element.clientWidth);
   expect(days).toBe(true);
   await page.screenshot({path:test.info().outputPath(`planner-phone-${language}.png`)});
  } finally {
   for(const card of dated) await call(request,'PATCH',`cards/${card}`,{archived:true}).catch(()=>{});
   await query(`update plan_board.person_settings set layout=null,planner_weekends=true where person_id='${reviewer}'`);
   await query(`update public.people set language='en' where id='${reviewer}'`);
   await context.close();
  }
 }
});
