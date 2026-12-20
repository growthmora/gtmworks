import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Locator, Page } from '@playwright/test';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

// #3703 (spec #3698, design-reference-layout): the card in gtmworks's new look, inside the Work page's Plan tab. On a
// computer it opens as a side peek beside the board and opens full; on a phone it is the screen. Every popover opens
// inside the window and never scrolls the page. A long description folds, and its editor has Text styles, More formatting
// and Formatting help. An attachment is commented on; Attach's box narrows Recent; @card mentions everyone on the card; a
// comment's reaction is any emoji the editor names. A Viewer's custom field is drawn disabled with their next step; a
// comment is edited and deleted by its author, and deleted by a Company Administrator; a vote is the person's own. Each
// control is found by its role and name, in English.
const en=cataloguesOf('addons/plan-board/messages').en;
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
const people={ omar:'20000000-0000-0000-0000-000000000001', manager:'20000000-0000-0000-0000-000000000002', reviewer:'20000000-0000-0000-0000-000000000003' };
const desktop={width:1440,height:900}, phone={width:390,height:844};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,viewport=desktop) {
 const context=await browser.newContext({viewport,hasTouch:viewport.width<768});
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
/** A board the whole Company reads, the Manager on it, with one list and the cards named. */
async function boardWith(request:APIRequestContext,name:string,cards:string[]) {
 const board=(await call(request,'POST','boards',{name,visibility:'company'})).body.id as string;
 expect((await call(request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
 const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
 const ids:string[]=[];
 for(const card of cards) ids.push((await call(request,'POST',`lists/${list}/cards`,{name:card})).body.id as string);
 return {board,list,cards:ids};
}
const inside=(page:Page):FrameLocator=>page.frameLocator('iframe');
/** The card's window, open at its own address. */
async function opened(page:Page,card:string):Promise<Locator> {
 await page.goto(`${frame}/c/${card}`);
 const window=inside(page).getByRole('dialog').filter({has:inside(page).getByRole('button',{name:en.closeCard})});
 await expect(window.getByRole('button',{name:en.closeCard})).toBeVisible({timeout:15000});
 // Measured once the side peek has slid in.
 await expect.poll(()=>window.evaluate(found=>found.getAnimations().length)).toBe(0);
 return window;
}
/** How far the Add-on's page and the shell's are scrolled. */
async function scrolled(page:Page) {
 const inner=page.frames().find(one=>one!==page.mainFrame()&&one.url().includes('/plan/addon'));
 return [...await page.evaluate(()=>[scrollX,scrollY]),...inner?await inner.evaluate(()=>[scrollX,scrollY]):[]];
}

test('on a computer the card opens as a side peek beside the board, opens full and back, and keeps the size chosen; on a phone it is the screen',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const {cards:[card]}=await boardWith(page.request,'Peek board',['Brief the next reel']);
  let window=await opened(page,card);
  const head=await inside(page).locator('.board-head').boundingBox();
  const peek=(await window.boundingBox())!;
  // The peek is 600 px wide at the board's end edge (the Plan tab's frame's, where the shell's Agent strip begins, #3809),
  // under the board's head; the board shows beside it.
  const board=(await page.locator('iframe').boundingBox())!;
  expect(Math.round(peek.width)).toBe(600);
  expect(Math.round(peek.x+peek.width)).toBe(Math.round(board.x+board.width));
  expect(Math.abs(peek.y-head!.y-head!.height)).toBeLessThanOrEqual(1);
  await expect(inside(page).getByRole('heading',{name:'Ideas'})).toBeVisible();
  // The board's head stays uncovered and usable beside the peek (#3810): its Menu opens the board's menu where the card was.
  expect(await inside(page).locator('.board-head').evaluate(found=>{ const box=found.getBoundingClientRect(); return !(found as HTMLElement).inert&&found.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)); })).toBe(true);
  await inside(page).locator('.board-head').getByRole('button',{name:'Menu',exact:true}).click();
  await expect(inside(page).locator('.board-menu')).toBeVisible();
  await expect(inside(page).locator('.card-window')).toHaveCount(0);
  await page.keyboard.press('Escape');
  window=await opened(page,card);
  const full=window.getByRole('button',{name:en.openFull});
  await expect(full).toHaveAttribute('aria-pressed','false');
  await full.click();
  await expect(window.getByRole('button',{name:en.sidePeek})).toHaveAttribute('aria-pressed','true');
  expect((await window.boundingBox())!.width).toBeGreaterThan(1200);
  // The size chosen is kept for the next card opened.
  window=await opened(page,card);
  expect((await window.boundingBox())!.width).toBeGreaterThan(1200);
  await window.getByRole('button',{name:en.sidePeek}).click();
  await expect(window.getByRole('button',{name:en.openFull})).toBeVisible();
  await expect.poll(()=>window.evaluate(found=>found.getAnimations().length)).toBe(0);
  expect(Math.round((await window.boundingBox())!.width)).toBe(600);
  // On a phone the card is the whole screen, with no size to choose.
  await page.setViewportSize(phone);
  window=await opened(page,card);
  expect(Math.round((await window.boundingBox())!.width)).toBe(phone.width);
  // From the screen's top edge to the tab bar, with no head row of gtmworks's above it (#3810).
  await expect(page.locator('.frame-head')).toBeHidden();
  const tabs=(await page.locator('.shell-tabbar').boundingBox())!, screen=(await window.boundingBox())!;
  expect(Math.round(screen.y)).toBe(0);
  expect(Math.round(screen.y+screen.height)).toBe(Math.round(tabs.y));
  // Opened on a phone and widened, the card frees the board's head beside it (#3810's review).
  await page.setViewportSize(desktop);
  await expect.poll(()=>inside(page).locator('.board-head').evaluate(found=>(found as HTMLElement).inert)).toBe(false);
  // A card gone since its link was made draws no card on a phone, and gtmworks's top bar stays (#3798: on a phone the
  // board's own head holds the Work tabs, under the top bar, as on a computer).
  await page.setViewportSize(phone);
  await page.goto(`${frame}/c/00000000-0000-4000-8000-000000000000`);
  await expect(page.locator('.m-top')).toBeVisible();
  await expect(window.getByRole('button',{name:en.openFull})).toBeHidden();
  await expect(window.getByRole('button',{name:en.sidePeek})).toBeHidden();
 } finally { await context.close(); }
});

for(const size of [desktop,phone]) test(`each popover of the card opens inside the window and never scrolls the page, at ${size.width}`,async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com',size);
 try {
  const {cards:[card]}=await boardWith(page.request,`Popovers ${size.width}`,['Design the carousel']);
  const window=await opened(page,card);
  for(const [opener,dialog] of [[en.addLabels,en.labels],[en.addMembers,en.members],[en.attachmentAction,en.attachTitle]]){
   await window.getByRole('button',{name:opener,exact:true}).first().click();
   const shown=inside(page).getByRole('dialog',{name:dialog,exact:true});
   await expect(shown).toBeVisible();
   // Inside the Plan tab's frame, which lies inside the window; within a pixel, as the frame's edge falls on a part of one.
   const box=(await shown.boundingBox())!, within=(await page.locator('iframe').boundingBox())!;
   expect(box.x,`${dialog} at ${size.width}`).toBeGreaterThanOrEqual(within.x-1);
   expect(box.y,`${dialog} at ${size.width}`).toBeGreaterThanOrEqual(within.y-1);
   expect(box.x+box.width,`${dialog} at ${size.width}`).toBeLessThanOrEqual(Math.min(within.x+within.width,size.width)+1);
   expect(box.y+box.height,`${dialog} at ${size.width}`).toBeLessThanOrEqual(Math.min(within.y+within.height,size.height)+1);
   expect(await scrolled(page),`${dialog} at ${size.width}`).toEqual([0,0,0,0]);
   await page.keyboard.press('Escape');
   await expect(shown).toBeHidden();
  }
  // The Actions menu too.
  await window.getByRole('button',{name:en.actions}).click();
  await expect(inside(page).getByRole('dialog',{name:en.actions,exact:true})).toBeVisible();
  expect(await scrolled(page)).toEqual([0,0,0,0]);
 } finally { await context.close(); }
});

test('a long description folds behind Show more; its editor has Text styles, More formatting and Formatting help',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const {cards:[card]}=await boardWith(page.request,'Description board',['Write the script']);
  const lines=[...Array.from({length:20},(_,index)=>`Line ${index+1} of the script.`),'[The cue sheet](https://example.com/cue)'].join('\n\n');
  expect((await call(page.request,'PATCH',`cards/${card}`,{description:lines})).status).toBe(200);
  const window=await opened(page,card);
  const more=window.getByRole('button',{name:en.showMore});
  await expect(more).toHaveAttribute('aria-expanded','false');
  await expect(window.getByText('Line 20 of the script.')).not.toBeInViewport();
  await more.click();
  await expect(window.getByRole('button',{name:en.showLess})).toHaveAttribute('aria-expanded','true');
  await window.getByText('Line 20 of the script.').scrollIntoViewIfNeeded();
  await expect(window.getByText('Line 20 of the script.')).toBeInViewport();
  // Folded again, a link the fold hides unfolds it as it takes the focus, the focus staying on it.
  await window.getByRole('button',{name:en.showLess}).click();
  await expect(window.getByRole('button',{name:en.showMore})).toHaveAttribute('aria-expanded','false');
  await window.getByRole('link',{name:'The cue sheet'}).focus();
  await expect(window.getByRole('button',{name:en.showLess})).toHaveAttribute('aria-expanded','true');
  await expect(window.getByRole('link',{name:'The cue sheet'})).toBeFocused();
  // The editor: a heading from Text styles, struck text from More formatting, and the help said under the toolbar.
  await window.getByRole('button',{name:en.edit,exact:true}).first().click();
  const box=window.getByRole('textbox',{name:en.description});
  await box.fill('');
  await window.getByRole('button',{name:en.textStyles}).click();
  await window.getByRole('menuitem',{name:en.commandHeading1}).click();
  await expect(box).toHaveValue(/^# /);
  await box.fill('');
  // Opening More formatting closes Text styles, and its button says so.
  await window.getByRole('button',{name:en.textStyles}).click();
  await window.getByRole('button',{name:en.moreFormatting}).click();
  await expect(window.getByRole('button',{name:en.textStyles})).toHaveAttribute('aria-expanded','false');
  await expect(window.getByRole('button',{name:en.moreFormatting})).toHaveAttribute('aria-expanded','true');
  await window.getByRole('menuitem',{name:en.strikethrough}).click();
  await expect(box).toHaveValue(`~~${en.strikeText}~~`);
  // Clear formatting takes the marks off, and a code span keeps the marks it holds as its text.
  await box.fill('**bold** and `**literal**`');
  await box.selectText();
  await window.getByRole('button',{name:en.moreFormatting}).click();
  await window.getByRole('menuitem',{name:en.clearFormatting}).click();
  await expect(box).toHaveValue('bold and **literal**');
  const help=window.getByRole('button',{name:en.formattingHelp});
  await help.click();
  await expect(help).toHaveAttribute('aria-expanded','true');
  await expect(window.getByText(en.formattingHelpSaid)).toBeVisible();
 } finally { await context.close(); }
});

test('an attachment is commented on, Attach\'s box narrows what was recent, @card mentions everyone on the card, and a reaction is any emoji the editor names',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const {cards:[card,other]}=await boardWith(page.request,'Comment board',['Film the reel','Pick the music']);
  expect((await call(page.request,'POST',`cards/${card}/attachments`,{url:'https://example.com/brief(cut)',name:'The brief'})).status).toBe(201);
  expect((await call(page.request,'POST',`cards/${card}/members`,{person:people.manager})).status).toBeLessThan(300);
  expect((await call(page.request,'POST',`cards/${card}/comments`,{body:'The cut is ready.'})).status).toBe(201);
  // The other card is opened first, so it is recent.
  await opened(page,other);
  const window=await opened(page,card);
  await window.getByRole('button',{name:fill(en.commentOnAttachment,'The brief')}).click();
  // Its address's parentheses are written so the link keeps its whole address.
  await expect(window.getByRole('textbox',{name:en.writeComment})).toHaveValue(/\[The brief\]\(https:\/\/example\.com\/brief%28cut%29\)/);
  await window.getByRole('textbox',{name:en.writeComment}).fill('');
  await page.keyboard.press('Escape');
  // Attach's box narrows Recent by name, and says when nothing matches.
  await window.getByRole('button',{name:en.attachmentAction,exact:true}).first().click();
  const attach=inside(page).getByRole('dialog',{name:en.attachTitle,exact:true});
  await expect(attach.getByRole('button',{name:fill(en.recentAttach,'Pick the music')})).toBeVisible();
  await attach.getByRole('textbox',{name:en.linkAddress}).fill('music');
  await expect(attach.getByRole('button',{name:fill(en.recentAttach,'Pick the music')})).toBeVisible();
  await attach.getByRole('textbox',{name:en.linkAddress}).fill('nothing like it');
  await expect(attach.getByRole('status').filter({hasText:fill(en.recentNoMatch,'nothing like it')})).toBeVisible();
  await page.keyboard.press('Escape');
  // @card offers everyone on the card, and puts a mention of each.
  await window.getByRole('button',{name:en.writeComment}).click();
  const box=window.getByRole('textbox',{name:en.writeComment});
  // From the toolbar's @ in the empty box: no key is typed, and Comment is offered once the mentions are in.
  await window.getByRole('button',{name:en.mentionSomeone}).click();
  await inside(page).getByRole('option',{name:new RegExp(fill(en.mentionEveryCard,'\\d+').replace(/[()]/g,'\\$&'))}).click();
  // The box writes each by name, and the comment sent keeps a mention of each.
  await expect(box).toHaveValue('@مدير ');
  await expect(window.getByRole('button',{name:en.postComment,exact:true})).toBeEnabled();
  await box.press('Control+Enter');
  await expect.poll(async()=>(await call(page.request,'GET',`cards/${card}/history`)).body.comments[0].body).toMatch(new RegExp(`mention:${people.manager}`));
  // A reaction from the whole grid, found by its name.
  await window.getByRole('button',{name:en.addReaction}).first().click();
  await window.getByRole('button',{name:en.moreEmoji}).click();
  await window.getByRole('searchbox',{name:en.searchEmoji}).fill('unicorn');
  await window.getByRole('group',{name:en.allEmoji}).getByRole('button',{name:'unicorn'}).click();
  await expect(window.getByRole('button',{name:/🦄/})).toHaveAttribute('aria-pressed','true');
  await window.getByRole('button',{name:en.addReaction}).first().click();
  await window.getByRole('button',{name:en.moreEmoji}).click();
  // The editor's own name for one, underscores and all, finds it too.
  await window.getByRole('searchbox',{name:en.searchEmoji}).fill('white_check_mark');
  await expect(window.getByRole('group',{name:en.allEmoji}).getByRole('button',{name:'check',exact:true})).toBeVisible();
  await window.getByRole('searchbox',{name:en.searchEmoji}).fill('no such emoji');
  await expect(window.getByText(en.noEmojiFound)).toBeVisible();
 } finally { await context.close(); }
});

test('a Viewer\'s custom field is disabled with their next step; a comment is edited and deleted by its author and deleted by a Company Administrator; a vote is the person\'s own',async({browser})=>{
 // Three people sign in.
 test.setTimeout(180000);
 const author=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const administrator=await signedIn(browser,'omar@example.com');
 try {
  const {board,cards:[card]}=await boardWith(author.page.request,'Rights board',['Book the studio']);
  expect((await call(author.page.request,'PATCH',`boards/${board}/features`,{feature:'customFields',on:true})).status).toBe(200);
  const field=(await call(author.page.request,'POST',`boards/${board}/fields`,{name:'Budget',kind:'text'})).body.id as string;
  expect((await call(author.page.request,'PUT',`cards/${card}/fields/${field}`,{value:'1200'})).status).toBe(200);
  const mine=(await call(author.page.request,'POST',`cards/${card}/comments`,{body:'Mine to change'})).body.id as string;
  const theirs=(await call(author.page.request,'POST',`cards/${card}/comments`,{body:'One for the Administrator'})).body.id as string;

  // The Viewer reads the field, disabled, with the reason; the comments offer no Edit and no Delete.
  let window=await opened(viewer.page,card);
  const budget=window.getByRole('textbox',{name:'Budget'});
  await expect(budget).toBeDisabled();
  await expect(budget).toHaveValue('1200');
  await expect(budget).toHaveAccessibleDescription(en.nextViewer);
  await expect(window.getByText(en.nextViewer).first()).toBeVisible();
  await expect(window.getByRole('button',{name:en.edit,exact:true})).toHaveCount(0);
  await expect(window.getByRole('button',{name:en.delete,exact:true})).toHaveCount(0);
  expect((await call(viewer.page.request,'PUT',`cards/${card}/fields/${field}`,{value:'1'})).status).toBe(403);
  // A long value is read whole: the disabled box wraps it and grows, cutting none of it.
  const long='A long note on the budget, said again. '.repeat(8).trim();
  expect((await call(author.page.request,'PUT',`cards/${card}/fields/${field}`,{value:long})).status).toBe(200);
  window=await opened(viewer.page,card);
  const longBox=window.getByRole('textbox',{name:'Budget'});
  await expect(longBox).toHaveValue(long);
  await expect(longBox).toBeDisabled();
  expect(await longBox.evaluate(box=>box.scrollHeight-box.clientHeight),'the whole value shows').toBeLessThanOrEqual(1);

  // Its author edits and deletes their own.
  window=await opened(author.page,card);
  const own=window.getByRole('listitem').filter({hasText:'Mine to change'}).last();
  await own.getByRole('button',{name:en.edit,exact:true}).click();
  const editing=window.getByRole('textbox',{name:en.editComment});
  await editing.fill('Mine, changed');
  await editing.press('Control+Enter');
  await expect(window.getByText('Mine, changed')).toBeVisible();
  const changed=window.getByRole('listitem').filter({hasText:'Mine, changed'}).last();
  await changed.getByRole('button',{name:en.delete,exact:true}).click();
  await window.getByRole('alertdialog',{name:en.deleteComment}).getByRole('button',{name:en.deleteComment}).click();
  await expect(window.getByText('Mine, changed')).toBeHidden();
  expect((await call(author.page.request,'GET',`cards/${card}/history`)).body.comments.map((one:{id:string})=>one.id)).not.toContain(mine);

  // The vote is the author's own.
  await window.getByRole('button',{name:en.vote,exact:true}).click();
  await expect(window.getByRole('button',{name:en.unvote,exact:true})).toHaveAttribute('aria-pressed','true');
  await expect.poll(async()=>(await call(author.page.request,'GET',`boards/${board}`)).body.lists[0].cards[0].voters).toEqual([people.reviewer]);

  // A Company Administrator deletes another person's comment, and is offered no Edit of it.
  window=await opened(administrator.page,card);
  const other=window.getByRole('listitem').filter({hasText:'One for the Administrator'}).last();
  await expect(other.getByRole('button',{name:en.edit,exact:true})).toHaveCount(0);
  await other.getByRole('button',{name:en.delete,exact:true}).click();
  await window.getByRole('alertdialog',{name:en.deleteComment}).getByRole('button',{name:en.deleteComment}).click();
  await expect(window.getByText('One for the Administrator')).toBeHidden();
  expect((await call(administrator.page.request,'GET',`cards/${card}/history`)).body.comments.map((one:{id:string})=>one.id)).not.toContain(theirs);
 } finally { for(const one of [author,viewer,administrator]) await one.context.close(); }
});
