import { test, expect, freshSeed } from './fresh-seed';
import type { Browser } from '@playwright/test';
import { signIn } from './sign-in';

// #4263: a Plan card sent back from the archive has a place of its own in its list. The last card archived and another added
// after it stood at one place once the first came back: two people saw them in two orders, and a card dropped between
// them landed beside both.
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const manager='20000000-0000-0000-0000-000000000002';
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 const page=await context.newPage();
 await signIn(page,email,frame);
 const call=async(method:string,path:string,body?:unknown)=>{
  const answer=await page.request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
  return {status:answer.status(),body:JSON.parse(await answer.text()||'null')};
 };
 return {context,page,call};
}

for(const way of ['by itself','with others, from the archive']) test(`a card sent back ${way} stands apart from one added since, in one order for everyone (#4263)`,async({browser})=>{
 const [admin,member]=await Promise.all([signedIn(browser,'reviewer@example.com'),signedIn(browser,'manager@example.com')]);
 try {
  const board=(await admin.call('POST','boards',{name:'Launch'})).body.id as string;
  expect((await admin.call('POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
  const list=(await admin.call('POST',`boards/${board}/lists`,{name:'Posts'})).body.id as string;
  const add=async(name:string)=>(await admin.call('POST',`lists/${list}/cards`,{name})).body.id as string;
  await add('First');
  const back=await add('Back');
  await member.page.goto(`${frame}/b/${board}`);
  const names=member.page.frameLocator('iframe').locator('#canvas .card .card-name');
  await expect(names).toHaveText(['First','Back']);
  await expect(member.page.frameLocator('iframe').locator('#live')).toHaveAttribute('data-live','open');
  expect((await admin.call('PATCH',`cards/${back}`,{archived:true})).status).toBe(200);
  await add('Added since');
  await expect(names).toHaveText(['First','Added since']);
  const restored=way==='by itself'?await admin.call('PATCH',`cards/${back}`,{archived:false}):await admin.call('POST',`boards/${board}/archived`,{act:'restore',cards:[back]});
  expect(restored.status).toBe(200);
  // As the store has them, and as the page open all along shows them: one order.
  const stand=async()=>((await admin.call('GET',`boards/${board}`)).body.lists[0].cards as {id:string,name:string,position:number}[]);
  const now=await stand();
  expect(new Set(now.map(card=>card.position)).size).toBe(3);
  await expect(names).toHaveText(now.map(card=>card.name));
  // A card put between the two stays between them.
  const between=await add('Between');
  const [,one,two]=now;
  expect((await member.call('PATCH',`cards/${between}`,{list,position:(one.position+two.position)/2})).status).toBe(200);
  const order=['First',one.name,'Between',two.name];
  expect((await stand()).map(card=>card.name)).toEqual(order);
  await expect(names).toHaveText(order);
 } finally { await Promise.all([admin.context.close(),member.context.close()]); }
});
