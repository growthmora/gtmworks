import { test, expect, type Locator } from './fresh-seed';
import { mkdir } from 'node:fs/promises';
import { signIn, openNavigation, closeNavigation, openMoreSection } from './sign-in';
import { idle } from './navigation-measure';
import { sections } from '../lib/navigation';
import { i18n } from '../lib/i18n.mjs';
import { laneHermes } from './lane-hermes';

// #3700 (ADR 0070): the interface is English only and left to right; what people write keeps its own direction, so an
// Arabic Task title reads right to left on the board, in its window and on Home, beside an English one.
async function expectTitleAligned(title:Locator,container:Locator,edge:'left'|'right') {
 await expect(title).toBeVisible();
 await title.evaluate(()=>document.fonts.ready);
 const text=await title.evaluate(node=>{
  const range=document.createRange();
  range.selectNodeContents(node);
  const rect=range.getBoundingClientRect();
  return {left:rect.left,right:rect.right};
 });
 const inner=await container.evaluate(node=>{
  const rect=node.getBoundingClientRect();
  const style=getComputedStyle(node);
  return {
   left:rect.left+parseFloat(style.borderLeftWidth)+parseFloat(style.paddingLeft),
   right:rect.right-parseFloat(style.borderRightWidth)-parseFloat(style.paddingRight)
  };
 });
 expect(Math.abs(text[edge]-inner[edge])).toBeLessThanOrEqual(2);
}
async function expectNumberOrder(title:Locator,arabic=false) {
 const {positions,numberLeft,numberRight,wordsLeft}=await title.evaluate((node,arabic)=>{
  const text=node.firstChild!;
  const start=text.textContent!.indexOf('1440');
  const positions=Array.from({length:4},(_,i)=>{
   const range=document.createRange();
   range.setStart(text,start+i);
   range.setEnd(text,start+i+1);
   return range.getBoundingClientRect().left;
  });
  const number=document.createRange();
  number.setStart(text,start);
  number.setEnd(text,start+4);
  const words=document.createRange();
  words.setStart(text,0);
  words.setEnd(text,arabic?text.textContent!.indexOf(' 1440'):start);
  return {positions,numberLeft:number.getBoundingClientRect().left,numberRight:number.getBoundingClientRect().right,wordsLeft:words.getBoundingClientRect().left};
 },arabic);
 if(arabic) expect(numberRight).toBeLessThanOrEqual(wordsLeft);
 else expect(numberLeft).toBeGreaterThanOrEqual(wordsLeft);
 expect(positions).toEqual([...positions].sort((a,b)=>a-b));
 expect(new Set(positions).size).toBe(4);
}
test('English and left to right, every section titled, and a Task title in Arabic keeps its own direction, with screenshots',async({page},testInfo)=>{
 test.setTimeout(240000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'manager@example.com','/c/rs-learning/home');
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 await expect(page.locator('html')).toHaveAttribute('dir','ltr');
 await expect(page.locator('.topbar')).toHaveText('Home');
 // Left to right: the rail at the left edge, the side panel just after it (#3701).
 const rail=(await page.locator('.shell-rail').boundingBox())!;
 expect(rail.x).toBe(0);
 expect((await page.locator('.sidebar').boundingBox())!.x).toBe(rail.x+rail.width);
 const suffix=Date.now();
 const titles=[`بطاقة من الإعدادات 1440 ${suffix}`,`Settings card 1440 ${suffix}`];
 // The board, a Task's window and Home read the Company's Engine's board (spec #831, #846, #2155): each title is a Task
 // on the fake Engine, made through the board's own route, as the Manager makes one. A Card with no Agent the board did
 // not make is no Manager's to reach (#912), so none is put straight on the Engine.
 const fake=await laneHermes();
 const ids:string[]=[];
 try {
  for(const title of titles) {
   const made=await page.request.post('/api/board/cards',{data:{company:'10000000-0000-0000-0000-000000000001',key:crypto.randomUUID(),title,description:'',assignee:''}});
   expect(made.status()).toBe(200);
   ids.push((await made.json()).made);
  }
  const {t}=i18n();
  // Home has no sidebar entry; it opens from the sidebar's More row (#8, #3418).
  await openMoreSection(page,'home');
  await expect(page.locator('.topbar')).toHaveText(t('home'));
  for(const section of Object.keys(sections).filter(section=>section!=='work/new')) {
   await page.goto(`/c/rs-learning/${section}`);
   // Inbox's title says what is there (#3706): Waiting on you while something waits, else Inbox.
   await expect(page.locator('.topbar h1')).toHaveText(section==='approvals'?new RegExp(`^(${t('inbox')}|${t('waitingOnYou')})$`):t(sections[section]));
   await expect(page.locator('html')).toHaveAttribute('lang','en');
   await expect(page.locator('.shell-rail [data-place="chats"] .rail-name')).toHaveText(t('chats'));
  }
  // The last section is Settings, whose overlay covers the shell (#1351 took the old Members page that came after it):
  // the sidebar's gear (#3418) is read from Home.
  await page.goto('/c/rs-learning/home');
  await expect(page.locator('.shell-rail #btn-settings')).toHaveAttribute('aria-label',t('settings'));
  await expect(page.locator('.shell-rail #btn-settings')).toHaveAttribute('href','/c/rs-learning/settings');
  await page.goto('/c/rs-learning/work/kanban');
  for(const [index,title] of titles.entries()) {
   const link=page.locator('#board-cols .kcard').getByRole('link',{name:title,exact:true});
   const titleNode=link.locator('strong');
   await expect(titleNode).toHaveCSS('direction',index===0?'rtl':'ltr');
   await expectTitleAligned(titleNode,link.locator('..'),index===0?'right':'left');
   await expectNumberOrder(titleNode,index===0);
   await page.goto(`/c/rs-learning/work/kanban?card=${ids[index]}`);
   // The Manager may rename it, so its title is the rename button inside the heading.
   const heading=page.locator('#cw-title .cw-title-btn');
   await expect(heading).toHaveText(title);
   await expect(heading).toHaveCSS('direction',index===0?'rtl':'ltr');
   await expectNumberOrder(heading,index===0);
   await page.goto('/c/rs-learning/work/kanban');
  }
  await page.goto('/c/rs-learning/home');
  for(const [index,title] of titles.entries()) {
   const recent=page.locator('.home-recent').getByRole('link',{name:title,exact:true});
   await expectTitleAligned(recent,recent.locator('..'),index===0?'right':'left');
   await expectNumberOrder(recent,index===0);
  }
  const screenshotDir='test-results/screenshots/languages';
  await mkdir(screenshotDir,{recursive:true});
  for(const width of [1440,390]) {
   await page.setViewportSize({width,height:900});
   for(const section of ['home','work/kanban']) {
    await page.goto(`/c/rs-learning/${section}`);
    await idle(page);
    await openNavigation(page);
    // Left to right: on a computer the rail at the left edge and the side panel just after it (#3701), on a phone the
    // drawer at the left edge.
    const rail=width>=768?(await page.locator('.shell-rail').boundingBox())!:{x:0,width:0};
    expect(rail.x).toBe(0);
    expect((await page.locator('.sidebar').boundingBox())!.x).toBe(rail.x+rail.width);
    await closeNavigation(page);
    if(section==='work/kanban') {
     const columns=page.locator('#board-cols > .col');
     const first=(await columns.nth(0).boundingBox())!,second=(await columns.nth(1).boundingBox())!;
     expect(first.x<second.x).toBe(true);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const path=`${screenshotDir}/${section==='home'?'home':'board'}-${width===1440?'desktop':'mobile'}.png`;
    await page.screenshot({path,fullPage:true});
    await testInfo.attach(path.split('/').pop()!,{path,contentType:'image/png'});
   }
  }
 } finally {await fake.close();}
});
