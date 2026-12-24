import { devices, type APIRequestContext, type Locator } from '@playwright/test';
import { test, expect, freshSeed } from './fresh-seed';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { compose } from './phone-keyboard';
import { signIn } from './sign-in';

// The Plan board under a phone's keyboard, which writes a word as one composition (tests/phone-keyboard.ts). A search box
// drawn anew at each letter began the word again each time, so «ليلى» was «لليليلليلىليلى» and nothing was found.
const t=cataloguesOf('addons/plan-board/messages').en, addon='/c/rs-learning/plan/addon';
const {defaultBrowserType:_browser,...phone}=devices['Pixel 5'];
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 expect(answer.ok(),`${method} ${path}`).toBe(true);
 return answer.json();
}

test('a word written with a phone\'s keyboard is whole in every search box of a board, and in a comment while the card changes',async({browser})=>{
 const context=await browser.newContext(phone), page=await context.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/plan');
  const board=(await call(page.request,'POST','boards',{name:'حملة رمضان',visibility:'company'})).id as string;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'أفكار'})).id as string;
  const card=(await call(page.request,'POST',`lists/${list}/cards`,{name:'بوست العيد'})).id as string;
  await page.goto(`/c/rs-learning/plan/c/${card}`);
  const inner=page.frameLocator('iframe'), cdp=await context.newCDPSession(page);
  const words='ليلى حداد', whole=async(field:Locator)=>{ await field.tap(); await field.fill(''); await compose(page,cdp,words); await expect(field).toHaveValue(words); };
  // The open card's own: its members and its labels.
  const popover=inner.locator('.popover input[type="search"]');
  await inner.getByRole('button',{name:t.members,exact:true}).first().tap(); await whole(popover); await popover.press('Escape');
  await inner.getByRole('button',{name:t.addLabels,exact:true}).first().tap(); await whole(popover); await popover.press('Escape');
  // A finger is told of nothing it lacks: no key Z beside Undo, no file to drag.
  await inner.getByRole('button',{name:t.attachmentAction,exact:true}).first().tap();
  await expect(inner.locator('.popover')).toBeVisible();
  await expect(inner.getByText(t.dropHint)).toBeHidden(); await page.keyboard.press('Escape');
  // A comment half written stays as it is while another comes in (the person's own, from elsewhere), which is shown once the word ends.
  await inner.getByRole('button',{name:t.writeComment,exact:true}).tap();
  const comment=inner.locator('.comment-input');
  await expect(comment).toBeFocused();
  const theirs=inner.locator('.card-history [data-comment]');
  await compose(page,cdp,'اعتماد التصميم',async()=>{ await call(page.request,'POST',`cards/${card}/comments`,{body:'تمام'}); await expect.poll(async()=>(await call(page.request,'GET',`cards/${card}/history`)).comments.length).toBe(1); });
  await expect(comment).toHaveValue('اعتماد التصميم');
  await expect(theirs).toHaveCount(1);
  // The board's menu: its archived items and its labels.
  await page.goto(`/c/rs-learning/plan/b/${board}`);
  await inner.getByRole('button',{name:t.boardMenu,exact:true}).tap();
  await inner.getByRole('button',{name:t.archivedItems}).tap(); await whole(inner.locator('#archive-search')); await inner.locator('#board-menu-back').tap();
  await inner.locator('.board-menu').getByRole('button',{name:t.labels}).tap(); await whole(inner.locator('#board-labels-search'));
 } finally { await context.close(); }
});
