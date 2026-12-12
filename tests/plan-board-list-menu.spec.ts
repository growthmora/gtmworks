import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { holdErasure } from './plan-board-erasure';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// #1380 (spec #1365, stories 27 and 28): a list's menu. Add card, copy the list, move it on its board or to another,
// move all its Plan cards, sort them by date made, name or due date, archive all of them or the complete ones, watch it,
// pin it, give it a colour, collapse it and set a card limit that warns when passed; each act an activity entry. First at
// the Add-on's HTTP interface through gtmworks's gate, then as a person sees it, in English and in Arabic.
const reviewer='20000000-0000-0000-0000-000000000003', manager='20000000-0000-0000-0000-000000000002';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const en=catalogues.en;
const ar=catalogues.ar;
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qAtc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame,viewport={width:1600,height:900}) {
 const context=await browser.newContext({viewport});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown,prefix=addon) {
 const answer=await request.fetch(`${prefix}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
type Entry={kind:string,at:string,list:string|null,card:string|null,before:unknown,after:unknown,person:{id:string,name:string}};
type List={id:string,name:string,position:number,colour:string|null,collapsed:boolean,pinned:boolean,cardLimit:number|null,watching:boolean,cards:Array<{id:string,name:string,position:number}>};
const activity=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/activity`)).body as Entry[];
const contents=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}`)).body as {lists:List[],archivedLists:List[]};
const shape=(lists:List[])=>lists.map(list=>[list.name,list.cards.map(card=>card.name)]);

test('through the gate, every act of the list menu is made and is an activity entry with its before and after',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Menu acts'})).body.id;
  // A list's card limit is the List Limits Power-Up's (#2449): turned on first.
  expect((await call(request,'PATCH',`boards/${board}/features`,{feature:'listLimits',on:true})).status).toBe(200);
  const elsewhere=(await call(request,'POST','boards',{name:'Elsewhere'})).body.id;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body;
  const doing=(await call(request,'POST',`boards/${board}/lists`,{name:'Doing'})).body;
  const there=(await call(request,'POST',`boards/${elsewhere}/lists`,{name:'There'})).body;
  const cards:Record<string,{id:string,position:number}>={};
  for(const name of ['Banana','apple','Cherry']) cards[name]=(await call(request,'POST',`lists/${ideas.id}/cards`,{name})).body;
  // Due dates and completeness, which the open card sets (a later ticket), for the sort and the archive of complete cards.
  query(`update plan_board.cards set due_at=now()+interval '2 days' where id='${cards.Cherry.id}';
   update plan_board.cards set due_at=now()+interval '1 day', complete=true where id='${cards.Banana.id}'`);
  const since=(await activity(request,board)).length;

  // A list's own settings: each one change, and a change to what it already is writes nothing.
  for(const body of [{colour:'teal'},{collapsed:true},{collapsed:false},{pinned:true},{cardLimit:2},{watching:true},{colour:'teal'}]) {
   expect((await call(request,'PATCH',`lists/${doing.id}`,body)).status,JSON.stringify(body)).toBe(200);
  }
  let read=await contents(request,board);
  // A pinned list is first on its board.
  expect(read.lists.map(list=>[list.name,list.colour,list.collapsed,list.pinned,list.cardLimit,list.watching]))
   .toEqual([['Doing','teal',false,true,2,true],['Ideas',null,false,false,null,false]]);
  // Watching is each person's own: another Member does not watch it.
  const other=await signedIn(browser,'manager@example.com');
  try { expect((await contents(other.page.request,board)).lists[0].watching).toBe(false); } finally { await other.context.close(); }

  // Sorted by name, then by due date (the cards with none last), then by the date made, newest first.
  const sorted=async(by:string)=>{ expect((await call(request,'POST',`lists/${ideas.id}/sort`,{by})).status).toBe(200); return (await contents(request,board)).lists.find(list=>list.id===ideas.id)!.cards.map(card=>card.name); };
  expect(await sorted('name')).toEqual(['apple','Banana','Cherry']);
  expect(await sorted('due')).toEqual(['Banana','Cherry','apple']);
  expect(await sorted('newest')).toEqual(['Cherry','apple','Banana']);
  // Sorting it again changes no place and writes nothing.
  expect((await call(request,'POST',`lists/${ideas.id}/sort`,{by:'newest'})).body).toEqual({cards:[]});
  expect(await sorted('oldest')).toEqual(['Banana','apple','Cherry']);

  // Copied right after itself, with its cards in order, its colour and card limit.
  const copy=(await call(request,'POST',`lists/${doing.id}/copy`,{name:'Doing again'})).body;
  expect([copy.name,copy.colour,copy.cardLimit,copy.pinned,copy.watching]).toEqual(['Doing again','teal',2,false,false]);
  const ideasCopy=(await call(request,'POST',`lists/${ideas.id}/copy`,{name:'Ideas (copy)'})).body;
  expect(ideasCopy.cards.map((card:{name:string})=>card.name)).toEqual(['Banana','apple','Cherry']);
  // Each copy goes right after its list among the lists that are not pinned (a copy is not pinned).
  read=await contents(request,board);
  expect(read.lists.map(list=>list.name)).toEqual(['Doing','Ideas','Ideas (copy)','Doing again']);

  // All of Ideas's cards moved to the end of Doing again.
  const moved=(await call(request,'POST',`lists/${ideas.id}/move-cards`,{list:copy.id})).body;
  expect(moved.cards).toHaveLength(3);
  read=await contents(request,board);
  expect(shape(read.lists)).toEqual([['Doing',[]],['Ideas',[]],['Ideas (copy)',['Banana','apple','Cherry']],['Doing again',['Banana','apple','Cherry']]]);

  // The complete cards archived, then all the rest of the copy's.
  expect((await call(request,'POST',`lists/${ideasCopy.id}/archive-cards`,{which:'complete'})).body.cards).toHaveLength(1);
  expect((await call(request,'POST',`lists/${ideasCopy.id}/archive-cards`,{which:'all'})).body.cards).toHaveLength(2);
  read=await contents(request,board);
  expect(shape(read.lists)[2]).toEqual(['Ideas (copy)',[]]);

  // Doing again moved to the other board, before There, with its cards.
  const away=(await call(request,'PATCH',`lists/${copy.id}`,{board:elsewhere,position:there.position/2})).body;
  expect([away.board,away.position]).toEqual([elsewhere,there.position/2]);
  expect(shape((await contents(request,board)).lists).map(([name])=>name)).toEqual(['Doing','Ideas','Ideas (copy)']);
  expect(shape((await contents(request,elsewhere)).lists)).toEqual([['Doing again',['Banana','apple','Cherry']],['There',[]]]);
  expect(laneRows(`select count(*)::int as n from plan_board.cards where list_id='${copy.id}' and board_id<>'${elsewhere}'`)).toEqual([{n:0}]);
  // And a card that moved with it moves on its new board.
  const banana=(await contents(request,elsewhere)).lists[0].cards[0];
  expect((await call(request,'PATCH',`cards/${banana.id}`,{list:there.id,position:1})).status).toBe(200);

  // Every act, newest first, with its values before and after.
  const entries=(await activity(request,board)).slice(0,-since);
  const pairs=entries.map(entry=>[entry.kind,entry.before,entry.after]);
  expect(pairs.slice(0,1)).toEqual([['list.moved',{board,position:copy.position},{board:elsewhere,position:there.position/2}]]);
  expect(pairs.filter(([kind])=>kind==='card.archived')).toHaveLength(3);
  expect(pairs.filter(([kind])=>kind==='card.moved')).toEqual([0,1,2].map(()=>['card.moved',expect.objectContaining({list:ideas.id}),expect.objectContaining({list:copy.id})]));
  expect(pairs.filter(([kind])=>kind==='list.copied')).toEqual([
   ['list.copied',{list:ideas.id,name:'Ideas'},{name:'Ideas (copy)',position:ideasCopy.position}],
   ['list.copied',{list:doing.id,name:'Doing'},{name:'Doing again',position:copy.position}],
  ]);
  // A copied card's entry names the card it was copied from.
  expect(entries.filter(entry=>entry.kind==='card.created').map(entry=>(entry.after as {copiedFrom:string}).copiedFrom).sort())
   .toEqual([cards.Banana.id,cards.apple.id,cards.Cherry.id].sort());
  expect(pairs.filter(([kind])=>kind==='list.sorted').map(([,,after])=>(after as {by:string}).by)).toEqual(['oldest','newest','due','name']);
  expect(pairs.filter(([kind])=>!['list.moved','card.archived','card.moved','list.copied','card.created','list.sorted'].includes(kind as string))).toEqual([
   ['list.watched',{watching:false},{watching:true}],
   ['list.limitChanged',{cardLimit:null},{cardLimit:2}],
   ['list.pinned',{pinned:false},{pinned:true}],
   ['list.expanded',{collapsed:true},{collapsed:false}],
   ['list.collapsed',{collapsed:false},{collapsed:true}],
   ['list.colourChanged',{colour:null},{colour:'teal'}],
  ]);
  for(const entry of entries) expect(entry.person).toEqual({id:reviewer,name:'مراجع'});
  // The other board has the move too.
  expect((await activity(request,elsewhere)).map(entry=>entry.kind).slice(0,2)).toEqual(['card.moved','list.moved']);
 } finally { await context.close(); }
});

test('through the gate, a list menu act that cannot be made is refused and leaves no activity',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const other=await signedIn(browser,'multi@example.com','/c/aleem/home');
 try {
  const board=(await call(page.request,'POST','boards',{name:'Menu refusals'})).body.id;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  const shut=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Shut'})).body.id;
  await call(page.request,'POST',`lists/${list}/cards`,{name:'A card'});
  await call(page.request,'PATCH',`lists/${shut}`,{archived:true});
  const elsewhere=(await call(page.request,'POST','boards',{name:'Menu elsewhere'})).body.id;
  const theirs=(await call(page.request,'POST',`boards/${elsewhere}/lists`,{name:'Theirs'})).body.id;
  const before=(await activity(page.request,board)).length;
  const none='0b0a0000-0000-4000-8000-00000000dead';
  for(const [method,path,body,reason] of [
   ['PATCH',`lists/${list}`,{colour:'chartreuse'},'colourInvalid'],['PATCH',`lists/${list}`,{colour:'#ff0000'},'colourInvalid'],
   ['PATCH',`lists/${list}`,{collapsed:'yes'},'collapsedInvalid'],['PATCH',`lists/${list}`,{pinned:1},'pinnedInvalid'],
   ['PATCH',`lists/${list}`,{watching:null},'watchingInvalid'],['PATCH',`lists/${list}`,{watching:'no'},'watchingInvalid'],
   ['PATCH',`lists/${list}`,{cardLimit:0},'limitInvalid'],['PATCH',`lists/${list}`,{cardLimit:5001},'limitInvalid'],['PATCH',`lists/${list}`,{cardLimit:2.5},'limitInvalid'],
   ['PATCH',`lists/${list}`,{colour:'teal',pinned:true},'oneChange'],['PATCH',`lists/${list}`,{board:elsewhere,name:'X'},'oneChange'],
   ['PATCH',`lists/${list}`,{board:none,position:1},'boardInvalid'],['PATCH',`lists/${list}`,{board:'nope',position:1},'boardInvalid'],
   ['PATCH',`lists/${list}`,{board:elsewhere,position:0},'positionInvalid'],
   ['POST',`lists/${list}/copy`,{name:'  '},'nameMissing'],['POST',`lists/${list}/copy`,{name:'x'.repeat(513)},'nameTooLong'],
   ['POST',`lists/${list}/move-cards`,{list},'listInvalid'],['POST',`lists/${list}/move-cards`,{list:shut},'listInvalid'],
   ['POST',`lists/${list}/move-cards`,{list:theirs},'listInvalid'],['POST',`lists/${list}/move-cards`,{},'listInvalid'],
   ['POST',`lists/${list}/sort`,{by:'colour'},'sortInvalid'],['POST',`lists/${list}/sort`,{by:'constructor'},'sortInvalid'],
   ['POST',`lists/${list}/archive-cards`,{which:'some'},'whichInvalid'],
  ] as const) expect(await call(page.request,method,path,body),`${method} ${path} ${JSON.stringify(body)}`).toEqual({status:400,body:{error:reason}});
  // An archived list is out of the board: none of its menu's acts reach it, and it is not moved to another board.
  for(const act of ['copy','move-cards','sort','archive-cards']) expect((await call(page.request,'POST',`lists/${shut}/${act}`,{name:'A',list,by:'name',which:'all'})).status,act).toBe(404);
  expect((await call(page.request,'PATCH',`lists/${shut}`,{board:elsewhere,position:1})).status).toBe(404);
  for(const body of [{colour:'teal'},{collapsed:true},{pinned:true},{cardLimit:3},{watching:true}]) {
   expect((await call(page.request,'PATCH',`lists/${shut}`,body)).status,JSON.stringify(body)).toBe(404);
  }
  // A Viewer reads and changes nothing; another Company's Member reaches nothing, nor moves a list to this Company's board.
  for(const act of ['copy','move-cards','sort','archive-cards']) {
   expect(await call(viewer.page.request,'POST',`lists/${list}/${act}`,{name:'Mine',list:shut,by:'name',which:'all'}),act).toEqual({status:403,body:{error:'readOnly'}});
  }
  expect(await call(viewer.page.request,'PATCH',`lists/${list}`,{colour:'teal'})).toEqual({status:403,body:{error:'readOnly'}});
  query(`insert into public.company_addons(company_id,addon,turned_on) values ('10000000-0000-0000-0000-000000000003','plan-board',true)
   on conflict (company_id,addon) do update set turned_on=true`);
  const aleem='/c/aleem/plan/addon';
  for(const act of ['copy','move-cards','sort','archive-cards']) {
   expect((await call(other.page.request,'POST',`lists/${list}/${act}`,{name:'Mine',list:shut,by:'name',which:'all'},aleem)).status,act).toBe(404);
  }
  expect((await call(other.page.request,'PATCH',`lists/${list}`,{pinned:true},aleem)).status).toBe(404);
  const ownBoard=(await call(other.page.request,'POST','boards',{name:'Aleem board'},aleem)).body.id;
  const ownList=(await call(other.page.request,'POST',`boards/${ownBoard}/lists`,{name:'Aleem list'},aleem)).body.id;
  expect((await call(other.page.request,'PATCH',`lists/${ownList}`,{board,position:1},aleem)).body).toEqual({error:'boardInvalid'});
  // Asked from a board the list is not on (it moved away while the page showed it there): refused, and the page reads again.
  for(const act of ['copy','move-cards','sort','archive-cards']) {
   expect(await call(page.request,'POST',`lists/${list}/${act}`,{name:'A',list:shut,by:'name',which:'all',board:elsewhere}),act).toEqual({status:409,body:{error:'changed'}});
  }
  expect((await activity(page.request,board)).length).toBe(before);
 } finally { await Promise.all([context.close(),viewer.context.close(),other.context.close()]); }
});

test('a list does not cross between a board an Administrator asked to delete and a board that stays',async({browser})=>{
 const aleemId='10000000-0000-0000-0000-000000000003', aleem='/c/aleem/plan/addon';
 query(`insert into public.company_addons(company_id,addon,turned_on) values ('${aleemId}','plan-board',true)
  on conflict (company_id,addon) do update set turned_on=true`);
 const {context,page}=await signedIn(browser,'multi@example.com','/c/aleem/home');
 // Held pending, then let go: the eraser takes the request and deletes the board asked for (#1738).
 let hold: Awaited<ReturnType<typeof holdErasure>>|undefined;
 try {
  const old=(await call(page.request,'POST','boards',{name:'Going'},aleem)).body.id;
  const oldList=(await call(page.request,'POST',`boards/${old}/lists`,{name:'Old list'},aleem)).body.id;
  const kept=(await call(page.request,'POST','boards',{name:'Staying'},aleem)).body.id;
  const newList=(await call(page.request,'POST',`boards/${kept}/lists`,{name:'New list'},aleem)).body.id;
  // The request's cutoff falls between the two boards: the first goes, the second stays.
  hold=await holdErasure(aleemId,`(select made_at-interval '1 microsecond' from plan_board.boards where id='${kept}')`);
  expect(await call(page.request,'PATCH',`lists/${oldList}`,{board:kept,position:1},aleem)).toEqual({status:409,body:{error:'erasing'}});
  expect(await call(page.request,'PATCH',`lists/${newList}`,{board:old,position:1},aleem)).toEqual({status:409,body:{error:'erasing'}});
  await hold.release();
  // Once let go, the Add-on deletes the board asked for, and the list made after the request stays where it was.
  await expect.poll(()=>query(`select count(*) from plan_board.boards where id='${old}'`).trim(),{timeout:15000}).toBe('0');
  expect((await call(page.request,'GET',`boards/${kept}`,undefined,aleem)).body.lists.map((list:List)=>list.id)).toEqual([newList]);
 } finally {
  await hold?.dispose();
  await context.close();
 }
});

// ---------- in the browser ----------
const inside=(page:Page)=>page.frameLocator('iframe');
const listNames=(board:FrameLocator)=>board.locator('.list').evaluateAll(lists=>lists.map(list=>list.getAttribute('aria-label')));
const listOf=(board:FrameLocator,name:string)=>board.locator(`.list[aria-label="${name}"]`);
const cardNames=(board:FrameLocator,list:string)=>listOf(board,list).locator('.card').allTextContents();

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`a Member uses every act of a list's menu and sees each as it was recorded, in ${language==='en'?'English':'Arabic'}`,async({browser})=>{
  query(`update public.people set language='${language}' where id='${reviewer}'`);
  const {context,page}=await signedIn(browser,'reviewer@example.com');
  try {
   const request=page.request;
   const boardId=(await call(request,'POST','boards',{name:`List menu ${language}`})).body.id;
   expect((await call(request,'PATCH',`boards/${boardId}/features`,{feature:'listLimits',on:true})).status).toBe(200);
   const next=(await call(request,'POST','boards',{name:`Next quarter ${language}`})).body.id;
   await call(request,'POST',`boards/${next}/lists`,{name:'Later'});
   const lists:Record<string,string>={};
   for(const name of ['Ideas','Doing','Done']) lists[name]=(await call(request,'POST',`boards/${boardId}/lists`,{name})).body.id;
   const made:Record<string,string>={};
   for(const name of ['Banana','apple','Cherry']) made[name]=(await call(request,'POST',`lists/${lists.Ideas}/cards`,{name})).body.id;
   await call(request,'POST',`lists/${lists.Doing}/cards`,{name:'Draft'});
   // Cherry is complete (the open card marks it so, a later ticket).
   query(`update plan_board.cards set complete=true where id='${made.Cherry}'`);
   await page.goto(`${frame}/b/${boardId}`);
   const board=inside(page);
   await expect(board.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   await expect.poll(()=>listNames(board)).toEqual(['Ideas','Doing','Done']);
   const menuOf=async(list:string)=>{ await board.getByRole('button',{name:fill(t.listActions,list),exact:true}).click(); return board.getByRole('menu',{name:fill(t.listActions,list),exact:true}); };

   // Trello's list menu (#2352): 304 px wide, its start edge on the list's "⋯" and its top 8 px below it (or moved up
   // to stay inside the window), in either language.
   const trigger=board.getByRole('button',{name:fill(t.listActions,'Doing'),exact:true});
   await trigger.click();
   const menuBox=await board.getByRole('menu',{name:fill(t.listActions,'Doing'),exact:true}).evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};});
   const triggerBox=await trigger.evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};});
   const view=await board.locator('html').evaluate(()=>({width:innerWidth,height:innerHeight}));
   const wantedLeft=Math.min(Math.max(4,language==='ar'?triggerBox.x+triggerBox.width-menuBox.width:triggerBox.x),view.width-menuBox.width-4);
   expect(Math.abs(menuBox.width-304)).toBeLessThanOrEqual(2);
   expect(Math.abs(menuBox.x-wantedLeft)).toBeLessThanOrEqual(2);
   const below=triggerBox.y+triggerBox.height+8;
   expect(Math.abs(menuBox.y-(below+menuBox.height<=view.height-4?below:Math.max(4,view.height-4-menuBox.height)))).toBeLessThanOrEqual(2);
   await page.keyboard.press('Escape');

   // Sort by card name.
   await (await menuOf('Ideas')).getByRole('menuitem',{name:t.sortBy}).click();
   await board.getByRole('dialog',{name:t.sortBy.replace(/…$/,'')}).getByRole('button',{name:t.sortName}).click();
   await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['apple','Banana','Cherry']);

   // Copy list, with its cards, right after it.
   await (await menuOf('Ideas')).getByRole('menuitem',{name:t.copyList}).click();
   const copyPanel=board.getByRole('dialog',{name:t.copyList.replace(/…$/,'')});
   await expect(copyPanel.getByRole('textbox',{name:t.listName})).toHaveValue('Ideas');
   await copyPanel.getByRole('textbox',{name:t.listName}).fill('Ideas copy');
   await copyPanel.getByRole('button',{name:t.copyListButton}).click();
   await expect.poll(()=>listNames(board)).toEqual(['Ideas','Ideas copy','Doing','Done']);
   await expect.poll(()=>cardNames(board,'Ideas copy')).toEqual(['apple','Banana','Cherry']);

   // Move all cards in the copy to Done.
   await (await menuOf('Ideas copy')).getByRole('menuitem',{name:t.moveAllCards}).click();
   await board.getByRole('dialog',{name:t.moveAllCards.replace(/…$/,'')}).getByRole('button',{name:'Done',exact:true}).click();
   await expect.poll(()=>cardNames(board,'Done')).toEqual(['apple','Banana','Cherry']);
   expect(await cardNames(board,'Ideas copy')).toEqual([]);

   // A card limit of 2 on Done, which holds 3: the list warns.
   await (await menuOf('Done')).getByRole('menuitem',{name:t.setCardLimit}).click();
   const limitPanel=board.getByRole('dialog',{name:t.setCardLimit.replace(/…$/,'')});
   await limitPanel.getByRole('spinbutton',{name:t.cardLimit}).fill('2');
   await limitPanel.getByRole('button',{name:t.save}).click();
   const done=listOf(board,'Done');
   await expect(done.getByLabel(fill(t.cardCountLabel,'3','2'))).toHaveText('3 / 2');
   await expect(done.getByText(t.overLimit)).toBeVisible();
   await expect(done).toHaveClass(/over-limit/);
   // Under it, no warning; passing it again by adding a card warns.
   await (await menuOf('Done')).getByRole('menuitem',{name:t.setCardLimit}).click();
   await limitPanel.getByRole('spinbutton',{name:t.cardLimit}).fill('4');
   await limitPanel.getByRole('button',{name:t.save}).click();
   await expect(done.getByText(t.overLimit)).toHaveCount(0);
   await done.getByRole('button',{name:`+ ${t.addCard}`}).click();
   for(const name of ['Fig','Grape']) { await done.getByRole('textbox',{name:t.cardName}).fill(name); await done.getByRole('textbox',{name:t.cardName}).press('Enter'); }
   await done.getByRole('textbox',{name:t.cardName}).press('Escape');
   await expect(board.locator('#status')).toHaveText(fill(t.passedLimit,'Done'));
   await expect(done.getByText(t.overLimit)).toBeVisible();

   // A colour, a watch and a pin.
   const doingMenu=await menuOf('Doing');
   await doingMenu.getByRole('button',{name:t.listColour}).click();
   await doingMenu.getByRole('menuitemradio',{name:t.colourTeal}).click();
   await expect(listOf(board,'Doing')).toHaveAttribute('data-colour','teal');
   await (await menuOf('Doing')).getByRole('menuitemcheckbox',{name:t.watchList}).click();
   await expect(listOf(board,'Doing').getByRole('img',{name:t.watching})).toBeVisible();
   await expect((await menuOf('Doing')).getByRole('menuitemcheckbox',{name:t.watchList})).toHaveAttribute('aria-checked','true');
   await page.keyboard.press('Escape');
   await (await menuOf('Done')).getByRole('menuitem',{name:t.pinList}).click();
   await expect.poll(()=>listNames(board)).toEqual(['Done','Ideas','Ideas copy','Doing']);
   await expect(done.getByRole('img',{name:t.pinned})).toBeVisible();

   // Collapsed to a strip, opened, and collapsed again.
   await (await menuOf('Doing')).getByRole('menuitem',{name:t.collapseList}).click();
   const expand=board.getByRole('button',{name:fill(t.expandList,'Doing')});
   await expect(expand).toBeVisible();
   expect((await listOf(board,'Doing').boundingBox())!.width).toBeLessThan(80);
   await expand.click();
   await expect(listOf(board,'Doing').locator('.card',{hasText:'Draft'})).toBeVisible();
   await (await menuOf('Doing')).getByRole('menuitem',{name:t.collapseList}).click();
   await expect(expand).toBeVisible();

   // Archive the completed cards of Done (Cherry), then all the cards of Ideas.
   await (await menuOf('Done')).getByRole('menuitem',{name:t.archiveCompleteCards}).click();
   await board.getByRole('dialog',{name:t.archiveCompleteCards.replace(/…$/,'')}).getByRole('button',{name:t.archiveCardsButton}).click();
   await expect.poll(()=>cardNames(board,'Done')).toEqual(['apple','Banana','Fig','Grape']);
   await (await menuOf('Ideas')).getByRole('menuitem',{name:t.archiveAllCards}).click();
   await board.getByRole('dialog',{name:t.archiveAllCards.replace(/…$/,'')}).getByRole('button',{name:t.archiveCardsButton}).click();
   await expect.poll(()=>cardNames(board,'Ideas')).toEqual([]);

   // Move the copy to the start of the other board, then Ideas after Doing on this one.
   await (await menuOf('Ideas copy')).getByRole('menuitem',{name:t.moveList}).click();
   const movePanel=board.getByRole('dialog',{name:t.moveList.replace(/…$/,'')});
   await movePanel.getByRole('combobox',{name:t.boardLabel}).selectOption({label:`Next quarter ${language}`});
   await expect(movePanel.getByRole('combobox',{name:t.positionLabel}).locator('option')).toHaveCount(2);
   await movePanel.getByRole('combobox',{name:t.positionLabel}).selectOption('0');
   await movePanel.getByRole('button',{name:t.moveListButton}).click();
   await expect.poll(()=>listNames(board)).toEqual(['Done','Ideas','Doing']);
   await (await menuOf('Ideas')).getByRole('menuitem',{name:t.moveList}).click();
   await expect(movePanel.getByRole('combobox',{name:t.positionLabel})).toHaveValue('0');
   await movePanel.getByRole('combobox',{name:t.positionLabel}).selectOption('1');
   await movePanel.getByRole('button',{name:t.moveListButton}).click();
   await expect.poll(()=>listNames(board)).toEqual(['Done','Doing','Ideas']);

   // Every act is an entry of the activity, and after a reload each list is as it was left.
   await expect.poll(async()=>(await activity(request,boardId)).map(entry=>entry.kind).slice(0,24),{timeout:15000}).toEqual([
    'list.moved','list.moved','card.archived','card.archived','card.archived','card.archived','list.collapsed','list.expanded','list.collapsed',
    'list.pinned','list.watched','list.colourChanged','card.created','card.created','list.limitChanged','list.limitChanged',
    'card.moved','card.moved','card.moved','card.created','card.created','card.created','list.copied','list.sorted',
   ]);
   expect((await activity(request,next)).map(entry=>[entry.kind,entry.list]).slice(0,1)).toEqual([['list.moved',expect.any(String)]]);
   await page.reload();
   await expect.poll(()=>listNames(board)).toEqual(['Done','Doing','Ideas']);
   // Done holds 4 cards again (Cherry archived), at its limit of 4 and not past it.
   await expect(listOf(board,'Done').getByLabel(fill(t.cardCountLabel,'4','4'))).toHaveText('4 / 4');
   await expect(listOf(board,'Done').getByText(t.overLimit)).toHaveCount(0);
   await expect(listOf(board,'Done').getByRole('img',{name:t.pinned})).toBeVisible();
   await expect(listOf(board,'Doing')).toHaveAttribute('data-colour','teal');
   await expect(board.getByRole('button',{name:fill(t.expandList,'Doing')})).toBeVisible();
   expect(await cardNames(board,'Done')).toEqual(['apple','Banana','Fig','Grape']);
   // The pinned list is at the board's start: on the right in Arabic.
   const [first,second]=await Promise.all([0,1].map(index=>board.locator('.list').nth(index).boundingBox()));
   expect(language==='ar'?first!.x>second!.x:first!.x<second!.x).toBe(true);
   await (await menuOf('Done')).getByRole('menuitem',{name:t.moveList}).click();
   await page.screenshot({path:test.info().outputPath(`plan-board-list-menu-${language}.png`)});
   await page.keyboard.press('Escape');
   // On the other board, the moved list with its cards.
   await page.goto(`${frame}/b/${next}`);
   await expect.poll(()=>listNames(board)).toEqual(['Ideas copy','Later']);
  } finally {
   query(`update public.people set language='en' where id='${reviewer}'`);
   await context.close();
  }
 });
}

test('a list dragged toward the board\'s start stays after the pinned ones, and a pinned one moves among them',async({browser})=>{
 query(`update public.people set language='en' where id='${reviewer}'`);
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:2200,height:800});
 try {
  const boardId=(await call(page.request,'POST','boards',{name:'Pinned drags'})).body.id;
  const lists:Record<string,string>={};
  for(const name of ['A','B','C','D']) lists[name]=(await call(page.request,'POST',`boards/${boardId}/lists`,{name})).body.id;
  for(const name of ['C','D']) await call(page.request,'PATCH',`lists/${lists[name]}`,{pinned:true});
  await page.goto(`${frame}/b/${boardId}`);
  const board=inside(page);
  await expect.poll(()=>listNames(board)).toEqual(['C','D','A','B']);
  const head=async(name:string)=>{ const box=(await listOf(board,name).locator('.list-head').boundingBox())!; return {x:box.x+box.width/2,y:box.y+box.height/2,box}; };
  const drag=async(from:{x:number,y:number},to:{x:number,y:number})=>{
   await page.mouse.move(from.x,from.y); await page.mouse.down();
   for(let step=1;step<=12;step++) await page.mouse.move(from.x+(to.x-from.x)*step/12,from.y+(to.y-from.y)*step/12);
   await page.mouse.up();
  };
  // B dropped over the pinned C lands first among the others, after the pinned ones.
  const c=await head('C');
  await drag(await head('B'),{x:c.box.x+10,y:c.y});
  await expect.poll(()=>listNames(board)).toEqual(['C','D','B','A']);
  // D, pinned, dropped at the start goes before C.
  await drag(await head('D'),{x:(await head('C')).box.x+10,y:c.y});
  await expect.poll(()=>listNames(board)).toEqual(['D','C','B','A']);
  await expect.poll(async()=>(await contents(page.request,boardId)).lists.map(list=>list.name)).toEqual(['D','C','B','A']);
  await page.reload();
  await expect.poll(()=>listNames(inside(page))).toEqual(['D','C','B','A']);
 } finally { await context.close(); }
});

test('a Viewer opens a collapsed list for themselves alone, and pinned lists stand side by side as wide as they are drawn',async({browser})=>{
 const maker=await signedIn(browser,'reviewer@example.com');
 const boardId=(await call(maker.page.request,'POST','boards',{name:'Collapsed for a Viewer'})).body.id;
 const lists:Record<string,string>={};
 for(const name of ['Shut','Open','Rest']) lists[name]=(await call(maker.page.request,'POST',`boards/${boardId}/lists`,{name})).body.id;
 await call(maker.page.request,'POST',`lists/${lists.Shut}/cards`,{name:'Hidden card'});
 for(const body of [{collapsed:true},{pinned:true}]) await call(maker.page.request,'PATCH',`lists/${lists.Shut}`,body);
 await call(maker.page.request,'PATCH',`lists/${lists.Open}`,{pinned:true});
 // The second pinned list starts right after the collapsed strip, not a whole list's width on.
 await maker.page.goto(`${frame}/b/${boardId}`);
 const mine=inside(maker.page);
 await expect.poll(()=>listNames(mine)).toEqual(['Shut','Open','Rest']);
 const [shut,open,rest]=await Promise.all(['Shut','Open','Rest'].map(name=>listOf(mine,name).boundingBox()));
 const between=open!.x-(shut!.x+shut!.width);
 expect(between).toBeGreaterThanOrEqual(0);
 expect(between).toBeLessThan(20);
 expect(rest!.x).toBeGreaterThanOrEqual(open!.x+open!.width);
 await maker.context.close();
 const {context,page}=await signedIn(browser,'viewer@example.com',`${frame}/b/${boardId}`);
 try {
  const board=inside(page);
  await board.getByRole('button',{name:fill(en.expandList,'Shut')}).click();
  await expect(listOf(board,'Shut').locator('.card',{hasText:'Hidden card'})).toBeVisible();
  // Nothing was written: the list is still collapsed on the board.
  expect((await contents(page.request,boardId)).lists.find(list=>list.name==='Shut')!.collapsed).toBe(true);
 } finally { await context.close(); }
});

test('a list menu act made by someone else reaches an open board: a pinned list stays first, and a list moved away leaves',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 try {
  const boardId=(await call(page.request,'POST','boards',{name:'Menu live'})).body.id;
  const away=(await call(page.request,'POST','boards',{name:'Menu live away'})).body.id;
  // The other person changes both boards as a Member of each (a Company Member not on a board only reads it, #1370).
  for(const one of [boardId,away]) expect((await call(page.request,'POST',`boards/${one}/members`,{person:manager,role:'member'})).status).toBe(201);
  const lists:Record<string,string>={};
  for(const name of ['First','Second','Third']) lists[name]=(await call(page.request,'POST',`boards/${boardId}/lists`,{name})).body.id;
  await page.goto(`${frame}/b/${boardId}`);
  const board=inside(page);
  await expect.poll(()=>listNames(board)).toEqual(['First','Second','Third']);
  // Pinned by another person, the list is first here at once; another list's later change does not put it back.
  await call(other.page.request,'PATCH',`lists/${lists.Third}`,{pinned:true});
  await expect.poll(()=>listNames(board),{timeout:2000}).toEqual(['Third','First','Second']);
  await call(other.page.request,'PATCH',`lists/${lists.First}`,{name:'First renamed'});
  await expect.poll(()=>listNames(board),{timeout:2000}).toEqual(['Third','First renamed','Second']);
  // Moved to another board by another person, the list leaves this one.
  await call(other.page.request,'PATCH',`lists/${lists.Second}`,{board:away,position:1});
  await expect.poll(()=>listNames(board),{timeout:2000}).toEqual(['Third','First renamed']);
 } finally { await Promise.all([context.close(),other.context.close()]); }
});

// #1908: a list added on the page is on the board at once, and a list moved from its menu while that add waits may take
// it as a neighbour. Its add refused, the moved list stands among the saved lists in the order the person made.
test('a list moved from its menu beside a list whose add is then refused is saved among the saved lists, in the order the person made (#1908)',async({browser})=>{
 query(`update public.people set language='en' where id='${reviewer}'`);
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const boardId=(await call(request,'POST','boards',{name:'Refused beside lists'})).body.id;
  for(const name of ['A','B']) await call(request,'POST',`boards/${boardId}/lists`,{name});
  await page.goto(`${frame}/b/${boardId}`);
  const board=inside(page);
  await expect.poll(()=>listNames(board)).toEqual(['A','B']);
  // P is added from the page's own composer: on the board at once, its add held, then refused.
  let release=()=>{};
  const holding=new Promise<void>(resolve=>{ release=resolve; });
  await context.route(`**/plan/addon/api/boards/${boardId}/lists`,async route=>{ await holding; await route.fulfill({status:500,json:{error:'failed'}}); });
  await board.getByRole('button',{name:`+ ${en.addAnotherList}`}).click();
  const name=board.getByRole('textbox',{name:en.listName});
  await name.fill('P');
  await name.press('Enter');
  await expect.poll(()=>listNames(board)).toEqual(['A','B','P']);
  await name.press('Escape');
  // A moved from its menu to the board's end, after P, while P's add waits. The position is chosen by value: an
  // option's label is its place, so "2" is also the label of the second option.
  await board.getByRole('button',{name:fill(en.listActions,'A'),exact:true}).click();
  await board.getByRole('menuitem',{name:en.moveList}).click();
  const panel=board.getByRole('dialog',{name:en.moveList.replace(/…$/,'')});
  await panel.getByRole('combobox',{name:en.positionLabel}).selectOption({value:'2'});
  await expect(panel.getByRole('combobox',{name:en.positionLabel})).toHaveValue('2');
  await panel.getByRole('button',{name:en.moveListButton}).click();
  await expect.poll(()=>listNames(board)).toEqual(['B','P','A']);
  // The add refused: A stands after B, the nearest saved list, not at the board's start.
  release();
  const saved=async()=>(await contents(request,boardId)).lists.map(list=>list.name);
  await expect.poll(saved,{timeout:15000}).toEqual(['B','A']);
  await expect.poll(()=>listNames(board)).toEqual(['B','A']);
 } finally { await context.close(); }
});

// #1818: a bulk archive the store makes only in part cannot be undone on the page (the card may be on another board
// now), so the board is read again; Archived items, open meanwhile, is read again once the archive is saved.
test('a bulk archive whose card moved away in another tab first reads the board again and leaves the card where the store has it',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const request=page.request;
  const boardId=(await call(request,'POST','boards',{name:'Archived in part'})).body.id;
  const ideas=(await call(request,'POST',`boards/${boardId}/lists`,{name:'Ideas'})).body.id;
  const done=(await call(request,'POST',`boards/${boardId}/lists`,{name:'Done'})).body.id;
  await call(request,'POST',`lists/${ideas}/cards`,{name:'Stays'});
  const moved=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Moved away'})).body.id;
  // This page's socket: what another tab changes is held here, so the page still holds the card when it archives.
  let holding=false;
  const held:Array<()=>void>=[];
  await context.routeWebSocket(/\/plan\/addon\/live\?board=/,socket=>{
   const server=socket.connectToServer();
   server.onMessage(message=>{ if(holding) held.push(()=>socket.send(message)); else socket.send(message); });
  });
  await page.goto(`${frame}/b/${boardId}`);
  const board=inside(page);
  await expect(board.locator('#live')).toHaveText(en.live);
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['Stays','Moved away']);
  holding=true;
  // In another tab: the card moved to Done before the archive. This page does not hear of it yet.
  expect((await call(request,'PATCH',`cards/${moved}`,{list:done,position:1})).status).toBe(200);
  await board.getByRole('button',{name:fill(en.listActions,'Ideas'),exact:true}).click();
  await board.getByRole('menu',{name:fill(en.listActions,'Ideas'),exact:true}).getByRole('menuitem',{name:en.archiveAllCards}).click();
  await board.getByRole('dialog',{name:en.archiveAllCards.replace(/…$/,'')}).getByRole('button',{name:en.archiveCardsButton}).click();
  // The store archived Stays alone: the page is read again, and Moved away is on Done, not among archived cards.
  await expect.poll(()=>cardNames(board,'Done')).toEqual(['Moved away']);
  expect(await cardNames(board,'Ideas')).toEqual([]);
  await board.getByRole('button',{name:en.boardMenu,exact:true}).click();
  await board.locator('#menu-archived').click();
  await expect(board.locator('.archive-items li')).toHaveCount(1);
  await expect(board.locator('.archive-items li')).toContainText('Stays');
  // Opened from its front where the store has it, it is not archived.
  await board.locator('#board-menu .close').click();
  await board.locator(`#canvas [data-card="${moved}"]`).click();
  const opened=board.getByRole('dialog',{name:'Moved away'});
  await expect(opened).toBeVisible();
  await expect(opened.getByText(en.cardArchived)).toHaveCount(0);
 } finally { await context.close(); }
});

test('Archived items open during a bulk archive shows the cards it archived once it is saved',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const request=page.request;
  const boardId=(await call(request,'POST','boards',{name:'Archived while open'})).body.id;
  const ideas=(await call(request,'POST',`boards/${boardId}/lists`,{name:'Ideas'})).body.id;
  for(const name of ['One','Two']) await call(request,'POST',`lists/${ideas}/cards`,{name});
  await page.goto(`${frame}/b/${boardId}`);
  const board=inside(page);
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['One','Two']);
  // Archived items open and empty, while the list's cards are archived from its menu, which keeps the panel open.
  await board.getByRole('button',{name:en.boardMenu,exact:true}).click();
  await board.locator('#menu-archived').click();
  await expect(board.locator('#archive-list')).toContainText(en.noArchivedCards);
  await board.getByRole('button',{name:fill(en.listActions,'Ideas'),exact:true}).click();
  await board.getByRole('menu',{name:fill(en.listActions,'Ideas'),exact:true}).getByRole('menuitem',{name:en.archiveAllCards}).click();
  await board.getByRole('dialog',{name:en.archiveAllCards.replace(/…$/,'')}).getByRole('button',{name:en.archiveCardsButton}).click();
  // Saved, the panel is read again by itself: the cards it archived are offered for restore without opening it again.
  await expect(board.locator('.archive-items li')).toHaveCount(2);
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual([]);
 } finally { await context.close(); }
});
