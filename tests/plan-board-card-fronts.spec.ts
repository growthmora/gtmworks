import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Page } from '@playwright/test';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// #1378 (spec #1365 stories 32 to 36): a Plan card's front shows everything the card holds (its cover, labels as bars or
// names toggled with `;`, name, members' faces, stickers and badges, and a complete box while the board shows the
// complete status); the quick editor (E, or the front's edit button) changes its name, labels, members, dates and cover,
// moves, copies, copies its link, mirrors and archives it; up to 20 cards selected with Shift and a press are moved,
// copied, labelled, marked complete or not and archived together, and restored or deleted together from Archived items;
// a separator card and a link card (to a web page or a Plan board) divide a list and point elsewhere. First at the
// Add-on's HTTP interface through gtmworks's gate, then as a person sees it in the browser, in English.
const reviewer='20000000-0000-0000-0000-000000000003', manager='20000000-0000-0000-0000-000000000002';
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
const en=catalogues.en;
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1280,height:900},permissions:['clipboard-read','clipboard-write']});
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
type Card={id:string,name:string|null,list:string,position:number,complete:boolean,due:string|null,labels:string[],members:string[],comments:number,
 checklists:unknown[],linked?:{board:string,name?:string,hidden:boolean}};
type Read={lists:{id:string,name:string,cards:Card[]}[],archivedCards:Card[],labels:{id:string,name:string,colour:string}[]};
const contents=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}`)).body as Read;
const cardIn=(read:Read,id:string)=>read.lists.flatMap(list=>list.cards).find(card=>card.id===id);
const names=(read:Read,list:string)=>read.lists.find(one=>one.id===list)?.cards.map(card=>card.name);
const bulk=(request:APIRequestContext,board:string,body:unknown)=>call(request,'POST',`boards/${board}/cards/bulk`,body);

test('through the gate, a card front reads its comments, a card with no due date is marked complete, and a name makes a separator or a link card (#1378)',async({browser,playwright})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const other=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(request,'POST','boards',{name:'Fronts'})).body.id as string;
  const hidden=(await call(request,'POST','boards',{name:'Hidden plans',visibility:'private'})).body.id as string;
  const open=(await call(request,'POST','boards',{name:'Open plans'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const plain=(await call(request,'POST',`lists/${list}/cards`,{name:'Plain'})).body as Card;
  // Its comments are counted for its front.
  expect(plain.comments).toBe(0);
  await call(request,'POST',`cards/${plain.id}/comments`,{body:'First'});
  await call(request,'POST',`cards/${plain.id}/comments`,{body:'Second'});
  expect(cardIn(await contents(request,board),plain.id)?.comments).toBe(2);

  // A card with no due date is marked complete, and not, from its front, each an activity entry; given a due date, it is
  // no longer complete, and a mark naming none changes nothing then. A card with a due date is marked naming it.
  expect((await call(request,'PATCH',`cards/${plain.id}`,{complete:true})).body).toMatchObject({complete:true,due:null});
  expect((await activity(request,board))[0]).toMatchObject({kind:'card.completed',card:plain.id,before:{complete:false},after:{complete:true}});
  expect((await call(request,'PATCH',`cards/${plain.id}`,{complete:false})).body.complete).toBe(false);
  await call(request,'PATCH',`cards/${plain.id}`,{complete:true});
  const due='2027-04-01T09:00:00.000Z';
  expect((await call(request,'PATCH',`cards/${plain.id}`,{dates:{start:null,due,repeat:null,reminder:null}})).body.complete).toBe(false);
  expect((await call(request,'PATCH',`cards/${plain.id}`,{complete:true,due:null})).body.complete).toBe(false);
  expect(await call(request,'PATCH',`cards/${plain.id}`,{complete:true})).toEqual({status:400,body:{error:'dueInvalid'}});
  expect((await call(request,'PATCH',`cards/${plain.id}`,{complete:true,due})).body.complete).toBe(true);

  // Three hyphens make a separator, a web address a link card, and a Plan board's address a link to that board: its name
  // to whoever reads it, and that it is hidden to anybody else. An address shaped like a board's that is no board of
  // the Company is a link card like any other.
  const separator=(await call(request,'POST',`lists/${list}/cards`,{name:'---'})).body as Card;
  const link=(await call(request,'POST',`lists/${list}/cards`,{name:'https://example.com/guide'})).body as Card;
  const toOpen=(await call(request,'POST',`lists/${list}/cards`,{name:`https://gtm.example${frame}/b/${open}`})).body as Card;
  expect(toOpen.linked).toEqual({board:open,name:'Open plans',hidden:false});
  const toHidden=(await call(request,'POST',`lists/${list}/cards`,{name:`https://gtm.example${frame}/b/${hidden}`})).body as Card;
  const nowhere=(await call(request,'POST',`lists/${list}/cards`,{name:`https://gtm.example${frame}/b/70000000-0000-4000-8000-00000000dead`})).body as Card;
  expect(nowhere.linked).toBeUndefined();
  // Only a Plan board's own address makes one: the same board id at the end of another path is a web link.
  const elsewhere=(await call(request,'POST',`lists/${list}/cards`,{name:`https://gtm.example/help/plan/b/${open}`})).body as Card;
  expect(elsewhere.linked).toBeUndefined();
  expect((await call(request,'POST',`lists/${list}/cards`,{name:`https://gtm.example${addon}/b/${open}`})).body.linked).toEqual({board:open,name:'Open plans',hidden:false});
  const theirs=await contents(other.page.request,board);
  expect(cardIn(theirs,toOpen.id)?.linked).toEqual({board:open,name:'Open plans',hidden:false});
  expect(cardIn(theirs,toHidden.id)?.linked).toEqual({board:hidden,hidden:true});
  expect(cardIn(theirs,separator.id)?.name).toBe('---');
  expect(cardIn(theirs,link.id)?.linked).toBeUndefined();
  // The kind follows the name: renamed to words it is a card again, renamed to a board's address a link to it.
  expect((await call(request,'PATCH',`cards/${toOpen.id}`,{name:'Words again'})).body.linked).toBeUndefined();
  expect((await call(request,'PATCH',`cards/${link.id}`,{name:`https://gtm.example${frame}/b/${open}`})).body.linked).toEqual({board:open,name:'Open plans',hidden:false});
  // The module that says so is served to the page, a visitor's too (contract.mjs).
  expect((await request.get(`${addon}/card-role.mjs`)).status()).toBe(200);
  expect((await request.get(`${addon}/fronts.css`)).status()).toBe(200);
  // Someone signed out on a public board loads them too, and is told nothing of a linked board they do not read, as if
  // it were not there (a Guest likewise, rows.mjs `linked`).
  expect((await call(request,'PATCH',`boards/${board}`,{visibility:'public'})).status).toBe(200);
  const visitor=await playwright.request.newContext({baseURL:new URL(page.url()).origin});
  try {
   for(const asset of ['card-role.mjs','fronts.css']) expect((await visitor.get(`${addon}/${asset}`)).status(),asset).toBe(200);
   const seen=await (await visitor.get(`${addon}/api/boards/${board}`)).json() as Read;
   expect(cardIn(seen,toHidden.id)).toBeDefined();
   expect(cardIn(seen,toHidden.id)?.linked).toBeUndefined();
   expect(cardIn(seen,link.id)?.linked).toBeUndefined();
  } finally { await visitor.dispose(); }
 } finally { await Promise.all([context.close(),other.context.close()]); }
});

test('through the gate, up to 20 cards of a board are moved, copied, labelled, marked complete or not and archived together, each an activity entry (#1378)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const observer=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  const board=(await call(request,'POST','boards',{name:'Bulk'})).body.id as string;
  const away=(await call(request,'POST','boards',{name:'Bulk away'})).body.id as string;
  const other=(await call(request,'POST','boards',{name:'Bulk other'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const doing=(await call(request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
  const there=(await call(request,'POST',`boards/${away}/lists`,{name:'There'})).body.id as string;
  const otherList=(await call(request,'POST',`boards/${other}/lists`,{name:'Else'})).body.id as string;
  const ids:Record<string,string>={};
  for(const name of ['A','B','C','D']) ids[name]=(await call(request,'POST',`lists/${ideas}/cards`,{name})).body.id;
  const stranger=(await call(request,'POST',`lists/${otherList}/cards`,{name:'Stranger'})).body.id as string;
  // C repeats every day: marked complete, its due date moves to the next, as it does alone.
  await call(request,'PATCH',`cards/${ids.C}`,{dates:{start:null,due:'2027-05-01T09:00:00.000Z',repeat:'daily',reminder:null,zone:'Africa/Cairo'}});
  // A mirror among them takes no label, mark or copy, and is named among those skipped.
  const mirror=(await call(request,'POST',`cards/${stranger}/mirror`,{board,list:ideas,position:2**49})).body.id as string;
  const [green]=(await contents(request,board)).labels;

  // Refused: none, too many, one twice, a card of another board, an act not offered, a label of no board of theirs.
  const many=Array.from({length:21},(_,index)=>`70000000-0000-4000-8000-${String(index).padStart(12,'0')}`);
  for(const [body,reason] of [[{cards:[],act:'archive'},'cardsInvalid'],[{cards:many,act:'archive'},'tooManyCards'],[{cards:[ids.A,ids.A],act:'archive'},'cardsInvalid'],
   [{cards:[ids.A,stranger],act:'archive'},'cardsInvalid'],[{cards:[ids.A],act:'delete'},'actInvalid'],[{cards:[ids.A],act:'label',label:'nope',on:true},'labelInvalid'],
   [{cards:[ids.A],act:'move',list:doing,positions:[]},'positionInvalid'],[{cards:[ids.A],act:'label',label:(await contents(request,other)).labels[0].id,on:true},'labelInvalid']] as const) {
   expect(await bulk(request,board,body),JSON.stringify(body)).toEqual({status:400,body:{error:reason}});
  }
  // A Member changes them; an Observer and a Company Viewer do not.
  expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'observer'})).status).toBe(201);
  expect(await bulk(observer.page.request,board,{cards:[ids.A],act:'archive'})).toEqual({status:403,body:{error:'readOnly'}});
  expect(await bulk(viewer.page.request,board,{cards:[ids.A],act:'archive'})).toEqual({status:403,body:{error:'readOnly'}});

  // Labelled together, and the label taken off together; the mirror is left as it is.
  const before=(await activity(request,board))[0].id;
  const labelled=await bulk(request,board,{cards:[ids.A,ids.B,mirror],act:'label',label:green.id,on:true});
  expect(labelled.body).toMatchObject({skipped:[mirror],entries:2});
  expect(labelled.body.cards.map((card:Card)=>card.labels)).toEqual([[green.id],[green.id]]);
  expect((await activity(request,board)).filter(entry=>entry.id>before).map(entry=>[entry.kind,entry.card])).toEqual([['card.label_added',ids.B],['card.label_added',ids.A]]);
  expect((await bulk(request,board,{cards:[ids.A,ids.B],act:'label',label:green.id,on:false})).body.cards.map((card:Card)=>card.labels)).toEqual([[],[]]);
  // Marked complete together: one with no due date is complete; the repeating one moves to its next due date.
  const completed=(await bulk(request,board,{cards:[ids.A,ids.C],act:'complete',complete:true})).body.cards as Card[];
  expect(completed.map(card=>[card.complete,card.due])).toEqual([[true,null],[false,'2027-05-02T09:00:00.000Z']]);
  expect((await bulk(request,board,{cards:[ids.A],act:'complete',complete:false})).body.cards[0].complete).toBe(false);
  // Sent again naming the due date the person saw, the repeating card has moved on and is not marked a second time.
  const again=(await bulk(request,board,{cards:[ids.C],act:'complete',complete:true,dues:['2027-05-01T09:00:00.000Z']})).body.cards as Card[];
  expect(again[0].due).toBe('2027-05-02T09:00:00.000Z');
  expect(await bulk(request,board,{cards:[ids.C],act:'complete',complete:true,dues:[]})).toEqual({status:400,body:{error:'dueInvalid'}});
  // Moved together into Doing, in the order selected, between nothing; then to another board, at its end.
  await bulk(request,board,{cards:[ids.B,ids.A],act:'move',list:doing,positions:[2**47,2**47+16384]});
  let read=await contents(request,board);
  expect(names(read,doing)).toEqual(['B','A']);
  expect(names(read,ideas)).toEqual(['C','D',null]);
  await bulk(request,board,{cards:[ids.B],act:'move',board:away,list:there,positions:[2**47]});
  expect(names(await contents(request,away),there)).toEqual(['B']);
  // Copied together, with all of each: their names, labels and dates; the mirror is skipped.
  await call(request,'POST',`cards/${ids.D}/labels`,{label:green.id});
  const copies=(await bulk(request,board,{cards:[ids.C,ids.D,mirror],act:'copy',list:doing,positions:[2**48,2**48+16384,2**48+32768]})).body;
  expect(copies.skipped).toEqual([mirror]);
  expect(copies.cards.map((card:Card)=>[card.name,card.labels,card.due])).toEqual([['C',[],'2027-05-02T09:00:00.000Z'],['D',[green.id],null]]);
  // Into a gap too narrow for them all, the list is spread out on the way and the cards still land in the order selected.
  const tight=(await call(request,'POST',`boards/${board}/lists`,{name:'Tight'})).body.id as string;
  const edge:Record<string,string>={};
  for(const [name,position] of [['L',2**47],['R',2**47+1]] as const) {
   edge[name]=(await call(request,'POST',`lists/${tight}/cards`,{name})).body.id;
   await call(request,'PATCH',`cards/${edge[name]}`,{list:tight,position});
  }
  const [x,y,z]=await Promise.all(['X','Y','Z'].map(async name=>(await call(request,'POST',`lists/${ideas}/cards`,{name})).body.id as string));
  const narrow=[2**47+0.25,2**47+0.5,2**47+0.75];
  expect((await bulk(request,board,{cards:[x,y,z],act:'move',list:tight,positions:narrow})).status).toBe(200);
  expect(names(await contents(request,board),tight)).toEqual(['L','X','Y','Z','R']);
  await call(request,'PATCH',`cards/${edge.R}`,{list:tight,position:(await contents(request,board)).lists.find(one=>one.id===tight)!.cards[0].position+1});
  const nearL=(await contents(request,board)).lists.find(one=>one.id===tight)!.cards[0].position;
  expect((await bulk(request,board,{cards:[x,y],act:'copy',list:tight,positions:[nearL+0.25,nearL+0.5]})).status).toBe(200);
  expect(names(await contents(request,board),tight)).toEqual(['L','X','Y','R','X','Y','Z']);
  // Copies spread on the way keep before a card they were sent before, one of those copied among them: it stays.
  const kept=(await call(request,'POST',`boards/${board}/lists`,{name:'Kept'})).body.id as string;
  const at:Record<string,string>={};
  for(const [name,position] of [['L',2**47],['Y',2**47+1],['R',2**47+16384],['X',2**47+32768]] as const) {
   at[name]=(await call(request,'POST',`lists/${kept}/cards`,{name})).body.id;
   await call(request,'PATCH',`cards/${at[name]}`,{list:kept,position});
  }
  expect((await bulk(request,board,{cards:[at.X,at.Y],act:'copy',list:kept,positions:[2**47+1/3,2**47+2/3]})).status).toBe(200);
  const keptCards=(await contents(request,board)).lists.find(one=>one.id===kept)!.cards;
  expect(keptCards.map(card=>card.name)).toEqual(['L','X','Y','Y','R','X']);
  expect(keptCards[3].id).toBe(at.Y);

  // Archived together; sent back and deleted together from Archived items (#1381).
  await bulk(request,board,{cards:[ids.C,ids.D],act:'archive'});
  read=await contents(request,board);
  expect(read.archivedCards.map(card=>card.name).sort()).toEqual(['C','D']);
  expect((await call(request,'POST',`boards/${board}/archived`,{act:'restore',cards:[ids.C]})).status).toBe(200);
  expect((await call(request,'POST',`boards/${board}/archived`,{act:'delete',cards:[ids.D]})).status).toBe(200);
  read=await contents(request,board);
  expect(read.archivedCards).toEqual([]);
  expect(names(read,ideas)).toContain('C');
 } finally { await Promise.all([context.close(),observer.context.close(),viewer.context.close()]); }
});

const inside=(page:Page)=>page.frameLocator('iframe');
const frontOf=(board:FrameLocator,id:string)=>board.locator(`#canvas li.card[data-card="${id}"]`);

test(`a Member reads a card's front, marks it complete, edits it in the quick editor, selects cards and changes them together, and makes separator and link cards (#1378)`,async({browser})=>{
 test.setTimeout(180_000);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:`Fronts en`})).body.id as string;
  const elsewhere=(await call(request,'POST','boards',{name:`Elsewhere en`})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  await call(request,'POST',`boards/${board}/lists`,{name:'Doing'});
  await call(request,'POST',`boards/${elsewhere}/lists`,{name:'Wall'});
  const cards:Record<string,string>={};
  for(const name of ['Launch','Late','Plain','Spare']) cards[name]=(await call(request,'POST',`lists/${ideas}/cards`,{name})).body.id;
  const video=(await call(request,'POST',`boards/${board}/labels`,{name:'Video',colour:'sky_bold'})).body.id as string;
  await call(request,'POST',`cards/${cards.Launch}/labels`,{label:video});
  await call(request,'POST',`cards/${cards.Launch}/members`,{person:reviewer});
  const soon=new Date(Date.now()+3*3600_000).toISOString(), past='2026-01-02T09:00:00.000Z';
  await call(request,'PATCH',`cards/${cards.Launch}`,{dates:{start:null,due:soon,repeat:null,reminder:null}});
  await call(request,'PATCH',`cards/${cards.Launch}`,{description:'The plan'});
  await call(request,'POST',`cards/${cards.Launch}/comments`,{body:'Looks good'});
  const steps=(await call(request,'POST',`cards/${cards.Launch}/checklists`,{name:'Steps'})).body.made.id as string;
  const step=(await call(request,'POST',`checklists/${steps}/items`,{name:'Draft'})).body.made.id as string;
  await call(request,'POST',`checklists/${steps}/items`,{name:'Send'});
  await call(request,'PATCH',`items/${step}`,{checked:true});
  await call(request,'PATCH',`cards/${cards.Late}`,{dates:{start:null,due:past,repeat:null,reminder:null}});
  // A separator, a link card, and a link to the other board, made from the composer as anyone types them.
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  const doingList=inner.locator('.list',{has:inner.locator('.list-name:text-is("Doing")')});
  await doingList.getByRole('button',{name:`+ ${en.addCard}`}).click();
  const composer=doingList.locator('.composer textarea');
  for(const name of ['---','https://example.com/guide',`${new URL(page.url()).origin}${frame}/b/${elsewhere}`,`https://other.example${frame}/b/${elsewhere}`]) { await composer.fill(name); await composer.press('Enter'); }
  await composer.press('Escape');
  // Saved before the reload below, which would end a save still waiting its turn (#1887): each card is written after
  // the one before it is answered.
  await expect.poll(async()=>(await contents(request,board)).lists[1].cards.length).toBe(4);

  // The front: the label as a bar, the dates in their state, the description, comments, checklist and the face.
  const launch=frontOf(inner,cards.Launch);
  await expect(launch.locator('.label-bar')).toHaveAttribute('aria-label','Video');
  await expect(launch.locator('.dates-badge')).toHaveAttribute('data-state','soon');
  await expect(frontOf(inner,cards.Late).locator('.dates-badge')).toHaveAttribute('data-state','overdue');
  await expect(launch.locator('.badge-description')).toHaveAttribute('aria-label',en.hasDescription);
  await expect(launch.locator('.badge-comments')).toHaveAttribute('aria-label',fill(en.commentsBadge,'1'));
  await expect(launch.locator('.checklist-badge')).toHaveAttribute('aria-label',fill(en.checklistBadge,'1','2'));
  await expect(launch.locator('.front-faces .face')).toHaveCount(1);
  // `;` shows the labels' names, and again hides them; the choice is kept on this browser.
  await launch.focus();
  await page.keyboard.press(';');
  await expect(launch.locator('.front-labels.named .chip')).toHaveText('Video');
  await expect(inner.locator('#status')).toHaveText(en.labelNamesShown);
  await page.reload();
  await expect(frontOf(inner,cards.Launch).locator('.front-labels.named .chip')).toHaveText('Video');
  await frontOf(inner,cards.Launch).focus();
  await page.keyboard.press(';');
  await expect(frontOf(inner,cards.Launch).locator('.label-bar')).toHaveCount(1);

  // Marked complete from its front, and the due date's badge says so.
  await launch.hover();
  await launch.getByRole('checkbox',{name:fill(en.markComplete,'Launch')}).click();
  await expect(launch.getByRole('checkbox',{name:fill(en.markComplete,'Launch')})).toHaveAttribute('aria-checked','true');
  await expect(launch.locator('.dates-badge')).toHaveAttribute('data-state','done');
  const plain=frontOf(inner,cards.Plain);
  await plain.hover();
  await plain.getByRole('checkbox',{name:fill(en.markComplete,'Plain')}).click();
  await expect.poll(async()=>(await contents(request,board)).lists[0].cards.find(card=>card.id===cards.Plain)?.complete).toBe(true);

  // Separator and link cards, as made.
  const madeCards=(await contents(request,board)).lists[1].cards;
  const [separator,link,toBoard,foreign]=madeCards.map(card=>card.id);
  await expect(frontOf(inner,separator)).toHaveClass(/separator-card/);
  await expect(frontOf(inner,separator)).toHaveAttribute('aria-label',en.separatorCard);
  await expect(frontOf(inner,link).locator('.link-site')).toHaveText('example.com');
  await expect(frontOf(inner,link).locator('a')).toHaveAttribute('href','https://example.com/guide');
  await expect(frontOf(inner,toBoard).locator('.board-preview a')).toHaveText(`Elsewhere en`);
  // The same path on another site is a page there, not the Company's board.
  await expect(frontOf(inner,foreign)).toHaveClass(/link-card/);
  await expect(frontOf(inner,foreign).locator('a')).toHaveAttribute('href',`https://other.example${frame}/b/${elsewhere}`);
  await page.screenshot({path:test.info().outputPath(`plan-board-card-fronts-en.png`)});

  // The quick editor: E on the front with focus; the name changed and saved with Enter.
  await frontOf(inner,cards.Spare).focus();
  await page.keyboard.press('e');
  let quick=inner.getByRole('dialog',{name:fill(en.quickEditor,'Spare')});
  await expect(quick).toBeVisible();
  await expect(quick.getByRole('group',{name:en.actions}).getByRole('button')).toHaveText([en.openCardAction,en.editLabels,en.changeMembers,en.changeCover,en.editDates,en.moveAction,en.copyAction,en.copyLink,en.mirrorAction,en.handOverCard,en.archiveCard]);
  await page.screenshot({path:test.info().outputPath(`plan-board-quick-editor-en.png`)});
  await quick.getByRole('textbox',{name:en.cardTitle}).fill('Spare part');
  await quick.getByRole('textbox',{name:en.cardTitle}).press('Enter');
  await expect(quick).toBeHidden();
  await expect(frontOf(inner,cards.Spare).locator('.card-title-text')).toHaveText('Spare part');
  // From its edit button: its labels, members, cover and dates, each the open card's own popover.
  const spare=frontOf(inner,cards.Spare);
  const reopen=async()=>{ await spare.hover(); await spare.getByRole('button',{name:fill(en.quickEdit,'Spare part')}).click(); quick=inner.getByRole('dialog',{name:fill(en.quickEditor,'Spare part')}); await expect(quick).toBeVisible(); };
  await reopen();
  const labelsButton=quick.getByRole('button',{name:en.editLabels});
  await labelsButton.click();
  // Trello's quick editor side popover (#2352): 304 px wide, its start edge on the button's and its top 8 px below.
  const labelsDialog=quick.getByRole('dialog',{name:en.labels});
  await expect(labelsDialog).toHaveAttribute('data-placed','true');
  const popoverBox=await labelsDialog.evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};});
  const anchorBox=await labelsButton.evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};});
  const view=await inner.locator('html').evaluate(()=>({width:innerWidth,height:innerHeight}));
  expect(Math.abs(popoverBox.width-304)).toBeLessThanOrEqual(2);
  expect(Math.abs(popoverBox.x-anchorBox.x)).toBeLessThanOrEqual(2);
  const under=anchorBox.y+anchorBox.height+8;
  const wantedLeft=Math.min(Math.max(4,anchorBox.x),view.width-popoverBox.width-4);
  expect(Math.abs(popoverBox.x-wantedLeft)).toBeLessThanOrEqual(2);
  expect(Math.abs(popoverBox.y-(under+popoverBox.height<=view.height-4?under:Math.max(4,view.height-4-popoverBox.height)))).toBeLessThanOrEqual(2);
  await labelsDialog.getByRole('checkbox',{name:'Video'}).check();
  await expect(spare.locator('.label-bar')).toHaveAttribute('aria-label','Video');
  await page.keyboard.press('Escape');
  await quick.getByRole('button',{name:en.changeMembers}).click();
  await quick.getByRole('dialog',{name:en.members}).locator('.picks button').first().click();
  await expect(spare.locator('.front-faces .face')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await quick.getByRole('button',{name:en.changeCover}).click();
  await quick.getByRole('dialog',{name:en.cover}).locator('[data-focus="colour-green"]').click();
  await expect(spare).toHaveAttribute('data-cover-colour','green');
  await page.keyboard.press('Escape');
  await quick.getByRole('button',{name:en.editDates}).click();
  await expect(quick.getByRole('dialog',{name:en.dates})).toBeVisible();
  await page.keyboard.press('Escape');
  // Copy link: the card's address in gtmworks, not the Add-on's page alone (#5446).
  await quick.getByRole('button',{name:en.copyLink}).click();
  await expect(inner.locator('#status')).toHaveText(en.linkCopied);
  const address=new URL(`${frame}/c/${cards.Spare}`,page.url()).href;
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(address);
  // Under its name, for a place that takes a link with its words (#5454).
  expect(await page.evaluate(async()=>(await (await navigator.clipboard.read())[0].getType('text/html')).text())).toContain(`<a href="${address}">Spare part</a>`);
  // Copied to Doing, moved to Doing, mirrored on the other board, then archived.
  await quick.getByRole('button',{name:en.copyAction,exact:true}).click();
  const copying=quick.getByRole('dialog',{name:en.copyCard});
  await copying.getByRole('combobox',{name:en.list}).selectOption({label:'Doing'});
  await copying.getByRole('button',{name:en.copyCardButton}).click();
  await expect(doingList.locator('.card-title-text',{hasText:'Spare part'})).toHaveCount(1);
  await quick.getByRole('button',{name:en.moveAction,exact:true}).click();
  const moving=quick.getByRole('dialog',{name:en.moveCard});
  await moving.getByRole('combobox',{name:en.list}).selectOption({label:'Doing'});
  await moving.getByRole('button',{name:en.move,exact:true}).click();
  await expect(doingList.locator('.card-title-text',{hasText:'Spare part'})).toHaveCount(2);
  await quick.getByRole('button',{name:en.mirrorAction,exact:true}).click();
  const mirroring=quick.getByRole('dialog',{name:en.mirrorCard});
  await mirroring.getByRole('combobox',{name:en.boardLabel}).selectOption({label:`Elsewhere en`});
  await expect(mirroring.getByRole('combobox',{name:en.list})).toHaveText('Wall');
  await mirroring.getByRole('button',{name:en.mirrorButton}).click();
  await expect(inner.locator('#status')).toHaveText(fill(en.mirroredTo,`Elsewhere en`));
  await quick.getByRole('button',{name:en.archiveCard,exact:true}).click();
  await expect(quick).toBeHidden();
  await expect(frontOf(inner,cards.Spare)).toHaveCount(0);
  // Open card goes on to the whole card at its own address.
  await frontOf(inner,cards.Late).hover();
  await frontOf(inner,cards.Late).getByRole('button',{name:fill(en.quickEdit,'Late')}).click();
  await inner.getByRole('dialog',{name:fill(en.quickEditor,'Late')}).getByRole('button',{name:en.openCardAction}).click();
  await expect(inner.getByRole('dialog',{name:'Late'})).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/c/${cards.Late}$`));
  await page.keyboard.press('Escape');
  // Back to a card opened before, with another's quick editor open and a name typed: that card opens whole, as it is.
  await frontOf(inner,cards.Plain).hover();
  await frontOf(inner,cards.Plain).getByRole('button',{name:fill(en.quickEdit,'Plain')}).click();
  await inner.getByRole('dialog',{name:fill(en.quickEditor,'Plain')}).getByRole('textbox',{name:en.cardTitle}).fill('Not Late');
  await page.goBack();
  const late=inner.getByRole('dialog',{name:'Late'});
  await expect(late).toBeVisible();
  await expect(late.locator('.quick-name')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(frontOf(inner,cards.Late).locator('.card-title-text')).toHaveText('Late');

  // Selected with Shift and a press, then labelled, marked complete, moved and archived together.
  const selectedOnes=[cards.Late,cards.Plain,cards.Launch];
  for(const id of selectedOnes) await frontOf(inner,id).click({modifiers:['Shift']});
  const bar=inner.getByRole('region',{name:fill(en.selectedCount,'3')});
  await expect(bar).toBeVisible();
  await expect(frontOf(inner,cards.Late)).toHaveClass(/selected/);
  await page.screenshot({path:test.info().outputPath(`plan-board-bulk-en.png`)});
  // Every part of a front and of the bar is drawn or left out, never written as nothing.
  await expect(inner.locator('#canvas')).not.toContainText(/null|undefined|false/);
  await expect(bar).not.toContainText(/null|undefined|false/);
  await bar.getByRole('button',{name:en.labels,exact:true}).click();
  await bar.getByRole('button',{name:fill(en.bulkLabelOn,'Video')}).click();
  await expect(inner.locator('#status')).toHaveText(fill(en.bulkLabelled,'3'));
  for(const id of selectedOnes) await expect(frontOf(inner,id).locator('.label-bar')).toHaveAttribute('aria-label','Video');
  for(const id of selectedOnes) await frontOf(inner,id).click({modifiers:['Shift']});
  await inner.getByRole('region',{name:fill(en.selectedCount,'3')}).getByRole('button',{name:en.markIncomplete}).click();
  await expect(inner.locator('#status')).toHaveText(fill(en.bulkIncomplete,'3'));
  // An unchecked box shows under the pointer.
  await expect(frontOf(inner,cards.Plain).locator('.front-complete')).toHaveAttribute('aria-checked','false');
  await frontOf(inner,cards.Plain).hover();
  await expect(frontOf(inner,cards.Plain).getByRole('checkbox',{name:fill(en.markComplete,'Plain')})).toHaveAttribute('aria-checked','false');
  for(const id of [cards.Late,cards.Plain]) await frontOf(inner,id).click({modifiers:['Shift']});
  const two=inner.getByRole('region',{name:fill(en.selectedCount,'2')});
  await two.getByRole('button',{name:en.moveAction,exact:true}).click();
  await two.getByRole('dialog',{name:en.bulkMoveTitle}).getByRole('combobox',{name:en.list}).selectOption({label:'Doing'});
  await two.getByRole('dialog',{name:en.bulkMoveTitle}).getByRole('button',{name:en.move,exact:true}).click();
  await expect(inner.locator('#status')).toHaveText(fill(en.bulkMoved,'2'));
  await expect(doingList.locator(`[data-card="${cards.Late}"]`)).toHaveCount(1);
  await expect(doingList.locator(`[data-card="${cards.Plain}"]`)).toHaveCount(1);
  for(const id of [cards.Late,cards.Plain]) await frontOf(inner,id).click({modifiers:['Shift']});
  await inner.getByRole('region',{name:fill(en.selectedCount,'2')}).getByRole('button',{name:en.archiveCard,exact:true}).click();
  await expect(inner.locator('#status')).toHaveText(fill(en.bulkArchived,'2'));
  await expect(frontOf(inner,cards.Late)).toHaveCount(0);
  // Escape lets a selection go.
  await frontOf(inner,cards.Launch).click({modifiers:['Shift']});
  await expect(inner.getByRole('region',{name:fill(en.selectedCount,'1')})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(inner.locator('.bulk-bar')).toBeHidden();
  await expect(frontOf(inner,cards.Launch)).not.toHaveClass(/selected/);
 } finally { await context.close(); }
});

test('a link on a front is selected with Shift and keeps the focus, a bulk act goes once and is tried again, dates hide complete with the board, a rename drops a board link, and Back opens a card whole from its quick editor (#1378)',async({browser})=>{
 test.setTimeout(150_000);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Front details'})).body.id as string;
  const elsewhere=(await call(request,'POST','boards',{name:'Linked away'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  await page.goto(frame);
  const origin=new URL(page.url()).origin;
  const ids:Record<string,string>={};
  for(const name of ['https://example.com/guide','Words','Done','Plain',`${origin}${frame}/b/${elsewhere}`]) ids[name]=(await call(request,'POST',`lists/${list}/cards`,{name})).body.id;
  const link=ids['https://example.com/guide'], toBoard=ids[`${origin}${frame}/b/${elsewhere}`];
  await call(request,'PATCH',`cards/${ids.Done}`,{dates:{start:null,due:'2026-01-02T09:00:00.000Z',repeat:null,reminder:null}});
  await call(request,'PATCH',`cards/${ids.Done}`,{complete:true,due:'2026-01-02T09:00:00.000Z'});
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await expect(frontOf(inner,toBoard).locator('.board-preview a')).toHaveText('Linked away');

  // Shift with a press on the link's own words selects the card, and opens nothing.
  await frontOf(inner,link).locator('.link-site').click({modifiers:['Shift']});
  await expect(frontOf(inner,link)).toHaveClass(/selected/);
  expect(context.pages()).toHaveLength(1);
  await page.keyboard.press('Escape');
  // A link with the keyboard's focus keeps it when someone else's change draws the board again.
  const anchor=frontOf(inner,link).locator('.link-preview a');
  await anchor.focus();
  await call(request,'POST',`boards/${board}/lists`,{name:'Later'});
  await expect(inner.locator('.list-name:text-is("Later")')).toBeVisible();
  await expect(anchor).toBeFocused();

  // A bulk act goes once while it is on its way; one that failed is tried again.
  let sent=0, release:()=>void=()=>{};
  const held=new Promise<void>(resolve=>{ release=resolve; });
  await page.route('**/api/boards/*/cards/bulk',async route=>{ sent++; await held; await route.fulfill({status:500,contentType:'application/json',body:'{"error":"failed"}'}); });
  for(const id of [ids.Words,ids.Plain]) await frontOf(inner,id).click({modifiers:['Shift']});
  const bar=inner.getByRole('region',{name:fill(en.selectedCount,'2')});
  const archive=bar.getByRole('button',{name:en.archiveCard,exact:true});
  await archive.click();
  await expect(archive).toBeDisabled();
  expect(sent).toBe(1);
  release();
  await expect(archive).toBeEnabled();
  expect(sent).toBe(1);
  await page.unroute('**/api/boards/*/cards/bulk');
  await archive.click();
  await expect(inner.locator('#status')).toHaveText(fill(en.bulkArchived,'2'));
  await expect(frontOf(inner,ids.Words)).toHaveCount(0);

  // A complete card's dates say so while the board shows complete status, and not once it does not.
  await expect(frontOf(inner,ids.Done).locator('.dates-badge')).toHaveAttribute('data-state','done');
  expect((await call(request,'PATCH',`boards/${board}`,{showComplete:false})).status).toBe(200);
  await page.reload();
  await expect(frontOf(inner,ids.Done).locator('.dates-badge')).toHaveAttribute('data-state','overdue');
  await expect(frontOf(inner,ids.Done).locator('.front-complete')).toHaveCount(0);

  // Renamed to the address of no board, a link to a board is a web link: the board it named is not shown.
  const missing=`${origin}${frame}/b/70000000-0000-4000-8000-00000000dead`;
  await frontOf(inner,toBoard).hover();
  await frontOf(inner,toBoard).locator('.front-edit').click();
  const quick=inner.getByRole('dialog',{name:fill(en.quickEditor,`${origin}${frame}/b/${elsewhere}`)});
  await quick.getByRole('textbox',{name:en.cardTitle}).fill(missing);
  const saved=page.waitForResponse(answer=>answer.url().endsWith(`/cards/${toBoard}`)&&answer.request().method()==='PATCH');
  await quick.getByRole('textbox',{name:en.cardTitle}).press('Enter');
  await saved;
  await expect(frontOf(inner,toBoard)).toHaveClass(/link-card/);
  await expect(frontOf(inner,toBoard).locator('.board-preview')).toHaveCount(0);
  await expect(frontOf(inner,toBoard).locator('.link-address')).toHaveText(missing);

  // A card opened whole and closed, then its quick editor: Back opens it whole again, with its comments and their box.
  await frontOf(inner,ids.Done).click();
  await expect(page).toHaveURL(new RegExp(`/c/${ids.Done}$`));
  await page.keyboard.press('Escape');
  await frontOf(inner,ids.Done).hover();
  await frontOf(inner,ids.Done).getByRole('button',{name:fill(en.quickEdit,'Done')}).click();
  await expect(inner.getByRole('dialog',{name:fill(en.quickEditor,'Done')})).toBeVisible();
  await page.goBack();
  const whole=inner.getByRole('dialog',{name:'Done'});
  await expect(whole).toBeVisible();
  await whole.getByRole('button',{name:en.writeComment}).click();
  await expect(whole.getByRole('textbox',{name:en.writeComment})).toBeVisible();
 } finally { await context.close(); }
});

test("the quick editor's Labels popover keeps its place under its button when another person's change draws the board again (#5498)",async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Labels stay'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Autumn pictures'})).body.id as string;
  expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await frontOf(inner,card).focus();
  await page.keyboard.press('e');
  const quick=inner.getByRole('dialog',{name:fill(en.quickEditor,'Autumn pictures')});
  const button=quick.getByRole('button',{name:en.editLabels});
  await button.click();
  const labels=quick.getByRole('dialog',{name:en.labels});
  await expect(labels).toHaveAttribute('data-placed','true');
  await expect(labels.getByRole('searchbox')).toBeFocused();
  /** Where the popover stands from its button's start edge and foot, and its width. */
  const stands=async()=>{ const [shown,from]=await Promise.all([labels.boundingBox(),button.boundingBox()]); return shown&&from&&{x:Math.round(shown.x-from.x),y:Math.round(shown.y-from.y-from.height),width:Math.round(shown.width)}; };
  expect(await stands()).toEqual({x:0,y:8,width:304});

  // The other person's new label shows in the popover, so the editor was drawn again under it.
  expect((await call(other.page.request,'POST',`boards/${board}/labels`,{name:'Photography',colour:'green'})).status).toBeLessThan(300);
  await expect(labels.getByRole('checkbox',{name:'Photography'})).toBeVisible();
  await expect(labels.getByRole('searchbox')).toBeFocused();
  await expect(labels).toHaveAttribute('data-placed','true');
  expect(await stands()).toEqual({x:0,y:8,width:304});
 } finally { await Promise.all([context.close(),other.context.close()]); }
});

test("a label's long name shown on a card's front stays on one line inside its card, cut with an ellipsis, at 1400 and 390 px (#4911)",async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Long labels'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Autumn pictures'})).body.id as string;
  for(const [name,colour] of [['Photography and retouching of every picture in the autumn campaign','green'],['Video','sky_bold']]) {
   const label=(await call(request,'POST',`boards/${board}/labels`,{name,colour})).body.id as string;
   expect((await call(request,'POST',`cards/${card}/labels`,{label})).status).toBeLessThan(300);
  }
  await page.goto(`${frame}/b/${board}`);
  const front=frontOf(inside(page),card);
  await front.focus();
  await page.keyboard.press(';');
  for(const width of [1400,390]) {
   await page.setViewportSize({width,height:900});
   await expect(front.locator('.front-labels.named .chip')).toHaveCount(2);
   // An ellipsis is drawn only by a block that clips its own words, never by a flex box. The card front's label is 16 px high.
   // On a phone the pencil always shows, so it has its own place beside the names.
   await expect.poll(()=>front.evaluate((element,narrow)=>{
    const whole=element.getBoundingClientRect(), pencil=element.querySelector('.front-edit')!.getBoundingClientRect();
    return [...element.querySelectorAll('.front-labels.named .chip')].map(chip=>{
     const box=chip.getBoundingClientRect(), style=getComputedStyle(chip), words=document.createRange();
     words.selectNodeContents(chip);
     return {inCard:box.left>=whole.left&&box.right<=whole.right&&box.top>=whole.top&&box.bottom<=whole.bottom,clear:narrow?box.right<=pencil.left||box.top>=pencil.bottom:true,height:box.height,
      lines:new Set([...words.getClientRects()].map(line=>Math.round(line.top))).size,ellipsis:style.display==='block'&&style.textOverflow==='ellipsis',cut:chip.scrollWidth>chip.clientWidth};
    });
   },width===390),{message:`${width} px`}).toEqual([true,false].map(cut=>({inCard:true,clear:true,height:16,lines:1,ellipsis:true,cut})));
   await page.screenshot({path:test.info().outputPath(`long-labels-${width}.png`)});
  }
 } finally { await context.close(); }
});

test('no more than 20 cards are selected together, and the 21st is refused with why (#1378)',async({browser})=>{
 test.setTimeout(120_000);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Twenty-one'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Many'})).body.id as string;
  const ids:string[]=[];
  for(let index=1;index<=21;index++) ids.push((await call(request,'POST',`lists/${list}/cards`,{name:`Card ${index}`})).body.id);
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  for(const id of ids.slice(0,20)) await frontOf(inner,id).click({modifiers:['Shift']});
  await expect(inner.getByRole('region',{name:fill(en.selectedCount,'20')})).toBeVisible();
  await frontOf(inner,ids[20]).click({modifiers:['Shift']});
  await expect(inner.locator('#status')).toHaveText(fill(en.selectionFull,'20'));
  await expect(frontOf(inner,ids[20])).not.toHaveClass(/selected/);
  await expect(inner.getByRole('region',{name:fill(en.selectedCount,'20')})).toBeVisible();
 } finally { await context.close(); }
});

// #2536: right-click is a second door, never a door of its own. On a card front it opens the quick editor (what E and
// the edit button open), on a list's head the list's actions at the pointer, on a card of the selection the acts on the
// selection; the browser keeps its menu on selected text, in a text field, with Shift held, on the board's background,
// and for an Observer, who has no edit button; a finger's long press still carries the card.
/** Whether the page let the browser's menu open for the last right-click: read after the page's own listeners. */
const browserMenu=(inner:FrameLocator)=>inner.locator('html').evaluate(()=>(window as unknown as {lastMenu?:boolean}).lastMenu);
const watchMenus=(inner:FrameLocator)=>inner.locator('html').evaluate(()=>{ window.addEventListener('contextmenu',event=>{ (window as unknown as {lastMenu?:boolean}).lastMenu=!event.defaultPrevented; event.preventDefault(); }); });
test(`right-click opens a card's quick editor, a list's actions at the pointer and the selection's acts, and leaves the browser's menu elsewhere (#2536)`,async({browser})=>{
 test.setTimeout(150_000);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const observer=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(request,'POST','boards',{name:`Right en`})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const cards:Record<string,string>={};
  for(const name of ['First','Second','Third']) cards[name]=(await call(request,'POST',`lists/${ideas}/cards`,{name})).body.id;
  expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'observer'})).status).toBe(201);
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  await expect(frontOf(inner,cards.First)).toBeVisible();
  await watchMenus(inner);

  // On a card front: its quick editor, over the card, its name ready to type over.
  await frontOf(inner,cards.Second).click({button:'right'});
  const quick=inner.getByRole('dialog',{name:fill(en.quickEditor,'Second')});
  await expect(quick).toBeVisible();
  expect(await browserMenu(inner)).toBe(false);
  await expect(quick.getByRole('textbox',{name:en.cardTitle})).toBeFocused();
  const front=(await frontOf(inner,cards.Second).boundingBox())!, editor=(await quick.locator('.quick-card').boundingBox())!;
  expect(Math.abs(editor.y-front.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(editor.x-front.x)).toBeLessThanOrEqual(2);
  await page.screenshot({path:test.info().outputPath(`plan-board-right-click-card-en.png`)});
  // In the editor's own field the browser's menu stays.
  await quick.getByRole('textbox',{name:en.cardTitle}).click({button:'right'});
  expect(await browserMenu(inner)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(quick).toBeHidden();

  // On a list's head: its actions, the menu's start corner at the pointer.
  const head=inner.locator(`[data-list="${ideas}"] .list-head`);
  const headBox=(await head.boundingBox())!;
  const pointer={x:headBox.width/2,y:headBox.height/2};
  await head.click({button:'right',position:pointer});
  const menu=inner.getByRole('menu',{name:fill(en.listActions,'Ideas')});
  await expect(menu).toBeVisible();
  expect(await browserMenu(inner)).toBe(false);
  const menuBox=(await menu.boundingBox())!, at={x:headBox.x+pointer.x,y:headBox.y+pointer.y};
  expect(Math.abs(menuBox.y-at.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(menuBox.x-at.x)).toBeLessThanOrEqual(2);
  await expect(menu.getByRole('menuitem',{name:en.menuAddCard})).toBeVisible();
  await page.screenshot({path:test.info().outputPath(`plan-board-right-click-list-en.png`)});
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  // Its ⋯ still opens the menu under itself.
  await head.getByRole('button',{name:fill(en.listActions,'Ideas')}).click();
  const button=(await head.getByRole('button',{name:fill(en.listActions,'Ideas')}).boundingBox())!;
  // 8px under it, or as low as the frame lets it whole (list-menu.js placeMenu): the frame is shorter under the Work
  // page's tabs (#3701).
  const opened=(await menu.boundingBox())!, frameBox=(await page.locator('iframe').boundingBox())!;
  expect(Math.abs(opened.y-Math.min(button.y+button.height+8,frameBox.y+frameBox.height-4-opened.height))).toBeLessThanOrEqual(2);
  await page.keyboard.press('Escape');

  // With Shift held, on selected text, and on the board's background: the browser's menu.
  await frontOf(inner,cards.First).click({button:'right',modifiers:['Shift']});
  expect(await browserMenu(inner)).toBe(true);
  await expect(inner.getByRole('dialog',{name:fill(en.quickEditor,'First')})).toHaveCount(0);
  // A card's text cannot be selected (user-select: none); a list's can, and its head then gives the browser's menu.
  await inner.locator(`[data-list="${ideas}"]`).evaluate(node=>{ const range=document.createRange(); range.selectNodeContents(node); getSelection()!.removeAllRanges(); getSelection()!.addRange(range); });
  await head.click({button:'right',position:pointer});
  expect(await browserMenu(inner)).toBe(true);
  await expect(inner.locator('.list-menu')).toHaveCount(0);
  await inner.locator('html').evaluate(()=>getSelection()!.removeAllRanges());
  const canvasBox=(await inner.locator('#canvas').boundingBox())!;
  await page.mouse.click(canvasBox.x+canvasBox.width-40,canvasBox.y+canvasBox.height-40,{button:'right'});
  expect(await browserMenu(inner)).toBe(true);
  await expect(inner.locator('.list-menu')).toHaveCount(0);
  // In the composer's field too.
  await inner.locator(`[data-list="${ideas}"]`).getByRole('button',{name:`+ ${en.addCard}`}).click();
  await inner.locator(`[data-list="${ideas}"] .composer textarea`).click({button:'right'});
  expect(await browserMenu(inner)).toBe(true);
  await inner.locator(`[data-list="${ideas}"] .composer textarea`).press('Escape');

  // On a card of the selection: the acts on the selection, as before.
  for(const id of [cards.First,cards.Third]) await frontOf(inner,id).click({modifiers:['Shift']});
  const bar=inner.getByRole('region',{name:fill(en.selectedCount,'2')});
  await expect(bar).toBeVisible();
  await frontOf(inner,cards.Third).click({button:'right'});
  expect(await browserMenu(inner)).toBe(false);
  await expect(bar.getByRole('button').first()).toBeFocused();
  await expect(inner.getByRole('dialog',{name:fill(en.quickEditor,'Third')})).toHaveCount(0);
  await page.keyboard.press('Escape');

  // An Observer has no edit button and no ⋯: the browser's menu, on a card and on a list's head.
  await observer.page.goto(`${frame}/b/${board}`);
  const seen=inside(observer.page);
  await expect(frontOf(seen,cards.First)).toBeVisible();
  await expect(frontOf(seen,cards.First).locator('.front-edit')).toHaveCount(0);
  await watchMenus(seen);
  await frontOf(seen,cards.First).click({button:'right'});
  expect(await browserMenu(seen)).toBe(true);
  await seen.locator(`[data-list="${ideas}"] .list-head`).click({button:'right'});
  expect(await browserMenu(seen)).toBe(true);
  await expect(seen.locator('.quick-editor, .list-menu')).toHaveCount(0);
 } finally { await Promise.all([context.close(),observer.context.close()]); }
});

test('on a phone a long press still carries a card, and opens no quick editor (#2536)',async({browser})=>{
 test.setTimeout(120_000);
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 const page=await context.newPage();
 try {
  await signIn(page,'reviewer@example.com',frame);
  const request=page.request;
  const board=(await call(request,'POST','boards',{name:'Right phone'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const held=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Held'})).body.id as string;
  await call(request,'POST',`lists/${ideas}/cards`,{name:'Under'});
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await expect(frontOf(inner,held)).toBeVisible();
  const cdp=await context.newCDPSession(page);
  const box=(await frontOf(inner,held).boundingBox())!;
  const under=(await inner.locator('#canvas li.card',{hasText:'Under'}).boundingBox())!;
  const touch=(type:'touchStart'|'touchMove'|'touchEnd',x=0,y=0)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
  await touch('touchStart',box.x+box.width/2,box.y+10);
  await expect(inner.locator('body.dragging')).toHaveCount(1);
  for(let step=1;step<=10;step++) await touch('touchMove',box.x+box.width/2,box.y+10+(under.y+under.height-4-box.y-10)*step/10);
  await touch('touchEnd');
  await expect.poll(async()=>(await contents(request,board)).lists[0].cards.map(card=>card.name)).toEqual(['Under','Held']);
  await expect(inner.locator('.quick-editor')).toHaveCount(0);
 } finally { await context.close(); }
});
