import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { signIn } from './sign-in';

// #1865: the search page's saved searches. A person saves the search they are on, its words and the page's filters as
// the form writes them, sees their saved searches on the search page, opens one and deletes one; they are the person's
// own, a Company Viewer and a Guest keep theirs, at most 50 each. First at the Add-on's HTTP interface through gtmworks's
// gate, then as a person sees it, in English and in Arabic.
const people={reviewer:'20000000-0000-0000-0000-000000000003',manager:'20000000-0000-0000-0000-000000000002',multi:'20000000-0000-0000-0000-000000000005'};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const catalogues=cataloguesOf('addons/plan-board/messages');
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
const password='guest-password-1865';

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
type Saved={id:string,query:string,words:string,made:string};
const savedOf=async(request:APIRequestContext)=>((await call(request,'GET','saved-searches')).body as Saved[]).map(one=>one.query);

test('through the gate, a person\'s saved searches are their own: kept once each, at most 50, and another\'s refused (#1865)',async({browser})=>{
 const member=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const contexts=[member.context,other.context,viewer.context];
 try {
  const board=(await call(member.request,'POST','boards',{name:'Saved plan'})).body.id as string;
  // The search the page is on, as its address holds it: kept as the form writes it, the words without the spaces
  // around them, then the filters in the form's order, the board's id in small letters, a default left out.
  const first=await call(member.request,'POST','saved-searches',{query:`?sort=due&q=+reel%20plan+&board=${board.toUpperCase()}&closed=1&descriptions=0&starred=`});
  expect(first.status).toBe(201);
  expect(first.body).toMatchObject({query:`q=reel+plan&board=${board}&closed=1&descriptions=0&sort=due`,words:'reel plan',already:false});
  // The same search saved again, however its address was written, is kept once.
  const again=await call(member.request,'POST','saved-searches',{query:`q=reel%20plan&descriptions=1&descriptions=0&board=${board}&closed=1&sort=due`});
  expect(again).toEqual({status:200,body:{...first.body,already:true}});
  expect(await savedOf(member.request)).toEqual([first.body.query]);
  // What a search refuses, a save refuses: no words, a filter it does not know, a search too long.
  for(const [asked,refused] of [['q=+','savedSearchInvalid'],['q=reel&updated=decade','filterInvalid'],['q=reel&board=nope','filterInvalid'],[`q=${'a'.repeat(501)}`,'searchTooLong'],
   // Within the search's 500 characters, but longer than a saved search keeps once each is percent-encoded.
   [`q=${'😀'.repeat(400)}`,'savedSearchInvalid']] as const) {
   expect(await call(member.request,'POST','saved-searches',{query:asked}),asked).toEqual({status:400,body:{error:refused}});
  }
  expect(await call(member.request,'POST','saved-searches',{query:7})).toEqual({status:400,body:{error:'savedSearchInvalid'}});

  // Another person of the Company sees none of them, and cannot delete one: as if it were not there.
  expect(await savedOf(other.request)).toEqual([]);
  expect(await call(other.request,'DELETE',`saved-searches/${first.body.id}`)).toEqual({status:404,body:{error:'notFound'}});
  // A Company Viewer, who searches, saves theirs too, and sees only theirs.
  const viewed=await call(viewer.request,'POST','saved-searches',{query:'q=reel'});
  expect(viewed.status).toBe(201);
  expect(await savedOf(viewer.request)).toEqual(['q=reel']);
  expect(await call(viewer.request,'DELETE',`saved-searches/${first.body.id}`)).toEqual({status:404,body:{error:'notFound'}});
  expect(await savedOf(member.request)).toEqual([first.body.query]);

  // A Guest of the Company, invited to the board, saves theirs and sees nobody else's.
  const link=(await call(member.request,'POST',`boards/${board}/guests`,{email:'saved.guest@example.com',role:'member'})).body.link as string;
  const secret=/#code=([a-f0-9]{64})$/.exec(link)![1];
  const guest=await browser.newContext();
  contexts.push(guest);
  expect((await guest.request.post('/join/submit',{form:{code:secret,name:'Saved Guest',email:'saved.guest@example.com',password,confirm:password,language:'en'},maxRedirects:0})).status()).toBe(303);
  expect(await savedOf(guest.request)).toEqual([]);
  expect((await call(guest.request,'POST','saved-searches',{query:'q=brief'})).status).toBe(201);
  expect(await savedOf(guest.request)).toEqual(['q=brief']);
  expect(await call(guest.request,'DELETE',`saved-searches/${first.body.id}`)).toEqual({status:404,body:{error:'notFound'}});
  expect(await savedOf(member.request)).toEqual([first.body.query]);
  // Someone with no person at the gate has none.
  const outside=await browser.newContext();
  expect((await outside.request.get(`${addon}/api/saved-searches`,{maxRedirects:0})).status()).not.toBe(200);
  await outside.close();

  // At most 50 a person: the 51st is refused, and one already saved is still kept once, not refused.
  for(let index=2;index<=50;index++) expect((await call(member.request,'POST','saved-searches',{query:`q=word${index}`})).status).toBe(201);
  expect(await call(member.request,'POST','saved-searches',{query:'q=one+too+many'})).toEqual({status:409,body:{error:'tooManySavedSearches'}});
  expect((await call(member.request,'POST','saved-searches',{query:'q=word50'})).status).toBe(200);
  expect(laneRows(`select count(*)::int as n from plan_board.saved_searches where person_id='${people.reviewer}'`)).toEqual([{n:50}]);
  // Deleted, one is gone for good, and makes room for another.
  expect((await call(member.request,'DELETE',`saved-searches/${first.body.id}`)).status).toBe(200);
  expect(await call(member.request,'DELETE',`saved-searches/${first.body.id}`)).toEqual({status:404,body:{error:'notFound'}});
  expect((await call(member.request,'POST','saved-searches',{query:'q=one+too+many'})).status).toBe(201);
 } finally {
  query(`delete from plan_board.saved_searches`);
  for(const context of contexts) await context.close();
 }
});

const inside=(page:Page)=>page.frameLocator('iframe');
for(const language of ['en','ar'] as const) {
 const t=catalogues[language];
 const [email,person]=language==='en'?['manager@example.com',people.manager]:['multi@example.com',people.multi];
 test(`a Member saves a search with its filters, opens it and deletes it, in ${language==='en'?'English':'Arabic'} (#1865)`,async({browser})=>{
  query(`update public.people set language='${language}' where id='${person}'`);
  const {context,page,request}=await signedIn(browser,email);
  // A word of each run's own, so neither finds the other's cards.
  const tag=language==='en'?'kiwi':'mango';
  try {
   const board=(await call(request,'POST','boards',{name:`Saving ${language}`})).body.id as string;
   const list=(await call(request,'POST',`boards/${board}/lists`,{name:`Doing ${language}`})).body.id as string;
   for(const name of [`Reel first ${tag}`,`Reel second ${tag}`]) expect((await call(request,'POST',`lists/${list}/cards`,{name})).status).toBe(201);
   const archived=(await call(request,'POST',`lists/${list}/cards`,{name:`Reel archived ${tag}`})).body.id as string;
   expect((await call(request,'PATCH',`cards/${archived}`,{archived:true})).status).toBe(200);
   const inner=inside(page);
   await page.goto(`${frame}/search?q=${encodeURIComponent(`reel ${tag}`)}`);
   await expect(inner.getByRole('heading',{level:1,name:t.searchTitle})).toBeVisible();
   await expect(inner.locator('#search-cards .search-card-name')).toHaveCount(2);
   // Its filters: archived cards too, sorted newest first.
   await inner.locator('#search-closed').check();
   await expect(inner.locator('#search-cards .search-card-name')).toHaveCount(3);
   await inner.locator('#search-sort').selectOption('created');
   await expect.poll(()=>new URL(page.url()).searchParams.get('sort')).toBe('created');
   const found=[`Reel archived ${tag}`,`Reel second ${tag}`,`Reel first ${tag}`];
   await expect(inner.locator('#search-cards .search-card-name')).toHaveText(found);
   // Nothing saved yet: no list, and the button beside Search.
   await expect(inner.locator('#saved-searches')).toBeHidden();
   const save=inner.getByRole('button',{name:t.savedSearchSave});
   await save.click();
   await expect(inner.locator('#status')).toHaveText(t.savedSearchSaved);
   await expect(save).toBeHidden();
   await expect(inner.locator('#search-is-saved')).toHaveText(t.savedSearchIsSaved);
   const saved=inner.getByRole('region',{name:t.savedSearches});
   await expect(saved.getByRole('link')).toHaveText([`reel ${tag}`]);
   await page.screenshot({path:test.info().outputPath(`saved-searches-${language}.png`)});
   // Another search, with no filters: not saved, so the button again.
   await inner.locator('#search-clear').click();
   // Clear searches again with no filters: wait for that page, else the words below are typed on the one it leaves.
   await expect.poll(()=>[...new URL(page.url()).searchParams.entries()]).toEqual([['q',`reel ${tag}`]]);
   await expect(inner.locator('#search-cards .search-card-name')).toHaveCount(2);
   const field=inner.locator('#search-page-q');
   await field.fill(`first ${tag}`);
   await field.press('Enter');
   await expect(inner.locator('#search-cards .search-card-name')).toHaveText([`Reel first ${tag}`]);
   await expect(save).toBeVisible();
   await expect(inner.locator('#search-is-saved')).toBeHidden();
   // Words typed and not yet searched offer no save, and neither does an empty box.
   await field.fill(`second ${tag}`);
   await expect(save).toBeHidden();
   await field.fill('');
   await expect(save).toBeHidden();
   // The saved search opens the search page on its words and its filters, and finds what it found.
   await saved.getByRole('link',{name:`reel ${tag}`}).click();
   await expect(inner.locator('#search-cards .search-card-name')).toHaveText(found);
   await expect(field).toHaveValue(`reel ${tag}`);
   await expect(inner.locator('#search-closed')).toBeChecked();
   await expect(inner.locator('#search-sort')).toHaveValue('created');
   await expect(inner.locator('#search-is-saved')).toBeVisible();
   await expect.poll(()=>[...new URL(page.url()).searchParams.entries()]).toEqual([['q',`reel ${tag}`],['closed','1'],['sort','created']]);
   // Deleted by its button, it is gone, and stays gone after a reload.
   await saved.getByRole('button',{name:fill(t.savedSearchDelete,`reel ${tag}`)}).click();
   await expect(inner.locator('#saved-searches')).toBeHidden();
   await expect(save).toBeVisible();
   await page.reload();
   await expect(inner.locator('#search-cards .search-card-name')).toHaveText(found);
   await expect(inner.locator('#saved-searches')).toBeHidden();
   await expect(inner.getByRole('button',{name:t.savedSearchSave})).toBeVisible();
   expect(laneRows(`select count(*)::int as n from plan_board.saved_searches where person_id='${person}'`)).toEqual([{n:0}]);
  } finally {
   query(`update public.people set language='en' where id='${person}'`);
   await context.close();
  }
 });
}
