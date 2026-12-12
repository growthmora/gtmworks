import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// #1374 (spec #1365, stories 43 and 44): a Plan card's checklists. First at the Add-on's own HTTP interface, reached
// through gtmworks's gate as a signed-in person: checklists added (empty, or copying another's items), renamed, reordered
// and deleted; items added, ticked, renamed, reordered (into another checklist too), given a member and a due date,
// deleted, and turned into a card in the same list; each change an activity entry; an item's due date reminded; a list's
// copy carrying its cards' checklists. Then as a person sees it in the browser, in English and in Arabic, and live on a
// second person's open card.
const reviewer='20000000-0000-0000-0000-000000000003', manager='20000000-0000-0000-0000-000000000002', viewerId='20000000-0000-0000-0000-000000000004';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const en=catalogues.en;
const ar=catalogues.ar;
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
const origin=2**47, step=16384;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame) {
 // Tall enough for the open card's whole column (#2355): a drag between its checklists then needs no scroll under the compact band.
 const context=await browser.newContext({viewport:{width:1280,height:1500},timezoneId:'Africa/Cairo'});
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
type Entry={id:number,kind:string,card:string|null,before:unknown,after:unknown,person:{id:string}};
const activity=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/activity?limit=200`)).body as Entry[];
type Card={id:string,name:string,list:string,members:string[],due:string|null,checklists:{id:string,name:string,position:number,items:{id:string,name:string,position:number,checked:boolean,member:string|null,due:string|null}[]}[]};
const cardsOf=async(request:APIRequestContext,board:string)=>((await call(request,'GET',`boards/${board}`)).body.lists as {cards:Card[]}[]).flatMap(list=>list.cards);
const cardOf=async(request:APIRequestContext,board:string,id:string)=>(await cardsOf(request,board)).find(card=>card.id===id)!;

test('through the gate, a Plan card\'s checklists and their items are added, copied, renamed, reordered, ticked, given a member and a due date, deleted and turned into a card, each an activity entry (#1374)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Checklists'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const brief=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Brief'})).body as Card;
  const other=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Other'})).body.id as string;
  // A card starts with none.
  expect(brief.checklists).toEqual([]);
  const since=(await activity(request,board))[0].id;

  // A checklist, by its name, at the end of the card; its items at the end of it.
  const added=await call(request,'POST',`cards/${brief.id}/checklists`,{name:'  Launch steps '});
  expect(added.status).toBe(201);
  expect(added.body.checklists).toEqual([{id:added.body.made.id,name:'Launch steps',position:origin,items:[]}]);
  const launch=added.body.made.id as string;
  const item=async(checklist:string,name:string)=>{ const made=await call(request,'POST',`checklists/${checklist}/items`,{name}); expect(made.status).toBe(201); return made.body.made.id as string; };
  const a=await item(launch,'Write brief'), b=await item(launch,'Shoot video'), c=await item(launch,'Publish');
  const review=(await call(request,'POST',`cards/${brief.id}/checklists`,{name:'Review'})).body.made.id as string;
  // Renamed, and moved before the first; an item moved within its checklist, and one into the other checklist.
  expect((await call(request,'PATCH',`checklists/${review}`,{name:'Sign-off'})).status).toBe(200);
  expect((await call(request,'PATCH',`checklists/${review}`,{position:origin/2})).status).toBe(200);
  expect((await call(request,'PATCH',`items/${c}`,{position:origin+step/2})).status).toBe(200);
  expect((await call(request,'PATCH',`items/${b}`,{checklist:review,position:origin})).status).toBe(200);
  // Ticked, ticked and unticked; given its own member and due date; its text changed.
  await call(request,'PATCH',`items/${a}`,{checked:true});
  await call(request,'PATCH',`items/${c}`,{checked:true});
  await call(request,'PATCH',`items/${c}`,{checked:false});
  await call(request,'PATCH',`items/${a}`,{member:manager});
  await call(request,'PATCH',`items/${a}`,{due:'2027-05-01T12:00:00+03:00'});
  const renamed=await call(request,'PATCH',`items/${a}`,{name:'Write the brief'});
  // A change to what it already is writes nothing.
  await call(request,'PATCH',`items/${a}`,{checked:true});
  await call(request,'PATCH',`checklists/${review}`,{name:'Sign-off'});
  // The card as the board reads it: its checklists in order, each with its items in order.
  const due='2027-05-01T09:00:00.000Z';
  const checklists=[
   {id:review,name:'Sign-off',position:origin/2,items:[{id:b,name:'Shoot video',position:origin,checked:false,member:null,due:null}]},
   {id:launch,name:'Launch steps',position:origin,items:[{id:a,name:'Write the brief',position:origin,checked:true,member:manager,due},{id:c,name:'Publish',position:origin+step/2,checked:false,member:null,due:null}]},
  ];
  expect(renamed.body.checklists).toEqual(checklists);
  expect((await cardOf(request,board,brief.id)).checklists).toEqual(checklists);

  // Items copied from another checklist of the board: their text, none ticked, with no member or due date.
  const copied=await call(request,'POST',`cards/${other}/checklists`,{name:'Copied',copyFrom:launch});
  expect(copied.status).toBe(201);
  const [x,y]=copied.body.made.items as string[];
  expect(copied.body.checklists).toEqual([{id:copied.body.made.id,name:'Copied',position:origin,items:[
   {id:x,name:'Write the brief',position:origin,checked:false,member:null,due:null},{id:y,name:'Publish',position:origin+step/2,checked:false,member:null,due:null}]}]);

  // An item deleted; an item turned into a card, at the end of the same list, with its member and due date, and gone from
  // its checklist; a checklist deleted with its items.
  expect((await call(request,'DELETE',`items/${c}`)).status).toBe(200);
  const converted=await call(request,'POST',`items/${a}/card`);
  expect(converted.status).toBe(201);
  const made=converted.body.made as Card;
  expect(made).toMatchObject({name:'Write the brief',list:ideas,members:[manager],due,checklists:[]});
  expect(converted.body.checklists.find((one:{id:string})=>one.id===launch).items).toEqual([]);
  expect((await cardsOf(request,board)).map(card=>card.name)).toEqual(['Brief','Other','Write the brief']);
  // Deleted while it still has an item, which goes with it (#1663).
  const live=await item(launch,'Still here');
  expect((await call(request,'DELETE',`checklists/${launch}`)).status).toBe(200);
  expect((await cardOf(request,board,brief.id)).checklists.map(one=>one.name)).toEqual(['Sign-off']);
  expect(await call(request,'PATCH',`items/${live}`,{checked:true})).toEqual({status:404,body:{error:'notFound'}});
  expect((await call(request,'PATCH',`items/${a}`,{checked:true})).status).toBe(404);

  // Every change, newest first, by the person who made it, with its values before and after, on its card.
  const entries=(await activity(request,board)).filter(entry=>entry.id>since);
  expect(entries.map(entry=>[entry.kind,entry.before,entry.after])).toEqual([
   ['checklist.deleted',{checklist:launch,name:'Launch steps'},null],
   ['item.added',null,{checklist:launch,item:live,name:'Still here',position:origin}],
   ['card.created',null,{name:'Write the brief',list:ideas,position:origin+2*step,fromItem:a,members:[manager],due}],
   ['item.converted',{item:a,checklist:launch,name:'Write the brief'},{card:made.id}],
   ['item.deleted',{item:c,checklist:launch,name:'Publish'},null],
   ['checklist.added',null,{checklist:copied.body.made.id,name:'Copied',position:origin,copiedFrom:launch,
    items:[{item:x,name:'Write the brief',position:origin},{item:y,name:'Publish',position:origin+step/2}]}],
   ['item.renamed',{item:a,name:'Write brief'},{item:a,name:'Write the brief'}],
   ['item.due_changed',{item:a,due:null},{item:a,due}],
   ['item.member_changed',{item:a,member:null},{item:a,member:manager}],
   ['item.unchecked',{item:c,checked:true},{item:c,checked:false}],
   ['item.checked',{item:c,checked:false},{item:c,checked:true}],
   ['item.checked',{item:a,checked:false},{item:a,checked:true}],
   ['item.moved',{item:b,checklist:launch,position:origin+step},{item:b,checklist:review,position:origin}],
   ['item.moved',{item:c,checklist:launch,position:origin+2*step},{item:c,checklist:launch,position:origin+step/2}],
   ['checklist.moved',{checklist:review,position:origin+step},{checklist:review,position:origin/2}],
   ['checklist.renamed',{checklist:review,name:'Review'},{checklist:review,name:'Sign-off'}],
   ['checklist.added',null,{checklist:review,name:'Review',position:origin+step,items:[]}],
   ['item.added',null,{checklist:launch,item:c,name:'Publish',position:origin+2*step}],
   ['item.added',null,{checklist:launch,item:b,name:'Shoot video',position:origin+step}],
   ['item.added',null,{checklist:launch,item:a,name:'Write brief',position:origin}],
   ['checklist.added',null,{checklist:launch,name:'Launch steps',position:origin,items:[]}],
  ]);
  for(const entry of entries) expect(entry.person.id).toBe(reviewer);
  expect(entries.map(entry=>entry.card)).toEqual([brief.id,brief.id,made.id,brief.id,brief.id,other,...Array(15).fill(brief.id)]);

  // An item's due date is a dated thing of the board: its reminder is recorded a day before, once for that due date, for
  // its member, or for the card's members when it has none.
  const soon=new Date(Date.now()+20*60*60_000).toISOString().replace(/\.\d+Z$/,'.000Z');
  const mine=await item(review,'Approve'), nobodys=await item(review,'Archive');
  await call(request,'PATCH',`items/${mine}`,{member:reviewer});
  await call(request,'POST',`cards/${brief.id}/members`,{person:manager});
  for(const one of [mine,nobodys]) await call(request,'PATCH',`items/${one}`,{due:soon});
  // A ticked item is not reminded of.
  const ticked=await item(review,'Done already');
  await call(request,'PATCH',`items/${ticked}`,{checked:true});
  await call(request,'PATCH',`items/${ticked}`,{due:soon});
  await expect.poll(async()=>((await call(request,'GET',`cards/${brief.id}/reminders`)).body as {item:string}[]).map(one=>one.item).sort(),{timeout:15000})
   .toEqual([mine,nobodys].sort());
  const reminders=(await call(request,'GET',`cards/${brief.id}/reminders`)).body as {item:string,due:string,reminder:number,people:string[]}[];
  expect(reminders.find(one=>one.item===mine)).toMatchObject({due:soon,reminder:1440,people:[reviewer]});
  expect(reminders.find(one=>one.item===nobodys)).toMatchObject({due:soon,reminder:1440,people:[manager]});

  // A list's copy carries its cards' checklists, each item as it is.
  await call(request,'PATCH',`items/${b}`,{checked:true});
  const copy=(await call(request,'POST',`lists/${ideas}/copy`,{name:'Ideas again'})).body;
  const briefCopy=copy.cards.find((card:Card)=>card.name==='Brief') as Card;
  expect(briefCopy.checklists.map(one=>[one.name,one.items.map(each=>[each.name,each.checked,each.member,each.due])])).toEqual([
   ['Sign-off',[['Shoot video',true,null,null],['Approve',false,reviewer,soon],['Archive',false,null,soon],['Done already',true,null,soon]]]]);
  expect(briefCopy.checklists[0].id).not.toBe(review);
  // A reminder recorded stays recorded once its item is deleted.
  expect((await call(request,'DELETE',`items/${nobodys}`)).status).toBe(200);
  expect(((await call(request,'GET',`cards/${brief.id}/reminders`)).body as {item:string}[]).map(one=>one.item).sort()).toEqual([mine,nobodys].sort());

  // An item's member taken off a private board (#1663): the item turned into a card does not put them back on it, and
  // the reminder of another of their items goes to the card's members.
  const hidden=(await call(request,'POST','boards',{name:'Private checklists',visibility:'private'})).body.id as string;
  expect((await call(request,'POST',`boards/${hidden}/members`,{person:manager,role:'member'})).status).toBe(201);
  const hiddenList=(await call(request,'POST',`boards/${hidden}/lists`,{name:'Hidden'})).body.id as string;
  const secret=(await call(request,'POST',`lists/${hiddenList}/cards`,{name:'Secret'})).body.id as string;
  // The removed member is a member of the card too: they keep that place, and are reminded of nothing on it.
  for(const person of [reviewer,manager]) expect((await call(request,'POST',`cards/${secret}/members`,{person})).status).toBe(200);
  const steps=(await call(request,'POST',`cards/${secret}/checklists`,{name:'Steps'})).body.made.id as string;
  const leftBehind=await item(steps,'Left behind'), toCard=await item(steps,'To a card');
  for(const one of [leftBehind,toCard]) expect((await call(request,'PATCH',`items/${one}`,{member:manager})).status).toBe(200);
  expect((await call(request,'DELETE',`boards/${hidden}/members/${manager}`)).status).toBe(200);
  const unassigned=await call(request,'POST',`items/${toCard}/card`);
  expect(unassigned.status).toBe(201);
  expect(unassigned.body.made.members).toEqual([]);
  expect((await activity(request,hidden)).find(entry=>entry.kind==='card.created')?.after).toMatchObject({fromItem:toCard,members:[]});
  // Its card's own reminder is recorded even while recording an item's fails: each in its own transaction.
  query(`create function plan_board.refuse_1663() returns trigger language plpgsql as $$ begin
   if new.card_id='${secret}' then raise exception 'refused by the test'; end if; return new; end $$;
   create trigger refuse_1663 before insert on plan_board.item_reminders for each row execute function plan_board.refuse_1663();`);
  try {
   await call(request,'PATCH',`items/${leftBehind}`,{due:soon});
   expect((await call(request,'PATCH',`cards/${secret}`,{dates:{start:null,due:soon,repeat:null,reminder:1440,zone:'Africa/Cairo'}})).status).toBe(200);
   await expect.poll(async()=>(await call(request,'GET',`cards/${secret}/reminders`)).body,{timeout:15000}).toMatchObject([{item:null,due:soon,people:[reviewer]}]);
  } finally { query('drop trigger refuse_1663 on plan_board.item_reminders; drop function plan_board.refuse_1663();'); }
  await expect.poll(async()=>((await call(request,'GET',`cards/${secret}/reminders`)).body as {item:string|null,people:string[]}[]).find(one=>one.item===leftBehind)?.people,{timeout:15000})
   .toEqual([reviewer]);
  // Nor is the member taken off shown on the card (#1698): not in the board read, the open card (which is also its print
  // and its JSON export), the Company views or a search for the card's members. Added back to the board, they are on it
  // again, in their place.
  expect((await call(request,'PUT','company-views',{boards:[hidden],view:'table'})).status).toBe(200);
  const managerName=((await call(request,'GET',`boards/${board}`)).body.people as {id:string,name:string}[]).find(one=>one.id===manager)!.name.split(' ')[0];
  const found=async(q:string)=>((await call(request,'GET',`search?q=${encodeURIComponent(q)}`)).body.cards as {id:string}[]).some(one=>one.id===secret);
  const shownOn=async()=>({
   search:await found(`member:${managerName}`),
   board:(await cardOf(request,hidden,secret)).members,
   card:((await call(request,'GET',`cards/${secret}`)).body.members as {id:string}[]).map(one=>one.id),
   views:((await call(request,'GET','company-views')).body.cards as {id:string,members:{id:string}[]}[]).find(one=>one.id===secret)!.members.map(one=>one.id),
  });
  expect(await shownOn()).toEqual({search:false,board:[reviewer],card:[reviewer],views:[reviewer]});
  // Nor is the card's copy to a board they read given them: its form counted only the members it shows.
  const secretCopy=await call(request,'POST',`cards/${secret}/copy`,{name:'Secret copy',board,list:ideas,position:origin*2,keep:['members']});
  expect(secretCopy.status).toBe(201);
  expect((await cardOf(request,board,secretCopy.body.id)).members).toEqual([reviewer]);
  // Nor is a copy of its list (#2074): added back, they are on the card copied from, not on its copy.
  const listCopy=await call(request,'POST',`lists/${hiddenList}/copy`,{name:'Hidden again'});
  expect(listCopy.status).toBe(201);
  const secretInList=(listCopy.body.cards as {id:string,name:string,members:string[]}[]).find(one=>one.name==='Secret')!;
  expect(secretInList.members).toEqual([reviewer]);
  expect((await call(request,'POST',`boards/${hidden}/members`,{person:manager,role:'member'})).status).toBe(201);
  expect(await shownOn()).toEqual({search:true,board:[reviewer,manager],card:[reviewer,manager],views:[reviewer,manager]});
  expect((await cardOf(request,hidden,secretInList.id)).members).toEqual([reviewer]);
  expect((await activity(request,hidden)).filter(entry=>entry.kind==='card.member_removed')).toEqual([]);

  // Refused: an empty or too long text, a copy from another board's checklist, two changes at once, a tick that is not
  // one, a member who is nobody of the Company, a due date without its offset, a move to another card's checklist.
  const otherBoard=(await call(request,'POST','boards',{name:'Elsewhere'})).body.id as string;
  const elsewhere=(await call(request,'POST',`boards/${otherBoard}/lists`,{name:'There'})).body.id as string;
  const theirCard=(await call(request,'POST',`lists/${elsewhere}/cards`,{name:'Theirs'})).body.id as string;
  const theirs=(await call(request,'POST',`cards/${theirCard}/checklists`,{name:'Theirs'})).body.made.id as string;
  const copiedChecklist=copied.body.made.id as string;
  for(const [method,path,body,reason] of [
   ['POST',`cards/${brief.id}/checklists`,{name:'  '},'nameMissing'],
   ['POST',`cards/${brief.id}/checklists`,{name:'x'.repeat(513)},'nameTooLong'],
   ['POST',`cards/${brief.id}/checklists`,{name:'Copy',copyFrom:theirs},'checklistInvalid'],
   ['POST',`checklists/${review}/items`,{name:''},'nameMissing'],
   ['PATCH',`checklists/${review}`,{name:'A',position:1},'oneChange'],
   ['PATCH',`items/${b}`,{name:'A',checked:true},'oneChange'],
   ['PATCH',`items/${b}`,{checked:'yes'},'checkedInvalid'],
   ['PATCH',`items/${b}`,{member:'20000000-0000-0000-0000-00000000dead'},'personInvalid'],
   ['PATCH',`items/${b}`,{due:'2027-05-01T09:00:00'},'dueInvalid'],
   ['PATCH',`items/${b}`,{checklist:copiedChecklist,position:1},'checklistInvalid'],
   ['PATCH',`items/${b}`,{checklist:theirs,position:1},'checklistInvalid'],
  ] as const) expect(await call(request,method,path,body),`${method} ${path} ${JSON.stringify(body)}`).toEqual({status:400,body:{error:reason}});
  // A Viewer changes nothing of a checklist, and reads it.
  for(const [method,path] of [['POST',`cards/${brief.id}/checklists`],['PATCH',`checklists/${review}`],['DELETE',`checklists/${review}`],
   ['POST',`checklists/${review}/items`],['PATCH',`items/${b}`],['DELETE',`items/${b}`],['POST',`items/${b}/card`]] as const) {
   expect(await call(viewer.page.request,method,path,method==='DELETE'?undefined:{name:'A'}),`${method} ${path}`).toEqual({status:403,body:{error:'readOnly'}});
  }
  expect((await cardOf(viewer.page.request,board,brief.id)).checklists.map(one=>one.name)).toEqual(['Sign-off']);
 } finally { await Promise.all([context.close(),viewer.context.close()]); }
});

test('a card holds at most 500 checklists and a checklist 200 items: one more, new, copied or moved in, is refused with its reason and changes nothing (#1664)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Checklist limits'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const full=(await call(request,'POST',`lists/${list}/cards`,{name:'Full'})).body.id as string;
  const other=(await call(request,'POST',`lists/${list}/cards`,{name:'Other'})).body.id as string;
  // The card's first 499 checklists, and a checklist's first 199 items, written straight to the table.
  query(`insert into plan_board.checklists(company_id,board_id,card_id,name,position,created_by)
   select c.company_id,c.board_id,c.id,'Checklist '||n,${origin}+n*${step},'${reviewer}' from plan_board.cards c,generate_series(1,499) n where c.id='${full}'`);
  const long=(await call(request,'POST',`cards/${other}/checklists`,{name:'Long'})).body.made.id as string;
  query(`insert into plan_board.checklist_items(company_id,board_id,checklist_id,name,position,created_by)
   select k.company_id,k.board_id,k.id,'Item '||n,${origin}+n*${step},'${reviewer}' from plan_board.checklists k,generate_series(1,199) n where k.id='${long}'`);
  const since=(await activity(request,board))[0].id;

  // The 500th checklist and the 200th item are added.
  expect((await call(request,'POST',`cards/${full}/checklists`,{name:'Five hundredth'})).status).toBe(201);
  const last=await call(request,'POST',`checklists/${long}/items`,{name:'Two hundredth'});
  expect(last.status).toBe(201);
  const short=(await call(request,'POST',`cards/${other}/checklists`,{name:'Short'})).body.made.id as string;
  const loose=(await call(request,'POST',`checklists/${short}/items`,{name:'Loose'})).body.made.id as string;
  const before=await cardsOf(request,board);
  const entries=(await activity(request,board)).filter(entry=>entry.id>since).length;

  // One more: a new checklist, empty or copied; a new item, at the end or at a place; an item moved in from another.
  for(const [method,path,body,reason] of [
   ['POST',`cards/${full}/checklists`,{name:'One more'},'tooManyChecklists'],
   ['POST',`cards/${full}/checklists`,{name:'One more',copyFrom:short},'tooManyChecklists'],
   ['POST',`checklists/${long}/items`,{name:'One more'},'checklistFull'],
   ['POST',`checklists/${long}/items`,{name:'One more',position:origin/2},'checklistFull'],
   ['PATCH',`items/${loose}`,{checklist:long,position:origin/2},'checklistFull'],
  ] as const) expect(await call(request,method,path,body),`${method} ${path} ${JSON.stringify(body)}`).toEqual({status:400,body:{error:reason}});
  // Each refused, nothing changed: the cards as they were, and no activity entry.
  expect(await cardsOf(request,board)).toEqual(before);
  expect((await activity(request,board)).filter(entry=>entry.id>since).length).toBe(entries);
  const [fullCard,otherCard]=before;
  expect(fullCard.checklists.length).toBe(500);
  expect(otherCard.checklists.map(one=>[one.name,one.items.length])).toEqual([['Long',200],['Short',1]]);
  // A full checklist's own items still move within it, and it is copied whole onto a card with room.
  expect((await call(request,'PATCH',`items/${last.body.made.id}`,{position:origin/2})).status).toBe(200);
  const copied=await call(request,'POST',`cards/${other}/checklists`,{name:'Copy',copyFrom:long});
  expect(copied.status).toBe(201);
  expect(copied.body.made.items.length).toBe(200);
  // A checklist from before the limits with 201 items is not copied: the copy would pass the limit.
  query(`insert into plan_board.checklist_items(company_id,board_id,checklist_id,name,position,created_by)
   select k.company_id,k.board_id,k.id,'Older',${origin}+1000*${step},'${reviewer}' from plan_board.checklists k where k.id='${long}'`);
  const copies=(await cardOf(request,board,other)).checklists.length;
  expect(await call(request,'POST',`cards/${other}/checklists`,{name:'Copy',copyFrom:long})).toEqual({status:400,body:{error:'checklistFull'}});
  expect((await cardOf(request,board,other)).checklists.length).toBe(copies);
  // Its words, in both catalogues.
  for(const [language,said] of [['en',en],['ar',ar]] as const) {
   expect(said.tooManyChecklists,`${language} tooManyChecklists`).toContain('500');
   expect(said.checklistFull,`${language} checklistFull`).toContain('200');
  }
 } finally { await context.close(); }
});

// ---------- in the browser ----------
const inside=(page:Page)=>page.frameLocator('iframe');

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`a Member adds checklists to an open card, copies, ticks, hides, reorders, assigns, dates, converts and deletes their items, in ${language==='en'?'English':'Arabic'} (#1374)`,async({browser})=>{
  query(`update public.people set language='${language}' where id='${reviewer}'`);
  const {context,page}=await signedIn(browser,'reviewer@example.com');
  const request=page.request;
  try {
   const board=(await call(request,'POST','boards',{name:`Checklists ${language}`})).body.id as string;
   const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   const launch=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Launch'})).body.id as string;
   // Another card with a checklist to copy items from.
   const template=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Template'})).body.id as string;
   const steps=(await call(request,'POST',`cards/${template}/checklists`,{name:'Steps'})).body.made.id as string;
   for(const name of ['Draft','Review']) await call(request,'POST',`checklists/${steps}/items`,{name});
   await page.goto(`${frame}/c/${launch}`);
   const inner=inside(page);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   const open=inner.getByRole('dialog',{name:'Launch'});
   await expect(open).toBeVisible();
   const front=inner.locator(`#canvas [data-card="${launch}"]`);
   await expect(front.locator('.checklist-badge')).toHaveCount(0);

   // A checklist added from the card's Checklist button, its title as typed, copying the items of another.
   await open.getByRole('button',{name:t.checklist,exact:true}).click();
   const adding=open.getByRole('dialog',{name:t.addChecklist});
   await expect(adding.getByRole('textbox',{name:t.checklistTitle})).toHaveValue(t.checklistDefault);
   await adding.getByRole('textbox',{name:t.checklistTitle}).fill('Shoot');
   await adding.getByRole('combobox',{name:t.copyItemsFrom}).selectOption({label:'Steps'});
   await adding.getByRole('button',{name:t.addChecklistButton}).click();
   const shoot=open.locator('.checklist',{has:inner.locator('.checklist-title',{hasText:'Shoot'})});
   await expect(shoot.getByRole('checkbox')).toHaveCount(2);
   // The item composer opens in it: Enter adds an item and keeps it open for the next.
   const composer=shoot.getByRole('textbox',{name:t.addItemPlaceholder});
   await expect(composer).toBeFocused();
   await composer.fill('Edit');
   await composer.press('Enter');
   await expect(composer).toBeFocused();
   await composer.fill('Post');
   await composer.press('Enter');
   await expect(shoot.getByRole('checkbox')).toHaveCount(4);
   await composer.press('Escape');
   await expect(composer).toHaveCount(0);
   const progress=shoot.getByRole('progressbar',{name:fill(t.checklistProgress,'Shoot')});
   await expect(progress).toHaveAttribute('aria-valuenow','0');

   // Ticking moves the progress bar and the card front's badge, done of total.
   await shoot.getByRole('checkbox',{name:'Draft'}).check();
   await shoot.getByRole('checkbox',{name:'Review'}).check();
   await expect(progress).toHaveAttribute('aria-valuenow','50');
   await expect(front.locator('.checklist-badge')).toHaveAttribute('aria-label',fill(t.checklistBadge,'2','4'));
   await expect(front.locator('.checklist-badge')).toContainText(fill(t.cardCount,'2','4'));
   // Checked items hidden, and shown again.
   await shoot.getByRole('button',{name:t.hideCheckedItems}).click();
   await expect(shoot.getByRole('checkbox')).toHaveCount(2);
   await shoot.getByRole('button',{name:fill(t.showCheckedItems,'2')}).click();
   await expect(shoot.getByRole('checkbox')).toHaveCount(4);

   // An item's text changed in place.
   await shoot.getByRole('button',{name:fill(t.editItem,'Edit')}).click();
   // The editor takes the focus as it opens, so typing goes into it (#1663).
   await expect(shoot.getByRole('textbox',{name:t.itemText})).toBeFocused();
   await shoot.getByRole('textbox',{name:t.itemText}).fill('Edit the cut');
   await shoot.getByRole('textbox',{name:t.itemText}).press('Enter');
   await expect(shoot.getByRole('checkbox',{name:'Edit the cut'})).toBeVisible();
   // Reordered from the keyboard: Alt+↑ takes Post to the top.
   await shoot.getByRole('button',{name:fill(t.editItem,'Post')}).focus();
   // Each move waits for the one before it to be saved, so each is its own entry.
   for(let n=0;n<3;n++) {
    const moved=page.waitForResponse(answer=>answer.request().method()==='PATCH'&&/\/items\/[^/]+$/.test(answer.url()));
    await page.keyboard.press('Alt+ArrowUp');
    await moved;
   }
   await expect.poll(async()=>(await shoot.locator('.item .item-name').allTextContents())).toEqual(['Post','Draft','Review','Edit the cut']);

   // A second checklist, empty, dragged by its head above the first.
   await open.getByRole('button',{name:t.checklist,exact:true}).click();
   await adding.getByRole('textbox',{name:t.checklistTitle}).fill('Later');
   await adding.getByRole('button',{name:t.addChecklistButton}).click();
   await open.getByRole('textbox',{name:t.addItemPlaceholder}).press('Escape');
   const later=open.locator('.checklist',{has:inner.locator('.checklist-title',{hasText:'Later'})});
   // Each answer to a write draws the card window again (saveCard), and one drawn while dragTo presses the mark loses the
   // drop: Playwright's check that the press hits the mark stops the press, presses again with the button still down, and
   // lets go without a drop, and dragTo passes (#1911). So a drag waits until the answer before it is drawn: Later's add
   // until Later has its saved id on the page, the move until its answer is read whole, a moment before it is drawn.
   await expect(later).not.toHaveAttribute('data-checklist',/^pending-/);
   const checklistMoved=page.waitForEvent('requestfinished',done=>done.method()==='PATCH'&&/\/checklists\/[^/]+$/.test(done.url()));
   await later.locator('.checklist-mark').dragTo(shoot.locator('.checklist-head'),{targetPosition:{x:20,y:4}});
   await checklistMoved;
   await expect.poll(async()=>(await open.locator('.checklist-title').allTextContents())).toEqual(['Later','Shoot']);
   // An item dragged into the other checklist.
   await shoot.locator('.item',{hasText:'Review'}).locator('.item-handle').dragTo(later.locator('.progress'));
   await expect.poll(async()=>(await later.locator('.item .item-name').allTextContents())).toEqual(['Review']);
   await expect(front.locator('.checklist-badge')).toHaveAttribute('aria-label',fill(t.checklistBadge,'2','4'));

   // An item given its own member and its own due date.
   await shoot.getByRole('button',{name:fill(t.itemMember,'Post')}).click();
   const assign=open.getByRole('dialog',{name:t.assignItem});
   await assign.getByRole('searchbox',{name:t.searchMembers}).fill('مدير');
   await assign.getByRole('button',{name:'مدير'}).click();
   await expect(shoot.getByRole('button',{name:fill(t.itemMemberIs,'Post','مدير')})).toBeVisible();
   await shoot.getByRole('button',{name:fill(t.itemDue,'Post')}).click();
   const dating=open.getByRole('dialog',{name:t.itemDueTitle});
   await dating.getByLabel(t.dueDateDay).fill('2027-02-01');
   await dating.getByLabel(t.dueDateTime).fill('09:00');
   await dating.getByRole('button',{name:t.save}).click();
   await expect(shoot.getByRole('button',{name:new RegExp(`^${fill(t.itemDueIs,'Post','.*')}$`)})).toBeVisible();
   await expect.poll(async()=>(await cardOf(request,board,launch)).checklists[1].items[0]).toMatchObject({name:'Post',member:manager,due:'2027-02-01T07:00:00.000Z'});

   // An item turned into a card: the card is in the same list, and the item is gone.
   await shoot.getByRole('button',{name:fill(t.itemActions,'Edit the cut')}).click();
   await open.getByRole('dialog',{name:t.itemActionsTitle}).getByRole('button',{name:t.convertToCard}).click();
   await expect(shoot.getByRole('checkbox',{name:'Edit the cut'})).toHaveCount(0);
   await expect(inner.locator('#canvas .card .card-name')).toHaveText(['Launch','Template','Edit the cut']);
   // An item deleted, and the empty checklist deleted once confirmed.
   await shoot.getByRole('button',{name:fill(t.itemActions,'Draft')}).click();
   await open.getByRole('dialog',{name:t.itemActionsTitle}).getByRole('button',{name:t.deleteItem}).click();
   await expect(shoot.getByRole('checkbox')).toHaveCount(1);
   await later.getByRole('button',{name:fill(t.deleteChecklistNamed,'Later')}).click();
   await open.getByRole('dialog',{name:fill(t.deleteChecklistTitle,'Later')}).getByRole('button',{name:t.deleteChecklist}).click();
   await expect(open.locator('.checklist')).toHaveCount(1);
   await expect(front.locator('.checklist-badge')).toHaveAttribute('aria-label',fill(t.checklistBadge,'0','1'));
   // Every item ticked: the bar and the badge say all are done.
   await shoot.getByRole('checkbox',{name:'Post'}).check();
   await expect(progress).toHaveAttribute('aria-valuenow','100');
   await expect(shoot.locator('.progress')).toHaveClass(/all-done/);
   await expect(front.locator('.checklist-badge')).toHaveClass(/all-done/);
   await page.screenshot({path:test.info().outputPath(`plan-board-checklists-${language}.png`)});
   // Saved before the reload, so the reload tests what was kept, not how fast the last write went.
   await expect.poll(async()=>(await cardOf(request,board,launch)).checklists.flatMap(one=>one.items).find(one=>one.name==='Post')?.checked).toBe(true);

   // After a reload, everything is where it was put.
   await page.reload();
   const again=inside(page).getByRole('dialog',{name:'Launch'});
   await expect(again.locator('.checklist-title')).toHaveText(['Shoot']);
   await expect(again.getByRole('checkbox',{name:'Post'})).toBeChecked();
   await expect(inside(page).locator(`#canvas [data-card="${launch}"] .checklist-badge`)).toHaveAttribute('aria-label',fill(t.checklistBadge,'1','1'));
   const kinds=(await activity(request,board)).map(entry=>entry.kind);
   expect(kinds.slice(0,21)).toEqual(['item.checked','checklist.deleted','item.deleted','card.created','item.converted','item.due_changed','item.member_changed',
    'item.moved','checklist.moved','checklist.added','item.moved','item.moved','item.moved','item.renamed','item.checked','item.checked','item.added','item.added',
    'checklist.added','item.added','item.added']);

   // A shared link opens the card for the Company's Viewer: the checklist reads, and nothing changes it.
   // In the run's language, so the controls looked for are named as the page names them (#1663).
   query(`update public.people set language='${language}' where id='${viewerId}'`);
   const viewer=await signedIn(browser,'viewer@example.com',`${frame}/c/${launch}`);
   try {
    await expect(inside(viewer.page).locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
    const seen=inside(viewer.page).getByRole('dialog',{name:'Launch'});
    await expect(seen.getByRole('checkbox',{name:'Post'})).toBeDisabled();
    await expect(seen.getByRole('button',{name:t.addItem})).toHaveCount(0);
    await expect(seen.getByRole('button',{name:t.checklist,exact:true})).toHaveCount(0);
   } finally { await viewer.context.close(); }
  } finally {
   query(`update public.people set language='en' where id in ('${reviewer}','${viewerId}')`);
   await context.close();
  }
 });
}

test('checklist changes made while an earlier write is on its way are saved as the page shows them, and its forms save to the card the page has after a new read (#1663)',async({browser})=>{
 query(`update public.people set language='en' where id='${reviewer}'`);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Queued checklists',visibility:'private'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Brief'})).body.id as string;
  const checklist=async(name:string)=>(await call(request,'POST',`cards/${card}/checklists`,{name})).body.made.id as string;
  const first=await checklist('A'), second=await checklist('B');
  await checklist('C');
  for(const name of ['x','y','z']) await call(request,'POST',`checklists/${first}/items`,{name});
  // An item whose member is then taken off this private board.
  expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  const w=(await call(request,'POST',`checklists/${second}/items`,{name:'w'})).body.made.id as string;
  expect((await call(request,'PATCH',`items/${w}`,{member:manager})).status).toBe(200);
  expect((await call(request,'DELETE',`boards/${board}/members/${manager}`)).status).toBe(200);
  const saved=async()=>(await cardOf(request,board,card)).checklists;
  const gate=()=>{ let open=()=>{}; const held=new Promise<void>(resolve=>{ open=resolve; }); return {held,open:()=>open()}; };
  await page.goto(`${frame}/c/${card}`);
  const inner=inside(page);
  const open=inner.getByRole('dialog',{name:'Brief'});
  const titles=()=>open.locator('.checklist-title').allTextContents();
  const a=open.locator('.checklist',{has:inner.locator('.checklist-title',{hasText:/^A$/})});
  const items=()=>a.locator('.item .item-name').allTextContents();

  // Two checklists moved while the first move is held back: each keeps the neighbours it was dropped between.
  let moves=gate();
  await context.route('**/plan/addon/api/checklists/*',async route=>{ if(route.request().method()==='PATCH') await moves.held; await route.continue(); });
  for(const [name,presses] of [['A',2],['B',2]] as const) {
   await open.getByRole('button',{name:fill(en.renameChecklist,name)}).focus();
   for(let n=0;n<presses;n++) await page.keyboard.press('Alt+ArrowDown');
  }
  await expect.poll(titles).toEqual(['C','A','B']);
  moves.open();
  await expect.poll(async()=>(await saved()).map(one=>one.name),{timeout:15000}).toEqual(['C','A','B']);
  await context.unroute('**/plan/addon/api/checklists/*');
  // The same for two items of a checklist.
  moves=gate();
  await context.route('**/plan/addon/api/items/*',async route=>{ if(route.request().method()==='PATCH') await moves.held; await route.continue(); });
  for(const name of ['x','y']) {
   await a.getByRole('button',{name:fill(en.editItem,name)}).focus();
   for(let n=0;n<2;n++) await page.keyboard.press('Alt+ArrowDown');
  }
  await expect.poll(items).toEqual(['z','x','y']);
  moves.open();
  await expect.poll(async()=>(await saved()).find(one=>one.name==='A')!.items.map(one=>one.name),{timeout:15000}).toEqual(['z','x','y']);
  await context.unroute('**/plan/addon/api/items/*');

  // A copied item ticked before its checklist is saved: the tick is saved on the item the server made.
  const adding=gate();
  await context.route('**/plan/addon/api/cards/*/checklists',async route=>{ if(route.request().method()==='POST') await adding.held; await route.continue(); });
  await open.getByRole('button',{name:en.checklist,exact:true}).click();
  const form=open.getByRole('dialog',{name:en.addChecklist});
  await form.getByRole('textbox',{name:en.checklistTitle}).fill('Copy');
  await form.getByRole('combobox',{name:en.copyItemsFrom}).selectOption({label:'A'});
  await form.getByRole('button',{name:en.addChecklistButton}).click();
  const copy=open.locator('.checklist',{has:inner.locator('.checklist-title',{hasText:'Copy'})});
  await copy.getByRole('textbox',{name:en.addItemPlaceholder}).press('Escape');
  await copy.getByRole('checkbox',{name:'x'}).check();
  // Another person reorders the source meanwhile: the copies are paired by the item each was copied from, not by place.
  const y=(await saved()).find(one=>one.name==='A')!.items.find(one=>one.name==='y')!.id;
  expect((await call(request,'PATCH',`items/${y}`,{position:1})).status).toBe(200);
  adding.open();
  await expect.poll(async()=>(await saved()).find(one=>one.name==='Copy')?.items.map(one=>[one.name,one.checked]),{timeout:15000})
   .toEqual([['y',false],['z',false],['x',true]]);
  await expect(copy.getByRole('checkbox',{name:'x'})).toBeChecked();
  await context.unroute('**/plan/addon/api/cards/*/checklists');

  // A refused write has the board read again while a form is open: the add-checklist and the item due-date forms then
  // save to the card the page has now, and the open card shows what they saved.
  // Each Join is held until it has reached the route, then refused.
  let refuse=()=>{}, came=()=>{}, arrived=Promise.resolve();
  const joining=()=>{ arrived=new Promise<void>(resolve=>{ came=resolve; }); };
  await context.route('**/plan/addon/api/cards/*/members',async route=>{
   await new Promise<void>(resolve=>{ refuse=resolve; came(); });
   await route.fulfill({status:500,json:{error:'failed'}});
  });
  const refusedAndReadAgain=async()=>{
   const before=await inner.locator('#canvas .lists').elementHandle();
   await arrived;
   refuse();
   await expect.poll(()=>before!.evaluate(element=>element.isConnected)).toBe(false);
   await expect(inner.locator('#status')).toHaveText(en.saveFailed);
  };
  joining();
  await open.getByRole('button',{name:en.cardAdd,exact:true}).click();
  await open.getByRole('button',{name:en.join}).click();
  await open.locator('.card-actrow').getByRole('button',{name:en.checklist,exact:true}).click();
  await form.getByRole('textbox',{name:en.checklistTitle}).fill('After the read');
  await refusedAndReadAgain();
  await form.getByRole('button',{name:en.addChecklistButton}).click();
  await expect(open.locator('.checklist-title',{hasText:'After the read'})).toBeVisible();
  await open.getByRole('textbox',{name:en.addItemPlaceholder}).press('Escape');
  await expect.poll(async()=>(await saved()).map(one=>one.name),{timeout:15000}).toEqual(['C','A','B','Copy','After the read']);
  joining();
  await open.getByRole('button',{name:en.cardAdd,exact:true}).click();
  await open.getByRole('button',{name:en.join}).click();
  await a.getByRole('button',{name:fill(en.itemDue,'z')}).click();
  const dating=open.getByRole('dialog',{name:en.itemDueTitle});
  await dating.getByLabel(en.dueDateDay).fill('2027-02-01');
  await dating.getByLabel(en.dueDateTime).fill('09:00');
  await refusedAndReadAgain();
  await dating.getByRole('button',{name:en.save}).click();
  await expect(a.getByRole('button',{name:new RegExp(`^${fill(en.itemDueIs,'z','.*')}$`)})).toBeVisible();
  const due=new Date('2027-02-01T09:00:00+02:00').toISOString();
  await expect.poll(async()=>(await saved()).find(one=>one.name==='A')!.items.find(one=>one.name==='z')!.due,{timeout:15000}).toBe(due);
  await context.unroute('**/plan/addon/api/cards/*/members');

  // The item whose member was taken off the board, turned into a card: the page shows the card without them, as saved.
  const b=open.locator('.checklist',{has:inner.locator('.checklist-title',{hasText:/^B$/})});
  const converted=page.waitForResponse(answer=>answer.request().method()==='POST'&&/\/items\/[^/]+\/card$/.test(answer.url()));
  await b.getByRole('button',{name:fill(en.itemActions,'w')}).click();
  await open.getByRole('dialog',{name:en.itemActionsTitle}).getByRole('button',{name:en.convertToCard}).click();
  const made=(await (await converted).json()).made as Card;
  expect(made.members).toEqual([]);
  await open.getByRole('button',{name:en.closeCard}).click();
  await inner.locator(`#canvas [data-card="${made.id}"]`).click();
  const card2=inner.getByRole('dialog',{name:'w'});
  await expect(card2).toBeVisible();
  await expect(card2.locator('.faces .face:not(.add)')).toHaveCount(0);
 } finally { await context.close(); }
});

// #1887: a checklist dragged as soon as it was added, before its add was answered, was not moved, and no move was sent
// (four CI runs of the English and Arabic tests above, at their first checklist drag).
test('a checklist just added is dragged before the page has its answer, and the move is saved; an item goes into it once it is saved (#1887)',async({browser})=>{
 query(`update public.people set language='en' where id='${reviewer}'`);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Dragged at once',visibility:'private'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Brief'})).body.id as string;
  const first=(await call(request,'POST',`cards/${card}/checklists`,{name:'A'})).body.made.id as string;
  for(const name of ['x','y']) await call(request,'POST',`checklists/${first}/items`,{name});
  await page.goto(`${frame}/c/${card}`);
  const inner=inside(page);
  const open=inner.getByRole('dialog',{name:'Brief'});
  const checklistNamed=(name:string)=>open.locator('.checklist',{has:inner.locator('.checklist-title',{hasText:new RegExp(`^${name}$`)})});
  await expect(open.locator('.checklist-title')).toHaveText(['A']);
  /** A checklist added on the page with the answer to its add held; the function returned lets the answer through. */
  const addHeld=async(name:string)=>{
   let release=()=>{};
   const holding=new Promise<void>(resolve=>{ release=resolve; });
   await context.route(`**/plan/addon/api/cards/${card}/checklists`,async route=>{ await holding; await route.continue(); },{times:1});
   await open.getByRole('button',{name:en.checklist,exact:true}).click();
   const adding=open.getByRole('dialog',{name:en.addChecklist});
   await adding.getByRole('textbox',{name:en.checklistTitle}).fill(name);
   await adding.getByRole('button',{name:en.addChecklistButton}).click();
   await open.getByRole('textbox',{name:en.addItemPlaceholder}).press('Escape');
   await expect(checklistNamed(name)).toBeVisible();
   return release;
  };
  const saved=async()=>(await cardOf(request,board,card)).checklists;

  // B, not saved yet, dragged by its head above A: the move is saved once B is.
  const letB=await addHeld('B');
  const checklistMoved=page.waitForResponse(answer=>answer.request().method()==='PATCH'&&/\/checklists\/[^/]+$/.test(answer.url()));
  await checklistNamed('B').locator('.checklist-mark').dragTo(checklistNamed('A').locator('.checklist-head'),{targetPosition:{x:20,y:4}});
  await expect(open.locator('.checklist-title')).toHaveText(['B','A']);
  letB();
  expect((await checklistMoved).status()).toBe(200);
  await expect.poll(async()=>(await saved()).map(one=>one.name)).toEqual(['B','A']);
  // y dragged into C, not saved yet: it stays in A, as a move into it would fail if C's add did, while a later change
  // (A deleted) still went. Once C is saved, the same drag moves it.
  const letC=await addHeld('C');
  const handle=checklistNamed('A').locator('.item',{hasText:'y'}).locator('.item-handle');
  await handle.dragTo(checklistNamed('C').locator('.progress'));
  await expect(checklistNamed('A').locator('.item .item-name')).toHaveText(['x','y']);
  await expect(checklistNamed('C').locator('.item')).toHaveCount(0);
  const cSaved=page.waitForResponse(answer=>answer.request().method()==='POST'&&answer.url().endsWith(`/cards/${card}/checklists`));
  letC();
  expect((await cSaved).ok()).toBe(true);
  // The page has C's saved id once the add's answer is read, a moment after the response: a drag before it sends nothing.
  await expect(checklistNamed('C')).not.toHaveAttribute('data-checklist',/^pending-/);
  const itemMoved=page.waitForResponse(answer=>answer.request().method()==='PATCH'&&/\/items\/[^/]+$/.test(answer.url())&&answer.request().postData()?.includes('"checklist"')===true);
  await handle.dragTo(checklistNamed('C').locator('.progress'));
  expect((await itemMoved).status()).toBe(200);
  await expect(checklistNamed('C').locator('.item .item-name')).toHaveText(['y']);
  await expect.poll(async()=>(await saved()).map(one=>[one.name,one.items.map(item=>item.name)])).toEqual([['B',[]],['A',['x']],['C',['y']]]);
 } finally { await context.close(); }
});

test('a move dropped next to a checklist whose add is then refused is saved among the saved checklists, in the order the person made (#1903)',async({browser})=>{
 query(`update public.people set language='en' where id='${reviewer}'`);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Refused between',visibility:'private'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Brief'})).body.id as string;
  for(const name of ['X','Y','Z']) await call(request,'POST',`cards/${card}/checklists`,{name});
  await page.goto(`${frame}/c/${card}`);
  const inner=inside(page);
  const open=inner.getByRole('dialog',{name:'Brief'});
  const titles=open.locator('.checklist-title');
  const checklistNamed=(name:string)=>open.locator('.checklist',{has:inner.locator('.checklist-title',{hasText:new RegExp(`^${name}$`)})});
  await expect(titles).toHaveText(['X','Y','Z']);
  /** A checklist added on the page with the answer to its add held; the function returned lets it through, or refuses it. */
  const addHeld=async(name:string,refused=false)=>{
   let release=()=>{};
   const holding=new Promise<void>(resolve=>{ release=resolve; });
   await context.route(`**/plan/addon/api/cards/${card}/checklists`,async route=>{
    await holding;
    if(refused) await route.fulfill({status:500,json:{error:'failed'}}); else await route.continue();
   },{times:1});
   await open.getByRole('button',{name:en.checklist,exact:true}).click();
   const adding=open.getByRole('dialog',{name:en.addChecklist});
   await adding.getByRole('textbox',{name:en.checklistTitle}).fill(name);
   await adding.getByRole('button',{name:en.addChecklistButton}).click();
   await open.getByRole('textbox',{name:en.addItemPlaceholder}).press('Escape');
   await expect(checklistNamed(name)).toBeVisible();
   return release;
  };
  /** A checklist dragged by its head to stand before another, or after the last. */
  const dragBefore=async(name:string,other:string)=>checklistNamed(name).locator('.checklist-mark').dragTo(checklistNamed(other).locator('.checklist-head'),{targetPosition:{x:20,y:4}});
  const dragAfter=async(name:string,other:string)=>{
   const box=(await checklistNamed(other).boundingBox())!;
   await checklistNamed(name).locator('.checklist-mark').dragTo(checklistNamed(other),{targetPosition:{x:20,y:box.height-4}});
  };

  // D's add is answered first and saved; C's, queued behind it, is refused.
  const letD=await addHeld('D');
  const refuseC=await addHeld('C',true);
  await expect(titles).toHaveText(['X','Y','Z','D','C']);
  // Y after C, at the end: its neighbour before is C, then D.
  await dragAfter('Y','C');
  await expect(titles).toHaveText(['X','Z','D','C','Y']);
  await dragBefore('C','Z');
  await expect(titles).toHaveText(['X','C','Z','D','Y']);
  // D before Z, after C: its neighbours are C, then X, before it and Z after.
  await dragBefore('D','Z');
  await expect(titles).toHaveText(['X','C','D','Z','Y']);
  const cRefused=page.waitForResponse(answer=>answer.request().method()==='POST'&&answer.url().endsWith(`/cards/${card}/checklists`)&&answer.status()===500);
  letD();
  refuseC();
  await cRefused;
  // Without C, each move stands where it was dropped among the saved checklists, on the store and on the page read again.
  await expect.poll(async()=>(await cardOf(request,board,card)).checklists.map(one=>one.name),{timeout:15000}).toEqual(['X','D','Z','Y']);
  await expect(titles).toHaveText(['X','D','Z','Y']);
 } finally { await context.close(); }
});

// #1908: an item added on the page is there at once, and an item moved while its add waits may take it as a neighbour.
// Its add refused, and the move refused too, the moved item goes back to its checklist, and an item dropped after it
// stands among the saved items of the destination, not after a position from the checklist it left.
test('an item move refused puts the item back by its saved position, and an item dropped after it is saved among the saved items in the order the person made (#1908)',async({browser})=>{
 query(`update public.people set language='en' where id='${reviewer}'`);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Refused item move',visibility:'private'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Brief'})).body.id as string;
  const a=(await call(request,'POST',`cards/${card}/checklists`,{name:'A'})).body.made.id as string;
  const b=(await call(request,'POST',`cards/${card}/checklists`,{name:'B'})).body.made.id as string;
  const item=async(checklist:string,name:string)=>(await call(request,'POST',`checklists/${checklist}/items`,{name})).body.made.id as string;
  const m=await item(a,'m'), y=await item(b,'y');
  await item(b,'x');
  await item(a,'n');
  // B's saved items stand far apart, so an item dropped at B's end after m's refused move cannot land between x and y.
  // An add's answer names only the item it made: its position is read with the card.
  const xAt=(await cardOf(request,board,card)).checklists.find(one=>one.name==='B')!.items.find(one=>one.name==='x')!;
  expect((await call(request,'PATCH',`items/${y}`,{position:xAt.position+3*step})).status).toBe(200);
  await page.goto(`${frame}/c/${card}`);
  const inner=inside(page);
  const open=inner.getByRole('dialog',{name:'Brief'});
  const checklistNamed=(name:string)=>open.locator('.checklist',{has:inner.locator('.checklist-title',{hasText:new RegExp(`^${name}$`)})});
  const itemNamed=(checklist:string,name:string)=>checklistNamed(checklist).locator('.item',{has:inner.locator('.item-name',{hasText:new RegExp(`^${name}$`)})});
  const itemsOf=(checklist:string)=>checklistNamed(checklist).locator('.item .item-name').allTextContents();
  await expect(open.locator('.checklist-title')).toHaveText(['A','B']);
  await expect.poll(()=>itemsOf('B')).toEqual(['x','y']);
  // P typed in B's composer, its add held and refused; m dragged just before it, its move held and refused; n dropped at B's end.
  let releaseAdd=()=>{}, releaseMove=()=>{};
  const addHeld=new Promise<void>(resolve=>{ releaseAdd=resolve; });
  const moveHeld=new Promise<void>(resolve=>{ releaseMove=resolve; });
  await context.route(`**/plan/addon/api/checklists/${b}/items`,async route=>{ await addHeld; await route.fulfill({status:500,json:{error:'failed'}}); });
  await context.route(`**/plan/addon/api/items/${m}`,async route=>{ await moveHeld; await route.fulfill({status:500,json:{error:'failed'}}); });
  await checklistNamed('B').getByRole('button',{name:en.addItem,exact:true}).click();
  await checklistNamed('B').getByRole('textbox',{name:en.addItemPlaceholder}).fill('P');
  await checklistNamed('B').getByRole('textbox',{name:en.addItemPlaceholder}).press('Enter');
  await expect.poll(()=>itemsOf('B')).toEqual(['x','y','P']);
  await checklistNamed('B').getByRole('textbox',{name:en.addItemPlaceholder}).press('Escape');
  const yBox=(await itemNamed('B','y').boundingBox())!;
  await itemNamed('A','m').locator('.item-handle').dragTo(itemNamed('B','y'),{targetPosition:{x:20,y:yBox.height-4}});
  await expect.poll(()=>itemsOf('B')).toEqual(['x','y','m','P']);
  await itemNamed('A','n').locator('.item-handle').dragTo(checklistNamed('B').locator('.progress'));
  await expect.poll(()=>itemsOf('B')).toEqual(['x','y','m','P','n']);
  // Both refused: m goes back to A, and n stands after y, B's saved item, not after m's old position in A.
  releaseAdd(); releaseMove();
  await expect.poll(async()=>(await cardOf(request,board,card)).checklists.map(one=>[one.name,one.items.map(item=>item.name)]),{timeout:15000})
   .toEqual([['A',['m']],['B',['x','y','n']]]);
  await expect.poll(()=>itemsOf('A')).toEqual(['m']);
  await expect.poll(()=>itemsOf('B')).toEqual(['x','y','n']);
 } finally { await context.close(); }
});

test('one person\'s checklist changes appear on another\'s open card and card front within a second, without a reload (#1374)',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 const request=one.page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Checklists live'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Brief'})).body.id as string;
  expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  await other.page.goto(`${frame}/c/${card}`);
  const theirs=inside(other.page);
  const open=theirs.getByRole('dialog',{name:'Brief'});
  await expect(open).toBeVisible();
  await expect(theirs.locator('#live')).toHaveAttribute('data-live','open');
  // A mark on the page inside the frame: it is still there at the end, so the page was never loaded again.
  await theirs.locator('body').evaluate(()=>{ (window as unknown as {kept:boolean}).kept=true; });
  // Nor was the board read again: each change is drawn from its own event.
  let reads=0;
  other.page.on('request',asked=>{ if(asked.method()==='GET'&&new URL(asked.url()).pathname.endsWith(`/api/boards/${board}`)) reads++; });
  const checklist=(await call(request,'POST',`cards/${card}/checklists`,{name:'Steps'})).body.made.id as string;
  const first=(await call(request,'POST',`checklists/${checklist}/items`,{name:'First'})).body.made.id as string;
  const second=(await call(request,'POST',`checklists/${checklist}/items`,{name:'Second'})).body.made.id as string;
  await expect(open.locator('.checklists').getByRole('checkbox')).toHaveCount(2,{timeout:1000});
  await call(request,'PATCH',`items/${second}`,{checked:true});
  await expect(open.getByRole('checkbox',{name:'Second'})).toBeChecked({timeout:1000});
  await expect(theirs.locator(`#canvas [data-card="${card}"] .checklist-badge`)).toHaveAttribute('aria-label',fill(en.checklistBadge,'1','2'),{timeout:1000});
  await call(request,'PATCH',`items/${second}`,{position:2**46});
  await call(request,'PATCH',`items/${first}`,{name:'First draft'});
  await call(request,'PATCH',`items/${first}`,{member:reviewer});
  await expect(open.locator('.item .item-name')).toHaveText(['Second','First draft'],{timeout:1000});
  await expect(open.getByRole('button',{name:fill(en.itemMemberIs,'First draft','مراجع')})).toBeVisible({timeout:1000});
  // Turned into a card: the item leaves the checklist, and the card is on the list, with the item's member.
  const made=(await call(request,'POST',`items/${first}/card`)).body.made.id as string;
  await expect(open.locator('.checklists').getByRole('checkbox')).toHaveCount(1,{timeout:1000});
  await expect(theirs.locator(`#canvas [data-card="${made}"]`)).toHaveText('First draft',{timeout:1000});
  await call(request,'DELETE',`checklists/${checklist}`);
  await expect(open.locator('.checklist')).toHaveCount(0,{timeout:1000});
  await expect(theirs.locator(`#canvas [data-card="${card}"] .checklist-badge`)).toHaveCount(0);
  expect(await theirs.locator('body').evaluate(()=>(window as unknown as {kept?:boolean}).kept)).toBe(true);
  expect(reads).toBe(0);
 } finally { await Promise.all([one.context.close(),other.context.close()]); }
});
