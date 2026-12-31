import { devices } from '@playwright/test';
import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { messages as en } from '../lib/i18n.mjs';
import { signIn } from './sign-in';

// The room a phone's keyboard leaves (lib/phone-viewport.mjs): it makes the page shorter, which a test does with the
// window's own height. What a person writes and what they answer stay in sight, and the places come back with the page.
const t=cataloguesOf('addons/plan-board/messages').en;
const {defaultBrowserType:_browser,...phone}=devices['Pixel 5'];
const tall={width:390,height:760}, short={width:390,height:460};
const company='10000000-0000-0000-0000-000000000001', lead='4a000000-0000-0000-0000-000000000001';
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 await laneRunAsync(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','4a000000-0000-0000-0000-000000000011','Lead',true,'co-${company.replaceAll('-','')}')`);
});

test('with a phone\'s keyboard open, the field written in is in sight and the bars under it step aside until it is closed',async({browser})=>{
 const context=await browser.newContext({...phone,viewport:tall}), page=await context.newPage();
 try {
  await signIn(page,'omar@example.com',`/c/pq-learning/chat/${lead}`);
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content',/interactive-widget=resizes-content/);
  const places=page.locator('.shell-tabbar'), message=page.getByRole('textbox',{name:en.conversationMessage,exact:true});
  await expect(places).toBeVisible();
  await message.tap();
  await expect(places,'the page is still tall').toBeVisible();
  await page.setViewportSize(short);
  await expect(places).toBeHidden();
  await expect(message).toBeInViewport({ratio:1});
  // A press that takes the focus from the field moves nothing under the finger: the places stay away until the page is tall.
  await message.evaluate(field=>(field as HTMLElement).blur());
  await expect(places).toBeHidden();
  await message.tap();
  // The keyboard put away with the field still chosen, as an Android phone's Back does.
  await page.setViewportSize(tall);
  await expect(places).toBeVisible();
  // A Plan card's comment, over the card's own bar.
  const call=async(path:string,data:object)=>{ const answer=await page.request.post(`/c/pq-learning/plan/addon/api/${path}`,{data}); expect(answer.ok(),path).toBe(true); return (await answer.json()).id as string; };
  const board=await call('boards',{name:'Ramadan campaign',visibility:'company'});
  const card=await call(`lists/${await call(`boards/${board}/lists`,{name:'Ideas'})}/cards`,{name:'Holiday post'});
  await page.goto(`/c/pq-learning/plan/c/${card}`);
  const inner=page.frameLocator('iframe'), bar=inner.locator('.card-nav');
  await expect(bar).toBeVisible();
  await inner.getByRole('button',{name:t.writeComment,exact:true}).tap();
  await page.setViewportSize(short);
  await expect(bar).toBeHidden();
  await inner.locator('.comment-input').pressSequentially('Fine');
  await expect(inner.locator('.comment-input')).toBeInViewport({ratio:1});
  await inner.locator('.card-history').getByRole('button',{name:t.postComment,exact:true}).tap();
  await expect(inner.locator('.card-history [data-comment]')).toHaveCount(1);
  await page.setViewportSize(tall);
  await expect(bar).toBeVisible();
 } finally { await context.close(); }
});
