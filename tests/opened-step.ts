import { expect, type Locator, type Page } from '@playwright/test';
import { motionEnded } from './settled';

// #4474: a Step pressed in a reply opens its panel beneath its name, never beside it. Read from the boxes the browser drew,
// as only a real page has a layout: at each size, with the side panel open and folded where it folds, the Step is measured
// closed, pressed, measured open, and closed again. The list of Steps is as wide as what it holds, so the Step given must
// open to a line longer than the column: its row is then the whole column, the width at which the panel stayed beside the name.
type Size=[width:number,height:number];
const everySize:Size[]=[[1920,1006],[1440,900],[768,1024],[390,844]];
const reading=560;

const measured=(step:Locator)=>step.evaluate(async row=>{
 // The page has drawn what the last resize or fold changed.
 await new Promise(drawn=>requestAnimationFrame(()=>requestAnimationFrame(drawn)));
 const from=row.getBoundingClientRect();
 // Beside the row's own corner, so a transcript that scrolls as the panel opens moves nothing measured here.
 const box=(element:Element|null)=>{ if(!element) return null; const at=element.getBoundingClientRect(); return {left:at.left-from.left,right:at.right-from.left,top:at.top-from.top,bottom:at.bottom-from.top,width:at.width}; };
 const words=document.createRange(); words.selectNodeContents(row.querySelector('.step__open')!);
 const tops=[...words.getClientRects()].filter(rect=>rect.width>0).map(rect=>Math.round(rect.top));
 const view=document.querySelector('.transcript')!; const edge=view.getBoundingClientRect();
 return {
  row:from.width,direction:getComputedStyle(row).direction,
  label:box(row.querySelector('.step__label'))!,name:box(row.querySelector('.step__open'))!,lines:new Set(tops).size,
  state:box(row.querySelector('.step__state')),panel:box(row.querySelector('.sdet')),
  // What scrolls or reaches past the messages: a terminal's output alone may, inside its own box.
  sideways:[...(view.scrollWidth>view.clientWidth?['the messages']:[]),
   ...(document.documentElement.scrollWidth>document.documentElement.clientWidth?['the page']:[]),
   ...[...row.querySelectorAll('.sdet, .sdet *')].filter(element=>!element.closest('.term')&&element.getClientRects().length>0
    &&(element.getBoundingClientRect().left<edge.left-0.5||element.getBoundingClientRect().right>edge.right+0.5
     ||element.matches('.sdet, .sdet pre')&&element.scrollWidth>element.clientWidth)).map(element=>element.className)],
 };
});

/** The Step's panel opens beneath its name and state, at each size given. The Step is closed and the side panel open before
 * and after. */
export async function opensBeneath(page:Page,step:Locator,sizes=everySize) {
 await expect(step.locator('.step__open')).toHaveAttribute('aria-expanded','false');
 const layout=page.locator('.gw.app-layout');
 for(const [width,height] of sizes) {
  await page.setViewportSize({width,height});
  await expect(layout).toHaveAttribute('data-panel','1');
  await opensHere(step,`${width} px`);
  if(width<768) continue;
  await page.getByRole('button',{name:'Hide the side panel'}).click();
  await expect(layout).toHaveAttribute('data-panel','0');
  await opensHere(step,`${width} px, the side panel folded`);
  await page.getByRole('button',{name:'Show the side panel'}).click();
 }
}

async function opensHere(step:Locator,size:string) {
 const button=step.locator('.step__open');
 const closed=await measured(step);
 await button.click();
 await expect(step.locator('.sdet .code').first()).toBeVisible({timeout:20000});
 await motionEnded(step,'the opened Step',{subtree:true});
 const open=await measured(step);
 const at=`${size}, ${open.direction}`;
 expect(open.panel!.top,`the panel is beneath the name at ${at}`).toBeGreaterThanOrEqual(open.label.bottom-0.5);
 if(open.state) expect(open.panel!.top,`the panel is beneath the state at ${at}`).toBeGreaterThanOrEqual(open.state.bottom-0.5);
 // The panel's own width: 560 px where the row has them, the row's where it has not.
 expect(open.panel!.width,`the panel's width at ${at}`).toBeLessThanOrEqual(reading+0.5);
 expect(open.panel!.width,`the panel's width at ${at}`).toBeGreaterThanOrEqual(Math.min(reading,open.row)-0.5);
 // The name breaks over no more lines than it did closed and stays where it was, its label at least as wide.
 expect(open.lines,`the name's lines at ${at}`).toBe(closed.lines);
 expect(open.label.width,`the label's width at ${at}`).toBeGreaterThanOrEqual(closed.label.width-0.5);
 expect(open.name.top,`the name's place at ${at}`).toBeCloseTo(closed.name.top,0);
 expect(open.name.width,`the name's width at ${at}`).toBeCloseTo(closed.name.width,0);
 const start=(each:typeof open)=>each.direction==='rtl'?each.row-each.name.right:each.name.left;
 expect(start(open),`the name's place at ${at}`).toBeCloseTo(start(closed),0);
 expect(open.sideways,`what scrolls sideways at ${at}`).toEqual([]);
 await button.click();
 await expect(step.locator('.sdet')).toHaveCount(0);
}
