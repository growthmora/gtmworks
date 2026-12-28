import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Page } from '@playwright/test';
import { signIn } from './sign-in';
import search from '../lib/messages/areas/command-search.en.json';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { shortcuts as shortcutRows } from '../addons/plan-board/shortcuts.mjs';

// #1391 (spec #1365 story 77): the Plan board's keyboard shortcuts, among them undo (Z), redo (Shift+Z) and repeat (R),
// read from the activity record. First at the Add-on's HTTP interface through gtmworks's gate (each an activity entry,
// marked as an undo or a redo and naming the act it reverses), then as a person sees it in the browser, in English: every
// shortcut does what it says, and the shortcuts list opens with ? and names every one.
const reviewer='20000000-0000-0000-0000-000000000003', manager='20000000-0000-0000-0000-000000000002';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const catalogues=cataloguesOf('addons/plan-board/messages');
const en=catalogues.en;
const query=(sql:string)=>laneRunAsync(sql);
/** One value read from the lane's database. */
const cell=(sql:string)=>laneRunAsync(sql);

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext({viewport:{width:1280,height:900},permissions:['clipboard-read','clipboard-write']});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
type Entry={id:number,kind:string,card:string|null,before:Record<string,unknown>|null,after:Record<string,unknown>|null,undo:string|null,reverses:number|null};
type Card={id:string,name:string,list:string,labels:string[],members:string[],voters:string[],watching?:boolean,due:string|null,reminder:number|null,complete?:boolean,attachments?:{url:string}[],cover?:{colour:string|null}|null};
type Read={lastChange:number,lists:{id:string,name:string,cards:Card[]}[],archivedCards:Card[],labels:{id:string,name:string,colour:string}[]};
const contents=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}`)).body as Read;
const activity=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/activity`)).body as Entry[];
const cardIn=(read:Read,id:string)=>read.lists.flatMap(list=>list.cards.map(card=>({...card,listName:list.name}))).find(card=>card.id===id);

// A list of a year is archived or moved in one press: that act is more entries than are read at once.
test('Z takes back an act on every card of a list of hundreds, and then the act before it',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Undo a long list'})).body.id as string;
  const long=(await call(request,'POST',`boards/${board}/lists`,{name:'Long'})).body.id as string;
  const card=(await call(request,'POST',`lists/${long}/cards`,{name:'Card 0'})).body.id as string;
  await query(`insert into plan_board.cards(company_id,board_id,list_id,name,position,created_by) select company_id,board_id,list_id,'Card '||n,position+n*1024,created_by from plan_board.cards,generate_series(1,509) n where id='${card}'`);
  const since=(await contents(request,board)).lastChange;
  await call(request,'PATCH',`cards/${card}`,{name:'Card renamed'});
  expect((await call(request,'POST',`lists/${long}/archive-cards`,{which:'all'})).body.cards).toHaveLength(510);
  const undo=()=>call(request,'POST',`boards/${board}/undo`,{since});
  expect(await undo()).toEqual({status:200,body:{act:'undo',entries:510}});
  expect((await contents(request,board)).lists[0].cards).toHaveLength(510);
  expect(await undo()).toEqual({status:200,body:{act:'undo',entries:1}});
  expect(cardIn(await contents(request,board),card)?.name).toBe('Card 0');
  expect(await undo()).toEqual({status:409,body:{error:'nothingToUndo'}});
 } finally { await context.close(); }
});

test('through the gate, Z undoes a person\'s last act, Shift+Z makes it again and R repeats it on another card, each an activity entry (#1391)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const other=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  const board=(await call(request,'POST','boards',{name:'Undo'})).body.id as string;
  const elsewhere=(await call(request,'POST','boards',{name:'Undo elsewhere'})).body.id as string;
  const since=(await contents(request,board)).lastChange;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const doing=(await call(request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
  const one=(await call(request,'POST',`lists/${ideas}/cards`,{name:'One'})).body.id as string;
  const two=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Two'})).body.id as string;
  const three=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Three'})).body.id as string;
  const away=(await call(request,'POST',`lists/${(await call(request,'POST',`boards/${elsewhere}/lists`,{name:'There'})).body.id}/cards`,{name:'Away'})).body.id as string;
  const [green]=(await contents(request,board)).labels;
  const undo=()=>call(request,'POST',`boards/${board}/undo`,{since});
  const redo=()=>call(request,'POST',`boards/${board}/redo`,{since});

  // Nothing of the person's undone yet: making lists and cards is not undone, so there is nothing to undo or redo.
  expect(await undo()).toEqual({status:409,body:{error:'nothingToUndo'}});
  expect(await redo()).toEqual({status:409,body:{error:'nothingToRedo'}});
  // Refused: no page's first change, a card of another board to repeat on, and a person who only reads the board.
  expect(await call(request,'POST',`boards/${board}/undo`,{})).toEqual({status:400,body:{error:'sinceInvalid'}});
  expect((await call(request,'POST',`boards/${board}/repeat`,{since,card:away})).status).toBe(400);
  expect(await call(viewer.page.request,'POST',`boards/${board}/undo`,{since})).toEqual({status:403,body:{error:'readOnly'}});

  await call(request,'PATCH',`cards/${one}`,{name:'One renamed'});
  await call(request,'POST',`cards/${one}/labels`,{label:green.id});
  await call(request,'PATCH',`cards/${one}`,{list:doing,position:5});
  // Z: the move, then the label, each undone in turn, its entries marked as an undo naming the act they reverse.
  expect(await undo()).toEqual({status:200,body:{act:'undo',entries:1}});
  expect(cardIn(await contents(request,board),one)?.list).toBe(ideas);
  const moved=(await activity(request,board)).find(entry=>entry.kind==='card.moved'&&entry.undo===null);
  expect((await activity(request,board))[0]).toMatchObject({kind:'card.moved',card:one,before:{list:doing},after:{list:ideas},undo:'undo',reverses:moved?.id});
  expect((await undo()).body.act).toBe('undo');
  expect(cardIn(await contents(request,board),one)?.labels).toEqual([]);
  const [labelUndone]=await activity(request,board);
  // Shift+Z: the label put back, as a redo naming the undo it reverses; Z again takes it off again.
  expect(await redo()).toEqual({status:200,body:{act:'redo',entries:1}});
  expect(cardIn(await contents(request,board),one)?.labels).toEqual([green.id]);
  const [redone]=await activity(request,board);
  expect(redone).toMatchObject({kind:'card.label_added',undo:'redo',reverses:labelUndone.id});
  expect((await undo()).body.act).toBe('undo');
  expect((await activity(request,board))[0]).toMatchObject({kind:'card.label_removed',undo:'undo',reverses:redone.id});
  // The rename undone, then nothing left to undo; Shift+Z makes the newest undo again, the rename.
  expect((await undo()).body.act).toBe('undo');
  expect(cardIn(await contents(request,board),one)?.name).toBe('One');
  expect(await undo()).toEqual({status:409,body:{error:'nothingToUndo'}});
  expect((await redo()).body.act).toBe('redo');
  expect(cardIn(await contents(request,board),one)?.name).toBe('One renamed');
  // A new act of the person's leaves nothing to redo, one Z does not undo too (a card added).
  await call(request,'POST',`cards/${one}/labels`,{label:green.id});
  expect(await redo()).toEqual({status:409,body:{error:'nothingToRedo'}});
  expect((await undo()).body.act).toBe('undo');
  await call(request,'POST',`lists/${ideas}/cards`,{name:'Five'});
  expect(await redo()).toEqual({status:409,body:{error:'nothingToRedo'}});
  await call(request,'POST',`cards/${one}/labels`,{label:green.id});
  // Another person's acts are their own: Z undoes the person's, never theirs.
  expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  await call(other.page.request,'PATCH',`cards/${two}`,{name:'Two by Manager'});
  expect((await undo()).body.act).toBe('undo');
  expect(cardIn(await contents(request,board),two)?.name).toBe('Two by Manager');
  expect(cardIn(await contents(request,board),one)?.labels).toEqual([]);
  // A title the person gave that someone changed since is theirs: Z passes over it, to the act before, rather than
  // write over it.
  await call(request,'POST',`cards/${three}/labels`,{label:green.id});
  await call(request,'PATCH',`cards/${three}`,{name:'Three by Reviewer'});
  await call(other.page.request,'PATCH',`cards/${three}`,{name:'Three by Manager'});
  expect((await undo()).body.act).toBe('undo');
  expect(cardIn(await contents(request,board),three)).toMatchObject({name:'Three by Manager',labels:[]});

  // R: the newest act done again to another card, as an act of its own (unmarked), which Z undoes in turn.
  await call(request,'POST',`cards/${one}/labels`,{label:green.id});
  expect(await call(request,'POST',`boards/${board}/repeat`,{since,card:two})).toEqual({status:200,body:{act:'repeat',entries:1}});
  expect(cardIn(await contents(request,board),two)?.labels).toEqual([green.id]);
  expect((await activity(request,board))[0]).toMatchObject({kind:'card.label_added',card:two,undo:null,reverses:null});
  // The card has it already: nothing to repeat, and no older act in its place.
  expect(await call(request,'POST',`boards/${board}/repeat`,{since,card:two})).toEqual({status:409,body:{error:'nothingToRepeat'}});
  // A newer act R does not repeat (a rename) is the last act: nothing to repeat, never the label before it.
  await call(request,'PATCH',`cards/${one}`,{name:'One, once more'});
  expect(await call(request,'POST',`boards/${board}/repeat`,{since,card:three})).toEqual({status:409,body:{error:'nothingToRepeat'}});
  expect(cardIn(await contents(request,board),three)?.labels).toEqual([]);
  expect((await undo()).body).toEqual({act:'undo',entries:1});
  // The dates popover's save is one act: repeated on another card whole, and undone whole.
  await call(request,'PATCH',`cards/${one}`,{dates:{start:null,due:'2027-04-01T09:00:00.000Z',repeat:null,reminder:15}});
  expect((await call(request,'POST',`boards/${board}/repeat`,{since,card:two})).body).toEqual({act:'repeat',entries:2});
  expect(cardIn(await contents(request,board),two)).toMatchObject({due:'2027-04-01T09:00:00.000Z',reminder:15});
  expect((await undo()).body).toEqual({act:'undo',entries:2});
  expect(cardIn(await contents(request,board),two)).toMatchObject({due:null,reminder:null});
  // A move repeated goes to the end of the same list; archiving, watching and voting are undone too.
  await call(request,'PATCH',`cards/${one}`,{list:doing,position:1});
  expect((await call(request,'POST',`boards/${board}/repeat`,{since,card:two})).status).toBe(200);
  expect((await contents(request,board)).lists[1].cards.map(card=>card.name)).toEqual(['One renamed','Two by Manager']);
  await call(request,'PATCH',`cards/${two}`,{archived:true});
  expect((await undo()).body.act).toBe('undo');
  expect(cardIn(await contents(request,board),two)).toBeDefined();
  await call(request,'PUT',`cards/${two}/vote`);
  await call(request,'PUT',`cards/${two}/watch`,{watching:true});
  expect((await undo()).body.act).toBe('undo');
  expect((await undo()).body.act).toBe('undo');
  expect(cardIn(await contents(request,board),two)).toMatchObject({voters:[],watching:false});
  // A move repeated on a card already in that list but not last puts it last; already last, there is nothing to repeat.
  await call(request,'POST',`lists/${doing}/cards`,{name:'Four'});
  await call(request,'PATCH',`cards/${one}`,{list:ideas,position:1});
  await call(request,'PATCH',`cards/${one}`,{list:doing,position:0.25});
  expect((await contents(request,board)).lists[1].cards.map(card=>card.name)).toEqual(['One renamed','Two by Manager','Four']);
  expect((await call(request,'POST',`boards/${board}/repeat`,{since,card:two})).status).toBe(200);
  expect((await contents(request,board)).lists[1].cards.map(card=>card.name)).toEqual(['One renamed','Four','Two by Manager']);
  expect(await call(request,'POST',`boards/${board}/repeat`,{since,card:two})).toEqual({status:409,body:{error:'nothingToRepeat'}});
  // A repeat taken off goes back to the zone it was set in, and a due date changed gives back the card's being done.
  await call(request,'PATCH',`cards/${three}`,{dates:{start:null,due:'2027-05-03T09:00:00.000Z',repeat:'weekly',reminder:null,zone:'America/New_York'}});
  await call(request,'PATCH',`cards/${three}`,{dates:{start:null,due:'2027-05-03T09:00:00.000Z',repeat:null,reminder:null}});
  expect((await undo()).body.act).toBe('undo');
  expect(await cell(`select repeat||' '||repeat_zone from plan_board.cards where id='${three}'`)).toBe('weekly America/New_York');
  // R gives another card a repeat in the zone it was set in, as its entry recorded it, though someone has taken it off
  // the first card since.
  await call(request,'PATCH',`cards/${one}`,{dates:{start:null,due:'2027-05-10T09:00:00.000Z',repeat:'weekly',reminder:null,zone:'America/New_York'}});
  await call(other.page.request,'PATCH',`cards/${one}`,{dates:{start:null,due:'2027-05-10T09:00:00.000Z',repeat:null,reminder:null}});
  expect((await call(request,'POST',`boards/${board}/repeat`,{since,card:two})).status).toBe(200);
  expect(await cell(`select repeat||' '||repeat_zone from plan_board.cards where id='${two}'`)).toBe('weekly America/New_York');
  await call(request,'PATCH',`cards/${three}`,{dates:{start:null,due:'2027-05-03T09:00:00.000Z',repeat:null,reminder:null}});
  await call(request,'PATCH',`cards/${three}`,{complete:true,due:'2027-05-03T09:00:00.000Z'});
  await call(request,'PATCH',`cards/${three}`,{dates:{start:null,due:'2027-06-01T09:00:00.000Z',repeat:null,reminder:null}});
  expect(cardIn(await contents(request,board),three)?.complete).toBe(false);
  expect((await undo()).body.act).toBe('undo');
  expect(cardIn(await contents(request,board),three)).toMatchObject({due:'2027-05-03T09:00:00.000Z',complete:true});
  // A move to a private board takes off the members who do not read it; undone, those who read this board are back,
  // on the card and on its checklist items.
  const hidden=(await call(request,'POST','boards',{name:'Undo private',visibility:'private'})).body.id as string;
  const hiddenList=(await call(request,'POST',`boards/${hidden}/lists`,{name:'Inside'})).body.id as string;
  expect((await call(request,'POST',`cards/${three}/members`,{person:manager})).body.members).toEqual([manager]);
  const steps=(await call(request,'POST',`cards/${three}/checklists`,{name:'Steps'})).body.made.id as string;
  const item=(await call(request,'POST',`checklists/${steps}/items`,{name:'Draft'})).body.made.id as string;
  expect((await call(request,'PATCH',`items/${item}`,{member:manager})).status).toBe(200);
  await call(request,'PATCH',`cards/${three}`,{board:hidden,list:hiddenList,position:1});
  expect(await cell(`select count(*) from plan_board.card_members where card_id='${three}' and person_id='${manager}'`)).toBe('0');
  expect((await undo()).body.act).toBe('undo');
  expect(cardIn(await contents(request,board),three)?.members).toEqual([manager]);
  expect(await cell(`select person_id from plan_board.checklist_items where id='${item}'`)).toBe(manager);
  // Made again, the move takes them off once more; undone again, they are back once more.
  expect((await redo()).body.act).toBe('redo');
  expect(await cell(`select count(*) from plan_board.card_members where card_id='${three}' and person_id='${manager}'`)).toBe('0');
  expect(await cell(`select coalesce(person_id::text,'none') from plan_board.checklist_items where id='${item}'`)).toBe('none');
  expect((await undo()).body.act).toBe('undo');
  expect(cardIn(await contents(request,board),three)?.members).toEqual([manager]);
  expect(await cell(`select person_id from plan_board.checklist_items where id='${item}'`)).toBe(manager);
  // Someone who no longer reads the board when the move is undone is not put back, on the card or its items.
  expect((await redo()).body.act).toBe('redo');
  expect((await call(request,'PATCH',`boards/${board}`,{visibility:'private'})).status).toBe(200);
  expect((await call(request,'DELETE',`boards/${board}/members/${manager}`)).status).toBe(200);
  expect((await undo()).body.act).toBe('undo');
  expect(cardIn(await contents(request,board),three)?.members).toEqual([]);
  expect(await cell(`select coalesce(person_id::text,'none') from plan_board.checklist_items where id='${item}'`)).toBe('none');
  expect((await call(request,'PATCH',`boards/${board}`,{visibility:'company'})).status).toBe(200);
  expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  // Acts made before the page's first read are not the page's to undo.
  const later=(await contents(request,board)).lastChange;
  expect(await call(request,'POST',`boards/${board}/undo`,{since:later})).toEqual({status:409,body:{error:'nothingToUndo'}});
  // A cover of an image deleted since is not put back: the act is passed over, never an error.
  await call(request,'PUT',`cards/${two}/cover`,{colour:'teal'});
  await query(`update plan_board.activity set before='{"cover":{"attachment":"70000000-0000-4000-8000-00000000dead","colour":null,"size":"half"}}' where id=(select max(id) from plan_board.activity where card_id='${two}' and kind='card.cover_changed')`);
  expect(await call(request,'POST',`boards/${board}/undo`,{since:later})).toEqual({status:409,body:{error:'nothingToUndo'}});
 } finally { await Promise.all([context.close(),other.context.close(),viewer.context.close()]); }
});

test('through the gate, Z puts a Plan card back into the slot its own move spread the list out of (#1838)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Undo a spread'})).body.id as string;
  // The manager is on the board before the page's first read, so their card added later is an act of their own, not the
  // reviewer's (which would end the redo).
  expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  const since=(await contents(request,board)).lastChange;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const add=async(name:string,position:number)=>(await call(request,'POST',`lists/${ideas}/cards`,{name,position})).body as Card;
  const b=await add('B',100), a=await add('A',101), c=await add('C',110);
  await add('D',500);
  await add('E',501.5);
  const cards=async()=>(await contents(request,board)).lists[0].cards as Array<Card&{position:number}>;
  const order=async()=>(await cards()).map(one=>one.name);
  const at=async(name:string)=>(await cards()).find(one=>one.name===name)?.position as number;
  expect(await order()).toEqual(['B','A','C','D','E']);
  // A dropped into the gap between D and E: too narrow for it, so the move spreads the list out and renumbers every card,
  // the number A stood at among them.
  const moved=(await call(request,'PATCH',`cards/${a.id}`,{position:500.75})).body;
  expect(moved.spreadOut).toBeDefined();
  expect(await order()).toEqual(['B','C','D','A','E']);
  // The move's entry keeps the cards A stood between, so its undo can find that place again.
  const entry=(await activity(request,board)).find(one=>one.kind==='card.moved'&&one.card===a.id);
  expect(entry?.before).toMatchObject({list:ideas,position:101,previous:b?.id,next:c?.id});
  // Z: A is back between B and C, not beside them; Shift+Z puts it back where it was moved, and Z again in its slot.
  expect((await call(request,'POST',`boards/${board}/undo`,{since})).body).toEqual({act:'undo',entries:1});
  expect(await order()).toEqual(['B','A','C','D','E']);
  expect((await call(request,'POST',`boards/${board}/redo`,{since})).body).toEqual({act:'redo',entries:1});
  expect(await order()).toEqual(['B','C','D','A','E']);
  expect((await call(request,'POST',`boards/${board}/undo`,{since})).body).toEqual({act:'undo',entries:1});
  expect(await order()).toEqual(['B','A','C','D','E']);
  // A move to a place between D and E that is not their middle, undone, then another person's card added between that
  // place and the middle: Shift+Z puts A back at the place it was moved to, before F, not at the middle D and E make now.
  const middle=(await at('D')+await at('E'))/2, put=(await call(request,'PATCH',`cards/${a.id}`,{position:middle-1000})).body;
  expect(put.spreadOut).toBeUndefined();
  expect(await order()).toEqual(['B','C','D','A','E']);
  expect((await call(request,'POST',`boards/${board}/undo`,{since})).body).toEqual({act:'undo',entries:1});
  expect(await order()).toEqual(['B','A','C','D','E']);
  expect((await call(other.page.request,'POST',`lists/${ideas}/cards`,{name:'F',position:middle-500})).status).toBe(201);
  expect((await call(request,'POST',`boards/${board}/redo`,{since})).body).toEqual({act:'redo',entries:1});
  expect(await order()).toEqual(['B','C','D','A','F','E']);
 } finally { await Promise.all([context.close(),other.context.close()]); }
});

const inside=(page:Page)=>page.frameLocator('iframe');
const frontOf=(board:FrameLocator,id:string)=>board.locator(`#canvas li.card[data-card="${id}"]`);

test('through the gate, Z takes back the person\'s own act alone: never what their rule did, nor over what someone changed since (#4179)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const other=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(request,'POST','boards',{name:'Undo together'})).body.id as string;
  expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  const list=async(name:string)=>(await call(request,'POST',`boards/${board}/lists`,{name})).body.id as string;
  const [ideas,doing,done]=[await list('Ideas'),await list('Doing'),await list('Done')];
  const post=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Post'})).body.id as string;
  const [green]=(await contents(request,board)).labels;
  const now=async()=>cardIn(await contents(request,board),post);
  const day=(days:number)=>new Date(Date.UTC(new Date().getUTCFullYear()+1,2,days,9)).toISOString();
  const dated=(by:APIRequestContext,due:string,seen:string|null)=>call(by,'PATCH',`cards/${post}`,{dates:{start:null,due,repeat:null,reminder:null},due:seen});
  const undo=(since:number)=>call(request,'POST',`boards/${board}/undo`,{since});
  const nothing={status:409,body:{error:'nothingToUndo'}};
  const since=(await contents(request,board)).lastChange;

  // A date the person set that someone moved since is theirs; the person's own change over it is undone to it.
  await dated(request,day(5),null);
  await dated(other.page.request,day(9),day(5));
  expect(await undo(since)).toEqual(nothing);
  expect((await now())?.due).toBe(day(9));
  await dated(request,day(12),day(9));
  expect((await undo(since)).body.act).toBe('undo');
  expect((await now())?.due).toBe(day(9));

  // A card the person moved that someone moved on since stays where they put it; so does a cover changed since.
  await call(request,'PATCH',`cards/${post}`,{list:doing,position:500});
  await call(other.page.request,'PATCH',`cards/${post}`,{list:done,position:500});
  await call(request,'PUT',`cards/${post}/cover`,{colour:'red'});
  await call(other.page.request,'PUT',`cards/${post}/cover`,{colour:'blue'});
  expect(await undo(since)).toEqual(nothing);
  expect(await now()).toMatchObject({listName:'Done',due:day(9),cover:{colour:'blue'}});

  // A rule runs as the person who made it: what it does to someone else's card is not that person's last act.
  expect((await call(request,'POST',`boards/${board}/rules`,{name:'Label new cards',trigger:{kind:'card',event:'created',list:doing,by:'anyone'},actions:[{do:'label',label:green.id}]})).status).toBe(201);
  const later=(await contents(request,board)).lastChange;
  await call(request,'PATCH',`cards/${post}`,{name:'Post renamed'});
  const theirs=(await call(other.page.request,'POST',`lists/${doing}/cards`,{name:'Theirs'})).body.id as string;
  await expect.poll(async()=>cardIn(await contents(request,board),theirs)?.labels,{timeout:15000}).toEqual([green.id]);
  expect((await undo(later)).body.act).toBe('undo');
  expect((await now())?.name).toBe('Post');
  expect(cardIn(await contents(request,board),theirs)?.labels).toEqual([green.id]);
 } finally { await Promise.all([context.close(),other.context.close()]); }
});

test(`a Member uses every keyboard shortcut of a board, undoes, makes again and repeats with Z, Shift+Z and R, and opens the shortcuts list with ? (#1391)`,async({browser})=>{
 test.setTimeout(300_000);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:`Keys en`})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const doing=(await call(request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
  const ids:Record<string,string>={};
  for(const name of ['One','Two','Three']) ids[name]=(await call(request,'POST',`lists/${ideas}/cards`,{name})).body.id;
  const [green,yellow]=(await contents(request,board)).labels;
  const other={name:`Elsewhere en ${Date.now()}`,id:''};
  other.id=(await call(request,'POST','boards',{name:other.name})).body.id;
  const read=()=>contents(request,board);
  const card=async(name:string)=>cardIn(await read(),ids[name]);
  /** A key pressed on another keyboard: what it writes and where it is, sent to what has the focus. */
  const azerty=(key:string,code:string,shiftKey=false)=>inner.locator('body').evaluate((_,[key,code,shiftKey])=>(document.activeElement??document).dispatchEvent(new KeyboardEvent('keydown',{key:key as string,code:code as string,shiftKey:Boolean(shiftKey),bubbles:true,cancelable:true})),[key,code,shiftKey] as const);
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  const status=inner.locator('#status');
  const one=frontOf(inner,ids.One), two=frontOf(inner,ids.Two), three=frontOf(inner,ids.Three);
  await expect(one).toBeVisible();

  // ? opens the list of every shortcut, and ? or Escape closes it.
  await one.focus();
  await page.keyboard.press('?');
  const list=inner.getByRole('dialog',{name:en.shortcutsTitle});
  await expect(list).toBeVisible();
  // The reading's shortcuts, in its order, the board's filter's and search's F, /, Q and X among them (#1877), each
  // with its keys, and what it does where its title and keys do not say it (#2362, #4460).
  const rows=shortcutRows.map(row=>({title:en[row.title],keys:row.keys.map(key=>key==='@click'?en.keyClick:key),said:row.said?[en[row.said]]:[]}));
  await expect(list.locator('.sc-row')).toHaveCount(rows.length);
  for(const [index,row] of rows.entries()) {
   const said=list.locator('.sc-row').nth(index);
   await expect(said.locator('h3')).toHaveText(row.title);
   await expect(said.locator('kbd')).toHaveText(row.keys);
   await expect(said.locator('p')).toHaveText(row.said);
  }
  // The dialog names every shortcut the old list named, from a list of its own (#2362), so a row lost from the
  // renderer's data fails here too; the 1-9 label keys keep the help they had.
  const required=['scBulkTitle','scNavigateCardsTitle','scCardBacksTitle','scCopyCardTitle','scMoveCardTitle','scPasteTextTitle',
   'scBoardMenuTitle','scBoardsMenuTitle','scSearchTitle','scArchiveTitle','scDueTitle','scChecklistTitle','scQuickEditTitle',
   'scEscapeTitle','scSaveTextTitle','scOpenCardTitle','scFilterTitle','scLabelTitle','scLabelNamesTitle','scLabelNumberTitle',
   'scMembersTitle','scNewCardTitle','scMoveBesideTitle','scMyCardsTitle','scWatchTitle','scAssignSelfTitle','scTitleTitle',
   'scVoteTitle','scClearFiltersTitle','scShortcutsTitle','scMentionTitle','scUndoTitle','scScrollTitle'];
  for(const key of required) await expect(list.getByRole('heading',{name:en[key],exact:true})).toBeVisible();
  await page.screenshot({path:test.info().outputPath(`plan-board-shortcuts-en.png`)});
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();

  // J and K go down and up the list, as the arrows do.
  await one.focus();
  await page.keyboard.press('j');
  await expect(two).toBeFocused();
  await page.keyboard.press('k');
  await expect(one).toBeFocused();
  // 1 and 2 put the board's green and yellow labels on the card; 1 again takes the green off. A change of the person's
  // own that Z undoes offers to undo it.
  expect([green.colour,yellow.colour]).toEqual(['green','yellow']);
  await page.keyboard.press('1');
  const flag=inner.locator('.undo-flag');
  await expect(flag).toBeVisible();
  await expect(flag).toContainText(en.pressZToUndo);
  await expect(flag.getByRole('button',{name:en.undo})).toBeVisible();
  await page.keyboard.press('2');
  await expect.poll(async()=>(await card('One'))?.labels).toEqual([green.id,yellow.id]);
  await page.keyboard.press('1');
  await expect.poll(async()=>(await card('One'))?.labels).toEqual([yellow.id]);
  // Z undoes the last change (the label taken off), Shift+Z makes it again, each said on the page.
  await page.keyboard.press('z');
  await expect(status).toHaveText(en.undone);
  await expect.poll(async()=>(await card('One'))?.labels).toEqual([green.id,yellow.id]);
  // The undo is never offered to undo, and the notice for the act it undid is gone.
  await expect(flag).toBeHidden();
  await expect(one.locator('.label-bar')).toHaveCount(2);
  await page.keyboard.press('Shift+Z');
  await expect(status).toHaveText(en.redone);
  await expect.poll(async()=>(await card('One'))?.labels).toEqual([yellow.id]);
  await expect(one.locator('.label-bar')).toHaveCount(1);
  // With Ctrl as in any other program (#5296): Ctrl+Z undoes, Ctrl+Shift+Z makes it again.
  await page.keyboard.press('Control+z');
  await expect(status).toHaveText(en.undone);
  await expect.poll(async()=>(await card('One'))?.labels).toEqual([green.id,yellow.id]);
  await page.keyboard.press('Control+Shift+Z');
  await expect(status).toHaveText(en.redone);
  await expect.poll(async()=>(await card('One'))?.labels).toEqual([yellow.id]);
  // R does the last change again on another card: the second label taken off One and put back, then R on Two puts it
  // there too; pressed again, Two has it already and there is nothing to repeat.
  await one.focus();
  await page.keyboard.press('2');
  await expect.poll(async()=>(await card('One'))?.labels).toEqual([]);
  await page.keyboard.press('2');
  await expect.poll(async()=>(await card('One'))?.labels).toEqual([yellow.id]);
  await two.focus();
  await page.keyboard.press('r');
  await expect(status).toHaveText(en.repeated);
  await expect.poll(async()=>(await card('Two'))?.labels).toEqual([yellow.id]);
  await expect(two.locator('.label-bar')).toHaveCount(1);
  await page.keyboard.press('r');
  await expect(status).toHaveText(en.nothingToRepeat);
  // `.` moves the card to the end of the list on its right and `,` on its left; with Shift, `>` and `<`, to its top. The
  // list after Ideas is on its right.
  const [after,before,afterTop,beforeTop]=['.',',','>','<'];
  await page.keyboard.press(after);
  await expect.poll(async()=>(await card('Two'))?.listName).toBe('Doing');
  const doingBox=await inner.locator(`[data-list="${doing}"]`).boundingBox(), ideasBox=await inner.locator(`[data-list="${ideas}"]`).boundingBox();
  if(!doingBox||!ideasBox) throw new Error('A list has no box on the page.');
  expect(doingBox.x).toBeGreaterThan(ideasBox.x);
  await expect(two).toBeFocused();
  await page.keyboard.press(before);
  await expect.poll(async()=>(await read()).lists[0].cards.map(one=>one.name)).toEqual(['One','Three','Two']);
  await three.focus();
  await page.keyboard.press(after);
  await expect.poll(async()=>(await card('Three'))?.listName).toBe('Doing');
  await two.focus();
  await page.keyboard.press(afterTop);
  await expect.poll(async()=>(await read()).lists[1].cards.map(one=>one.name)).toEqual(['Two','Three']);
  await page.keyboard.press(beforeTop);
  await expect.poll(async()=>(await read()).lists[0].cards.map(one=>one.name)).toEqual(['Two','One']);
  // S watches the card, and again stops.
  await three.focus();
  await page.keyboard.press('s');
  await expect.poll(async()=>(await card('Three'))?.watching).toBe(true);
  await page.keyboard.press('s');
  await expect.poll(async()=>(await card('Three'))?.watching).toBe(false);
  // V votes for the card, and takes the vote back.
  await three.focus();
  await page.keyboard.press('v');
  await expect.poll(async()=>(await card('Three'))?.voters).toEqual([reviewer]);
  await page.keyboard.press('v');
  await expect.poll(async()=>(await card('Three'))?.voters).toEqual([]);
  // D, L and M open the card with its dates, labels and members; T with its title to type over.
  const opened=inner.locator('.card-window');
  for(const [key,name] of [['d',en.dates],['l',en.labels],['m',en.members]] as const) {
   await three.focus();
   await page.keyboard.press(key);
   await expect(opened.getByRole('dialog',{name})).toBeVisible();
   await page.keyboard.press('Escape');
   await expect(opened.getByRole('dialog',{name})).toBeHidden();
   await page.keyboard.press('Escape');
   await expect(opened).toBeHidden();
  }
  await three.focus();
  await page.keyboard.press('t');
  await expect(opened.getByRole('textbox',{name:en.cardTitle})).toBeFocused();
  await page.keyboard.type('Third');
  await page.keyboard.press('Enter');
  await expect.poll(async()=>(await card('Three'))?.name).toBe('Third');
  // The keys work on the open card too: M opens its members, and Z undoes the rename from there.
  await page.keyboard.press('m');
  await expect(opened.getByRole('dialog',{name:en.members})).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('z');
  await expect.poll(async()=>(await card('Three'))?.name).toBe('Three');
  await expect(opened.getByRole('textbox',{name:en.cardTitle})).toHaveValue('Three');
  await page.keyboard.press('Escape');
  await expect(opened).toBeHidden();
  // N opens the composer after the card, which adds the next card there.
  await one.focus();
  await page.keyboard.press('n');
  const composer=inner.locator('.composer textarea');
  await expect(composer).toBeFocused();
  await composer.fill('After One');
  // Shift+Enter adds the card and opens it once saved.
  await composer.press('Shift+Enter');
  await expect(opened.getByRole('textbox',{name:en.cardTitle})).toHaveValue('After One');
  await expect.poll(async()=>(await read()).lists[0].cards.map(one=>one.name)).toEqual(['Two','One','After One']);
  // With a card open, K and J go to the previous and next card of its list.
  await opened.focus();
  await page.keyboard.press('k');
  await expect(opened.getByRole('textbox',{name:en.cardTitle})).toHaveValue('One');
  await page.keyboard.press('j');
  await expect(opened.getByRole('textbox',{name:en.cardTitle})).toHaveValue('After One');
  // `-` opens the open card's checklist popover.
  await page.keyboard.press('-');
  await expect(opened.getByRole('dialog',{name:en.addChecklist})).toBeVisible();
  await page.keyboard.press('Escape');
  // On AZERTY, M is where `;` is on others and `-` where 6 is: each is the key it writes.
  await opened.focus();
  await azerty('m','Semicolon');
  const members=opened.getByRole('dialog',{name:en.members}), findMember=members.getByRole('searchbox',{name:en.searchMembers});
  await expect(members).toBeVisible();
  // A box opens on its first field, where a letter is a letter, as it is on a button of the box (#5455).
  await expect(findMember).toBeFocused();
  await page.keyboard.type('j');
  await expect(findMember).toHaveValue('j');
  await members.getByRole('button',{name:en.close}).focus();
  await page.keyboard.press('j');
  await expect(members).toBeVisible();
  await expect(opened.getByRole('textbox',{name:en.cardTitle})).toHaveValue('After One');
  // Closed, the keyboard is on the button that opens it, and the card's letters work from there with no press between.
  // Space and Enter still press the button, and join nothing.
  await page.keyboard.press('Escape');
  await expect(members).toHaveCount(0);
  for(const press of [' ','Enter']) {
   await page.keyboard.press(press);
   await expect(findMember).toBeFocused();
   await page.keyboard.press('Escape');
   await expect(members).toHaveCount(0);
  }
  expect((await read()).lists[0].cards.find(one=>one.name==='After One')?.members).toEqual([]);
  await page.keyboard.press('d');
  const dates=opened.getByRole('dialog',{name:en.dates});
  await expect(dates.getByRole('checkbox',{name:en.dueDate,exact:true})).toBeFocused();
  await dates.getByRole('button',{name:en.close}).click();
  await page.keyboard.press('l');
  const labels=opened.getByRole('dialog',{name:en.labels});
  await expect(labels.getByRole('searchbox',{name:en.searchLabels})).toBeFocused();
  await labels.getByRole('button',{name:en.close}).click();
  await page.keyboard.press('k');
  await expect(opened.getByRole('textbox',{name:en.cardTitle})).toHaveValue('One');
  await page.keyboard.press('j');
  await expect(opened.getByRole('textbox',{name:en.cardTitle})).toHaveValue('After One');
  await opened.focus();
  await azerty('-','Digit6');
  await expect(opened.getByRole('dialog',{name:en.addChecklist})).toBeVisible();
  await expect.poll(async()=>(await read()).lists[0].cards.find(one=>one.name==='After One')?.labels).toEqual([]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(opened).toBeHidden();
  // C archives the card; Z sends it back.
  await one.focus();
  await page.keyboard.press('c');
  await expect.poll(async()=>(await read()).archivedCards.map(one=>one.name)).toEqual(['One']);
  await expect(one).toBeHidden();
  await page.keyboard.press('z');
  await expect.poll(async()=>(await card('One'))?.name).toBe('One');
  await expect(one).toBeVisible();
  // A letter is the one on the key: on an AZERTY keyboard Z is where W is on others, and still undoes.
  await one.focus();
  await page.keyboard.press('c');
  await expect(one).toBeHidden();
  await azerty('z','KeyW');
  await expect(one).toBeVisible();
  // On AZERTY `,` is where M is on others: it moves the card, and opens no members.
  await one.focus();
  await azerty(after,'KeyM');
  await expect.poll(async()=>(await card('One'))?.listName).toBe('Doing');
  await expect(inner.getByRole('dialog',{name:en.members})).toHaveCount(0);
  await page.keyboard.press('z');
  await expect.poll(async()=>(await card('One'))?.listName).toBe('Ideas');
  // On AZERTY `.` is typed with Shift: it is still `.`, to the end of the list on its right, not `>` to its top.
  await one.focus();
  await azerty('.','Comma',true);
  await expect.poll(async()=>(await read()).lists[1].cards.map(one=>one.name).at(-1)).toBe('One');
  await page.keyboard.press('z');
  await expect.poll(async()=>(await card('One'))?.listName).toBe('Ideas');
  // ] opens the board menu and closes it, from inside it too.
  await page.keyboard.press(']');
  const menu=inner.getByRole('dialog',{name:en.boardMenu});
  await expect(menu).toBeVisible();
  await menu.getByRole('button').first().focus();
  await page.keyboard.press(']');
  await expect(menu).toBeHidden();
  // Once the new-card box closes, the keyboard is on "Add a card": the board's letters work from there (#5455).
  const adds=inner.locator(`[data-list="${ideas}"] .add-card`);
  await adds.click();
  await expect(composer).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(adds).toBeFocused();
  await page.keyboard.press('j');
  await expect(inner.locator('#canvas [data-card]').first()).toBeFocused();
  // Space on a button presses it, and joins no card under the pointer.
  await adds.focus();
  await one.hover();
  await page.keyboard.press(' ');
  await expect(composer).toBeFocused();
  await page.keyboard.press('Escape');
  // A list's menu keeps its keys.
  await inner.locator(`[data-list="${ideas}"] .list-menu-button`).click();
  const item=inner.getByRole('menuitem').first();
  await item.focus();
  await page.keyboard.press('j');
  await expect(item).toBeFocused();
  await page.keyboard.press('Escape');
  // Everyone on the board sees the shortcuts' changes: they are in its activity, the undo and redo marked so.
  const entries=await activity(request,board);
  expect(entries.filter(entry=>entry.undo==='undo').length).toBeGreaterThanOrEqual(3);
  expect(entries.some(entry=>entry.undo==='redo')).toBe(true);
  // Ctrl+C and Ctrl+V copy the card under the pointer into the list under it; Ctrl+X and Ctrl+V move it there.
  const blur=()=>inner.locator('body').evaluate(()=>(document.activeElement as HTMLElement|null)?.blur());
  const doingList=inner.locator(`[data-list="${doing}"] .list-head`), ideasList=inner.locator(`[data-list="${ideas}"] .list-head`);
  await blur();
  await two.hover();
  await page.keyboard.press('Control+c');
  await expect(status).toHaveText(en.cardCopied);
  // The link pasted elsewhere opens the card in gtmworks, not the Add-on's page alone (#5446).
  expect(new URL(await inner.locator('body').evaluate(()=>navigator.clipboard.readText())).pathname).toMatch(/^\/c\/[^/]+\/plan\/c\/[0-9a-f-]{36}$/);
  await doingList.hover();
  await page.keyboard.press('Control+v');
  await expect(status).toHaveText(en.cardPasted);
  await expect.poll(async()=>(await read()).lists[1].cards.map(one=>one.name)).toEqual(['Three','Two']);
  await two.hover();
  await page.keyboard.press('Control+x');
  await expect(status).toHaveText(en.cardCut);
  await doingList.hover();
  await page.keyboard.press('Control+v');
  await expect.poll(async()=>(await read()).lists[1].cards.map(one=>one.name)).toEqual(['Three','Two','Two']);
  await expect.poll(async()=>(await read()).lists[0].cards.map(one=>one.name)).toEqual(['One','After One']);
  // Text copied elsewhere is pasted as a new card in the list under the pointer.
  await inner.locator('body').evaluate(()=>navigator.clipboard.writeText('Pasted idea'));
  await ideasList.hover();
  await page.keyboard.press('Control+v');
  await expect.poll(async()=>(await read()).lists[0].cards.map(one=>one.name)).toEqual(['One','After One','Pasted idea']);
  // A link pasted into the open card is attached to it.
  await inner.locator('body').evaluate(()=>navigator.clipboard.writeText('https://example.com/brief'));
  await one.focus();
  await page.keyboard.press('Enter');
  await expect(opened.getByRole('textbox',{name:en.cardTitle})).toHaveValue('One');
  await opened.focus();
  await page.keyboard.press('Control+v');
  await expect(status).toHaveText(en.linkAttached);
  await expect.poll(async()=>(await card('One'))?.attachments?.map(one=>one.url)).toEqual(['https://example.com/brief']);
  await page.keyboard.press('Escape');
  await expect(opened).toBeHidden();
  // Under the board's filter (#1390), J and K go past the cards it hides, on the board and on the open card.
  const pasted=(await read()).lists[0].cards.find(one=>one.name==='Pasted idea')?.id as string;
  for(const id of [ids.One,pasted]) await call(request,'PATCH',`cards/${id}`,{description:'Kept in view'});
  await page.goto(`${frame}/b/${board}?filter=keyword:kept`);
  await expect(inner.locator('#canvas li.card')).toHaveCount(2);
  await one.focus();
  await page.keyboard.press('j');
  await expect(frontOf(inner,pasted)).toBeFocused();
  await page.keyboard.press('k');
  await expect(one).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(opened.getByRole('textbox',{name:en.cardTitle})).toHaveValue('One');
  await opened.focus();
  await page.keyboard.press('j');
  await expect(opened.getByRole('textbox',{name:en.cardTitle})).toHaveValue('Pasted idea');
  await page.keyboard.press('Escape');
  await expect(opened).toBeHidden();
  // F, /, Q and X: the board's filter and search (#1877), pressed as an English keyboard sends them; Q is pressed by its
  // place on an Arabic keyboard too, where it writes ض (the interface is English, the person's keyboard may not be).
  // While the focus is in an input, a textarea or the description editor, none of them does anything, from either keyboard.
  // Each call names the Arabic letter and the key's place as well, which `sent` sends in an input.
  const key=(latin:string,_arabic:string,_code:string)=>page.keyboard.press(latin);
  /** The key sent to what has the focus as it would come from an English and from an Arabic keyboard, writing nothing there. */
  const sent=async(latin:string,arabic:string,code:string)=>{ await azerty(latin,code); await azerty(arabic,code); };
  const filterButton=inner.locator('#filter-button'), filterPanel=inner.locator('#filter-panel'), keyword=inner.locator('#filter-keyword');
  const mine=filterPanel.getByRole('checkbox',{name:en.filterAssignedToMe,exact:true});
  const fronts=inner.locator('#canvas li.card'), every=(await read()).lists.flatMap(list=>list.cards).length;
  await expect(filterButton).toHaveAttribute('title',en.filterApplied);
  // X clears every filter on, and the Filter button's tooltip names F.
  await blur();
  await key('x','ء','KeyX');
  await expect(status).toHaveText(en.filterCleared);
  await expect(fronts).toHaveCount(every);
  await expect(filterButton).toHaveAttribute('title',en.boardFilterTitle);
  expect(en.boardFilterTitle).toContain('(F)');
  // F opens the filter with its keyword box focused; there the keys are typed, and open, toggle and clear nothing.
  await key('f','ب','KeyF');
  await expect(filterPanel).toBeVisible();
  await expect(keyword).toBeFocused();
  for(const [latin,arabic,code] of [['x','ء','KeyX'],['q','ض','KeyQ'],['/','ظ','Slash'],['f','ب','KeyF']]) {
   await sent(latin,arabic,code);
   await expect(keyword).toBeFocused();
   await expect(mine).not.toBeChecked();
  }
  await expect(keyword).toBeFocused();
  await expect(mine).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(filterPanel).toBeHidden();
  // `/` puts the focus in the search box: inside gtmworks's Work page a board draws no top bar of its own and its search
  // is gtmworks's one search box (#3702), whose field takes the focus; there F opens no filter.
  await blur();
  await key('/','ظ','Slash');
  const searchBox=page.getByRole('dialog',{name:search.search}).getByRole('combobox');
  await expect(searchBox).toBeFocused();
  await page.keyboard.press('f');
  await expect(searchBox).toHaveValue('f');
  await expect(filterPanel).toBeHidden();
  await expect(searchBox).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog',{name:search.search})).toBeHidden();
  await page.locator('iframe').focus();
  // Q shows only the cards the person is a member of, and says so; again, every card.
  expect((await call(request,'POST',`cards/${ids.Three}/members`,{person:reviewer})).status).toBe(200);
  await blur();
  await key('q','ض','KeyQ');
  await expect(status).toHaveText(en.filterMine);
  await expect(fronts).toHaveCount(1);
  await expect(three).toBeVisible();
  await key('q','ض','KeyQ');
  await expect(status).toHaveText(en.filterCleared);
  await expect(fronts).toHaveCount(every);
  // The same Q on an Arabic keyboard, where it writes ض, by its place.
  await azerty('ض','KeyQ');
  await expect(status).toHaveText(en.filterMine);
  await expect(fronts).toHaveCount(1);
  await azerty('ض','KeyQ');
  await expect(status).toHaveText(en.filterCleared);
  await expect(fronts).toHaveCount(every);
  // In the composer's textarea, with no card open, Q, X, F and / do nothing either: Q's filter stays on.
  await key('q','ض','KeyQ');
  await expect(fronts).toHaveCount(1);
  await three.focus();
  await page.keyboard.press('n');
  const composing=inner.locator('.composer textarea');
  await expect(composing).toBeFocused();
  for(const [latin,arabic,code] of [['x','ء','KeyX'],['q','ض','KeyQ'],['f','ب','KeyF'],['/','ظ','Slash']]) {
   await sent(latin,arabic,code);
   // Each key on its own: X and Q pressed both would put the filter back as it was.
   await expect(fronts).toHaveCount(1);
   await expect(filterPanel).toBeHidden();
  }
  await expect(composing).toBeFocused();
  await expect(filterPanel).toBeHidden();
  await expect(fronts).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(composing).toHaveCount(0);
  // Nor in the open card's description editor.
  await three.focus();
  await page.keyboard.press('Enter');
  await opened.getByRole('button',{name:en.addDescription}).click();
  const description=opened.getByRole('textbox',{name:en.description});
  await expect(description).toBeFocused();
  for(const [latin,arabic,code] of [['x','ء','KeyX'],['q','ض','KeyQ'],['f','ب','KeyF'],['/','ظ','Slash']]) {
   await sent(latin,arabic,code);
   // Each key on its own: X and Q pressed both would put the filter back as it was.
   await expect(fronts).toHaveCount(1);
   await expect(filterPanel).toBeHidden();
  }
  await expect(description).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(opened).toBeHidden();
  await expect(filterPanel).toBeHidden();
  await expect(fronts).toHaveCount(1);
  await blur();
  await key('x','ء','KeyX');
  await expect(fronts).toHaveCount(every);
  // B opens the switcher with its search ready (#4547), and Enter opens the first board found.
  await blur();
  await page.keyboard.press('b');
  const finder=inner.getByRole('dialog',{name:en.switchBoards});
  await expect(finder).toBeVisible();
  await page.keyboard.type(other.name);
  await expect(finder.locator('.switch-board')).toHaveCount(1);
  await page.screenshot({path:test.info().outputPath(`plan-board-board-finder-en.png`)});
  await page.keyboard.press('Enter');
  // The board found opens in the frame, and gtmworks's address follows it once the frame's page has loaded (its load
  // event, plan-frame.tsx).
  await expect(inner.locator('#board-name')).toHaveText(other.name);
  await page.frame({url:new RegExp(`/b/${other.id}$`)})?.waitForLoadState('load');
  await expect(page).toHaveURL(new RegExp(`/b/${other.id}$`));
 } finally { await context.close(); }
});

test(`a Member turns the board's keyboard shortcuts off and on from the shortcuts list, and the setting follows them to every board (#1841)`,async({browser})=>{
 test.setTimeout(240_000);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const other=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(request,'POST','boards',{name:`Shortcuts en ${Date.now()}`})).body.id as string;
  const elsewhere=(await call(request,'POST','boards',{name:`Shortcuts elsewhere en ${Date.now()}`})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const there=(await call(request,'POST',`boards/${elsewhere}/lists`,{name:'There'})).body.id as string;
  const one=(await call(request,'POST',`lists/${ideas}/cards`,{name:'One'})).body.id as string;
  const away=(await call(request,'POST',`lists/${there}/cards`,{name:'Away'})).body.id as string;
  expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  const myInner=inside(page);
  const myList=myInner.getByRole('dialog',{name:en.shortcutsTitle});
  const myEnabled=myList.getByRole('checkbox',{name:en.shortcutsEnabled});
  // The person's own setting: on by default, turned off from the shortcuts list the information menu opens on their
  // cards (the Plan board's own Settings page left it, #3420), and saved for them alone.
  await page.goto(`${frame}/cards`);
  const mine=inside(page);
  await mine.locator('#tb-info').click();
  await mine.getByRole('button',{name:en.shortcutsTitle}).click();
  await expect(myList).toBeVisible();
  await expect(myEnabled).toBeChecked();
  await myEnabled.uncheck();
  await expect(mine.locator('#status')).toHaveText(en.settingSaved);
  expect(await cell(`select shortcuts from plan_board.person_settings where person_id='${reviewer}'`)).toBe('f');
  // The first setting of the person's row keeps the other at its own default, colour-blind mode off.
  expect(await cell(`select colour_blind from plan_board.person_settings where person_id='${reviewer}'`)).toBe('f');
  await mine.locator('#shortcuts-close').click();
  await expect(myList).toBeHidden();
  // On a board, Z, N, E and the other keys answer nothing: no composer, no quick editor, no label, no archive.
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await expect(inner.locator('body')).toHaveAttribute('data-shortcuts','off');
  const front=frontOf(inner,one);
  await expect(front).toBeVisible();
  await front.focus();
  await page.keyboard.press('n');
  await expect(inner.locator('.composer textarea')).toHaveCount(0);
  await page.keyboard.press('e');
  await expect(inner.locator('.quick-editor')).toHaveCount(0);
  await page.keyboard.press('1');
  await page.keyboard.press('c');
  await expect(front).toBeVisible();
  expect(cardIn(await contents(request,board),one)?.labels).toEqual([]);
  // Z answers nothing too: its press is not taken, and the rename the person made meanwhile is not undone.
  await call(request,'PATCH',`cards/${one}`,{name:'One renamed'});
  const before=(await contents(request,board)).lastChange;
  const taken=await inner.locator('body').evaluate(() => {
   const press=new KeyboardEvent('keydown',{key:'z',code:'KeyZ',bubbles:true,cancelable:true});
   (document.activeElement??document).dispatchEvent(press);
   return press.defaultPrevented;
  });
  expect(taken).toBe(false);
  expect((await contents(request,board)).lastChange).toBe(before);
  expect(cardIn(await contents(request,board),one)?.name).toBe('One renamed');
  // Ctrl+Z is no single key: it undoes with the shortcuts off too, and Ctrl+Y makes it again (#5296).
  await page.keyboard.press('Control+z');
  await expect.poll(async()=>cardIn(await contents(request,board),one)?.name).toBe('One');
  await page.keyboard.press('Control+y');
  await expect.poll(async()=>cardIn(await contents(request,board),one)?.name).toBe('One renamed');
  // The shortcuts list shows the same setting, off, and turning it on there brings the keys back.
  await page.keyboard.press('?');
  const list=inner.getByRole('dialog',{name:en.shortcutsTitle});
  await expect(list).toBeVisible();
  const enabled=list.getByRole('checkbox',{name:en.shortcutsEnabled});
  await expect(enabled).not.toBeChecked();
  await enabled.check();
  await expect(inner.locator('#status')).toHaveText(en.settingSaved);
  expect(await cell(`select shortcuts from plan_board.person_settings where person_id='${reviewer}'`)).toBe('t');
  await inner.locator('#shortcuts-close').click();
  await expect(list).toBeHidden();
  await front.focus();
  await page.keyboard.press('e');
  const quick=inner.locator('.quick-editor');
  await expect(quick).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(quick).toHaveCount(0);
  // Z now undoes the rename made while the shortcuts were off.
  await front.focus();
  await page.keyboard.press('z');
  await expect(inner.locator('#status')).toHaveText(en.undone);
  await expect.poll(async()=>(await cardIn(await contents(request,board),one))?.name).toBe('One');
  // Off again from the list, and it follows the person to every board.
  await page.keyboard.press('?');
  await expect(list).toBeVisible();
  await enabled.uncheck();
  await expect(inner.locator('#status')).toHaveText(en.settingSaved);
  await inner.locator('#shortcuts-close').click();
  await expect(list).toBeHidden();
  await page.goto(`${frame}/b/${elsewhere}`);
  await expect(inner.locator('body')).toHaveAttribute('data-shortcuts','off');
  const awayFront=frontOf(inner,away);
  await awayFront.focus();
  await page.keyboard.press('e');
  await expect(inner.locator('.quick-editor')).toHaveCount(0);
  await page.keyboard.press('n');
  await expect(inner.locator('.composer textarea')).toHaveCount(0);
  // Another person on the same board keeps their own shortcuts: their page says on, and E opens the quick editor.
  await other.page.goto(`${frame}/b/${board}`);
  const theirs=inside(other.page);
  await expect(theirs.locator('body')).toHaveAttribute('data-shortcuts','on');
  const theirFront=frontOf(theirs,one);
  await theirFront.focus();
  await other.page.keyboard.press('e');
  await expect(theirs.locator('.quick-editor')).toBeVisible();
  await other.page.keyboard.press('Escape');
  // Kept for the person: their cards open again with the shortcuts still off, in the list the information menu opens.
  await page.goto(`${frame}/cards`);
  const again=inside(page);
  await again.locator('#tb-info').click();
  await again.getByRole('button',{name:en.shortcutsTitle}).click();
  await expect(again.getByRole('dialog',{name:en.shortcutsTitle}).getByRole('checkbox',{name:en.shortcutsEnabled})).not.toBeChecked();
 } finally {
  await call(request,'PUT','me/settings',{shortcuts:true});
  await Promise.all([context.close(),other.context.close()]);
 }
});
// #1908: `.` moves a card to the end of the list beside it. A card typed in that list's composer is there at once, and
// the moved card takes it as its neighbour; its add refused, the card stands among the saved cards in the order made.
test('a card moved by `.` beside a card whose add is then refused is saved among the saved cards, in the order the person made (#1908)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Key beside a refused add'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const doing=(await call(request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
  const moving=(await call(request,'POST',`lists/${ideas}/cards`,{name:'C'})).body.id as string;
  await call(request,'POST',`lists/${doing}/cards`,{name:'A'});
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  const doingList=inner.locator(`.list[aria-label="Doing"]`);
  await expect.poll(()=>doingList.locator('.card-title-text').allTextContents()).toEqual(['A']);
  // X is typed in Doing's composer: on the list at once, its add held, then refused.
  let release=()=>{};
  const holding=new Promise<void>(resolve=>{ release=resolve; });
  await context.route(`**/plan/addon/api/lists/${doing}/cards`,async route=>{ await holding; await route.fulfill({status:500,json:{error:'failed'}}); });
  await doingList.getByRole('button',{name:`+ ${en.addCard}`}).click();
  await doingList.getByRole('textbox',{name:en.cardName}).fill('X');
  await doingList.getByRole('textbox',{name:en.cardName}).press('Enter');
  await expect.poll(()=>doingList.locator('.card-title-text').allTextContents()).toEqual(['A','X']);
  await doingList.getByRole('textbox',{name:en.cardName}).press('Escape');
  // `.` moves C to the end of Doing, after X, while X's add waits.
  await frontOf(inner,moving).focus();
  await page.keyboard.press('.');
  await expect.poll(()=>doingList.locator('.card-title-text').allTextContents()).toEqual(['A','X','C']);
  // The add refused: C stands after A, the nearest saved card, not at the list's start.
  release();
  await expect.poll(async()=>(await contents(request,board)).lists.map(list=>[list.name,list.cards.map(card=>card.name)]),{timeout:15000})
   .toEqual([['Ideas',[]],['Doing',['A','C']]]);
  await expect.poll(()=>doingList.locator('.card-title-text').allTextContents()).toEqual(['A','C']);
 } finally { await context.close(); }
});

// An element that an observer of the page around the frame is handed before any script of the frame's has touched it is an
// element of that page's window, not of the frame's: `instanceof` in the frame says it is none (#5261, #5266).
test('? typed in a field the page around the frame reached first is written there, and opens no list of shortcuts (#5266)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  // The boards' search field is drawn from two boards up.
  for(const name of ['Reached first','Reached second']) expect((await call(page.request,'POST','boards',{name})).status).toBe(201);
  // The Add-on's scripts are held until the outer page has been handed the field.
  let release=()=>{};
  const held=new Promise<void>(done=>{ release=done; });
  await page.route(/\/plan\/addon\/assets\/.*\.js(\?|$)/,async route=>{ await held; await route.continue(); });
  await page.goto(frame,{waitUntil:'commit'});
  await page.waitForFunction(()=>{
   const at=document.querySelector<HTMLIFrameElement>('iframe[name="gw-plan"]')?.contentDocument;
   return Boolean(at?.querySelector('#board-search')&&at.querySelector('#shortcuts'));
  });
  // The field's bar is drawn anew from its own markup, so its elements are new ones that only the observer is handed.
  await page.evaluate(()=>new Promise<void>(done=>{
   const bar=document.querySelector<HTMLIFrameElement>('iframe[name="gw-plan"]')!.contentDocument!.querySelector('.hm-bar')!;
   new MutationObserver(records=>{
    // Kept, so the browser does not make them again for the frame's scripts.
    Object.assign(window,{reached:records.flatMap(record=>[...record.addedNodes])});
    done();
   }).observe(bar,{childList:true});
   bar.innerHTML=String(bar.innerHTML);
  }));
  release();
  const inner=inside(page);
  const field=inner.locator('#board-search'), list=inner.getByRole('dialog',{name:en.shortcutsTitle});
  await expect(inner.locator('html')).toHaveAttribute('data-wired','true');
  // The Add-on's keys are heard: ? outside a field opens the list, and Escape closes it.
  await inner.locator('body').press('?');
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  expect(await field.evaluate(node=>node instanceof HTMLElement),'the outer page reached the field first').toBe(false);
  await field.focus();
  await page.keyboard.type('?');
  await expect(field).toHaveValue('?');
  await expect(list).toBeHidden();
 } finally { await context.close(); }
});

test('a right-click on a card\'s name the page around the frame reached first opens the card\'s quick editor (#5266)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(page.request,'POST','boards',{name:'Reached by the pointer'})).body.id as string;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(page.request,'POST',`lists/${list}/cards`,{name:'One'})).body.id as string;
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page), name=inner.locator(`[data-card="${card}"] .card-title-text`);
  await expect(inner.locator('html')).toHaveAttribute('data-wired','true');
  await expect(name).toHaveText('One');
  // The name is drawn anew from its own markup, so it is a new element that only the outer page's observer is handed.
  await page.evaluate(id=>new Promise<void>(done=>{
   const old=document.querySelector<HTMLIFrameElement>('iframe[name="gw-plan"]')!.contentDocument!.querySelector(`[data-card="${id}"] .card-title-text`)!;
   new MutationObserver(records=>{
    Object.assign(window,{reached:records.flatMap(record=>[...record.addedNodes])});
    done();
   }).observe(old.parentElement!,{childList:true});
   old.outerHTML=String(old.outerHTML);
  }),card);
  expect(await name.evaluate(node=>node instanceof Element),'the outer page reached the name first').toBe(false);
  await name.click({button:'right'});
  await expect(inner.locator('textarea.quick-name')).toHaveValue('One');
 } finally { await context.close(); }
});
