import { devices, type APIRequestContext, type Locator } from '@playwright/test';
import { test, expect, freshSeed } from './fresh-seed';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { compose } from './phone-keyboard';
import { signIn } from './sign-in';

// The Plan board under a phone's keyboard, which writes a word as one composition (tests/phone-keyboard.ts). A search box
// drawn anew at each letter began the word again each time, so «Layla» was «LLaLayLaylLayla» and nothing was found.
const t=cataloguesOf('addons/plan-board/messages').en, addon='/c/pq-learning/plan/addon';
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
  await signIn(page,'omar@example.com','/c/pq-learning/plan');
  const board=(await call(page.request,'POST','boards',{name:'Ramadan campaign',visibility:'company'})).id as string;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).id as string;
  const card=(await call(page.request,'POST',`lists/${list}/cards`,{name:'Holiday post'})).id as string;
  await page.goto(`/c/pq-learning/plan/c/${card}`);
  const inner=page.frameLocator('iframe'), cdp=await context.newCDPSession(page);
  const words='Layla Haddad', whole=async(field:Locator)=>{ await field.tap(); await field.fill(''); await compose(page,cdp,words); await expect(field).toHaveValue(words); };
  // The open card's own: its members and its labels.
  const popover=inner.locator('.popover input[type="search"]');
  // Its box opens with no field taken, so the phone's keyboard comes up only when one is tapped (#5455).
  await inner.getByRole('button',{name:t.members,exact:true}).first().tap(); await expect(popover).toBeVisible(); await expect(popover).not.toBeFocused(); await whole(popover); await popover.press('Escape');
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
  await compose(page,cdp,'Approve the design',async()=>{ await call(page.request,'POST',`cards/${card}/comments`,{body:'Fine'}); await expect.poll(async()=>(await call(page.request,'GET',`cards/${card}/history`)).comments.length).toBe(1); });
  await expect(comment).toHaveValue('Approve the design');
  await expect(theirs).toHaveCount(1);
  // The board's menu: its archived items and its labels.
  await page.goto(`/c/pq-learning/plan/b/${board}`);
  await inner.getByRole('button',{name:t.boardMenu,exact:true}).tap();
  await inner.getByRole('button',{name:t.archivedItems}).tap(); await whole(inner.locator('#archive-search')); await inner.locator('#board-menu-back').tap();
  await inner.locator('.board-menu').getByRole('button',{name:t.labels}).tap(); await whole(inner.locator('#board-labels-search'));
 } finally { await context.close(); }
});

test('over a phone\'s keyboard the people an @ offers are seen, and once one is picked the list is gone: Enter starts a line',async({browser})=>{
 const context=await browser.newContext(phone), page=await context.newPage();
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/plan');
  const board=(await call(page.request,'POST','boards',{name:'Holiday campaign',visibility:'company'})).id as string;
  await call(page.request,'POST',`boards/${board}/members`,{person:'20000000-0000-0000-0000-000000000002',role:'member'});
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).id as string;
  const card=(await call(page.request,'POST',`lists/${list}/cards`,{name:'Holiday post'})).id as string;
  await page.goto(`/c/pq-learning/plan/c/${card}`);
  const inner=page.frameLocator('iframe'), cdp=await context.newCDPSession(page);
  await inner.getByRole('button',{name:t.writeComment,exact:true}).tap();
  const comment=inner.locator('.comment-input'), option=inner.locator('.mention-list').getByRole('option',{name:'Marta'});
  await expect(comment).toBeFocused();
  // The keyboard opens: what is left of the page is a little over half its height.
  const {width,height}=page.viewportSize()!;
  await page.setViewportSize({width,height:Math.round(height*0.55)});
  // The box stands on the keyboard, as Safari puts a field it is typed in: the list under it is out of sight.
  await comment.evaluate(box=>box.scrollIntoView({block:'end'}));
  await compose(page,cdp,'@Mart');
  await expect(option).toBeInViewport({ratio:1});
  await option.tap();
  await expect(comment).toHaveValue('@Marta ');
  await compose(page,cdp,'Can you check the price?');
  await expect(inner.locator('.mention-list')).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(comment).toHaveValue('@Marta Can you check the price?\n');
  // A description's own list opens in sight too.
  await page.setViewportSize({width,height});
  await inner.getByRole('button',{name:t.addDescription}).tap();
  await expect(inner.locator('.description-input')).toBeFocused();
  await page.setViewportSize({width,height:Math.round(height*0.55)});
  await inner.locator('.description-input').evaluate(box=>box.scrollIntoView({block:'end'}));
  await compose(page,cdp,'@Mart');
  await expect(inner.locator('#description-suggestions').getByRole('option',{name:'Marta'})).toBeInViewport({ratio:1});
 } finally { await context.close(); }
});
