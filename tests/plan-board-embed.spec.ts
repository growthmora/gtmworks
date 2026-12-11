import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');
const en=catalogues.en;
const ar=catalogues.ar;
const reviewer='20000000-0000-0000-0000-000000000003';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});

// #1789 (spec #1365, follows #1379): Share offers the card's embed as well, a frame of the card's read-only view at its
// own address with `embed`, which a person pastes into another page. The view draws the card's front and its description,
// with a link that opens the card; who sees it follows the card's board, as the card's own address does: a reader sees it,
// and anyone else sees nothing of the card. Only the embed view may be framed by another site (lib/frame-ancestors.mjs,
// addons/plan-board/frame-ancestors.mjs; tests/frame-ancestors.test.mjs and tests/framing.spec.ts hold the one path).
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1280,height:900}});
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
/** A board of the reader's with one card on it, its name and description as given. */
async function boardWith(request:APIRequestContext,name:string,visibility:string,card:{name:string,description:string}) {
 const board=(await call(request,'POST','boards',{name,visibility})).body.id as string;
 const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
 const made=(await call(request,'POST',`lists/${list}/cards`,{name:card.name})).body as {id:string};
 expect((await call(request,'PATCH',`cards/${made.id}`,{description:card.description})).status).toBe(200);
 return {board,card:made.id};
}
const inside=(page:Page):FrameLocator=>page.frameLocator('iframe');

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`Share offers the card's embed code with a Copy button, in ${language==='en'?'English':'Arabic'} (#1789)`,async({browser})=>{
  query(`update public.people set language='${language}' where id='${reviewer}'`);
  const context=await browser.newContext({viewport:{width:1280,height:900}});
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  const page=await context.newPage();
  try {
   await signIn(page,'reviewer@example.com',frame);
   const {card}=await boardWith(page.request,`Embed ${language}`,'private',{name:'Embedded card',description:'Said plainly.'});
   await page.goto(`${frame}/c/${card}`);
   const origin=new URL(page.url()).origin;
   const shown=inside(page);
   const open=shown.getByRole('dialog',{name:'Embedded card'});
   await open.getByRole('button',{name:t.actions,exact:true}).click();
   await open.getByRole('group',{name:t.actions}).getByRole('button',{name:t.shareAction}).click();
   const sharing=open.getByRole('dialog',{name:t.shareCard});
   // The embed code: a frame of the card's read-only view, a page of the Add-on through the gate, its own fixed size,
   // named by the card.
   const said=`<iframe src="${origin}${addon}/c/${card}?embed" width="400" height="300" title="Embedded card"></iframe>`;
   await expect(sharing.getByRole('textbox',{name:t.embedCode})).toHaveValue(said);
   // Copied by its button, in the person's own words.
   await sharing.getByRole('button',{name:t.copyEmbed}).click();
   await expect(shown.locator('#status')).toHaveText(t.embedCopied);
   await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(said);
  } finally { await context.close(); }
 });
}

test('the embed shows the card to someone who reads its board, and nothing of it to anyone else (#1789)',async({browser})=>{
 query(`update public.people set language='en' where id in ('${reviewer}','20000000-0000-0000-0000-000000000002')`);
 const reader=await signedIn(browser,'reviewer@example.com');
 const colleague=await signedIn(browser,'manager@example.com');
 const stranger=await browser.newContext({viewport:{width:1280,height:900}});
 try {
  // A private board of the reader's alone: a Company Member off it is shown nothing of its card.
  const privateOne=await boardWith(reader.page.request,'Private embed','private',{name:'Read me',description:'Said **plainly**, to a reader.'});
  // A public board: anyone with its address reads its card, signed in or not.
  const publicOne=await boardWith(reader.page.request,'Public embed','public',{name:'Read by all',description:'Said **plainly**, to everyone.'});

  // A reader of the board sees the card's front and its description, and a link that opens the card: the Add-on's page
  // itself, with no Shell of gtmworks's around it.
  expect((await reader.page.goto(`${addon}/c/${privateOne.card}?embed`))?.status()).toBe(200);
  await expect(reader.page.getByRole('heading',{name:'Read me'})).toBeVisible();
  await expect(reader.page.getByText('plainly')).toBeVisible();
  await expect(reader.page.getByRole('link',{name:en.openCardAction})).toHaveAttribute('href',`${frame}/c/${privateOne.card}`);
  await expect(reader.page.getByRole('link',{name:en.openCardAction})).toHaveAttribute('target','_blank');
  // Read only: a page with nothing to press but that link, no script at all, and no gtmworks Shell around it.
  await expect(reader.page.locator('input, textarea, select, button')).toHaveCount(0);
  await expect(reader.page.locator('iframe')).toHaveCount(0);
  await expect(reader.page.getByRole('navigation')).toHaveCount(0);

  // A Member of the Company who does not read the private board sees nothing of the card: the missing page.
  expect((await colleague.page.goto(`${addon}/c/${privateOne.card}?embed`))?.status()).toBe(404);
  await expect(colleague.page.getByText('Read me')).toHaveCount(0);
  await expect(colleague.page.getByText('plainly')).toHaveCount(0);

  // A visitor on a public board sees its card, as on the board itself.
  const guest=await stranger.newPage();
  expect((await guest.goto(`${addon}/c/${publicOne.card}?embed`))?.status()).toBe(200);
  await expect(guest.getByRole('heading',{name:'Read by all'})).toBeVisible();
  await expect(guest.getByText('plainly')).toBeVisible();
  // A visitor on a private board sees nothing of it: the missing page, as any other address of it.
  expect((await guest.goto(`${addon}/c/${privateOne.card}?embed`))?.status()).toBe(404);
  await expect(guest.getByText('Read me')).toHaveCount(0);
  await expect(guest.getByText('plainly')).toHaveCount(0);
  await guest.close();
 } finally { await Promise.all([reader.context.close(),colleague.context.close(),stranger.close()]); }
});
