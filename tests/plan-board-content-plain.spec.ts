import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { test, expect, freshSeed } from './fresh-seed';
import type { Locator } from '@playwright/test';
import { signIn } from './sign-in';

// #5837, #5838, #5839: what the reviewer's side of a Plan board gains, a board that never named a reviewer shows none of. A
// plain task board is opened and what it draws (its cards, its card menu, its board menu and its card window, each as an
// outline of its elements, their classes and their words) is held to the outline tests/fixtures/plan-board-plain-board.json
// keeps. It was written on `main` before those tickets (1f51e51), by this test run there with GTMWORKS_WRITE_OUTLINE=1. A
// later ticket that changes what every board shows writes it again the same way, and its diff says what changed.
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon', kept='tests/fixtures/plan-board-plain-board.json';

/** What a part of the page draws: a line for each element, with its classes, its state and its own words, its ids and its times left out. */
const outline=(part:Locator)=>part.evaluate(root=>{
 const steady=(said:string)=>said.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g,'<id>').replace(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}\b(?:, \d{4})?/g,'<day>').replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s?(?:AM|PM)\b/g,'<time>').replace(/\s+/g,' ').trim();
 const lines:string[]=[];
 const walk=(one:Element,depth:number)=>{
  if((one as HTMLElement).hidden) return;
  const own=steady([...one.childNodes].filter(node=>node.nodeType===3).map(node=>node.textContent).join(' ')), said=one.getAttribute('aria-label'), classes=[...one.classList].sort().join('.');
  lines.push(`${' '.repeat(depth)}${one.tagName.toLowerCase()}${classes?`.${classes}`:''}${said?` [${steady(said)}]`:''}${own?` ${own}`:''}`);
  if(one.tagName.toLowerCase()!=='svg') for(const child of one.children) walk(child,depth+1);
 };
 walk(root,0);
 return lines;
});

for(const [width,viewport] of [[1440,{width:1440,height:900}],[390,{width:390,height:844}]] as const) test(`at ${width} px a board that never named a content reviewer draws its cards, menus and card window as before (#5837, #5838, #5839)`,async({browser},testInfo)=>{
 test.setTimeout(120000);
 if(width===1440) freshSeed(testInfo);
 const context=await browser.newContext({viewport}), page=await context.newPage();
 try {
  await signIn(page,'manager@example.com',frame);
  const done=async(method:string,path:string,body?:unknown)=>{
   const answer=await page.request.fetch(`${addon}/api/${path}`,{method,headers:{'content-type':'application/json'},data:JSON.stringify(body??{})});
   expect(answer.status(),`${method} ${path}`).toBeLessThan(300);
   return await answer.json();
  };
  const board=(await done('POST','boards',{name:`Plain tasks ${width}`,visibility:'private'})).id as string, list=(await done('POST',`boards/${board}/lists`,{name:'Facebook'})).id as string;
  // Named as a platform and as a channel would be, and dated, with nothing submitted: none of it is read as one.
  const card=(await done('POST',`lists/${list}/cards`,{name:'Instagram story',due:new Date(Date.now()+200*86400000).toISOString()})).id as string;
  await done('PATCH',`cards/${card}`,{description:'Call the printer'});
  await done('POST',`lists/${list}/cards`,{name:'اتصل بالمطبعة'});
  const inner=page.frameLocator('iframe[name="gw-plan"]'), drawn:Record<string,string[]>={};
  await page.goto(`${frame}/b/${board}`);
  await expect(inner.locator('.card[data-card]')).toHaveCount(2);
  drawn.cards=(await Promise.all((await inner.locator('.card[data-card]').all()).map(outline))).flat();
  drawn.tools=await outline(inner.locator('#board-tools'));
  await inner.locator('#board-menu-button').click();
  await expect(inner.locator('#menu-activity')).toBeVisible();
  drawn.menu=(await inner.locator('.menu-item').evaluateAll(items=>items.map(item=>`${item.id} ${(item.querySelector('.menu-label')??item).textContent!.trim()}`)));
  await page.goto(`${frame}/c/${card}`);
  const shown=inner.locator('.card-window');
  await expect(shown).toHaveAttribute('aria-busy','false');
  await expect(shown).toContainText('Call the printer');
  drawn.card=await outline(shown);
  await shown.locator('[data-focus="actions"]').click();
  await expect(inner.locator('.popover').first()).toBeVisible();
  drawn.actions=await outline(inner.locator('.popover').first());
  const all=existsSync(kept)?JSON.parse(readFileSync(kept,'utf8')):{};
  if(process.env.GTMWORKS_WRITE_OUTLINE) writeFileSync(kept,`${JSON.stringify({...all,[width]:drawn},null,1)}\n`);
  else expect(drawn).toEqual(all[width]);
  await expect(inner.locator('.platform-logo')).toHaveCount(0);
 } finally { await context.close(); }
});
