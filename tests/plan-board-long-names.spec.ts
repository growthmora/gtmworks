import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { signIn } from './sign-in';

// A name no line can hold, a link pasted as a card's name above all, stays inside its own row, column, chip and page on
// every Plan board screen that lists it: the board's Table, Home's Up next, the Company's Table view, Your activity and
// the open card's labels, at a computer's width and a phone's.
const reviewer='20000000-0000-0000-0000-000000000003';
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
const link=`https://example.com/${'autumn-campaign/'.repeat(8)}${'a'.repeat(60)}`;
const label='Photography and retouching of every picture in the autumn campaign, before it is sent to print';

test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 expect(answer.status(),`${method} ${path}`).toBeLessThan(300);
 return answer.json();
}
async function signedIn(browser:Browser,viewport:{width:number,height:number}) {
 const context=await browser.newContext({viewport});
 const page=await context.newPage();
 await signIn(page,'reviewer@example.com',frame);
 return {context,page,request:page.request};
}
const inside=(page:Page)=>page.frameLocator('iframe');

test('a card name too long for a line stays inside its row, its column and its page, and a long label inside its chip',async({browser})=>{
 const wide=await signedIn(browser,{width:1440,height:900});
 const phone=await signedIn(browser,{width:390,height:844});
 try {
  const board=(await call(wide.request,'POST','boards',{name:'Long names'})).id as string;
  const list=(await call(wide.request,'POST',`boards/${board}/lists`,{name:'Ideas for the autumn campaign that go on until the column of lists has to wrap them on every screen'})).id as string;
  const card=(await call(wide.request,'POST',`lists/${list}/cards`,{name:link})).id as string;
  await call(wide.request,'POST',`lists/${list}/cards`,{name:'The card under it'});
  await call(wide.request,'POST',`cards/${card}/members`,{person:reviewer});
  await call(wide.request,'PATCH',`cards/${card}`,{dates:{start:null,due:new Date(Date.now()+86_400_000).toISOString(),repeat:null,reminder:null}});
  const made=(await call(wide.request,'POST',`boards/${board}/labels`,{name:label,colour:'green'})).id as string;
  await call(wide.request,'POST',`cards/${card}/labels`,{label:made});
  await call(wide.request,'PUT',`boards/${board}/view`,{view:'table'});

  // The board's Table: every name is drawn inside its own row, never over the rows beside it.
  for(const {page} of [wide,phone]) {
   await page.goto(`${frame}/b/${board}`);
   const names=inside(page).locator('.board-table tbody .row-name');
   await expect(names).toHaveCount(2);
   expect(await names.evaluateAll(all=>all.map(name=>{ const own=name.getBoundingClientRect(), row=name.closest('tr')!.getBoundingClientRect(); return own.top>=row.top-.5&&own.bottom<=row.bottom+.5; }))).toEqual([true,true]);
   // The list's long name is whole in its cell too, never cut at its top and bottom.
   expect(await inside(page).locator('.board-table tbody .table-cell').evaluateAll(all=>all.filter(cell=>cell.scrollHeight>cell.clientHeight+1).map(cell=>cell.textContent))).toEqual([]);
  }
  // Home's Up next: the name ends before its due date.
  await phone.page.goto(frame);
  const next=inside(phone.page).locator('.hm-upnext a').first();
  await expect(next).toContainText(link);
  expect(await next.evaluate(row=>{ const range=document.createRange(); range.selectNodeContents(row.querySelector('.od-field > bdi')!); return range.getBoundingClientRect().right<=row.querySelector('.due-pill')!.getBoundingClientRect().left+.5; })).toBe(true);
  // Your activity: no line of it runs off the screen.
  await phone.page.goto(`${frame}/activity`);
  const lines=inside(phone.page).locator('.my-activity p');
  await expect(lines.first()).toBeVisible();
  expect(await lines.evaluateAll(all=>all.filter(line=>line.scrollWidth>line.clientWidth+1).length)).toBe(0);
  // The Company's Table view: on a computer the whole table stands in its place; on a phone, where it scrolls sideways,
  // the Card column is no wider than the screen, so the columns after it are reached.
  await wide.page.goto(`${frame}/views`);
  const scroll=inside(wide.page).locator('.table-scroll');
  await expect(scroll.locator('tbody tr[data-card]')).toHaveCount(2);
  expect(await scroll.evaluate(box=>box.scrollWidth<=box.clientWidth)).toBe(true);
  await phone.page.goto(`${frame}/views`);
  const cells=inside(phone.page).locator('.table-scroll tbody tr[data-card] th');
  await expect(cells).toHaveCount(2);
  expect(await cells.evaluateAll(all=>all.every(cell=>cell.getBoundingClientRect().width<=cell.closest('.table-scroll')!.clientWidth))).toBe(true);
  // The open card on a phone: the label's chip ends on the screen, its name cut with an ellipsis, whole in its title.
  await phone.page.goto(`${frame}/c/${card}`);
  const chip=inside(phone.page).locator('.card-back .card-data-item .chip.label');
  await expect(chip).toBeVisible();
  expect(await chip.evaluate(one=>{ const box=one.getBoundingClientRect(), style=getComputedStyle(one);
   return {onScreen:box.right<=innerWidth,ellipsis:!style.display.includes('flex')&&style.textOverflow==='ellipsis'&&one.scrollWidth>one.clientWidth,whole:one.getAttribute('title')===one.textContent}; })).toEqual({onScreen:true,ellipsis:true,whole:true});
 } finally { await wide.context.close(); await phone.context.close(); }
});
