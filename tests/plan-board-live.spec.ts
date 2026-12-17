import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Page } from '@playwright/test';
import { signIn } from './sign-in';
import { settled } from './settled';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// #1369 (spec #1365, "Live changes", story 31): every open board holds one socket to the Add-on, carried by gtmworks's
// web server, and every change by anyone (a new Plan card, a move, a rename, an archive) appears for every other person
// on the board within a second, without a reload. A change is written and in the board's activity before it is sent;
// a person whose connection dropped sees every change made meanwhile once it is back. (The socket closing within five
// seconds of a Role, membership or session ending is plan-board.spec.ts's, for the board's socket too.)
const reviewer='20000000-0000-0000-0000-000000000003', manager='20000000-0000-0000-0000-000000000002';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const en=catalogues.en;
const ar=catalogues.ar;
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
// The line: a change made by one person is on the other's board within a second of being saved.
const second=1000;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });
const speaking=async (language:'en'|'ar')=>(await query(`update public.people set language='${language}' where id in ('${reviewer}','${manager}')`));
test.afterEach(async ()=>{ await speaking('en'); });

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1600,height:800}});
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
type Entry={id:number,kind:string,list:string|null,card:string|null,before:unknown,after:unknown,person:{id:string,name:string}};
/** A board made through the gate, with its lists and a Plan card in the first. */
async function boardWith(request:APIRequestContext,name:string,lists:string[]) {
 const board=(await call(request,'POST','boards',{name})).body.id as string;
 const ids:Record<string,string>={};
 for(const list of lists) ids[list]=(await call(request,'POST',`boards/${board}/lists`,{name:list})).body.id;
 const card=(await call(request,'POST',`lists/${ids[lists[0]]}/cards`,{name:'One'})).body.id as string;
 // The second person writes to it as a Member of the board (a Company Member not on a board only reads it, #1370).
 expect((await call(request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
 return {board,lists:ids,card};
}

const inside=(page:Page)=>page.frameLocator('iframe');
async function drag(page:Page,from:{x:number,y:number},to:{x:number,y:number}) {
 await page.mouse.move(from.x,from.y);
 await page.mouse.down();
 for(let step=1;step<=12;step++) await page.mouse.move(from.x+(to.x-from.x)*step/12,from.y+(to.y-from.y)*step/12);
 await page.mouse.up();
}
const middle=async(locator:ReturnType<FrameLocator['locator']>)=>{ const box=(await locator.boundingBox())!; return {x:box.x+box.width/2,y:box.y+box.height/2,box}; };
const listNames=(board:FrameLocator)=>board.locator('.list .list-name').allTextContents();
const listOf=(board:FrameLocator,name:string)=>board.locator('.list',{has:board.locator(`.list-name:text-is("${name}")`)});
const cardNames=(board:FrameLocator,list:string)=>listOf(board,list).locator('.card').allTextContents();
/** Every list's name and its Plan cards' names, in order, as the page shows them. */
const shown=(board:FrameLocator)=>board.locator('.list').evaluateAll(lists=>lists.map(list=>[list.querySelector('.list-name')?.textContent,[...list.querySelectorAll('.card')].map(card=>card.textContent)]));
/** The same, as the store holds the board. */
const held=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}`)).body.lists.map((list:{name:string,cards:{name:string}[]})=>[list.name,list.cards.map(card=>card.name)]);
/** A mark on the Add-on's page, gone if the page is loaded again. */
const mark=(page:Page)=>inside(page).locator('body').evaluate(()=>{ (window as unknown as {stayed:boolean}).stayed=true; });
const stayed=(page:Page)=>inside(page).locator('body').evaluate(()=>(window as unknown as {stayed?:boolean}).stayed===true);
/** The answer to the next write of the Add-on's API this page makes, by its method and the start of its path. */
const saved=(page:Page,method:string,path:string)=>page.waitForResponse(answer=>answer.request().method()===method&&new URL(answer.url()).pathname.startsWith(`${addon}/api/${path}`)&&answer.ok());

test('through the gate, a Plan card is renamed, an activity entry with its name before and after, and a rename that cannot be made is refused',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  const {board,lists,card}=await boardWith(page.request,'Renames',['Ideas','Doing']);
  expect((await call(page.request,'PATCH',`cards/${card}`,{name:'  Brief\nfor May  '})).body).toMatchObject({id:card,name:'Brief for May',list:lists.Ideas});
  // The same name again writes nothing.
  expect((await call(page.request,'PATCH',`cards/${card}`,{name:'Brief for May'})).status).toBe(200);
  for(const [body,reason] of [[{name:'  '},'nameMissing'],[{name:'x'.repeat(16385)},'nameTooLong'],[{name:'B',position:5},'oneChange'],[{name:'B',list:lists.Doing},'oneChange'],[{name:5},'nameMissing']] as const) {
   expect(await call(page.request,'PATCH',`cards/${card}`,body),JSON.stringify(body).slice(0,40)).toEqual({status:400,body:{error:reason}});
  }
  expect(await call(viewer.page.request,'PATCH',`cards/${card}`,{name:'Mine'})).toEqual({status:403,body:{error:'readOnly'}});
  // A Plan card of an archived list is out of the board: it is not renamed.
  await call(page.request,'PATCH',`lists/${lists.Ideas}`,{archived:true});
  expect((await call(page.request,'PATCH',`cards/${card}`,{name:'Hidden'})).status).toBe(404);
  const entries=(await call(page.request,'GET',`boards/${board}/activity`)).body as Entry[];
  expect(entries.slice(0,2).map(entry=>[entry.kind,entry.card,entry.list,entry.before,entry.after,entry.person.id])).toEqual([
   ['list.archived',null,lists.Ideas,{archived:false},{archived:true},reviewer],
   ['card.renamed',card,lists.Ideas,{name:'One'},{name:'Brief for May'},reviewer],
  ]);
  expect(entries.filter(entry=>entry.kind==='card.renamed')).toHaveLength(1);
 } finally { await Promise.all([context.close(),viewer.context.close()]); }
});

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`two people on one board: what one adds, moves, renames or archives appears for the other within a second, without a reload, in ${language==='en'?'English':'Arabic'}`,async({browser})=>{
  await speaking(language);
  const one=await signedIn(browser,'reviewer@example.com');
  const other=await signedIn(browser,'manager@example.com');
  try {
   const {board}=await boardWith(one.page.request,`Together ${language}`,['Ideas','Doing','Done']);
   for(const {page} of [one,other]) {
    await page.goto(`${frame}/b/${board}`);
    await expect(inside(page).locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
    await expect(inside(page).locator('#live')).toHaveText(t.live);
    await expect.poll(()=>listNames(inside(page))).toEqual(['Ideas','Doing','Done']);
    await mark(page);
   }
   const mine=inside(one.page), theirs=inside(other.page);
   // A Plan card added at the end of Ideas.
   await listOf(mine,'Ideas').getByRole('button',{name:`+ ${t.addCard}`}).click();
   let answer=saved(one.page,'POST','lists/');
   await listOf(mine,'Ideas').getByRole('textbox',{name:t.cardName}).fill('Brief');
   await listOf(mine,'Ideas').getByRole('textbox',{name:t.cardName}).press('Enter');
   const brief=(await (await answer).json()).id as string;
   await expect.poll(()=>cardNames(theirs,'Ideas'),{timeout:second}).toEqual(['One','Brief']);
   await listOf(mine,'Ideas').getByRole('textbox',{name:t.cardName}).press('Escape');
   // Dragged into Doing, once the add's answer is drawn: a drag pressed on a card drawn over under it drops nothing (#1911, #3082).
   await settled(mine.locator('#canvas'),'the board');
   answer=saved(one.page,'PATCH','cards/');
   await drag(one.page,await middle(listOf(mine,'Ideas').locator('.card',{hasText:'Brief'})),await middle(listOf(mine,'Doing').locator('.cards')));
   await answer;
   await expect.poll(()=>cardNames(theirs,'Doing'),{timeout:second}).toEqual(['Brief']);
   expect(await cardNames(theirs,'Ideas')).toEqual(['One']);
   // Renamed (the open card's title editor is #1372's; the rename goes through the same API it will use).
   expect((await call(one.page.request,'PATCH',`cards/${brief}`,{name:'Brief for May'})).status).toBe(200);
   await expect.poll(()=>cardNames(theirs,'Doing'),{timeout:second}).toEqual(['Brief for May']);
   // A list renamed in place.
   await mine.getByRole('button',{name:fill(t.renameList,'Doing')}).click();
   answer=saved(one.page,'PATCH','lists/');
   await mine.getByRole('textbox',{name:t.listName}).fill('In review');
   await mine.getByRole('textbox',{name:t.listName}).press('Enter');
   await answer;
   await expect.poll(()=>listNames(theirs),{timeout:second}).toEqual(['Ideas','In review','Done']);
   // A list added, archived, and restored from Archived items.
   await mine.getByRole('button',{name:`+ ${t.addAnotherList}`}).click();
   answer=saved(one.page,'POST',`boards/${board}/lists`);
   await mine.getByRole('textbox',{name:t.listName}).fill('Later');
   await mine.getByRole('textbox',{name:t.listName}).press('Enter');
   await answer;
   await expect.poll(()=>listNames(theirs),{timeout:second}).toEqual(['Ideas','In review','Done','Later']);
   await mine.getByRole('textbox',{name:t.listName}).press('Escape');
   await mine.getByRole('button',{name:fill(t.listActions,'Later')}).click();
   answer=saved(one.page,'PATCH','lists/');
   await mine.getByRole('menuitem',{name:t.archiveList}).click();
   await answer;
   await expect.poll(()=>listNames(theirs),{timeout:second}).toEqual(['Ideas','In review','Done']);
   await theirs.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await theirs.getByRole('button',{name:t.archivedItems,exact:true}).click();
   await theirs.getByRole('tab',{name:t.archivedLists}).click();
   await expect(theirs.getByRole('dialog',{name:t.archivedItems}).getByText('Later')).toBeVisible();
   await theirs.getByRole('button',{name:t.close,exact:true}).click();
   await mine.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await mine.getByRole('button',{name:t.archivedItems,exact:true}).click();
   await mine.getByRole('tab',{name:t.archivedLists}).click();
   // Restored, it is back on the other's board from the list they saw archived, as quickly as any other change: their
   // read of the whole board, which follows it, is held until it is shown (#3659).
   let letRead=()=>{};
   const readHeld=new Promise<void>(resolve=>{ letRead=resolve; });
   await other.page.route(new RegExp(`/api/boards/${board}$`),async route=>{ if(route.request().method()==='GET') await readHeld; await route.continue(); });
   answer=saved(one.page,'PATCH','lists/');
   await mine.getByRole('button',{name:fill(t.restoreList,'Later')}).click();
   await answer;
   await expect.poll(()=>listNames(theirs),{timeout:second}).toEqual(['Ideas','In review','Done','Later']);
   letRead();
   await mine.getByRole('button',{name:t.close,exact:true}).click();
   // And the other way: a Plan card the second person adds reaches the first.
   await listOf(theirs,'Done').getByRole('button',{name:`+ ${t.addCard}`}).click();
   answer=saved(other.page,'POST','lists/');
   await listOf(theirs,'Done').getByRole('textbox',{name:t.cardName}).fill('Published');
   await listOf(theirs,'Done').getByRole('textbox',{name:t.cardName}).press('Enter');
   await answer;
   await expect.poll(()=>cardNames(mine,'Done'),{timeout:second}).toEqual(['Published']);
   // Both show the board as the store holds it, and neither page was loaded again.
   const store=await held(one.page.request,board);
   expect(store).toEqual([['Ideas',['One']],['In review',['Brief for May']],['Done',['Published']],['Later',[]]]);
   for(const {page} of [one,other]) {
    expect(await shown(inside(page))).toEqual(store);
    expect(await stayed(page)).toBe(true);
   }
   await other.page.screenshot({path:test.info().outputPath(`plan-board-live-${language}.png`)});
  } finally { await Promise.all([one.context.close(),other.context.close()]); }
 });
}

test('every change reaches the board\'s socket only once it is written and in the activity, and a refused write sends nothing',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists,card}=await boardWith(one.page.request,'Recorded first',['Ideas','Doing']);
  // What the second person's board is sent, each checked against the database the moment it arrives.
  const arrived:Array<{id:number,kind:string,inActivity:boolean,written:boolean}>=[];
  // A frame's place is its arrival's, and its check keeps going after the listener returns: each page read is async now,
  // so two frames' checks may overlap and finish in either order, while the frames themselves arrive in order.
  const verified:Promise<void>[]=[];
  let checked=0;
  other.page.on('websocket',socket=>{
   if(!socket.url().includes(`${addon}/live?board=${board}`)) return;
   socket.on('framereceived',({payload})=>{
    const message=JSON.parse(String(payload));
    if(message.kind!=='change') return;
    const {entry}=message;
    const position=arrived.length;
    arrived.length=position+1;
    verified.push((async()=>{
     const [row]=(await laneRowsAsync(`select kind,after from plan_board.activity where id=${Number(entry.id)} and board_id='${board}'`)) as Array<{kind:string,after:Record<string,unknown>}>;
     const [state]=entry.card
      ? (await laneRowsAsync(`select name,list_id as list,position from plan_board.cards where id='${entry.card}'`)) as Array<Record<string,unknown>>
      : (await laneRowsAsync(`select name,position,archived_at is not null as archived from plan_board.lists where id='${entry.list}'`)) as Array<Record<string,unknown>>;
     const after=entry.after as Record<string,unknown>;
     arrived[position]={id:entry.id,kind:entry.kind,inActivity:row?.kind===entry.kind&&JSON.stringify(row.after)===JSON.stringify(after),
      written:Boolean(state)&&Object.keys(after).every(field=>(field==='archived'?state.archived:state[field])===after[field])};
     checked++;
    })());
   });
  });
  await other.page.goto(`${frame}/b/${board}`);
  await expect(inside(other.page).locator('#live')).toHaveText(en.live);
  await call(one.page.request,'POST',`lists/${lists.Ideas}/cards`,{name:'Two'});
  await call(one.page.request,'PATCH',`cards/${card}`,{list:lists.Doing,position:2**47});
  await call(one.page.request,'PATCH',`cards/${card}`,{name:'One, renamed'});
  await call(one.page.request,'PATCH',`lists/${lists.Doing}`,{name:'Doing now'});
  await call(one.page.request,'PATCH',`lists/${lists.Ideas}`,{archived:true});
  // Refused, and so neither written nor sent: the next change sent is the one made after it.
  expect((await call(one.page.request,'PATCH',`cards/${card}`,{name:'x'.repeat(16385)})).status).toBe(400);
  // Doing is renamed again only once its first rename has been checked against the database.
  await expect.poll(()=>checked,{timeout:5000}).toBe(5);
  await call(one.page.request,'PATCH',`lists/${lists.Doing}`,{name:'Doing, after'});
  await expect.poll(()=>checked,{timeout:5000}).toBe(6);
  await Promise.all(verified);
  expect(arrived.map(({kind})=>kind)).toEqual(['card.created','card.moved','card.renamed','list.renamed','list.archived','list.renamed']);
  expect(arrived.every(({inActivity,written})=>inActivity&&written)).toBe(true);
  // In the order they were made.
  expect(arrived.map(({id})=>id)).toEqual([...arrived.map(({id})=>id)].sort((a,b)=>a-b));
  await expect.poll(()=>shown(inside(other.page))).toEqual([['Doing, after',['One, renamed']]]);
  expect(arrived).toHaveLength(6);
 } finally { await Promise.all([one.context.close(),other.context.close()]); }
});

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`a person whose connection dropped sees, once it is back, every change made meanwhile, in ${language==='en'?'English':'Arabic'}`,async({browser})=>{
  await speaking(language);
  const one=await signedIn(browser,'reviewer@example.com');
  const other=await signedIn(browser,'manager@example.com');
  try {
   const {board,lists,card}=await boardWith(one.page.request,`Dropped ${language}`,['Ideas','Doing']);
   // The second person's connection to the board's socket, held here so it can be dropped and kept down.
   let down=false;
   const open:Array<{close:()=>Promise<void>}>=[];
   await other.context.routeWebSocket(/\/plan\/addon\/live\?board=/,socket=>{
    if(down) { void socket.close().catch(()=>{}); return; }
    const server=socket.connectToServer();
    open.push({close:async()=>{ await server.close().catch(()=>{}); await socket.close().catch(()=>{}); }});
   });
   await other.page.goto(`${frame}/b/${board}`);
   const theirs=inside(other.page);
   await expect(theirs.locator('#live')).toHaveText(t.live);
   await expect.poll(()=>shown(theirs)).toEqual([['Ideas',['One']],['Doing',[]]]);
   await mark(other.page);
   // Dropped, and kept down while the first person changes the board.
   down=true;
   await Promise.all(open.splice(0).map(socket=>socket.close()));
   await expect(theirs.locator('#live')).toHaveText(t.liveReconnecting);
   await call(one.page.request,'POST',`lists/${lists.Ideas}/cards`,{name:'Two'});
   await call(one.page.request,'PATCH',`cards/${card}`,{list:lists.Doing,position:2**47});
   await call(one.page.request,'PATCH',`cards/${card}`,{name:'One, renamed'});
   await call(one.page.request,'PATCH',`lists/${lists.Doing}`,{name:'Doing now'});
   const later=(await call(one.page.request,'POST',`boards/${board}/lists`,{name:'Later'})).body.id;
   await call(one.page.request,'PATCH',`lists/${later}`,{archived:true});
   // Nothing of it reached the board while it was down.
   expect(await shown(theirs)).toEqual([['Ideas',['One']],['Doing',[]]]);
   await expect(theirs.locator('#live')).toHaveText(t.liveReconnecting);
   await other.page.screenshot({path:test.info().outputPath(`plan-board-reconnecting-${language}.png`)});
   // Back: every change made meanwhile is on the board, without a reload, and later ones come as they happen.
   down=false;
   await expect(theirs.locator('#live')).toHaveText(t.live,{timeout:20000});
   await expect.poll(()=>shown(theirs),{timeout:second}).toEqual([['Ideas',['Two']],['Doing now',['One, renamed']]]);
   await theirs.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await theirs.getByRole('button',{name:t.archivedItems,exact:true}).click();
   await theirs.getByRole('tab',{name:t.archivedLists}).click();
   await expect(theirs.getByRole('dialog',{name:t.archivedItems}).getByText('Later')).toBeVisible();
   await call(one.page.request,'POST',`lists/${lists.Ideas}/cards`,{name:'Three'});
   await expect.poll(()=>cardNames(theirs,'Ideas'),{timeout:second}).toEqual(['Two','Three']);
   expect(await stayed(other.page)).toBe(true);
  } finally { await Promise.all([one.context.close(),other.context.close()]); }
 });
}

test('a person typing a list\'s new name or a Plan card keeps what they type while others\' changes arrive, and sees them all once done',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists,card}=await boardWith(one.page.request,'Typing',['Ideas','Doing']);
  // The changes that reached the second person's page.
  let changes=0;
  other.page.on('websocket',socket=>socket.on('framereceived',({payload})=>{ if(String(payload).includes('"kind":"change"')) changes++; }));
  await other.page.goto(`${frame}/b/${board}`);
  const theirs=inside(other.page);
  await expect(theirs.locator('#live')).toHaveText(en.live);
  await expect.poll(()=>shown(theirs)).toEqual([['Ideas',['One']],['Doing',[]]]);
  // Typing a Plan card: others' changes are put on the board around the composer, which keeps its words and its caret.
  await listOf(theirs,'Doing').getByRole('button',{name:`+ ${en.addCard}`}).click();
  const composer=listOf(theirs,'Doing').getByRole('textbox',{name:en.cardName});
  await composer.pressSequentially('Half a tit');
  await call(one.page.request,'POST',`lists/${lists.Ideas}/cards`,{name:'Two'});
  await expect.poll(()=>cardNames(theirs,'Ideas'),{timeout:second}).toEqual(['One','Two']);
  await expect(composer).toBeFocused();
  await composer.pressSequentially('le');
  await expect(composer).toHaveValue('Half a title');
  await composer.press('Escape');
  // Renaming a list: what arrives meanwhile waits until the name is saved, then the board holds both.
  await theirs.getByRole('button',{name:fill(en.renameList,'Ideas')}).click();
  const name=theirs.getByRole('textbox',{name:en.listName});
  await name.fill('Ideas for');
  await call(one.page.request,'PATCH',`cards/${card}`,{list:lists.Doing,position:2**47});
  await call(one.page.request,'PATCH',`lists/${lists.Doing}`,{name:'Doing now'});
  // Both have reached the page, and wait there: the name being typed stays as it is.
  await expect.poll(()=>changes).toBe(3);
  expect(await listNames(theirs)).toEqual(['Doing']);
  await expect(name).toBeFocused();
  await name.pressSequentially(' May');
  await expect(name).toHaveValue('Ideas for May');
  await name.press('Enter');
  await expect.poll(()=>shown(theirs)).toEqual([['Ideas for May',['Two']],['Doing now',['One']]]);
  await expect.poll(()=>held(one.page.request,board)).toEqual([['Ideas for May',['Two']],['Doing now',['One']]]);
 } finally { await Promise.all([one.context.close(),other.context.close()]); }
});

test('an edit saved before others\' earlier changes reach the page stays on it, and a board read that fails keeps the board shown and is tried again',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(one.page.request,'Late frames',['Ideas','Doing']);
  // The second person's socket: what the Add-on sends it can be held back, and the socket dropped.
  let holding=false;
  const heldBack:Array<{kind:string,send:()=>void}>=[];
  const open:Array<()=>Promise<void>>=[];
  await other.context.routeWebSocket(/\/plan\/addon\/live\?board=/,socket=>{
   const server=socket.connectToServer();
   server.onMessage(message=>{ if(holding) heldBack.push({kind:JSON.parse(String(message)).kind,send:()=>socket.send(message)}); else socket.send(message); });
   open.push(async()=>{ await server.close().catch(()=>{}); await socket.close().catch(()=>{}); });
  });
  // The board's reads, failed while `failing` says so.
  let failing=0, failed=0;
  await other.context.route(url=>url.pathname===`${addon}/api/boards/${board}`,route=>{
   if(failing>0&&route.request().method()==='GET') { failing--; failed++; return route.fulfill({status:500,contentType:'application/json',body:'{}'}); }
   return route.continue();
  });
  await other.page.goto(`${frame}/b/${board}`);
  const theirs=inside(other.page);
  await expect(theirs.locator('#live')).toHaveText(en.live);
  await expect.poll(()=>shown(theirs)).toEqual([['Ideas',['One']],['Doing',[]]]);
  await mark(other.page);
  // Someone else renames Ideas, then this page renames it too and its save is answered, before either change reaches
  // it: the page keeps the name it saved, the one the store holds.
  holding=true;
  await call(one.page.request,'PATCH',`lists/${lists.Ideas}`,{name:'Theirs'});
  await theirs.getByRole('button',{name:fill(en.renameList,'Ideas')}).click();
  const answer=saved(other.page,'PATCH','lists/');
  await theirs.getByRole('textbox',{name:en.listName}).fill('Mine');
  await theirs.getByRole('textbox',{name:en.listName}).press('Enter');
  await answer;
  // The two renames' changes are held back; the test stack's disorder may also hold a read again it asked for (#3082).
  await expect.poll(()=>heldBack.filter(({kind})=>kind==='change').length).toBe(2);
  holding=false;
  for(const {send} of heldBack.splice(0)) send();
  await expect.poll(()=>held(one.page.request,board)).toEqual([['Mine',['One']],['Doing',[]]]);
  await expect.poll(()=>listNames(theirs)).toEqual(['Mine','Doing']);
  // Dropped, and its board read failing twice once it is back: the board stays shown, and is read again until it is.
  failing=2;
  await Promise.all(open.splice(0).map(close=>close()));
  await call(one.page.request,'POST',`lists/${lists.Doing}/cards`,{name:'Meanwhile'});
  await expect.poll(()=>failed).toBeGreaterThanOrEqual(1);
  expect(await listNames(theirs)).toEqual(['Mine','Doing']);
  await expect.poll(()=>shown(theirs),{timeout:10000}).toEqual([['Mine',['One']],['Doing',['Meanwhile']]]);
  expect(failed).toBe(2);
  await expect(theirs.locator('#live')).toHaveText(en.live);
  // Later changes come as they happen.
  await call(one.page.request,'POST',`lists/${lists.Ideas}/cards`,{name:'After'});
  await expect.poll(()=>cardNames(theirs,'Mine'),{timeout:second}).toEqual(['One','After']);
  expect(await stayed(other.page)).toBe(true);
 } finally { await Promise.all([one.context.close(),other.context.close()]); }
});

test('Move all cards of three cards, and of none, leaves the page\'s count of its own changes on their way at zero (#1816)',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(one.page.request,'Move all counted',['Ideas','Done','Later']);
  const two=(await call(one.page.request,'POST',`lists/${lists.Ideas}/cards`,{name:'Two'})).body.id as string;
  await call(one.page.request,'POST',`lists/${lists.Ideas}/cards`,{name:'Three'});
  await call(one.page.request,'POST',`lists/${lists.Later}/cards`,{name:'Solo'});
  // What this page's own socket says came back from its own writes, each of which can be held on its way.
  const own:number[]=[];
  let holdingOwn=false;
  const heldOwn:Array<()=>void>=[];
  await one.context.routeWebSocket(/\/plan\/addon\/live\?board=/,socket=>{
   const server=socket.connectToServer();
   server.onMessage(payload=>{
    const message=JSON.parse(String(payload));
    if(message.kind==='change'&&message.own) {
     own.push(message.id);
     if(holdingOwn) { heldOwn.push(()=>socket.send(payload)); return; }
    }
    socket.send(payload);
   });
  });
  await one.page.goto(`${frame}/b/${board}`);
  const boardFrame=inside(one.page);
  await expect(boardFrame.locator('#live')).toHaveText(en.live);
  await expect.poll(()=>cardNames(boardFrame,'Ideas')).toEqual(['One','Two','Three']);
  // The page's count of its own changes still on their way is held inside its bundled script (#3452), so it is read by what
  // it decides: while it is above zero, another person's change makes the page read the whole board again (page/changes.js);
  // at zero, that change is drawn as it came on the socket, with no read of the board.
  const reads=boardReads(one.page,board);
  const othersRenameDrawnAsItCame=async(name:string)=>{
   const before=reads.length;
   expect((await call(other.page.request,'PATCH',`cards/${two}`,{name})).status).toBe(200);
   await expect.poll(()=>cardNames(boardFrame,'Done')).toContain(name);
   expect(reads.length,'another person\'s change is drawn as it came, not by reading the board again').toBe(before);
  };
  const moveAll=async(from:string,to:string)=>{
   await boardFrame.getByRole('button',{name:fill(en.listActions,from),exact:true}).click();
   await boardFrame.getByRole('menuitem',{name:en.moveAllCards}).click();
   await boardFrame.getByRole('dialog',{name:en.moveAllCards.replace(/…$/,'')}).getByRole('button',{name:to,exact:true}).click();
  };
  // Three cards moved: three changes come back on the socket, and the count is zero once all three arrived.
  let answer=saved(one.page,'POST','lists/');
  await moveAll('Ideas','Done');
  await answer;
  await expect.poll(()=>own.length,{timeout:5000}).toBe(3);
  expect(await cardNames(boardFrame,'Done')).toEqual(['One','Two','Three']);
  await othersRenameDrawnAsItCame('Second');
  // None moved: no change comes back, and the one write counted is taken away at once. The board settles first: a read the
  // page makes itself after its own write (the test stack's disorder asks for one, addons/plan-board/disorder.mjs) holds the
  // board busy until it is drawn, and is the page's own, not one the other person's change caused.
  answer=saved(one.page,'POST','lists/');
  await moveAll('Ideas','Done');
  await (await answer).finished();
  await settled(boardFrame.locator('#canvas'),'the board');
  await othersRenameDrawnAsItCame('Two');
  expect(own).toHaveLength(3);
  expect(await cardNames(boardFrame,'Done')).toEqual(['One','Two','Three']);
  // Nor below zero: one card moved is one change of its own on its way, held here, so the count is one only if it was zero
  // before; another person's change that comes before it makes the page read the board again, never drawn on a board
  // that lacks it.
  holdingOwn=true;
  answer=saved(one.page,'POST','lists/');
  await moveAll('Later','Ideas');
  await (await answer).finished();
  const before=reads.length;
  expect((await call(other.page.request,'PATCH',`cards/${two}`,{name:'Again'})).status).toBe(200);
  await expect.poll(()=>reads.length,{message:'own changes on their way make another person\'s change a read of the board'}).toBeGreaterThan(before);
  holdingOwn=false;
  for(const send of heldOwn.splice(0)) send();
  await expect.poll(()=>cardNames(boardFrame,'Ideas')).toEqual(['Solo']);
  // The read the other person's change asked for may still be on its way: the board holds their change once it is drawn.
  await expect.poll(()=>cardNames(boardFrame,'Done')).toEqual(['One','Again','Three']);
  expect(own).toHaveLength(4);
 } finally { await one.context.close(); await other.context.close(); }
});

test('the open card\'s changes by one person, its members, labels, dates and a mark of done, appear on another\'s open card within a second, without a reload (#1372)',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 try {
  const {board,card}=await boardWith(one.page.request,'Open together',['Ideas']);
  const people=(await call(one.page.request,'GET',`boards/${board}`)).body.people as {id:string,name:string}[];
  const managerName=people.find(person=>person.id===manager)!.name;
  await other.page.goto(`${frame}/c/${card}`);
  const theirs=inside(other.page);
  await expect(theirs.locator('#live')).toHaveText(en.live);
  const open=theirs.getByRole('dialog',{name:'One'});
  await expect(open.getByText(en.noDates)).toBeVisible();
  await mark(other.page);
  // Each change is put on the page as it came, not by reading the board again.
  let reads=0;
  other.page.on('request',asked=>{ if(asked.method()==='GET'&&new URL(asked.url()).pathname===`${addon}/api/boards/${board}`) reads++; });
  // A member, then a label made on the board and put on the card.
  expect((await call(one.page.request,'POST',`cards/${card}/members`,{person:manager})).status).toBe(200);
  await expect(open.getByRole('button',{name:fill(en.removeCardMember,managerName)})).toBeVisible({timeout:second});
  const label=(await call(one.page.request,'POST',`boards/${board}/labels`,{name:'Video',colour:'sky_bold'})).body.id as string;
  expect((await call(one.page.request,'POST',`cards/${card}/labels`,{label})).status).toBe(200);
  await expect(open.locator('.chips .chip.label')).toHaveText(['Video'],{timeout:second});
  // The label renamed on the board, then its colour and name read on the card.
  expect((await call(one.page.request,'PATCH',`labels/${label}`,{name:'Reels',colour:'pink_subtle'})).status).toBe(200);
  await expect(open.locator('.chips .chip.label')).toHaveText(['Reels'],{timeout:second});
  // Its dates, then the due date marked done.
  const due='2027-01-15T09:00:00.000Z';
  expect((await call(one.page.request,'PATCH',`cards/${card}`,{dates:{start:null,due,repeat:null,reminder:60,zone:'UTC'}})).status).toBe(200);
  await expect(open.getByRole('checkbox',{name:en.markDueComplete})).not.toBeChecked({timeout:second});
  await expect(open.getByText(en.noDates)).toBeHidden();
  expect((await call(one.page.request,'PATCH',`cards/${card}`,{complete:true,due})).status).toBe(200);
  await expect(open.getByRole('checkbox',{name:en.markDueComplete})).toBeChecked({timeout:second});
  // The member taken off, and the label deleted from the board, off the card too.
  expect((await call(one.page.request,'DELETE',`cards/${card}/members/${manager}`)).status).toBe(200);
  await expect(open.getByRole('button',{name:fill(en.removeCardMember,managerName)})).toBeHidden({timeout:second});
  expect((await call(one.page.request,'DELETE',`labels/${label}`)).status).toBe(200);
  await expect(open.locator('.chips .chip.label')).toHaveCount(0,{timeout:second});
  // All of it came on the socket: the page was never read again from scratch.
  expect(await stayed(other.page)).toBe(true);
  expect(reads).toBe(0);
 } finally { await Promise.all([one.context.close(),other.context.close()]); }
});

test('a Plan card\'s description saved by one person reaches another\'s open card and its card front within a second, and what the other is writing stays as they wrote it (#1373)',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 try {
  const {board,card}=await boardWith(one.page.request,'Described together',['Ideas']);
  // What the board's socket brings the second person, so the test knows when a change has reached their page.
  const brought:string[]=[];
  other.page.on('websocket',socket=>socket.on('framereceived',message=>{ brought.push(String(message.payload)); }));
  await other.page.goto(`${frame}/c/${card}`);
  const theirs=inside(other.page);
  await expect(theirs.locator('#live')).toHaveText(en.live);
  const open=theirs.getByRole('dialog',{name:'One'});
  await expect(open.getByRole('button',{name:en.addDescription})).toBeVisible();
  await mark(other.page);
  let reads=0;
  other.page.on('request',asked=>{ if(asked.method()==='GET'&&new URL(asked.url()).pathname===`${addon}/api/boards/${board}`) reads++; });
  // Saved by the first person: read on the second's open card, and its card front gets the badge.
  expect((await call(one.page.request,'PATCH',`cards/${card}`,{description:'## Goal\nMore **sign-ups**'})).status).toBe(200);
  await expect(open.locator('.markdown').getByRole('heading',{name:'Goal'})).toBeVisible({timeout:second});
  await expect(open.locator('.markdown strong')).toHaveText('sign-ups');
  await expect(theirs.locator(`#canvas [data-card="${card}"] .badge-description`)).toHaveCount(1);
  // The second person writes; the first saves again meanwhile; what the second is writing stays, caret and all.
  await open.getByRole('button',{name:en.edit,exact:true}).click();
  const text=open.getByRole('textbox',{name:en.description});
  await other.page.keyboard.press('Control+End');
  await other.page.keyboard.type('\nMine');
  expect((await call(one.page.request,'PATCH',`cards/${card}`,{description:'## Goal\nTheirs'})).status).toBe(200);
  await expect.poll(()=>brought.some(payload=>payload.includes('Theirs')),{timeout:second}).toBe(true);
  await expect(theirs.locator(`#canvas [data-card="${card}"] .badge-description`)).toHaveCount(1);
  await other.page.keyboard.type(' too');
  await expect(text).toHaveValue('## Goal\nMore **sign-ups**\nMine too');
  await expect(text).toBeFocused();
  // Taken off: no description, and no badge.
  await open.getByRole('button',{name:en.cancel}).click();
  await expect(open.locator('.markdown').getByText('Theirs')).toBeVisible({timeout:second});
  expect((await call(one.page.request,'PATCH',`cards/${card}`,{description:''})).status).toBe(200);
  await expect(open.getByRole('button',{name:en.addDescription})).toBeVisible({timeout:second});
  await expect(theirs.locator(`#canvas [data-card="${card}"] .badge-description`)).toHaveCount(0);
  expect(await stayed(other.page)).toBe(true);
  expect(reads).toBe(0);
 } finally { await Promise.all([one.context.close(),other.context.close()]); }
});

test('a card title being typed when the page reads the board again is saved on the card the page then holds, and the open card and its front show it (#2546)',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 // Every board read the page begins once it has sent the title's save is held, so what the page shows meanwhile is its own
 // and not a read of the store that would show the new title whatever the page did. The reads are told apart by the save,
 // never by their count: the save draws a mirror's change of its own (#1379), so a read always follows it, but the mirror's
 // read and that one fold into one read when the page saves before the mirror's read begins (#3439).
 let reads=0, saveSent=false;
 const afterSave:import('@playwright/test').Request[]=[];
 let release=()=>{};
 const held2=new Promise<void>(resolve=>{ release=resolve; });
 try {
  const {board,lists,card}=await boardWith(one.page.request,'Typed title',['Ideas']);
  await other.page.goto(`${frame}/c/${card}`);
  const theirs=inside(other.page);
  await expect(theirs.locator('#live')).toHaveText(en.live);
  other.page.on('request',asked=>{ if(asked.method()==='PATCH'&&new URL(asked.url()).pathname===`${addon}/api/cards/${card}`) saveSent=true; });
  await other.page.route(`**${addon}/api/boards/${board}`,async route=>{
   if(route.request().method()==='GET') { reads++; if(saveSent) { afterSave.push(route.request()); await held2; } }
   await route.continue();
  });
  await theirs.getByRole('dialog',{name:'One'}).getByRole('textbox',{name:en.cardTitle}).fill('Renamed meanwhile');
  // A mirror made on the board cannot be put on the page in place: the page reads the board again, which draws the open
  // card anew, under the title being typed. What was typed is the person's: it is saved, and shown, not lost.
  expect((await call(one.page.request,'POST',`cards/${card}/mirror`,{board,list:lists.Ideas,position:2**47})).status).toBe(201);
  await expect.poll(()=>reads).toBeGreaterThan(0);
  await expect(theirs.getByRole('dialog',{name:'Renamed meanwhile'}).getByRole('textbox',{name:en.cardTitle})).toHaveValue('Renamed meanwhile');
  await expect(theirs.locator(`#canvas [data-card="${card}"] .card-name`)).toHaveText('Renamed meanwhile');
  await expect.poll(async()=>(await held(one.page.request,board))[0][1]).toContain('Renamed meanwhile');
  // The person goes on: the title drawn anew has what they typed, so Enter leaves it as it is, and the board reads that
  // were held show the store's title once they come, on the card's front and in the open card.
  await theirs.getByRole('dialog',{name:'Renamed meanwhile'}).getByRole('textbox',{name:en.cardTitle}).press('Enter');
  await expect.poll(()=>afterSave.length).toBeGreaterThan(0);
  release();
  for(const asked of afterSave) expect((await asked.response())?.status()).toBe(200);
  // An answer's headers come before its body: the board says it has drawn the last of them once it settles.
  await settled(theirs.locator('#canvas'),'the board');
  await expect(theirs.locator(`#canvas [data-card="${card}"] .card-name`)).toHaveText('Renamed meanwhile');
  await expect(theirs.getByRole('dialog',{name:'Renamed meanwhile'}).getByRole('textbox',{name:en.cardTitle})).toHaveValue('Renamed meanwhile');
  expect((await held(one.page.request,board))[0][1]).toContain('Renamed meanwhile');
 } finally { release(); await Promise.all([one.context.close(),other.context.close()]); }
});

// #3081: a board's lists and Plan cards are read beside its socket, not after its hello, so a slow or silent hello and
// slow panels never keep them from being shown and opened. The socket's hello says the board's newest change once it
// watched it; a read older than that is read again once, and a change made between the read and the watch is on the
// board exactly once.
/** The second person's board socket, held: opened to the Add-on once `connect` is called, and what the Add-on sends it
 * (its hello and every change after it) held back until `release`. `handed(text)` is settled once a message holding
 * `text` has been handed to the page. */
async function heldSocket(context:import('@playwright/test').BrowserContext) {
 let connect=()=>{}, release=()=>{};
 const connected=new Promise<void>(done=>{ connect=done; }), released=new Promise<void>(done=>{ release=done; });
 const sent:string[]=[];
 const waiters:Array<{text:string,done:()=>void}>=[];
 const hand=(socket:import('@playwright/test').WebSocketRoute,message:string|Buffer)=>{
  socket.send(message);
  const said=String(message);
  sent.push(said);
  for(const waiter of waiters.splice(0)) if(said.includes(waiter.text)) waiter.done(); else waiters.push(waiter);
 };
 await context.routeWebSocket(/\/plan\/addon\/live\?board=/,async socket=>{
  await connected;
  const server=socket.connectToServer();
  const waiting:Array<string|Buffer>=[];
  let open=false;
  void released.then(()=>{ open=true; for(const message of waiting.splice(0)) hand(socket,message); });
  server.onMessage(message=>{ if(open) hand(socket,message); else waiting.push(message); });
 });
 const handed=(text:string)=>sent.some(said=>said.includes(text))?Promise.resolve():new Promise<void>(done=>{ waiters.push({text,done}); });
 return {connect,release,handed};
}
/** The page's reads of the board itself (`GET api/boards/<board>`), counted. */
function boardReads(page:Page,board:string) {
 const reads:string[]=[];
 page.on('request',request=>{ if(request.method()==='GET'&&new URL(request.url()).pathname===`${addon}/api/boards/${board}`) reads.push(request.url()); });
 return reads;
}
/** Every other read of the Add-on's API this page makes (members, rules, acts, notifications, the card's history…), held until `release`. */
async function slowPanels(context:import('@playwright/test').BrowserContext,board:string) {
 let release=()=>{};
 const released=new Promise<void>(done=>{ release=done; });
 await context.route(url=>url.pathname.startsWith(`${addon}/api/`)&&url.pathname!==`${addon}/api/boards/${board}`,async route=>{
  if(route.request().method()==='GET') await released;
  await route.continue().catch(()=>{});
 });
 return release;
}

// What waits is held one at a time and together: the hello alone, the page's other reads alone, and both.
for(const holding of [
 {what:'its socket\'s hello waits',hello:true,reads:false},
 {what:'every other read of the page waits',hello:false,reads:true},
 {what:'its socket\'s hello and every other read wait',hello:true,reads:true},
]) test(`a board's lists and Plan cards are shown and open while ${holding.what}, and a later change comes on the socket with no second read (#3081)`,async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 let panels=()=>{};
 try {
  const {board,lists,card}=await boardWith(one.page.request,'Opened at once',['Ideas','Doing']);
  await call(one.page.request,'POST',`lists/${lists.Ideas}/cards`,{name:'Two'});
  const socket=await heldSocket(other.context);
  socket.connect();
  if(!holding.hello) socket.release();
  if(holding.reads) panels=await slowPanels(other.context,board);
  const reads=boardReads(other.page,board);
  await other.page.goto(`${frame}/b/${board}`);
  const theirs=inside(other.page);
  // The board, drawn and settled, while what is held still waits.
  await expect.poll(()=>shown(theirs)).toEqual([['Ideas',['One','Two']],['Doing',[]]]);
  await expect(theirs.locator('#canvas')).toHaveAttribute('aria-busy','false');
  if(holding.hello) await expect(theirs.locator('#live')).toHaveAttribute('data-live','opening');
  // A card opens.
  await theirs.locator(`#canvas [data-card="${card}"]`).click();
  await expect(theirs.getByRole('dialog',{name:'One'})).toBeVisible();
  await other.page.keyboard.press('Escape');
  await expect(theirs.getByRole('dialog',{name:'One'})).toHaveCount(0);
  await mark(other.page);
  // The hello: nothing was made since the board was read, so it is not read again.
  socket.release();
  await expect(theirs.locator('#live')).toHaveText(en.live);
  panels();
  await call(one.page.request,'PATCH',`cards/${card}`,{name:'One, renamed'});
  await expect.poll(()=>cardNames(theirs,'Ideas'),{timeout:second}).toEqual(['One, renamed','Two']);
  expect(reads).toHaveLength(1);
  expect(await stayed(other.page)).toBe(true);
 } finally { panels(); await Promise.all([one.context.close(),other.context.close()]); }
});

test('a Plan card added between the board\'s read and its socket\'s watch is on the board once, by one more read, and a read answered after a newer change does not undo it (#3081)',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 const third=await signedIn(browser,'manager@example.com');
 let holdRead=()=>{};
 try {
  const {board,lists,card}=await boardWith(one.page.request,'Between read and watch',['Ideas','Doing']);
  // The socket opens only after someone else added a card to the board the page read.
  const socket=await heldSocket(other.context);
  const reads=boardReads(other.page,board);
  await other.page.goto(`${frame}/b/${board}`);
  const theirs=inside(other.page);
  await expect.poll(()=>shown(theirs)).toEqual([['Ideas',['One']],['Doing',[]]]);
  await call(one.page.request,'POST',`lists/${lists.Ideas}/cards`,{name:'Meanwhile'});
  socket.connect();
  socket.release();
  await expect(theirs.locator('#live')).toHaveText(en.live);
  // The hello says a newer change than the read held: the board is read once more, and the card is on it once.
  await expect.poll(()=>shown(theirs),{timeout:second}).toEqual([['Ideas',['One','Meanwhile']],['Doing',[]]]);
  expect(reads).toHaveLength(2);
  await call(one.page.request,'POST',`lists/${lists.Ideas}/cards`,{name:'After'});
  await expect.poll(()=>cardNames(theirs,'Ideas'),{timeout:second}).toEqual(['One','Meanwhile','After']);
  expect(reads).toHaveLength(2);

  // A read answered late: taken before the card was renamed, answered after the rename came on the socket. The board
  // is not drawn as empty meanwhile, and the rename is not undone by the older read.
  let answer=()=>{};
  const answered=new Promise<void>(done=>{ answer=done; });
  let fetched=()=>{};
  const taken=new Promise<void>(done=>{ fetched=done; });
  holdRead=answer;
  await third.context.route(url=>url.pathname===`${addon}/api/boards/${board}`,async route=>{
   const response=await route.fetch();
   fetched();
   await answered;
   await route.fulfill({response}).catch(()=>{});
  });
  const late=await heldSocket(third.context);
  await third.page.goto(`${frame}/b/${board}`);
  const lateBoard=inside(third.page);
  await taken;
  late.connect();
  late.release();
  await expect(lateBoard.locator('#live')).toHaveText(en.live);
  await expect(lateBoard.locator('#canvas')).toHaveAttribute('aria-busy','true');
  await expect(lateBoard.locator('#canvas .list')).toHaveCount(0);
  await call(one.page.request,'PATCH',`cards/${card}`,{name:'One, newer'});
  // The rename has reached the page on its socket while the read still waits; only then is the read answered.
  await late.handed('One, newer');
  answer();
  await expect.poll(()=>cardNames(lateBoard,'Ideas'),{timeout:second}).toEqual(['One, newer','Meanwhile','After']);
  await expect(lateBoard.locator('#canvas')).toHaveAttribute('aria-busy','false');
 } finally { holdRead(); await Promise.all([one.context.close(),other.context.close(),third.context.close()]); }
});

test('a board that shows a mirror, drawn before its socket\'s hello, says it still reads until the hello\'s second read is drawn, and one whose socket closes for good, drops or says no newest change settles (#3119)',async({browser})=>{
 let closedBoard='';
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(one.page.request,'Shows a mirror',['Ideas']);
  const elsewhere=await boardWith(one.page.request,'Mirrored from',['Shown']);
  expect((await call(one.page.request,'POST',`cards/${elsewhere.card}/mirror`,{board,list:lists.Ideas,position:2**47})).status).toBe(201);
  const shut=await boardWith(one.page.request,'Closed for good',['Ideas']);
  expect((await call(one.page.request,'POST',`cards/${elsewhere.card}/mirror`,{board:shut.board,list:shut.lists.Ideas,position:2**47})).status).toBe(201);
  closedBoard=shut.board;
  const socket=await heldSocket(other.context);
  socket.connect();
  const reads=boardReads(other.page,board);
  await other.page.goto(`${frame}/b/${board}`);
  const theirs=inside(other.page);
  // Drawn at once, the mirror with it, while the hello waits: the hello reads it again, so it is not settled yet.
  await expect(theirs.locator('#canvas .card')).toHaveCount(2);
  await expect(theirs.locator('#live')).toHaveAttribute('data-live','opening');
  await expect(theirs.locator('#canvas')).toHaveAttribute('aria-busy','true');
  expect(reads).toHaveLength(1);
  // The hello: the board is read once more, and settles once that read is drawn.
  socket.release();
  await expect(theirs.locator('#live')).toHaveText(en.live);
  await expect(theirs.locator('#canvas')).toHaveAttribute('aria-busy','false');
  expect(reads).toHaveLength(2);
  await expect(theirs.locator('#canvas .card')).toHaveCount(2);
 } finally { await Promise.all([one.context.close(),other.context.close()]); }
 // A socket the gate refuses for good (the person's session over) never says hello: the board drawn is settled as it is.
 const third=await signedIn(browser,'manager@example.com');
 try {
  await third.context.routeWebSocket(/\/plan\/addon\/live\?board=/,socket=>{ socket.close(); });
  await third.context.route(url=>url.pathname===`${addon}/api/me`,route=>route.fulfill({status:404,body:'{}'}));
  await third.page.goto(`${frame}/b/${closedBoard}`);
  const theirs=inside(third.page);
  await expect(theirs.locator('#canvas .card')).toHaveCount(2);
  await expect(theirs.locator('#live')).toHaveAttribute('data-live','closed');
  await expect(theirs.locator('#canvas')).toHaveAttribute('aria-busy','false');
 } finally { await third.context.close(); }
 // A socket that drops before its hello and is opened again, and again: the page says it is reconnecting, and the board
 // drawn is settled as it is, not held for a hello that may be long in coming.
 const fourth=await signedIn(browser,'manager@example.com');
 try {
  await fourth.context.routeWebSocket(/\/plan\/addon\/live\?board=/,socket=>{ socket.close(); });
  await fourth.page.goto(`${frame}/b/${closedBoard}`);
  const theirs=inside(fourth.page);
  await expect(theirs.locator('#canvas .card')).toHaveCount(2);
  await expect(theirs.locator('#live')).toHaveAttribute('data-live','reconnecting');
  await expect(theirs.locator('#canvas')).toHaveAttribute('aria-busy','false');
 } finally { await fourth.context.close(); }
 // A hello that says no newest change (a store that keeps none): the board is read again, and settles once it is drawn.
 const fifth=await signedIn(browser,'manager@example.com');
 try {
  await fifth.context.routeWebSocket(/\/plan\/addon\/live\?board=/,socket=>{
   const server=socket.connectToServer();
   server.onMessage(message=>{
    let read:{kind?:string,lastChange?:number}|null=null;
    try { read=JSON.parse(String(message)); } catch { /* not ours to read */ }
    if(read?.kind==='hello') { delete read.lastChange; socket.send(JSON.stringify(read)); } else socket.send(message);
   });
  });
  await fifth.page.goto(`${frame}/b/${closedBoard}`);
  const theirs=inside(fifth.page);
  await expect(theirs.locator('#live')).toHaveText(en.live);
  await expect(theirs.locator('#canvas .card')).toHaveCount(2);
  await expect(theirs.locator('#canvas')).toHaveAttribute('aria-busy','false');
 } finally { await fifth.context.close(); }
});

test('an empty board, a board read refused and one that fails are each said as they are while the socket\'s hello waits, never as a board drawn empty, and a Plan card\'s own address opens it (#3081)',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 let panels=()=>{};
 try {
  const empty=(await call(one.page.request,'POST','boards',{name:'Nothing yet'})).body.id as string;
  expect((await call(one.page.request,'POST',`boards/${empty}/members`,{person:manager,role:'member'})).status).toBe(201);
  const {board,card}=await boardWith(one.page.request,'Said as it is',['Ideas']);
  await heldSocket(other.context);
  const theirs=inside(other.page);
  // Empty: the board is drawn with nothing on it but the way to add a list, and settled.
  await other.page.goto(`${frame}/b/${empty}`);
  await expect(theirs.getByRole('button',{name:`+ ${en.addList}`})).toBeVisible();
  await expect(theirs.locator('#canvas')).toHaveAttribute('aria-busy','false');
  await expect(theirs.locator('#canvas .list')).toHaveCount(0);
  // Refused, then failing: each says so, with no list and no way to add one, and a failed read is tried again.
  // The read the page tries again after a failure (200 ms on, addons/plan-board/public/page/shared.js `later`) is held
  // until the failure is read as drawn: on a slow lane it could draw the board before the check (#3301).
  let answers:Array<number>=[404];
  let retry:Promise<void>|null=null; let letRetry=()=>{};
  await other.context.route(url=>url.pathname===`${addon}/api/boards/${board}`,async route=>{
   const status=answers.shift();
   if(status) return route.fulfill({status,contentType:'application/json',body:JSON.stringify({error:status===404?'notFound':'failed'})});
   if(retry) await retry;
   return route.continue();
  });
  await other.page.goto(`${frame}/b/${board}`);
  await expect(theirs.locator('#canvas .empty')).toHaveText(en.boardMissing);
  await expect(theirs.locator('#canvas .list, #canvas .add-list')).toHaveCount(0);
  answers=[500]; retry=new Promise<void>(resolve=>{ letRetry=resolve; });
  await other.page.goto(`${frame}/b/${board}`);
  await expect(theirs.locator('#canvas .empty')).toHaveText(en.loadFailed);
  await expect(theirs.locator('#canvas .list, #canvas .add-list')).toHaveCount(0);
  retry=null; letRetry();
  await expect.poll(()=>shown(theirs),{timeout:10000}).toEqual([['Ideas',['One']]]);
  // A Plan card's own address opens it, the hello and the panels still waiting.
  panels=await slowPanels(other.context,board);
  await other.page.goto(`${frame}/c/${card}`);
  await expect(theirs.getByRole('dialog',{name:'One'})).toBeVisible();
  await expect(theirs.locator('#live')).toHaveAttribute('data-live','opening');
 } finally { panels(); await Promise.all([one.context.close(),other.context.close()]); }
});

test('a board read answered before the person lost the board is not drawn once its dropped socket finds the board out of their reach (#3081)',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(one.page.request,'POST','boards',{name:'Taken away',visibility:'private'})).body.id as string;
  const list=(await call(one.page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  await call(one.page.request,'POST',`lists/${list}/cards`,{name:'Secret plan'});
  expect((await call(one.page.request,'POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  // The page's first read of the board is answered while the manager is on it, and handed to the page only later.
  let release=()=>{};
  const released=new Promise<void>(done=>{ release=done; });
  let asked=()=>{};
  const answered=new Promise<void>(done=>{ asked=done; });
  let first=true;
  await other.context.route(url=>url.pathname===`${addon}/api/boards/${board}`,async route=>{
   if(!first) return route.continue();
   first=false;
   const response=await route.fetch();
   asked();
   await released;
   await route.fulfill({response});
  });
  // The board's socket, which the test drops.
  let drop=()=>{};
  await other.context.routeWebSocket(/\/plan\/addon\/live\?board=/,socket=>{
   const server=socket.connectToServer();
   drop=()=>{ socket.close(); server.close(); };
  });
  await other.page.goto(`${frame}/b/${board}`);
  const theirs=inside(other.page);
  await answered;
  await expect(theirs.locator('#live')).toHaveText(en.live);
  // The manager is taken off the private board, and the socket drops: asked about the board, the Add-on says it is not
  // theirs (404), and the page shows the board as missing.
  expect((await call(one.page.request,'DELETE',`boards/${board}/members/${manager}`)).status).toBe(200);
  drop();
  await expect(theirs.locator('#canvas .empty')).toHaveText(en.boardMissing);
  // The read answered before then arrives; once the page has settled it (the canvas no longer busy), what it holds is
  // not drawn.
  await expect(theirs.locator('#canvas')).toHaveAttribute('aria-busy','true');
  release();
  await expect(theirs.locator('#canvas')).toHaveAttribute('aria-busy','false');
  await expect(theirs.locator('#canvas .empty')).toHaveText(en.boardMissing);
  await expect(theirs.locator('#canvas .list')).toHaveCount(0);
  await expect(theirs.getByText('Secret plan')).toHaveCount(0);
 } finally { await Promise.all([one.context.close(),other.context.close()]); }
});

test('a page drawn by another Add-on than its sockets\' hello says reloads itself once nothing of its own is on its way, and once only: an idle page at once, one with a write on its way after its answer (#3074)',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com'), other=await signedIn(browser,'manager@example.com');
 try {
  const {board,card}=await boardWith(one.page.request,'Upgraded meanwhile',['Ideas']);
  // Each socket of the person's, the board's and the bell's /live, passed on as it comes; once `upgraded`, its hello says
  // another version, as the Add-on upgraded while the page was open says.
  const upgradedFrom=(said:{upgraded:boolean},context:typeof one.context,drops:Array<()=>void>)=>context.routeWebSocket(/\/plan\/addon\/live/,socket=>{
   const server=socket.connectToServer();
   server.onMessage(message=>{
    const hello=typeof message==='string'?JSON.parse(message):null;
    socket.send(said.upgraded&&hello?.kind==='hello'?JSON.stringify({...hello,version:'0.0.0-upgraded'}):message);
   });
   drops.push(()=>{ socket.close(); server.close(); });
  });
  /** The page's loads: its first, and each reload. */
  const loadsOf=(page:Page)=>{ const loads={count:0}; page.on('load',()=>{ loads.count++; }); return loads; };
  /** What the page says of the version it heard: `waiting` to reload, or `kept` as it is after its one reload. */
  const upgradedSays=(page:Page,state:'waiting'|'kept')=>expect(page.locator('body')).toHaveAttribute('data-addon-upgraded',state);

  // An idle page told another version in its first hello reloads, and its reload, told the same, does not reload again.
  const idle={upgraded:true};
  await upgradedFrom(idle,other.context,[]);
  const idleLoads=loadsOf(other.page);
  await other.page.goto(`${addon}/b/${board}`);
  await expect.poll(()=>idleLoads.count).toBe(2);
  await upgradedSays(other.page,'kept');
  expect(idleLoads.count).toBe(2);

  // A page with a write on its way: its card's complete mark, held before it reaches the Add-on.
  const busy={upgraded:false}, drops:Array<()=>void>=[];
  await upgradedFrom(busy,one.context,drops);
  const page=one.page, loads=loadsOf(page);
  await page.goto(`${addon}/b/${board}`);
  await expect(page.locator('#live')).toHaveAttribute('data-live','open');
  let release=()=>{}, asked=false;
  const released=new Promise<void>(resolve=>{ release=resolve; });
  await page.route(new RegExp(`/api/cards/${card}$`),async route=>{ if(route.request().method()!=='PATCH') return route.continue(); asked=true; await released; await route.continue(); });
  await page.locator(`#canvas [data-card="${card}"]`).hover();
  await page.locator(`#canvas [data-card="${card}"] .front-complete`).click();
  await expect.poll(()=>asked).toBe(true);
  // Its sockets drop and their next hello says another version: the page waits for its write.
  busy.upgraded=true;
  for(const drop of drops.splice(0)) drop();
  await upgradedSays(page,'waiting');
  expect(loads.count).toBe(1);
  // Answered, it has nothing of its own on its way: it reloads once, and the mark it waited for was saved.
  release();
  await expect.poll(()=>loads.count).toBe(2);
  await upgradedSays(page,'kept');
  expect(loads.count).toBe(2);
  const read=(await call(page.request,'GET',`boards/${board}`)).body as {lists:{cards:{id:string,complete:boolean}[]}[]};
  expect(read.lists[0].cards.find(one=>one.id===card)?.complete).toBe(true);
 } finally { await Promise.all([one.context.close(),other.context.close()]); }
});

test('a page drawn by another Add-on reloads under an open card, waits for an Automation rule left open and a description emptied and not saved, and follows each newer version after it kept going as it was (#3213)',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,card}=await boardWith(one.page.request,'Held back meanwhile',['Ideas']);
  expect((await call(one.page.request,'PATCH',`boards/${board}`,{description:'What the board is for'})).status).toBe(200);
  // The person's sockets, passed on as they come; their hello says `said.version` once it is set.
  const said={version:''}, drops:Array<()=>void>=[];
  await one.context.routeWebSocket(/\/plan\/addon\/live/,socket=>{
   const server=socket.connectToServer();
   server.onMessage(message=>{
    const hello=typeof message==='string'?JSON.parse(message):null;
    socket.send(said.version&&hello?.kind==='hello'?JSON.stringify({...hello,version:said.version}):message);
   });
   drops.push(()=>{ socket.close(); server.close(); });
  });
  const page=one.page, loads={count:0};
  page.on('load',()=>{ loads.count++; });
  /** The sockets drop, and the hello of each one that comes back says `version`. */
  const upgradeTo=async(version:string)=>{ await expect(page.locator('#live')).toHaveAttribute('data-live','open'); said.version=version; for(const drop of drops.splice(0)) drop(); };
  const upgradedSays=(state:'waiting'|'kept')=>expect(page.locator('body')).toHaveAttribute('data-addon-upgraded',state);
  await page.goto(`${addon}/b/${board}`);

  // The card is open, its title drawn and not changed: nothing of the person's is on its way, and the page reloads once.
  await page.locator(`#canvas [data-card="${card}"]`).click();
  await expect(page.locator('#card-title')).toHaveValue('One');
  // The reloaded page's read of its board held until its hello is heard, as a slow network can have it (#3659): the page
  // says `kept` with its board not drawn yet, and the card it reopens from its address comes with that read, after.
  let reloaded=false, letRead=()=>{};
  const readHeld=new Promise<void>(resolve=>{ letRead=resolve; });
  page.on('framenavigated',navigated=>{ if(navigated===page.mainFrame()&&loads.count>=1) reloaded=true; });
  await page.route(new RegExp(`/api/boards/${board}$`),async route=>{ if(reloaded&&route.request().method()==='GET') await readHeld; await route.continue(); });
  await upgradeTo('0.0.0-upgraded');
  await expect.poll(()=>loads.count).toBe(2);
  await upgradedSays('kept');
  await expect(page.locator('#card-title')).toHaveCount(0);
  letRead();
  // The reload reopened the card: it is there to be closed, and nothing of it covers the board after.
  await expect(page.locator('#card-title')).toHaveValue('One');

  // A new rule open in the Automation editor, its choices kept on the page until Save or Cancel: a newer version waits.
  await page.keyboard.press('Escape');
  await expect(page.locator('#card-title')).toHaveCount(0);
  await page.locator('#automation-button').click();
  await page.locator('#automation-panel #rule-new').click();
  await upgradeTo('0.0.0-newer');
  await upgradedSays('waiting');
  expect(loads.count).toBe(2);
  // The rule cancelled, the page reloads into it.
  await page.locator('#automation-panel #rule-cancel').click();
  await expect.poll(()=>loads.count).toBe(3);
  await upgradedSays('kept');

  // The board's description emptied in About and left without Save: a newer version waits for it.
  await page.locator('#board-menu-button').click();
  await page.locator('#menu-about').click();
  await page.locator('#board-description').fill('');
  await page.locator('#board-description').blur();
  await upgradeTo('0.0.0-newest');
  await upgradedSays('waiting');
  expect(loads.count).toBe(3);
  // Saved, the page reloads into the newest version, the description as it was saved.
  await page.locator('#save-description').click();
  await expect.poll(()=>loads.count).toBe(4);
  await upgradedSays('kept');
  expect(((await call(page.request,'GET',`boards/${board}`)).body as {description:string}).description).toBe('');
 } finally { await one.context.close(); }
});

// #3674: a change the page cannot put on the board (a list restored that the page read archived, whose Plan cards it
// never held) reads the board again, and that read leaves nothing stale: an open Activity panel is read again with it,
// and a rule change waiting behind the refused change still reaches an open Automation panel.
test('a change the page cannot put on the board reaches an open Activity panel, and a rule change waiting behind it an open Automation panel (#3674)',async({browser})=>{
 const one=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(one.page.request,'Refused',['Ideas','Shelf','Box','Crate']);
  for(const list of [lists.Shelf,lists.Box,lists.Crate]) expect((await call(one.page.request,'PATCH',`lists/${list}`,{archived:true})).status).toBe(200);
  let changes=0;
  other.page.on('websocket',socket=>socket.on('framereceived',({payload})=>{ if(String(payload).includes('"kind":"change"')) changes++; }));
  await other.page.goto(`${frame}/b/${board}`);
  const theirs=inside(other.page);
  await expect(theirs.locator('#live')).toHaveText(en.live);
  await expect.poll(()=>listNames(theirs)).toEqual(['Ideas']);

  // The Activity panel open: a list the page read archived is restored by the other person, and the page, which never
  // held its Plan cards, reads the board again; the panel says the restore without a reload.
  await mark(other.page);
  await theirs.getByRole('button',{name:en.boardMenu,exact:true}).click();
  await theirs.locator('#menu-activity').click();
  const restored=(name:string)=>theirs.locator('#activity-list li p').filter({hasText:fill(en.didListRestored,'','',name).trim()});
  await expect(theirs.locator('#activity-list li').first()).toBeVisible();
  await expect(restored('Shelf')).toHaveCount(0);
  await call(one.page.request,'PATCH',`lists/${lists.Shelf}`,{archived:false});
  await expect.poll(()=>listNames(theirs)).toEqual(['Ideas','Shelf']);
  await expect(restored('Shelf')).toHaveCount(1);

  // The Automation panel open, and the board's next read held once it is fetched: a list the page read archived is
  // restored and a rule made while that read is out, so both wait behind it. The read drawn, the restore is refused, and
  // the rule waiting behind it is in the open panel without a reload. The board menu is closed first: Escape goes back to
  // its menu, then closes it.
  const menu=theirs.getByRole('dialog',{name:en.boardMenu,exact:true});
  await other.page.keyboard.press('Escape');
  await other.page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await theirs.locator('#automation-button').click();
  const panel=theirs.locator('#automation-panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.rule')).toHaveCount(0);
  let fetched!:()=>void, release!:()=>void;
  const isFetched=new Promise<void>(done=>{ fetched=done; }), released=new Promise<void>(done=>{ release=done; });
  const boardRead=`${addon}/api/boards/${board}`;
  await other.page.route(url=>url.pathname===boardRead,async route=>{
   if(route.request().method()!=='GET') return route.fallback();
   const answer=await route.fetch();
   fetched();
   await released;
   await route.fulfill({response:answer});
  },{times:1});
  // A restore the page cannot put on: the board is read again, and that read is held once fetched.
  await call(one.page.request,'PATCH',`lists/${lists.Box}`,{archived:false});
  await isFetched;
  const waiting=changes;
  await call(one.page.request,'PATCH',`lists/${lists.Crate}`,{archived:false});
  expect((await call(one.page.request,'POST',`boards/${board}/rules`,{name:'Joins on Ideas',trigger:{kind:'card',event:'added',list:lists.Ideas},actions:[{do:'join'}]})).status).toBe(201);
  await expect.poll(()=>changes).toBe(waiting+2);
  release();
  await expect.poll(()=>listNames(theirs)).toEqual(['Ideas','Shelf','Box','Crate']);
  await expect(panel.locator('.rule')).toHaveCount(1);
  await expect(panel.locator('.rule')).toContainText('Joins on Ideas');
  expect(await stayed(other.page)).toBe(true);
 } finally { await Promise.all([one.context.close(),other.context.close()]); }
});
