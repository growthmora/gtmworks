import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { signIn } from './sign-in';
import { settled } from './settled';

// #1390 (spec #1365 stories 75 and 76): the board's filter and the search. The filter narrows a board's cards by a
// keyword, members (none, me, each), complete or not, due dates, labels (none, each) and activity, with Any or Exact
// match, a banner saying how many are shown and Clear filters; it is kept in the board's address, so it holds through a
// reload and as a card opens and closes. The search finds cards and boards across the boards a person reads, with every
// operator, Arabic however its marks were written, and the operators' help. First at the Add-on's HTTP interface through
// gtmworks's gate, then as a person sees it, in English and in Arabic.
const people={owner:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003',viewer:'20000000-0000-0000-0000-000000000004',multi:'20000000-0000-0000-0000-000000000005'};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const catalogues=cataloguesOf('addons/plan-board/messages');
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1400,height:900}});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
type Found={search:{terms:unknown[],sort:string,unknown:string[]},cards:Array<{id:string,name:string,archived:boolean,board:{id:string,name:string},list:{id:string,name:string},labels:Array<{name:string,colour:string}>}>,boards:Array<{id:string,name:string,starred:boolean,closed:boolean,updated:string}>};
const search=async(request:APIRequestContext,q:string)=>(await call(request,'GET',`search?q=${encodeURIComponent(q)}`)).body as Found;
const cardsFound=async(request:APIRequestContext,q:string)=>(await search(request,q)).cards.map(card=>card.name).sort();
const inHours=(hours:number)=>new Date(Date.now()+hours*3600000).toISOString();
const due=(at:string)=>({dates:{start:null,due:at,repeat:null,reminder:null,zone:'Africa/Cairo'}});

test('through the gate, the search finds cards and boards with every operator, Arabic included, and only what the person may see (#1390)',async({browser})=>{
 const owner=await signedIn(browser,'omar@example.com');
 const member=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  const board=(await call(member.request,'POST','boards',{name:'Ramadan campaign'})).body.id as string;
  const doing=(await call(member.request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
  const review=(await call(member.request,'POST',`boards/${board}/lists`,{name:'In review'})).body.id as string;
  const card=async(list:string,name:string)=>(await call(member.request,'POST',`lists/${list}/cards`,{name})).body.id as string;
  const reel=await card(doing,'Reel script');
  expect((await call(member.request,'PATCH',`cards/${reel}`,{description:'Hook in the first second'})).status).toBe(200);
  expect((await call(member.request,'PATCH',`cards/${reel}`,due(inHours(3)))).status).toBe(200);
  expect((await call(member.request,'POST',`cards/${reel}/members`,{person:people.reviewer})).status).toBe(200);
  const video=(await call(member.request,'POST',`boards/${board}/labels`,{name:'Video',colour:'sky_bold'})).body.id as string;
  expect((await call(member.request,'POST',`cards/${reel}/labels`,{label:video})).status).toBe(200);
  expect((await call(member.request,'POST',`cards/${reel}/comments`,{body:'Looks good to me'})).status).toBe(201);
  const checklist=(await call(member.request,'POST',`cards/${reel}/checklists`,{name:'Before posting'})).body.made.id as string;
  expect((await call(member.request,'POST',`checklists/${checklist}/items`,{name:'Caption draft'})).status).toBe(201);
  expect((await call(member.request,'POST',`cards/${reel}/attachments`,{url:'https://example.com/brief'})).status).toBe(201);
  expect((await call(member.request,'PUT',`cards/${reel}/cover`,{colour:'teal'})).status).toBe(200);
  expect((await call(member.request,'POST',`cards/${reel}/stickers`,{sticker:'star',x:40,y:50,rotate:0})).status).toBe(201);
  // An Arabic name written with its marks, overdue, with the manager on it.
  const arabic=await card(review,'خطةُ إعلانِ الأسبوع');
  expect((await call(member.request,'PATCH',`cards/${arabic}`,due(inHours(-5)))).status).toBe(200);
  expect((await call(member.request,'POST',`cards/${arabic}/members`,{person:people.manager})).status).toBe(200);
  const done=await card(review,'Done teaser');
  const doneDue=inHours(-30);
  expect((await call(member.request,'PATCH',`cards/${done}`,due(doneDue))).status).toBe(200);
  // A card with a due date is marked complete naming the due date it was seen with.
  expect((await call(member.request,'PATCH',`cards/${done}`,{complete:true,due:doneDue})).status).toBe(200);
  const archived=await card(doing,'Archived reel');
  expect((await call(member.request,'PATCH',`cards/${archived}`,{archived:true})).status).toBe(200);
  // A private board of the Administrator's, and a closed board: neither is found by the Member.
  const hidden=(await call(owner.request,'POST','boards',{name:'Hidden campaign',visibility:'private'})).body.id as string;
  const secret=(await call(owner.request,'POST',`boards/${hidden}/lists`,{name:'Secret'})).body.id as string;
  expect((await call(owner.request,'POST',`lists/${secret}/cards`,{name:'Reel hidden'})).status).toBe(201);
  const closing=(await call(member.request,'POST','boards',{name:'Closed campaign'})).body.id as string;
  const closingList=(await call(member.request,'POST',`boards/${closing}/lists`,{name:'Old'})).body.id as string;
  await card(closingList,'Reel on a closed board');
  expect((await call(member.request,'PATCH',`boards/${closing}`,{closed:true})).status).toBe(200);

  // Words: in a card's name, description, checklist items and comments; folded, so case and Arabic marks do not count.
  expect(await cardsFound(member.request,'reel')).toEqual(['Reel script']);
  expect(await cardsFound(member.request,'HOOK')).toEqual(['Reel script']);
  expect(await cardsFound(member.request,'caption')).toEqual(['Reel script']);
  expect(await cardsFound(member.request,'"looks good"')).toEqual(['Reel script']);
  expect(await cardsFound(member.request,'اعلان')).toEqual(['خطةُ إعلانِ الأسبوع']);
  expect(await cardsFound(member.request,'خطة الأسبوع')).toEqual(['خطةُ إعلانِ الأسبوع']);
  // Only what the person reads: the Administrator finds the private board's card, the Member and a Viewer do not.
  expect(await cardsFound(owner.request,'reel')).toEqual(['Reel hidden','Reel script']);
  expect(await cardsFound(viewer.request,'reel')).toEqual(['Reel script']);
  // Every operator, and `-` before one.
  for(const [q,names] of [
   ['@me',['Reel script']],['@مدير',['خطةُ إعلانِ الأسبوع']],['-@me',['Done teaser','خطةُ إعلانِ الأسبوع']],
   ['#video',['Reel script']],['#sky',['Reel script']],['#sky_bold',['Reel script']],['-#video',['Done teaser','خطةُ إعلانِ الأسبوع']],
   ['board:ramadan',['Done teaser','Reel script','خطةُ إعلانِ الأسبوع']],['list:review',['Done teaser','خطةُ إعلانِ الأسبوع']],
   ['name:hook',[]],['description:hook',['Reel script']],['checklist:caption',['Reel script']],['comment:looks',['Reel script']],
   ['has:attachments',['Reel script']],['has:description',['Reel script']],['has:cover',['Reel script']],['has:members',['Reel script','خطةُ إعلانِ الأسبوع']],
   ['has:stickers',['Reel script']],['has:checklists',['Reel script']],['has:comments',['Reel script']],
   ['due:day',['Reel script']],['due:week',['Reel script']],['due:overdue',['خطةُ إعلانِ الأسبوع']],['due:complete',['Done teaser']],
   ['due:incomplete',['Reel script','خطةُ إعلانِ الأسبوع']],['due:1',['Reel script']],
   ['created:day',['Done teaser','Reel script','خطةُ إعلانِ الأسبوع']],['edited:week board:ramadan',['Done teaser','Reel script','خطةُ إعلانِ الأسبوع']],
   ['is:complete board:ramadan',['Done teaser']],['is:incomplete board:ramadan',['Reel script','خطةُ إعلانِ الأسبوع']],['-has:members board:ramadan',['Done teaser']],
   ['is:archived',['Archived reel']],['is:archived reel',['Archived reel']],['is:open reel',['Reel script']],
  ] as Array<[string,string[]]>) expect(await cardsFound(member.request,q),q).toEqual([...names].sort());
  // Sorted: by due date, the undated last.
  expect((await search(member.request,'board:ramadan sort:due')).cards.map(one=>one.name)).toEqual(['Done teaser','خطةُ إعلانِ الأسبوع','Reel script']);
  const found=await search(member.request,'reel');
  expect(found.cards[0]).toMatchObject({id:reel,board:{id:board,name:'Ramadan campaign'},list:{id:doing,name:'Doing'},labels:[{name:'Video',colour:'sky_bold'}],archived:false});
  // Boards by their name, the starred ones with is:starred; a closed or private board is not found.
  expect((await search(member.request,'campaign')).boards.map(one=>one.name)).toEqual(['Ramadan campaign']);
  expect((await search(owner.request,'campaign')).boards.map(one=>one.name)).toEqual(['Hidden campaign','Ramadan campaign']);
  expect((await search(member.request,'campaign is:starred')).boards).toEqual([]);
  expect((await call(member.request,'PUT',`boards/${board}/star`,{starred:true})).status).toBe(200);
  expect((await search(member.request,'campaign is:starred')).boards).toMatchObject([{id:board,name:'Ramadan campaign',starred:true,closed:false}]);
  expect(Date.parse((await search(member.request,'campaign')).boards[0].updated)).toBeGreaterThan(Date.now()-3600000);
  expect((await search(member.request,'@me campaign')).boards).toEqual([]);
  // The search page's own filters, as the reading records them: closed boards and archived cards, starred boards only,
  // one board, the last updated, descriptions left out, the sort; with any of them, cards only.
  const filtered=async(q:string,filters:string)=>(await call(member.request,'GET',`search?q=${encodeURIComponent(q)}&${filters}`)).body as Found;
  const names=(found:Found)=>found.cards.map(one=>one.name).sort();
  expect(names(await filtered('reel','closed=1'))).toEqual(['Archived reel','Reel on a closed board','Reel script']);
  expect(names(await filtered('reel','starred=1'))).toEqual(['Reel script']);
  expect(names(await filtered('reel',`board=${closing}&closed=1`))).toEqual(['Reel on a closed board']);
  expect(names(await filtered('hook','descriptions=0'))).toEqual([]);
  expect(names(await filtered('hook','descriptions=1'))).toEqual(['Reel script']);
  expect(names(await filtered('board:ramadan','updated=day'))).toEqual(['Done teaser','Reel script','خطةُ إعلانِ الأسبوع']);
  expect((await filtered('board:ramadan','sort=due')).cards.map(one=>one.name)).toEqual(['Done teaser','خطةُ إعلانِ الأسبوع','Reel script']);
  expect((await filtered('campaign','updated=week')).boards).toEqual([]);
  for(const filters of ['updated=decade','board=ramadan','closed=yes','sort=name']) expect(await call(member.request,'GET',`search?q=reel&${filters}`),filters).toEqual({status:400,body:{error:'filterInvalid'}});
  // What is not understood is said back, and finds nothing of itself; a search too long is refused.
  expect((await search(member.request,'reel due:tomorrow')).search.unknown).toEqual(['due:tomorrow']);
  expect(await call(member.request,'GET',`search?q=${'a'.repeat(501)}`)).toEqual({status:400,body:{error:'searchTooLong'}});
  expect(await search(member.request,'')).toEqual({search:{terms:[],sort:'edited',unknown:[]},cards:[],boards:[],most:200});
 // Past the most cards a search gives, a larger limit is not given more, and the answer says the most (#1878).
 expect(((await call(member.request,'GET','search?q=reel&limit=500')).body as {most:number}).most).toBe(200);
  expect(laneRows(`select count(*)::int as n from plan_board.cards where board_id='${board}'`)).toEqual([{n:4}]);
 } finally { await Promise.all([owner,member,viewer].map(one=>one.context.close())); }
});

test('someone with no person at the gate has no search, and a Member has theirs (#1390)',async({browser})=>{
 const member=await signedIn(browser,'reviewer@example.com');
 try {
  const outside=await browser.newContext();
  for(const path of ['search?q=reel','api/search?q=reel']) expect((await outside.request.get(`${addon}/${path}`,{maxRedirects:0})).status(),path).not.toBe(200);
  await outside.close();
  expect((await member.request.get(`${addon}/search?q=reel`)).status()).toBe(200);
 } finally { await member.context.close(); }
});

test('through the gate, a person\'s recent boards are the five they opened latest and still read (#1866)',async({browser})=>{
 const owner=await signedIn(browser,'omar@example.com');
 const member=await signedIn(browser,'reviewer@example.com');
 try {
  const make=async(request:APIRequestContext,name:string,visibility?:string)=>(await call(request,'POST','boards',{name,visibility})).body.id as string;
  const boards:string[]=[];
  for(let index=0;index<7;index++) boards.push(await make(member.request,`Recent ${index}`));
  for(const id of boards) expect((await member.request.get(`${addon}/b/${id}`)).status()).toBe(200);
  const recent=async(request:APIRequestContext)=>(await call(request,'GET','boards?recent=1')).body as Array<{id:string,name:string}>;
  // The five opened latest, the latest first.
  expect((await recent(member.request)).map(board=>board.name)).toEqual(['Recent 6','Recent 5','Recent 4','Recent 3','Recent 2']);
  // Opened again, a board is the latest.
  await member.request.get(`${addon}/b/${boards[1]}`);
  expect((await recent(member.request)).map(board=>board.name)).toEqual(['Recent 1','Recent 6','Recent 5','Recent 4','Recent 3']);
  // A private board the Administrator puts them on, then takes them off: no longer offered.
  const hidden=await make(owner.request,'Recent hidden','private');
  expect((await call(owner.request,'POST',`boards/${hidden}/members`,{person:people.reviewer,role:'member'})).status).toBe(201);
  await member.request.get(`${addon}/b/${hidden}`);
  expect((await recent(member.request))[0]).toMatchObject({id:hidden,name:'Recent hidden'});
  expect((await call(owner.request,'DELETE',`boards/${hidden}/members/${people.reviewer}`)).status).toBe(200);
  expect((await recent(member.request)).some(board=>board.id===hidden)).toBe(false);
  // A closed board leaves them too.
  await member.request.get(`${addon}/b/${boards[0]}`);
  expect((await call(member.request,'PATCH',`boards/${boards[0]}`,{closed:true})).status).toBe(200);
  expect((await recent(member.request)).some(board=>board.id===boards[0])).toBe(false);
  // Another person's recent boards are their own.
  await owner.request.get(`${addon}/b/${hidden}`);
  expect((await recent(owner.request)).map(board=>board.id)).toEqual([hidden]);
 } finally { await owner.context.close(); await member.context.close(); }
});

const inside=(page:Page)=>page.frameLocator('iframe');
/** The frame's address's `filter`, as the address bar holds it. */
const filterInAddress=(page:Page)=>new URL(page.url()).searchParams.get('filter');
for(const language of ['en','ar'] as const) {
 const t=catalogues[language];
 const [email,person]=language==='en'?['manager@example.com',people.manager]:['multi@example.com',people.multi];
 test(`a Member filters a board and searches their boards, in ${language==='en'?'English':'Arabic'} (#1390)`,async({browser})=>{
  // Two languages, six cards, five members, six labels and the search page's picks: the journey is longer than the
  // project's minute on a loaded shard (#1866).
  test.setTimeout(120000);
  // The people's names are the board filter's order: the first three as checkboxes and the last two in Select members
  // (#1866). Every test in this file is its own data, so the names are set again for each language.
  query(`update public.people set name=case id when '${people.owner}' then 'Omar Owner' when '${people.manager}' then 'Karim Manager' when '${people.reviewer}' then 'Mona Reviewer'
   when '${people.viewer}' then 'Vic Viewer' when '${people.multi}' then 'Nour Multi' end where id in ('${people.owner}','${people.manager}','${people.reviewer}','${people.viewer}','${people.multi}')`);
  query(`update public.people set language='${language}' where id='${person}'`);
  query(`delete from plan_board.board_views where person_id='${person}'`);
  const {context,page,request}=await signedIn(browser,email);
  try {
   const board=(await call(request,'POST','boards',{name:`Filter ${language}`})).body.id as string;
   const list=(await call(request,'POST',`boards/${board}/lists`,{name:`Doing ${language}`})).body.id as string;
   const other=(await call(request,'POST',`boards/${board}/lists`,{name:`Done ${language}`})).body.id as string;
   // A board starts with six unnamed colour labels. They are taken off so the labels this journey makes are the board's
   // and the filter's first four are known (#1866).
   for(const label of (await call(request,'GET',`boards/${board}`)).body.labels as Array<{id:string,name:string|null}>)
    if(!label.name) expect((await call(request,'DELETE',`labels/${label.id}`)).status).toBe(200);
   // Five of the Company's people are on the board: the first three by name are checkboxes, Omar and Vic are in Select members.
   for(const member of [people.owner,people.manager,people.reviewer,people.multi,people.viewer].filter(id=>id!==person))
    expect((await call(request,'POST',`boards/${board}/members`,{person:member,role:member===people.viewer?'observer':'member'})).status).toBe(201);
   const make=async(at:string,name:string)=>(await call(request,'POST',`lists/${at}/cards`,{name})).body.id as string;
   const mine=await make(list,`Mine late ${language}`);
   await call(request,'PATCH',`cards/${mine}`,due(inHours(-5)));
   await call(request,'POST',`cards/${mine}/members`,{person});
   const labelled=await make(list,`Labelled ${language}`);
   const label=(await call(request,'POST',`boards/${board}/labels`,{name:`Urgent ${language}`,colour:'red'})).body.id as string;
   await call(request,'POST',`cards/${labelled}/labels`,{label});
   const video=(await call(request,'POST',`boards/${board}/labels`,{name:`Video ${language}`,colour:'sky'})).body.id as string;
   await call(request,'POST',`cards/${labelled}/labels`,{label:video});
   await call(request,'POST',`cards/${mine}/labels`,{label});
   // More labels than fit: the first four by name are checkboxes, Zed and Zeta are in Select labels (#1866).
   const extra:Record<string,string>={};
   for(const name of ['X-ray','Yard','Zed','Zeta']) extra[name]=(await call(request,'POST',`boards/${board}/labels`,{name:`${name} ${language}`,colour:'green'})).body.id as string;
   const complete=await make(other,`Finished ${language}`);
   await call(request,'PATCH',`cards/${complete}`,{complete:true});
   const plain=await make(other,`إعلانُ ${language}`);
   // Two cards for the members Select members holds, one of them with the label Select labels holds.
   const byOmar=await make(other,`Omar card ${language}`);
   expect((await call(request,'POST',`cards/${byOmar}/members`,{person:people.owner})).status).toBe(200);
   expect((await call(request,'POST',`cards/${byOmar}/labels`,{label:extra.Zed})).status).toBe(200);
   const byVic=await make(other,`Vic card ${language}`);
   expect((await call(request,'POST',`cards/${byVic}/members`,{person:people.viewer})).status).toBe(200);
   const shut=(await call(request,'POST','boards',{name:`Shut ${language}`})).body.id as string;
   await call(request,'PATCH',`boards/${shut}`,{closed:true});
   // The search page's Recent boards: two boards opened after this one, the latest first (#1866).
   const earlier=(await call(request,'POST','boards',{name:`Earlier ${language}`})).body.id as string;
   const latest=(await call(request,'POST','boards',{name:`Latest ${language}`})).body.id as string;

   await page.goto(`${frame}/b/${board}`);
   const inner=inside(page);
   const fronts=inner.locator('#canvas .card');
   const names=fronts.locator('.card-title-text');
   await expect(fronts).toHaveCount(6);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   // The Filter button opens the filter, its keyword box with the focus.
   const button=inner.locator('#filter-button');
   await expect(button).toHaveAccessibleName(t.boardFilterLabel);
   await button.click();
   const panel=inner.getByRole('dialog',{name:t.filterTitle});
   await expect(panel).toBeVisible();
   await expect(panel.getByRole('searchbox',{name:t.filterKeyword})).toBeFocused();
   await expect(panel.locator('legend')).toHaveText([t.members,t.filterStatus,t.filterDue,t.labels,t.filterActive]);
   const match=panel.getByLabel(t.filterMatch);
   await expect(match).toHaveValue('any');
   await expect(inner.locator('#filter-match-said')).toHaveText(t.filterAnyMatchSaid);
   await expect(panel.locator('fieldset').nth(2).locator('label')).toHaveText([t.datesNone,t.overdue,t.dueNextDay,t.filterDueWeek,t.dueNextMonth]);
   await expect(panel.locator('fieldset').nth(4).locator('label')).toHaveText([t.activeWeek,t.filterActiveTwoWeeks,t.filterActiveFourWeeks,t.filterStale]);
   // A keyword, folded: the Arabic name is found without its marks.
   await panel.getByRole('searchbox',{name:t.filterKeyword}).fill('اعلان');
   await expect(names).toHaveText([`إعلانُ ${language}`]);
   const banner=inner.locator('#filter-banner');
   await expect(banner.locator('p')).toHaveText(fill(t.filterShowing,'1','6'));
   await expect.poll(()=>filterInAddress(page)).toBe(`keyword:${encodeURIComponent('اعلان')}`);
   // A card changed in place follows the filter (#1876): renamed out of the keyword in the quick editor, it is hidden
   // and the banner follows; found again by its new name and renamed back, it leaves that filter in turn.
   const rename=async(from:string,to:string)=>{
    await names.filter({hasText:from}).first().locator('xpath=ancestor::*[@data-card][1]').focus();
    await page.keyboard.press('e');
    const quick=inner.getByRole('dialog',{name:fill(t.quickEditor,from)});
    await quick.getByRole('textbox',{name:t.cardTitle}).fill(to);
    await quick.getByRole('textbox',{name:t.cardTitle}).press('Enter');
    await expect(quick).toBeHidden();
   };
   await rename(`إعلانُ ${language}`,`Plain ${language}`);
   await expect(fronts).toHaveCount(0);
   await expect(banner.locator('p')).toHaveText(fill(t.filterShowing,'0','6'));
   await panel.getByRole('searchbox',{name:t.filterKeyword}).fill('plain');
   await expect(names).toHaveText([`Plain ${language}`]);
   await rename(`Plain ${language}`,`إعلانُ ${language}`);
   await expect(fronts).toHaveCount(0);
   await expect(inner.locator('.list .count')).toHaveText(['0/2','0/4']);
   await expect(inner.locator('.list .count').first()).toHaveAccessibleName(fill(t.filterListMatches,'0'));
   // Renamed back into the keyword in its card window, the hidden card is shown again at once, with its list's count.
   await page.goto(`${frame}/c/${plain}?filter=keyword:plain`);
   const opened=inner.locator('.card-window');
   const titleSave=()=>page.waitForResponse(answer=>answer.url().endsWith(`/cards/${plain}`)&&answer.request().method()==='PATCH');
   const titleSaved=titleSave();
   await opened.getByRole('textbox',{name:t.cardTitle}).fill(`Plain ${language}`);
   await opened.getByRole('textbox',{name:t.cardTitle}).press('Enter');
   await expect(names).toHaveText([`Plain ${language}`]);
   // Its answer draws the card window again: the next title is written in the window drawn then.
   await titleSaved;
   await expect(inner.locator('.list .count')).toHaveText(['0/2','1/4']);
   await expect(inner.locator('.list .count').nth(1)).toHaveAccessibleName(fill(t.filterListMatch,'1'));
   // A title written and left for a button of the card window: the board follows, and the window is not drawn over the
   // press (#1888), so the button opens what it offers.
   const againSaved=titleSave();
   await opened.getByRole('textbox',{name:t.cardTitle}).fill(`Plain again ${language}`);
   await opened.getByRole('button',{name:t.addMembers}).click();
   await expect(opened.getByRole('dialog',{name:t.members})).toBeVisible();
   await expect(names).toHaveText([`Plain again ${language}`]);
   await againSaved;
   await opened.getByRole('dialog',{name:t.members}).press('Escape');
   await opened.getByRole('textbox',{name:t.cardTitle}).fill(`Plain ${language}`);
   await opened.getByRole('textbox',{name:t.cardTitle}).press('Enter');
   await expect(names).toHaveText([`Plain ${language}`]);
   await opened.press('Escape');
   await rename(`Plain ${language}`,`إعلانُ ${language}`);
   await expect(fronts).toHaveCount(0);
   await button.click();
   await expect(panel).toBeVisible();
   await panel.getByRole('searchbox',{name:t.filterKeyword}).fill('');
   // Labels: Any match shows a card with either, Exact match a card with both; each part narrows the others.
   await panel.getByRole('checkbox',{name:`Urgent ${language}`}).check();
   await expect(names).toHaveText([`Mine late ${language}`,`Labelled ${language}`]);
   await expect(inner.locator('.list .count')).toHaveText(['2/2','0/4']);
   await panel.getByRole('checkbox',{name:`Video ${language}`}).check();
   await expect(names).toHaveText([`Mine late ${language}`,`Labelled ${language}`]);
   await expect(button).toHaveAccessibleName(fill(t.boardFilterOn,'2'));
   await match.selectOption('exact');
   await expect(inner.locator('#filter-match-said')).toHaveText(t.filterExactMatchSaid);
   await expect(names).toHaveText([`Labelled ${language}`]);
   await expect(inner.locator('.list .count')).toHaveText(['1/2','0/4']);
   await expect(banner.locator('p')).toHaveText(fill(t.filterShowing,'1','6'));
   await match.selectOption('any');
   await panel.getByRole('checkbox',{name:t.filterAssignedToMe,exact:true}).check();
   await expect(names).toHaveText([`Mine late ${language}`]);
   await panel.getByRole('checkbox',{name:`Video ${language}`}).uncheck();
   await panel.getByRole('checkbox',{name:t.statusComplete,exact:true}).check();
   // Nothing matches: the banner says so.
   await expect(fronts).toHaveCount(0);
   await expect(inner.locator('#filter-nothing')).toHaveText(`${t.filterNothing} ${t.filterNothingSaid} ${t.filterTryAnother}`);
   // Clear all, in the panel, clears every part.
   await panel.locator('#filter-clear-all').click();
   await expect(fronts).toHaveCount(6);
   await expect(banner).toBeHidden();
   // More labels than fit: Urgent, Video, X-ray and Yard as checkboxes, Zed and Zeta in Select labels (#1866).
   const labelsGroup=panel.locator('fieldset').nth(3);
   for(const name of [t.filterNoLabels,`Urgent ${language}`,`Video ${language}`,`X-ray ${language}`,`Yard ${language}`])
    await expect(labelsGroup.getByRole('checkbox',{name,exact:true})).toBeVisible();
   const selectLabels=panel.locator('#filter-select-labels');
   await expect(selectLabels).toHaveAccessibleName(t.filterSelectLabels);
   await selectLabels.click();
   const labelSearch=panel.locator('#filter-select-labels-search');
   await expect(labelSearch).toBeFocused();
   await labelSearch.fill('zzz');
   await expect(panel.locator('#filter-select-labels-menu')).toContainText(t.filterNoLabelsFound);
   await labelSearch.fill('zed');
   await panel.getByRole('checkbox',{name:`Zed ${language}`}).check();
   await expect(selectLabels).toHaveAccessibleName(fill(t.filterLabelSelected,'1'));
   await expect(names).toHaveText([`Omar card ${language}`]);
   await selectLabels.click();
   await panel.locator('#filter-clear-all').click();
   await expect(fronts).toHaveCount(6);
   // More members than fit: Karim, Mona and Nour as checkboxes, Omar and Vic in Select members (#1866).
   const membersGroup=panel.locator('fieldset').nth(0);
   for(const name of [t.filterNoMembers,t.filterAssignedToMe,'Karim Manager','Mona Reviewer','Nour Multi'])
    await expect(membersGroup.getByRole('checkbox',{name,exact:true})).toBeVisible();
   const selectMembers=panel.locator('#filter-select-members');
   await expect(selectMembers).toHaveAccessibleName(t.filterSelectMembers);
   await selectMembers.click();
   const memberSearch=panel.locator('#filter-select-members-search');
   await expect(memberSearch).toBeFocused();
   await memberSearch.fill('zzz');
   await expect(panel.locator('#filter-select-members-menu')).toContainText(t.filterNoMembersFound);
   await memberSearch.fill('');
   await panel.getByRole('checkbox',{name:'Omar Owner'}).check();
   await panel.getByRole('checkbox',{name:'Vic Viewer'}).check();
   await expect(selectMembers).toHaveAccessibleName(fill(t.filterMembersSelected,'2'));
   await expect(names).toHaveText([`Omar card ${language}`,`Vic card ${language}`]);
   await expect(button).toHaveAccessibleName(fill(t.boardFilterOn,'2'));
   await selectMembers.click();
   await panel.locator('#filter-clear-all').click();
   await expect(fronts).toHaveCount(6);
   // Complete or not, due dates, no labels and no members.
   await panel.getByRole('checkbox',{name:t.statusComplete,exact:true}).check();
   await expect(names).toHaveText([`Finished ${language}`]);
   await panel.getByRole('checkbox',{name:t.statusComplete,exact:true}).uncheck();
   await panel.getByRole('checkbox',{name:t.overdue,exact:true}).check();
   await expect(names).toHaveText([`Mine late ${language}`]);
   await panel.getByRole('checkbox',{name:t.overdue,exact:true}).uncheck();
   await panel.getByRole('checkbox',{name:t.filterNoMembers,exact:true}).check();
   await panel.getByRole('checkbox',{name:t.filterNoLabels,exact:true}).check();
   await match.selectOption('exact');
   await expect(names).toHaveText([`Finished ${language}`,`إعلانُ ${language}`]);
   await page.screenshot({path:test.info().outputPath(`filter-${language}.png`)});
   // Kept in the address: it holds through a reload, and as a card opens and closes.
   await expect.poll(()=>filterInAddress(page)).toBe('member:none,label:none,match:exact');
   await page.reload();
   await expect(names).toHaveText([`Finished ${language}`,`إعلانُ ${language}`]);
   await fronts.first().click();
   await expect(inner.locator('.card-window')).toBeVisible();
   await expect.poll(()=>new URL(page.url()).pathname).toBe(`${frame}/c/${complete}`);
   expect(filterInAddress(page)).toBe('member:none,label:none,match:exact');
   await inner.locator('.card-window').press('Escape');
   await expect.poll(()=>new URL(page.url()).pathname).toBe(`${frame}/b/${board}`);
   expect(filterInAddress(page)).toBe('member:none,label:none,match:exact');
   await expect(fronts).toHaveCount(2);
   // Clear filters shows every card again, and the address holds no filter.
   await inner.locator('#filter-clear').click();
   await expect(fronts).toHaveCount(6);
   await expect(banner).toBeHidden();
   await expect(inner.locator('#status')).toHaveText(t.filterCleared);
   await expect.poll(()=>filterInAddress(page)).toBe(null);
   // Collapse lists with no matching cards: with a filter on, the list with no matching card is drawn collapsed and the
   // other open; unticking it or clearing the filter draws both as before, and no list's stored collapse changes (#1866).
   await button.click();
   await expect(panel).toBeVisible();
   await panel.getByRole('checkbox',{name:t.statusComplete,exact:true}).check();
   await panel.getByRole('checkbox',{name:t.filterCollapseLists}).check();
   await expect(inner.locator('.list.collapsed')).toContainText(`Doing ${language}`);
   await expect(inner.locator('.list:not(.collapsed)')).toContainText(`Done ${language}`);
   await expect.poll(()=>filterInAddress(page)).toBe('complete:yes,match:exact,collapse:yes');
   const storedCollapse=async()=>((await call(request,'GET',`boards/${board}`)).body as {lists:Array<{id:string,collapsed:boolean}>}).lists.map(list=>list.collapsed);
   expect(await storedCollapse()).toEqual([false,false]);
   // The collapsed list opens on this page alone, writing nothing.
   await inner.locator('.list.collapsed button.expand').click();
   await expect(inner.locator('.list.collapsed')).toHaveCount(0);
   expect(await storedCollapse()).toEqual([false,false]);
   // The press on the list is outside the panel, which closes it: it is opened again for the rest of the filter.
   await button.click();
   await expect(panel).toBeVisible();
   await panel.getByRole('checkbox',{name:t.filterCollapseLists}).uncheck();
   await expect(inner.locator('.list.collapsed')).toHaveCount(0);
   await panel.getByRole('checkbox',{name:t.filterCollapseLists}).check();
   await inner.locator('#filter-clear').click();
   await expect(inner.locator('.list.collapsed')).toHaveCount(0);
   expect(await storedCollapse()).toEqual([false,false]);
   // A collapsed list says how many of its cards match too (#1878).
   await call(request,'PATCH',`lists/${other}`,{collapsed:true});
   await page.goto(`${frame}/b/${board}?filter=complete:yes`);
   await expect(inner.locator('.list.collapsed .count')).toHaveText('1/4');
   await expect(inner.locator('.list.collapsed .count')).toHaveAccessibleName(fill(t.filterListMatch,'1'));
   await call(request,'PATCH',`lists/${other}`,{collapsed:false});
   // The search page's Recent boards (#1866): this board was opened, then Earlier and Latest after it.
   for(const viewed of [earlier,latest]) expect((await request.get(`${addon}/b/${viewed}`)).status()).toBe(200);

   // Search: the box at the top offers what it finds as the person types, and Enter opens the search page.
   const box=inner.getByRole('searchbox',{name:t.search}).first();
   await box.fill(`mine ${language}`);
   const offered=inner.locator('#search-suggestions');
   await expect(offered.locator('.search-card-name')).toHaveText([`Mine late ${language}`]);
   await expect(offered.getByRole('link',{name:t.searchAll})).toBeVisible();
   // Escape from an offered card closes them, back in the box, and the focus coming back does not open them (#1878).
   await box.press('ArrowDown');
   await expect(offered.locator('.search-card-name')).toBeFocused();
   await page.keyboard.press('Escape');
   await expect(box).toBeFocused();
   await expect(offered).toBeHidden();
   // A click away after Escape does not undo it: back in the box, still closed (#1888).
   await inner.locator('h1').first().click();
   await box.focus();
   await expect(offered).toBeHidden();
   // Something else typed and left before it was looked up is looked up when the box has the focus again (#1888).
   await box.fill(`labelled ${language}`);
   await inner.locator('h1').first().click();
   await box.focus();
   await expect(offered.locator('.search-card-name')).toHaveText([`Labelled ${language}`]);
   await box.fill(`mine ${language}`);
   await expect(offered.locator('.search-card-name')).toHaveText([`Mine late ${language}`]);
   await box.press('Enter');
   await expect(inner.getByRole('heading',{level:1,name:t.searchTitle})).toBeVisible();
   await expect.poll(()=>new URL(page.url()).pathname).toBe(`${frame}/search`);
   // The board filter: the person's recently opened boards first, then all of them (#1866).
   const boardPicker=inner.locator('#search-board'), boardGroups=boardPicker.locator('optgroup');
   await expect(boardGroups.first()).toHaveAttribute('label',t.searchRecentBoards);
   await expect(boardGroups.first().locator('option')).toHaveText([`Latest ${language}`,`Earlier ${language}`,`Filter ${language}`]);
   await expect(boardGroups.nth(1)).toHaveAttribute('label',t.searchBoardsHeading);
   const boardFind=inner.locator('#search-board-find');
   await boardFind.fill(`latest ${language}`);
   await expect(boardPicker.locator(`option[value="${earlier}"]`).first()).toHaveAttribute('hidden','');
   await expect(boardPicker.locator(`option[value="${latest}"]`).first()).not.toHaveAttribute('hidden');
   await boardFind.fill('');
   const results=inner.locator('#search-cards');
   await expect(results.locator('.search-card-name')).toHaveText([`Mine late ${language}`]);
   await expect(results.locator('.search-where')).toHaveText(fill(t.searchWhere,`⁨Doing ${language}⁩`,`⁨Filter ${language}⁩`));
   await expect(inner.locator('#search-said')).toHaveText(fill(t.searchFound,'1','0'));
   // An operator from the help, and an Arabic word written without its marks.
   const help=inner.locator('#search-help');
   await help.locator('summary').click();
   await expect(help.locator('dt code')).toHaveText(['@membername','#labelname','board:id','list:name','has:attachments','has:checklists','due:day','created:day','edited:day','description:',
    'is:open','is:complete','is:incomplete','is:archived','is:starred','sort:created','-has:members','"…"']);
   const field=inner.locator('#search-page-q');
   await field.fill('');
   await help.getByRole('button',{name:fill(t.searchOpUse,'list:name')}).click();
   await expect(field).toHaveValue('list:');
   await field.pressSequentially(`done اعلان ${language}`);
   await field.press('Enter');
   await expect(inner.locator('#search-cards .search-card-name')).toHaveText([`إعلانُ ${language}`]);
   // Archived cards are shown with the page's filter for closed boards and archived cards; it is kept in the address.
   await call(request,'PATCH',`cards/${plain}`,{archived:true});
   await page.reload();
   await expect(inner.locator('#search-nothing')).toBeVisible();
   await expect(inner.locator('#search-said')).toHaveText(fill(t.searchFound,'0','0'));
   const closedToo=inner.locator('#search-closed');
   await expect(closedToo).toHaveAccessibleName(t.searchClosed);
   await closedToo.check();
   await expect(inner.locator('#search-cards .search-archived')).toHaveText([t.searchArchivedBadge]);
   await expect.poll(()=>new URL(page.url()).searchParams.get('closed')).toBe('1');
   // The board filter offers closed boards too (#1878).
   await expect(boardGroups.last()).toHaveAttribute('label',t.searchClosedBadge);
   await expect(boardGroups.last().locator('option')).toContainText([`Shut ${language}`]);
   await expect(inner.locator('#search-page-q')).toHaveValue(`list:done اعلان ${language}`);
   // Starred boards only: this board is not starred, so nothing; Clear all filters brings the card back without them.
   await inner.locator('#search-starred').check();
   await expect(inner.locator('#search-nothing')).toBeVisible();
   await inner.locator('#search-clear').click();
   await expect.poll(()=>[...new URL(page.url()).searchParams.entries()]).toEqual([['q',`list:done اعلان ${language}`]]);
   await closedToo.check();
   await expect(inner.locator('#search-cards .search-card-name')).toHaveText([`إعلانُ ${language}`]);
   await page.screenshot({path:test.info().outputPath(`search-${language}.png`)});
   // Its link opens the card on its board.
   await inner.locator('#search-cards .search-card-name').click();
   await expect.poll(()=>new URL(page.url()).pathname).toBe(`${frame}/c/${plain}`);
  } finally {
   query(`update public.people set language='en' where id='${person}'`);
   await context.close();
  }
 });

 test(`a Member's filter keeps a dropped card's place, finds a mirror by its title and follows the time, in ${language==='en'?'English':'Arabic'} (#1878)`,async({browser})=>{
  query(`update public.people set language='${language}' where id='${person}'`);
  const {context,page,request}=await signedIn(browser,email);
  try {
   const make=async(at:string,name:string)=>(await call(request,'POST',`lists/${at}/cards`,{name})).body.id as string;
   // The card a mirror shows, on a board of its own.
   const first=(await call(request,'POST','boards',{name:`Source ${language}`})).body.id as string;
   const source=await make((await call(request,'POST',`boards/${first}/lists`,{name:`Shown ${language}`})).body.id as string,`Mine late ${language}`);
   const inner=inside(page);
   const fronts=inner.locator('#canvas .card');
   const names=fronts.locator('.card-title-text');
   // A card dropped between two shown cards keeps that place among the hidden ones after a reload, and a mirror is
   // found by the title it shows.
   const second=(await call(request,'POST','boards',{name:`Drop ${language}`})).body.id as string;
   const from=(await call(request,'POST',`boards/${second}/lists`,{name:`From ${language}`})).body.id as string;
   const into=(await call(request,'POST',`boards/${second}/lists`,{name:`Into ${language}`})).body.id as string;
   const order:string[]=[];
   for(const name of ['keep one','hide one','hide two','keep two']) order.push(await make(into,name));
   const moved=await make(from,'keep moved');
   await call(request,'POST',`cards/${source}/mirror`,{board:second,list:from,position:1});
   await page.goto(`${frame}/b/${second}?filter=keyword:keep`);
   await expect(names).toHaveText(['keep moved','keep one','keep two']);
   // The board shows a mirror, so it is read again at its socket's hello and drawn anew: the cards' places are taken
   // once it has settled (#3133).
   await settled(inner.locator('#canvas'),'the board');
   const target=(await fronts.filter({hasText:'keep two'}).boundingBox())!;
   const start=(await fronts.filter({hasText:'keep moved'}).boundingBox())!;
   await page.mouse.move(start.x+start.width/2,start.y+start.height/2);
   await page.mouse.down();
   for(let step=1;step<=12;step++) await page.mouse.move(start.x+start.width/2+(target.x+target.width/2-start.x-start.width/2)*step/12,start.y+start.height/2+(target.y+4-start.y-start.height/2)*step/12);
   await page.mouse.up();
   await expect(names).toHaveText(['keep one','keep moved','keep two']);
   const held=async()=>{ const read=(await call(request,'GET',`boards/${second}`)).body as {lists:Array<{id:string,cards:Array<{id:string}>}>}; return read.lists.find(one=>one.id===into)!.cards.map(card=>card.id); };
   await expect.poll(held).toEqual([order[0],moved,order[1],order[2],order[3]]);
   await page.goto(`${frame}/b/${second}?filter=keyword:${encodeURIComponent(`mine late ${language}`)}`);
   await expect(fronts).toHaveCount(1);
   await expect(fronts.first()).toContainText(`Mine late ${language}`);
   // A due-date filter follows the time: a card falling due while the board is open is shown within the minute (#1878).
   const soon=await make(into,'due soon');
   await call(request,'PATCH',`cards/${soon}`,due(inHours(1/60)));
   // The board's live socket is kept, as its heartbeats keep it in real time: its hello says a long beat, so the clock
   // moved on does not take it as silent and read the board again.
   await page.routeWebSocket(/\/live\?/,socket=>{
    const server=socket.connectToServer();
    server.onMessage(message=>{
     let read:{kind?:string,beat?:number}|null=null;
     try { read=JSON.parse(String(message)); } catch { /* not ours to read */ }
     socket.send(read?.kind==='hello'?JSON.stringify({...read,beat:3600000}):message);
    });
   });
   await page.clock.install();
   await page.goto(`${frame}/b/${second}?filter=due:overdue`);
   await expect(inner.locator('#filter-banner p')).toHaveText(fill(t.filterShowing,'0','7'));
   await page.clock.fastForward('02:00');
   await expect(names).toHaveText(['due soon']);
  } finally {
   query(`update public.people set language='en' where id='${person}'`);
   await context.close();
  }
 });
}
