import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import { midway } from './at-rest';
import { devices, type APIRequestContext, type BrowserContext, type CDPSession, type FrameLocator, type Locator, type Page } from '@playwright/test';
import { signIn } from './sign-in';
import { settled } from './settled';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { pushService, watchingShown } from './plan-board-push';
import { messages as appMessages } from '../lib/i18n.mjs';
const gtmworksEn = appMessages;

const catalogues=cataloguesOf('addons/plan-board/messages');
/** The views switcher opened with a finger: Trello's Views button opens its popover, and a row is pressed. */
async function showView(inner:FrameLocator,t:Record<string,string>,view:string) {
 await inner.getByRole('button',{name:t.views,exact:true}).tap();
 await inner.locator(`.views-menu .views-item[data-view="${view}"]`).tap();
}

// #1397 (spec #1365, "The board works in a phone's browser and can be installed on the home screen"): every screen of the
// Plan board at a phone's size, used with a finger. A swipe scrolls; a finger held still on a list, a Plan card, a
// checklist's item or a calendar's card picks it up and carries it, the board scrolling near its side, so a card reaches a
// list off the screen. The Plan board installs on the home screen as its own web app, which opens on the person's boards,
// and its notifications reach the phone by the browser's push once the person allows them. In English.
const people={ owner:'20000000-0000-0000-0000-000000000001', manager:'20000000-0000-0000-0000-000000000002' };
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
const zone='Africa/Cairo';

test.describe.configure({mode:'serial'});
// The phone's notifications are the browser's own: the suite's headless shell refuses every site notifications, so this
// file runs in Chromium's own headless mode, as the notifications' own file does (tests/plan-board-notifications.spec.ts).
test.use({channel:'chromium',serviceWorkers:'allow'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

/** A phone: an Android phone's screen, its touch and its browser. */
const {defaultBrowserType:_browser,...phone}=devices['Pixel 5'];
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
/** The phone's next frame drawn: what a finger's move and a scroll's step wait for, as a phone's screen does. */
const nextFrame=(page:Page)=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(1))));
/** A finger on the phone's screen, by the browser's own touch events, so the page gets them as a phone gives them. */
function finger(page:Page,cdp:CDPSession,inner:FrameLocator) {
 const touch=(type:'touchStart'|'touchMove'|'touchEnd',x=0,y=0)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
 let at={x:0,y:0};
 const glide=async(to:{x:number,y:number},steps=8)=>{ const from=at; for(let step=1;step<=steps;step++) { at={x:from.x+(to.x-from.x)*step/steps,y:from.y+(to.y-from.y)*step/steps}; await touch('touchMove',at.x,at.y); await nextFrame(page); } };
 /**
  * Where `where` says, once the board has stopped scrolling under it (the same point two frames running), or where it is
  * when two seconds passed with the board still moving: the limit is real time, never a count of frames (#2753).
  */
 const steady=async(where:()=>Promise<{x:number,y:number}|null>)=>{
  let last=await where();
  const until=Date.now()+2000;
  while(Date.now()<until) {
   await nextFrame(page);
   const now=await where();
   if(now&&last&&Math.abs(now.x-last.x)<1&&Math.abs(now.y-last.y)<1) return now;
   last=now;
  }
  return last;
 };
 return {
  /** A quick swipe from `from` to `to`: it moves at once, so it scrolls and carries nothing. */
  async swipe(from:{x:number,y:number},to:{x:number,y:number}) { at=from; await touch('touchStart',from.x,from.y); await glide(to); await touch('touchEnd'); },
  /**
   * Held still on `what` until it is picked up, then carried to `where` gives a point on the screen; while `where` says
   * nothing (its place is off the screen), the finger waits at the screen's edge toward `side`, so the page scrolls to it,
   * and comes back from the other side if the page scrolled past it.
   */
  async carry(what:Locator,place:()=>Promise<{x:number,y:number}|null>,side?:'left'|'right'|'down') {
   // The finger follows the place while the board scrolls under it, so it is read as it moves.
   const where=()=>midway(place);
   // Measured where it is drawn now: the answer to the page's last save can draw the open card anew just as it is
   // measured, and a box read off the node it replaced is null (#3301). Once the finger is down the page draws nothing
   // anew until it is lifted (card.js, `fingerHeld`).
   let box:{x:number,y:number,width:number,height:number}|null=null;
   await expect(async()=>{ box=await what.boundingBox(); expect(box,'what the finger holds is on the screen').not.toBeNull(); }).toPass();
   const held=box!;
   at={x:held.x+held.width/2,y:held.y+Math.min(held.height/2,20)};
   await touch('touchStart',at.x,at.y);
   // Held still until the page has picked it up.
   await expect(inner.locator('body.dragging')).toHaveCount(1);
   // What is carried is seen: a card's copy was drawn below the foot of the window, and the drag still saved (#4129).
   await expect(inner.locator('.ghost')).toBeInViewport();
   const {width,height}=page.viewportSize()!;
   // The side the finger waits at, and how far in: the board scrolls faster the nearer the finger is to its side.
   let toward:'left'|'right'|'down'|'up'|undefined=side, inset=6;
   // The finger keeps on, a frame at a time, for at most twenty seconds of real time.
   const until=Date.now()+20000;
   while(Date.now()<until) {
    const point=await where();
    // Found: off the edge at once, so the board stops, then onto it where it now is.
    if(point) {
     await glide(point,1); const rested=await steady(where);
     if(rested) { await glide(rested,4); await nextFrame(page); await touch('touchEnd'); return; }
     // The board scrolled on past the place while the finger came to it (on a slow runner the finger moves a few frames
     // after it was seen), so it is now behind: the finger goes back toward the other side, near the scroll zone's inner
     // end, where the board scrolls slowly (#1950).
     if(toward) { toward=({left:'right',right:'left',down:'up',up:'down'} as const)[toward]; inset=36; }
     continue;
    }
    const edge=toward==='down'||toward==='up'?{x:at.x,y:toward==='down'?height-inset:inset}:{x:toward==='left'?inset:width-inset,y:at.y};
    if(side&&(at.x!==edge.x||at.y!==edge.y)) await glide(edge,4);
    else await nextFrame(page);
   }
   await page.screenshot({path:test.info().outputPath('carry-failed.png')});
   await touch('touchEnd');
   throw new Error('the place to carry it to never came on the screen');
  },
 };
}
/**
 * How far in from the screen's edge a place must be to carry to it: the board scrolls while the finger is within 48px of
 * its side (touch-drag.js), so a finger let rest nearer never sees it stop, and the place scrolls away under it (#1950).
 */
const edgeClear=60;
/** The middle of an element when it is on the phone's screen, clear of its sides, at a height in it (from its top), else null. */
const onScreen=(page:Page,element:Locator,down=24)=>async()=>{
 const box=await element.boundingBox(); const width=page.viewportSize()!.width;
 if(!box||box.x+box.width/2<edgeClear||box.x+box.width/2>width-edgeClear) return null;
 return {x:box.x+box.width/2,y:box.y+down};
};
/** Nothing of the page inside is wider than the phone: it scrolls up and down only. */
async function fitsThePhone(inner:FrameLocator) {
 await expect.poll(()=>inner.locator('html').evaluate(html=>html.scrollWidth-html.clientWidth)).toBeLessThanOrEqual(0);
}

const t=catalogues.en;
const gtmworks=gtmworksEn;
test(`on a phone a Member installs the Plan board, uses every screen with a finger, drags cards, lists, items and dates, and gets its notifications`,async({browser})=>{
 // Every screen and every drag of the board in one journey: about a minute on a quiet machine.
 test.setTimeout(150_000);
 await query('delete from public.push_subscriptions');
 const context:BrowserContext=await browser.newContext(phone);
 const page=await context.newPage();
 try {
  await signIn(page,'manager@example.com',frame);
  await context.grantPermissions(['notifications'],{origin:new URL(page.url()).origin});
  await context.addInitScript(pushService);
  const request=page.request;
  // A board with three lists, each wider than half the phone and a card with a due date.
  const name=`Phone en`;
  const board=(await call(request,'POST','boards',{name})).body.id as string;
  const listIds:string[]=[];
  for(const list of ['Ideas','Doing','Done']) listIds.push((await call(request,'POST',`boards/${board}/lists`,{name:list})).body.id);
  const [ideas,doing]=listIds;
  const card=async(list:string,cardName:string,more={})=>(await call(request,'POST',`lists/${list}/cards`,{name:cardName,...more})).body.id as string;
  const one=await card(ideas,'One');
  await card(ideas,'Two');
  await card(doing,'Three');
  // The first, not today: in a month's last week the last day drawn is already on the screen, and nothing scrolls (#5348).
  // The month is the browser's own, which the Calendar draws.
  const firstDay=await page.evaluate(()=>{ const now=new Date(); return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-01`; });
  const reel=await card(doing,'Reel',{due:`${firstDay}T10:00:00.000Z`});
  const steps=(await call(request,'POST',`cards/${one}/checklists`,{name:'Steps'})).body.made.id as string;
  for(const item of ['Draft','Edit','Post']) expect((await call(request,'POST',`checklists/${steps}/items`,{name:item})).status).toBe(201);
  const spare=(await call(request,'POST',`cards/${one}/checklists`,{name:'Later'})).body.made.id as string;
  expect((await call(request,'POST',`checklists/${spare}/items`,{name:'Boost'})).status).toBe(201);
  const read=async()=>(await call(request,'GET',`boards/${board}`)).body as {lists:Array<{name:string,cards:Array<{name:string}>}>};
  const order=async()=>(await read()).lists.map(list=>[list.name,list.cards.map(one=>one.name)]);

  // Installed: the page offers the Plan board's own web app, in English, which opens on their boards.
  const manifestLink=await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(manifestLink).toBe('/api/plan-board/manifest?company=pq-learning');
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  const manifest=await (await page.request.get(manifestLink!,{headers:{cookie:''}})).json();
  expect(manifest).toMatchObject({name:gtmworks.planBoard,short_name:gtmworks.planBoard,description:gtmworks.planBoardInstalled,lang:'en',dir:'ltr',
   start_url:frame,scope:frame,display:'standalone'});
  expect(manifest.icons.map((icon:{sizes:string,purpose?:string})=>`${icon.sizes}${icon.purpose?` ${icon.purpose}`:''}`)).toEqual(['192x192','512x512','512x512 maskable']);
  await expect(page.locator('meta[name="mobile-web-app-capable"], meta[name="apple-mobile-web-app-capable"]')).not.toHaveCount(0);
  await page.goto(manifest.start_url);
  const inner=page.frameLocator('iframe');
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  const tile=inner.locator(`.board-tiles a[href$="b/${board}"], .boards a[href$="b/${board}"]`).first();
  await expect(tile).toBeVisible();
  await fitsThePhone(inner);
  await page.screenshot({path:test.info().outputPath(`home-en.png`)});
  // The keyboard's hint is not offered to a finger.
  await expect(inner.locator('#shortcuts-hint')).toBeHidden();

  // The board, opened with a tap.
  await tile.tap();
  await expect(page).toHaveURL(new RegExp(`${frame}/b/${board}$`));
  const lists=inner.locator('.list');
  await expect(lists).toHaveCount(3);
  await fitsThePhone(inner);
  const cdp=await context.newCDPSession(page);
  const hand=finger(page,cdp,inner);
  const canvas=inner.locator('.canvas');
  const scrolled=()=>canvas.evaluate(element=>Math.abs(element.scrollLeft));
  // Back at the board's start, once a swipe's glide has ended.
  const toStart=()=>expect.poll(async()=>{ await canvas.evaluate(element=>{ element.scrollLeft=0; }); await nextFrame(page); await nextFrame(page); return scrolled(); }).toBe(0);
  // A swipe across a card scrolls the board toward its end and moves nothing.
  const before=await order();
  const oneBox=(await lists.nth(0).locator('.card',{hasText:'One'}).boundingBox())!;
  const towardEnd=-1;
  await hand.swipe({x:oneBox.x+oneBox.width/2,y:oneBox.y+10},{x:oneBox.x+oneBox.width/2+towardEnd*160,y:oneBox.y+12});
  await expect.poll(scrolled).toBeGreaterThan(60);
  expect(await order()).toEqual(before);
  await toStart();

  // A list's menu gives a finger 44 px at every act, and in the panel an act opens.
  const small=()=>inner.locator('.list-menu').evaluate(menu=>[...menu.querySelectorAll('button,input,select')].map(one=>({says:one.textContent||one.getAttribute('aria-label'),height:Math.round(one.getBoundingClientRect().height)})).filter(one=>one.height>0&&one.height<44));
  await lists.nth(0).locator('.list-menu-button').tap();
  await expect(inner.locator('.list-menu')).toBeVisible();
  expect(await small()).toEqual([]);
  await fitsThePhone(inner);
  await inner.getByRole('menuitem',{name:t.sortBy}).tap();
  await expect(inner.locator('.list-menu.panel')).toBeVisible();
  expect(await small()).toEqual([]);
  await inner.locator('.list-menu .close').tap();
  await expect(inner.locator('.list-menu')).toHaveCount(0);

  // A card held still is picked up and carried to Doing, off the screen: the board scrolls to it at its side.
  const endSide='right';
  const three=lists.nth(1).locator('.card',{hasText:'Three'});
  // The lower part of Three: the card lands after it, whatever the card fronts' new height.
  const afterThree=async()=>{
   const box=await three.boundingBox(), width=page.viewportSize()!.width;
   if(!box||box.x+box.width/2<edgeClear||box.x+box.width/2>width-edgeClear) return null;
   return {x:box.x+box.width/2,y:box.y+box.height-4};
  };
  await hand.carry(lists.nth(0).locator('.card',{hasText:'One'}),afterThree,endSide);
  await expect.poll(order).toEqual([['Ideas',['Two']],['Doing',['Three','One','Reel']],['Done',[]]]);
  await expect(lists.nth(1).locator('.card')).toHaveText([/Three/,/One/,/Reel/]);
  // A list held by its head, in view, is carried back before Ideas, off the screen at the board's start.
  await lists.nth(1).locator('.list-head').evaluate(head=>head.scrollIntoView({inline:'center',block:'nearest'}));
  const startSide='left';
  // Let go where it stands once it is the first: Ideas steps aside by a list's width as it passes it, so a finger aimed
  // at Ideas chases a place that jumps away from it while the board still scrolls (#1950).
  const first=inner.locator('#canvas .list').first();
  await hand.carry(lists.nth(1).locator('.list-head'),async()=>
   await first.evaluate(list=>list.classList.contains('is-drag-src'))?onScreen(page,first.locator('.list-head'),20)():null,startSide);
  await expect.poll(async()=>(await read()).lists.map(list=>list.name)).toEqual(['Doing','Ideas','Done']);
  await page.screenshot({path:test.info().outputPath(`board-en.png`)});

  // The open card, a tap away, is the phone's whole width; a checklist's item held still is carried above the first.
  await toStart();
  await inner.locator('.card',{hasText:'One'}).locator('.card-name').tap();
  const open=inner.getByRole('dialog',{name:'One'});
  await expect(open).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${frame}/c/${one}$`));
  expect(Math.round((await open.boundingBox())!.width)).toBe(phone.viewport.width);
  await fitsThePhone(inner);
  const items=open.locator('section.checklist',{hasText:'Steps'}).locator('.item');
  await expect(items).toHaveText([/Draft/,/Edit/,/Post/]);
  // The card is taller than the phone: the items are scrolled into view, as a finger would.
  await items.nth(2).scrollIntoViewIfNeeded();
  await hand.carry(items.nth(2).locator('.item-handle'),async()=>{ const box=await items.nth(0).boundingBox(); return box?{x:box.x+box.width/2,y:box.y+3}:null; });
  await expect(items).toHaveText([/Post/,/Draft/,/Edit/]);
  await expect.poll(async ()=>(await laneRowsAsync(`select name from plan_board.checklist_items where checklist_id='${steps}' order by position`)).map(row=>row.name)).toEqual(['Post','Draft','Edit']);
  // A checklist held still by its head is carried above the other.
  const checklists=open.locator('section.checklist');
  await expect(checklists.locator('.checklist-head')).toHaveText([/Steps/,/Later/]);
  await checklists.nth(0).evaluate(section=>section.scrollIntoView({block:'start'}));
  await hand.carry(checklists.nth(1).locator('.checklist-mark'),async()=>{ const box=await checklists.nth(0).boundingBox(); return box?{x:box.x+box.width/2,y:box.y+8}:null; });
  await expect(checklists.locator('.checklist-head')).toHaveText([/Later/,/Steps/]);
  await expect.poll(async ()=>(await laneRowsAsync(`select name from plan_board.checklists where card_id='${one}' order by position`)).map(row=>row.name)).toEqual(['Later','Steps']);
  await page.screenshot({path:test.info().outputPath(`card-en.png`)});
  // Its popovers fit the phone too.
  for(const popover of [t.dates,t.labels]) {
   await open.getByRole('button',{name:t.cardAdd,exact:true}).tap();
   await open.getByRole('button',{name:popover,exact:true}).tap();
   await expect(inner.locator('.popover')).toBeVisible();
   await fitsThePhone(inner);
   const box=(await inner.locator('.popover').boundingBox())!;
   expect(box.x).toBeGreaterThanOrEqual(0);
   expect(box.x+box.width).toBeLessThanOrEqual(phone.viewport.width);
   await inner.locator('.popover .popover-head .close').tap();
  }
  await open.locator('.card-close').tap();
  await expect(open).toBeHidden();

  // The board's own panels open over it and fit the phone: its menu, Share, the filter and a list's menu.
  // On a phone the head keeps the board's name, the filter and its menu (#3702): Share is the menu's Share row.
  for(const [button,panel] of [['#board-menu-button','.board-menu'],['#menu-share','.share'],['#filter-button','.filter-panel']] as const) {
   if(button==='#menu-share') await inner.locator('#board-menu-button').tap();
   await inner.locator(button).tap();
   const shown=inner.locator(panel);
   await expect(shown).toBeVisible();
   await fitsThePhone(inner);
   const box=(await shown.boundingBox())!;
   expect(box.x).toBeGreaterThanOrEqual(0);
   expect(box.x+box.width).toBeLessThanOrEqual(phone.viewport.width+0.5);
   // Nothing of the board's head shows through it: what is at its middle is the panel's own.
   expect(await shown.evaluate(element=>{ const box=element.getBoundingClientRect(); const at=document.elementFromPoint(box.left+box.width/2,box.top+Math.min(box.height/2,200)); return !!at&&element.contains(at); })).toBe(true);
   await page.screenshot({path:test.info().outputPath(`${panel.slice(1)}-en.png`)});
   // Closed as a finger closes it: the filter by its button again, the others by their own close button.
   if(panel==='.filter-panel') await inner.locator(button).tap(); else await shown.getByRole('button',{name:t.close,exact:true}).first().tap();
   await expect(shown).toBeHidden();
  }
  await lists.nth(0).locator('.list-menu-button').tap();
  const listMenu=inner.getByRole('menu');
  await expect(listMenu).toBeVisible();
  await fitsThePhone(inner);
  // Trello's popover is taller than the phone and covers its trigger: a finger closes it by its own Close.
  await listMenu.getByRole('button',{name:t.close,exact:true}).tap();
  await expect(inner.locator('.list-menu')).toHaveCount(0);

  // The Table: a row per card, its names readable, scrolled sideways inside it, not the page.
  await showView(inner,t,'table');
  const table=inner.locator('.board-table');
  await expect(table).toBeVisible();
  await fitsThePhone(inner);
  expect((await table.locator('tbody th').first().boundingBox())!.width).toBeGreaterThanOrEqual(150);
  await page.screenshot({path:test.info().outputPath(`table-en.png`)});
  // The Calendar: Reel, held still, is carried to another day, and is due that day.
  await showView(inner,t,'calendar');
  const calendar=inner.locator('.calendar-view');
  await expect(calendar.locator(`[data-day="${firstDay}"] .cal-card`)).toHaveText(['Reel']);
  await fitsThePhone(inner);
  // The last day drawn is below the phone's screen: carried down to it, the view scrolls until it is under the finger.
  const last=calendar.locator('[data-day]').last();
  const lastDay=(await last.getAttribute('data-day'))!;
  // From the month's top, where the Calendar does not always open (#5200).
  for(const box of [inner.locator('#canvas'),calendar.locator('.calendar-scroll')]) await box.evaluate(element=>{ element.scrollTop=0; });
  const height=page.viewportSize()!.height;
  const below=async()=>{ const box=await last.boundingBox(); return box&&box.y>=edgeClear&&box.y+box.height<=height-edgeClear?{x:box.x+box.width/2,y:box.y+box.height/2}:null; };
  expect(await below()).toBeNull();
  await hand.carry(calendar.locator(`[data-day="${firstDay}"] .cal-card .cal-open`),below,'down');
  await expect(calendar.locator(`[data-day="${lastDay}"] .cal-card`)).toHaveText(['Reel']);
  await expect.poll(async ()=>(await query(`select to_char(due_at at time zone '${zone}','YYYY-MM-DD') from plan_board.cards where id='${reel}'`))).toBe(lastDay);
  await page.screenshot({path:test.info().outputPath(`calendar-en.png`)});
  await showView(inner,t,'board');

  // The person's own pages and the search fit the phone.
  for(const path of ['cards','activity','search?q=One']) {
   await page.goto(`${frame}/${path}`);
   await expect(inner.locator('h1')).toBeVisible();
   await fitsThePhone(inner);
  }

  // Notifications: the app's one bell is in the phone's top bar on the Plan board; the Plan board's own is gone, and the
  // browser switch lives in Settings › Your account (#4131).
  await page.goto(frame);
  const bell=page.locator('.m-top .bell-btn');
  await expect(bell).toBeVisible({timeout:10000});
  await expect(bell).toHaveCount(1);
  await expect(inner.locator('#bell')).toHaveCount(0);
  await bell.tap();
  const panel=page.getByRole('dialog',{name:gtmworks.bellLabel});
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  // Allowed, this phone is the Member's from the switch in Settings.
  await page.goto('/c/pq-learning/settings?section=account');
  await expect(page.getByRole('main',{name:'Settings'})).toBeVisible();
  const setting=page.getByRole('main',{name:'Settings'}).getByRole('switch',{name:gtmworks.accountPushPhone});
  await expect(setting).toBeVisible();
  await setting.tap();
  await expect(setting).toHaveAttribute('aria-checked','true');
  await expect(page.getByRole('main',{name:'Settings'}).getByText(gtmworks.accountPushPhoneOn)).toBeVisible();
  expect((await laneRowsAsync('select person_id,endpoint like \'https://push.invalid/send/%\' as push from public.push_subscriptions')))
   .toEqual([{person_id:people.manager,push:true}]);
  // A push the phone is brought is shown by the Plan board's worker, and opens its card under the Plan board's address.
  const registrations:Array<{registrationId:string,scopeURL:string,isDeleted:boolean}>=[];
  const versions:Array<{registrationId:string,status:string}>=[];
  cdp.on('ServiceWorker.workerRegistrationUpdated',({registrations:updated})=>registrations.push(...updated));
  cdp.on('ServiceWorker.workerVersionUpdated',({versions:updated})=>versions.push(...updated));
  await cdp.send('ServiceWorker.enable');
  await expect.poll(()=>registrations.filter(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`)).length,{timeout:10000}).toBeGreaterThan(0);
  const registration=registrations.find(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`))!;
  // A push delivered while the worker is still installing is dropped, so it is brought once the worker is active.
  await expect.poll(()=>versions.some(one=>one.registrationId===registration.registrationId&&one.status==='activated'),{timeout:10000}).toBe(true);
  // The notification is read once the worker's own showNotification has settled: a read before the browser has displayed
  // it makes Chrome delete it, and then no read finds it (#1833, #2101).
  const watching=await watchingShown(context,addon);
  await cdp.send('ServiceWorker.deliverPushMessage',{origin:new URL(registration.scopeURL).origin,registrationId:registration.registrationId,
   data:JSON.stringify({title:name,body:'One',path:`c/${one}`,tag:`card-${one}`,lang:'en',for:people.manager})});
  await watching.settled();
  expect(await page.evaluate(async()=>(await (await navigator.serviceWorker.getRegistration(location.origin + '/c/pq-learning/plan/addon/sw.js'))!.getNotifications()).map(one=>[one.title,one.body,one.dir,one.data.url])))
   .toEqual([[name,'One','auto',new URL(`${frame}/c/${one}`,page.url()).href]]);
  // The installed app's scope holds the card's address, so the notification opens in it.
  expect(`${frame}/c/${one}`.startsWith(manifest.scope)).toBe(true);
  await page.screenshot({path:test.info().outputPath(`bell-en.png`)});
  await setting.tap();
  await expect(setting).toHaveAttribute('aria-checked','false');
  await expect(page.getByRole('main',{name:'Settings'}).getByText(gtmworks.accountPushPhoneOff)).toBeVisible();
  expect((await laneRowsAsync('select count(*)::int as n from public.push_subscriptions'))).toEqual([{n:0}]);
 } finally {
  await context.close();
 }
});

test('on a phone every act of a menu or a window opened over a page is a finger\'s height',async({browser})=>{
 const context=await browser.newContext(phone); const page=await context.newPage();
 const home=page.frameLocator('iframe').first();
 // An act's height is what a finger can press: its own box, its label's, or the space drawn around it.
 const small=(window:Locator)=>window.evaluate(root=>[...root.querySelectorAll<HTMLElement>('button,select,summary,a.btn,a.menu-item,input:not([type="hidden"],[type="file"])')].map(act=>{
  const pressed=act.matches('input')?act.closest('label')??act:act, around=getComputedStyle(pressed,'::before');
  const drawn=pressed.getBoundingClientRect().height;
  return {says:(act.getAttribute('aria-label')||act.textContent||act.getAttribute('type')||'').trim(),height:Math.round(around.content!=='none'&&around.position==='absolute'?Math.max(drawn,parseFloat(around.height)||0):drawn)};
 }).filter(act=>act.height>0&&act.height<44));
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/work/kanban');
  await page.getByRole('button',{name:/^Notifications/}).tap();
  const bell=page.locator('.bell-pop'); await expect(bell.locator('.bell-kind').first()).toBeVisible();
  expect(await small(bell),'the notifications').toEqual([]);
  await bell.getByRole('button',{name:'Close',exact:true}).tap();
  await page.getByRole('button',{name:'New task',exact:true}).tap();
  const task=page.locator('dialog.nc-dlg[open]'); await expect(task).toBeVisible();
  expect(await small(task),'a new Task').toEqual([]);
  await page.goto('/c/pq-learning/numbers');
  await page.getByRole('button',{name:'Edit tiles'}).tap();
  const tiles=page.locator('dialog.tiles-dlg[open]'); await expect(tiles).toBeVisible();
  expect(await small(tiles),'the tiles of Numbers').toEqual([]);
  for(const [opens,window] of [[t.createNewBoard,'.create-pop'],[t.infoMenu,'.menu-pop'],[t.createBoardAI,'.menu-pop']]) {
   await page.goto(frame);
   await home.getByRole('button',{name:opens,exact:true}).first().tap();
   await expect(home.locator(`${window}:visible`)).toBeVisible();
   expect(await small(home.locator(`${window}:visible`)),opens).toEqual([]);
  }
 } finally { await context.close(); }
});

test(`on a phone the Owner's guests and import pages fit the screen`,async({browser})=>{
 const context:BrowserContext=await browser.newContext(phone);
 const page=await context.newPage();
 try {
  await signIn(page,'omar@example.com',frame);
  const inner=page.frameLocator('iframe');
  for(const [link,path] of [[t.guests,'guests'],[t.importBoard,'import']] as const) {
   await page.goto(frame);
   await inner.getByRole('link',{name:link,exact:true}).tap();
   await expect(page).toHaveURL(new RegExp(`${frame}/${path}$`));
   await expect(inner.locator('h1')).toBeVisible();
   await expect(inner.locator('html')).toHaveAttribute('lang','en');
   await fitsThePhone(inner);
   await page.screenshot({path:test.info().outputPath(`${path}-en.png`)});
  }
 } finally {
  await context.close();
 }
});

test('on a phone one finger carries at a time: a sticker pressed by another leaves a carried card alone, a card held while a sticker moves is not picked up, a second finger on a sticker or a Table row moves nothing',async({browser})=>{
 const context:BrowserContext=await browser.newContext(phone);
 const page=await context.newPage();
 try {
  await signIn(page,'manager@example.com',frame);
  const request=page.request;
  const board=(await call(request,'POST','boards',{name:'Two fingers'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  for(const name of ['One','Two']) await call(request,'POST',`lists/${ideas}/cards`,{name});
  const two=(await laneRowsAsync(`select id from plan_board.cards where list_id='${ideas}' and name='Two'`))[0].id as string;
  const star=(await call(request,'POST',`cards/${two}/stickers`,{sticker:'star',x:80,y:50,rotate:0})).body.sticker as string;
  const order=async ()=>(await laneRowsAsync(`select name from plan_board.cards where list_id='${ideas}' order by position`)).map(row=>row.name);
  await page.goto(`${frame}/b/${board}`);
  const inner=page.frameLocator('iframe');
  const cards=inner.locator('.list .card');
  await expect(cards).toHaveCount(2);
  const sticker=inner.locator(`img.sticker[data-sticker="${star}"]`);
  await expect(sticker).toBeVisible();
  const cdp=await context.newCDPSession(page);
  type Point={x:number,y:number,id:number};
  // Every finger on the screen at once: a move names each finger still down, and touchEnd lifts them all together.
  const fingers=(type:'touchStart'|'touchMove'|'touchEnd',points:Point[])=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
  const middle=async(element:Locator,id:number):Promise<Point>=>{ const box=(await element.boundingBox())!; return {x:box.x+box.width/2,y:box.y+box.height/2,id}; };
  const frames=async(count:number)=>{ for(let frame=0;frame<count;frame++) await nextFrame(page); };
  // A first finger lands on what the board draws once its reads and writes are drawn: a write's answer draws the cards
  // again, so a place measured before it lands is on cards no longer on the page (#3082).
  const drawn=()=>settled(inner.locator('#canvas'),'the board');

  // One finger holds One still and carries it; another presses Two's sticker and drags it. One is still carried, and
  // let go below Two, it is saved there; the sticker has not moved.
  await drawn();
  const one=await middle(cards.nth(0).locator('.card-name'),0);
  await fingers('touchStart',[one]);
  await expect(inner.locator('body.dragging')).toHaveCount(1);
  const pressed=await middle(sticker,1);
  await fingers('touchStart',[one,pressed]);
  await fingers('touchMove',[one,{...pressed,x:pressed.x-30}]);
  await fingers('touchMove',[one]);
  await frames(5);
  await expect(inner.locator('body.dragging')).toHaveCount(1);
  const below=(await cards.nth(1).boundingBox())!;
  await fingers('touchMove',[{...one,y:below.y+below.height+4}]);
  await frames(2);
  await fingers('touchEnd',[]);
  await expect.poll(order).toEqual(['Two','One']);
  expect((await laneRowsAsync(`select x::float as x from plan_board.card_stickers where id='${star}'`))).toEqual([{x:80}]);

  // The other way: a finger moves the sticker first; another held still on One picks nothing up, and the sticker is
  // saved where its finger lets it go.
  await expect(inner.locator('body.dragging')).toHaveCount(0);
  await drawn();
  const onSticker=await middle(sticker,0);
  await fingers('touchStart',[onSticker]);
  const moved={...onSticker,x:onSticker.x-30};
  await fingers('touchMove',[moved]);
  const held=await middle(inner.locator('.card',{hasText:'One'}).locator('.card-name'),1);
  await fingers('touchStart',[moved,held]);
  await frames(40);
  await expect(inner.locator('.ghost')).toHaveCount(0);
  await expect(inner.locator('.card.is-drag-src')).toHaveCount(0);
  await fingers('touchMove',[moved]);
  await fingers('touchEnd',[]);
  await expect.poll(async ()=>(await laneRowsAsync(`select x::float as x from plan_board.card_stickers where id='${star}'`))[0].x).toBeLessThan(80);
  expect(await order()).toEqual(['Two','One']);
  const stickerAt=async ()=>(await laneRowsAsync(`select x::float as x from plan_board.card_stickers where id='${star}'`))[0].x as number;
  await expect(inner.locator('body.dragging')).toHaveCount(0);

  // Two fingers on one sticker: only the first moves it. The second, moved the other way, changes nothing, and the
  // sticker is saved where the first lets go, further left.
  const was=await stickerAt();
  await drawn();
  const first=await middle(sticker,0);
  await fingers('touchStart',[first]);
  const left={...first,x:first.x-20};
  await fingers('touchMove',[left]);
  const second={...left,id:1};
  await fingers('touchStart',[left,second]);
  await fingers('touchMove',[left,{...second,x:second.x+60}]);
  await fingers('touchMove',[left]);
  await frames(5);
  await fingers('touchEnd',[]);
  await expect.poll(stickerAt).toBeLessThan(was);

  // Another finger lifted while One is still being held leaves the hold alone: One is picked up all the same, and let
  // go where it was, it keeps its place. (The browser's debugging protocol lifts every finger at once, so the other
  // finger's lift is the pointerup the browser sends for it, sent by the test.)
  await drawn();
  const holding=await middle(inner.locator('.card',{hasText:'One'}).locator('.card-name'),0);
  await inner.locator('body').evaluate(body=>{ body.dataset.others=''; window.addEventListener('pointerdown',event=>{ if(!event.isPrimary) body.dataset.others=String(event.pointerId); },true); });
  await fingers('touchStart',[holding]);
  await fingers('touchStart',[holding,{x:holding.x,y:holding.y+200,id:1}]);
  await inner.locator('body').evaluate(body=>{ window.dispatchEvent(new PointerEvent('pointerup',{pointerId:Number(body.dataset.others),pointerType:'touch',isPrimary:false})); });
  await expect(inner.locator('body.dragging')).toHaveCount(1);
  await fingers('touchEnd',[]);
  await expect(inner.locator('body.dragging')).toHaveCount(0);
  expect(await order()).toEqual(['Two','One']);

  // Two fingers on two rows' handles of the Table: the first to move carries its row, and the other, moved after it,
  // carries nothing, so the first row is saved where it is let go.
  const t=catalogues.en;
  await showView(inner,t,'table');
  const rows=inner.locator('.board-table tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.locator('th')).toHaveText([/Two/,/One/]);
  await drawn();
  const top=await middle(rows.nth(0).locator('.row-handle'),0), bottom=await middle(rows.nth(1).locator('.row-handle'),1);
  await fingers('touchStart',[top]);
  await fingers('touchStart',[top,bottom]);
  const lower={...top,y:bottom.y+30};
  await fingers('touchMove',[{...top,y:top.y+10},bottom]);
  await fingers('touchMove',[lower,bottom]);
  // Moved below both rows, it would put One last if it carried.
  await fingers('touchMove',[lower,{...bottom,y:bottom.y+80}]);
  await fingers('touchMove',[lower]);
  await frames(2);
  await fingers('touchEnd',[]);
  await expect.poll(order).toEqual(['One','Two']);
  await expect(rows.locator('th')).toHaveText([/One/,/Two/]);
 } finally { await context.close(); }
});

test('on a phone a checklist held still by its head is carried although another person changes the open card while the finger is held (#2546)',async({browser})=>{
 // The hold is 350 ms (touch-drag.js): the card is drawn again within it, so the head the finger pressed is gone from the page.
 const context:BrowserContext=await browser.newContext(phone);
 const page=await context.newPage();
 const owner=await browser.newContext();
 try {
  await signIn(page,'manager@example.com',frame);
  const ownerPage=await owner.newPage();
  await signIn(ownerPage,'reviewer@example.com',frame);
  const boss=ownerPage.request;
  const board=(await call(boss,'POST','boards',{name:'Held while changed'})).body.id as string;
  const list=(await call(boss,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(boss,'POST',`lists/${list}/cards`,{name:'One'})).body.id as string;
  expect((await call(boss,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  await call(boss,'POST',`cards/${card}/checklists`,{name:'Steps'});
  await call(boss,'POST',`cards/${card}/checklists`,{name:'Later'});
  await page.goto(`${frame}/c/${card}`);
  const inner=page.frameLocator('iframe');
  const open=inner.getByRole('dialog',{name:'One'});
  const checklists=open.locator('section.checklist');
  await expect(checklists.locator('.checklist-head')).toHaveText([/Steps/,/Later/]);
  await expect(inner.locator('#live')).toHaveText(catalogues.en.live);
  // The open card's reads have landed, so the head the finger presses is the one drawn when it presses (#3082).
  await settled(open,'the open card');
  await checklists.nth(0).evaluate(section=>section.scrollIntoView({block:'start'}));
  const cdp=await context.newCDPSession(page);
  const hand=finger(page,cdp,inner);
  // The finger is on the second checklist's head; at once the other person changes the card, which the page draws again.
  const carried=hand.carry(checklists.nth(1).locator('.checklist-mark'),async()=>{ const box=await checklists.nth(0).boundingBox(); return box?{x:box.x+box.width/2,y:box.y+8}:null; });
  await nextFrame(page);
  expect((await call(boss,'PATCH',`cards/${card}`,{description:'Changed while a finger was held'})).status).toBe(200);
  await carried;
  await expect(checklists.locator('.checklist-head')).toHaveText([/Later/,/Steps/]);
 } finally { await Promise.all([context.close(),owner.close()]); }
});

test('on a phone a board whose live connection is lost says so on a line under its head, and stops once it is back (#4577)',async({browser})=>{
 const context:BrowserContext=await browser.newContext({...phone,viewport:{width:390,height:844}});
 const page=await context.newPage();
 try {
  await signIn(page,'reviewer@example.com',frame);
  const board=(await call(page.request,'POST','boards',{name:'Followed on a phone'})).body.id as string;
  let cut=false, drop=async()=>{};
  await context.routeWebSocket(/\/plan\/addon\/live\?board=/,socket=>{
   if(cut) { void socket.close(); return; }
   const server=socket.connectToServer();
   drop=async()=>{ cut=true; await socket.close(); await server.close(); };
  });
  await page.goto(`${frame}/b/${board}`);
  const inner=page.frameLocator('iframe');
  const live=inner.locator('#live');
  // While it is live the word is a screen reader's alone, a clipped pixel that takes no line of the head.
  const unseen=()=>live.evaluate(word=>{ const {width,height}=word.getBoundingClientRect(); return width<=1&&height<=1; });
  const headHeight=()=>inner.locator('.board-head').evaluate(head=>head.getBoundingClientRect().height);
  await expect(live).toHaveText(t.live);
  expect(await unseen()).toBe(true);
  // The board is drawn, so its head is as high as it stays.
  await settled(inner.locator('#canvas'),'the board');
  const before=await headHeight();
  await drop();
  await expect(live).toHaveText(t.liveReconnecting);
  expect(await unseen()).toBe(false);
  // On a line of its own: under the board's name and tools, and within the screen.
  const word=(await live.boundingBox())!, menu=(await inner.locator('#board-menu-button').boundingBox())!;
  expect(word.y).toBeGreaterThanOrEqual(menu.y+menu.height);
  expect(await headHeight()).toBeGreaterThan(before);
  await fitsThePhone(inner);
  await page.screenshot({path:test.info().outputPath('reconnecting.png')});
  cut=false;
  await expect(live).toHaveText(t.live,{timeout:20000});
  expect(await unseen()).toBe(true);
  await expect.poll(headHeight).toBe(before);
  // Closed for good (the page's connection is not opened again) is said the same way.
  await context.route(/\/plan\/addon\/api\/me$/,route=>route.fulfill({status:403,json:{}}));
  await drop();
  await expect(live).toHaveText(t.liveClosed);
  expect(await unseen()).toBe(false);
 } finally { await context.close(); }
});

test('on a phone the Power-Ups directory opens without putting the keyboard in its search',async({browser})=>{
 const context=await browser.newContext(phone); const page=await context.newPage();
 const inner=page.frameLocator('iframe').first();
 try {
  await signIn(page,'omar@example.com',frame);
  const made=await page.request.post(`${addon}/api/boards`,{headers:{'content-type':'application/json'},data:JSON.stringify({name:'Power-Ups on a phone'})});
  await page.goto(`${frame}/b/${(await made.json()).id}`);
  await inner.getByRole('button',{name:t.boardMenu,exact:true}).tap();
  await inner.locator('#menu-features').tap();
  await expect(inner.locator('#power-ups-close')).toBeFocused();
  // The Company export's choice of files is a finger's 44px too.
  await page.goto(`${frame}/export`);
  await expect.poll(async()=>(await inner.locator('.export-files').boundingBox())?.height??0).toBeGreaterThanOrEqual(44);
 } finally { await context.close(); }
});

/**
 * The controls of `selectors` on the page that give a finger less than 44 x 44 px, and the selectors that match nothing.
 * A control's target is measured as a finger finds it: how far from its middle a point still reaches it (or its label),
 * so what a neighbour's target covers counts against it.
 */
const smallTargets=(root:Locator,selectors:string[])=>root.evaluate((scope,selectors)=>selectors.flatMap(selector=>{
 const found=[...scope.querySelectorAll<HTMLElement>(selector)].filter(one=>one.getClientRects().length);
 if(!found.length) return [`${selector}: none`];
 const steps=Array.from({length:60},(_,at)=>at+1);
 return found.flatMap(one=>{
  one.scrollIntoView({block:'center',inline:'center'});
  const box=one.getBoundingClientRect(), x=box.left+box.width/2, y=box.top+box.height/2;
  const mine=(dx:number,dy:number)=>{ const at=document.elementFromPoint(x+dx,y+dy); return !!at&&(one.contains(at)||!!at.closest('label.cal-hit')?.contains(one)); };
  // How many points that way still reach it, from its middle; its middle covered counts as none.
  const reach=(dx:number,dy:number)=>{ if(!mine(0,0)) return -1; const miss=steps.findIndex(step=>!mine(dx*step,dy*step)); return miss<0?steps.length:miss; };
  const width=reach(-1,0)+reach(1,0)+1, height=reach(0,-1)+reach(0,1)+1;
  // A point less than 44 is the rounding of a box that does not start on a whole pixel.
  return width>=43&&height>=43?[]:[`${selector} "${one.getAttribute('aria-label')??one.textContent}": ${width}x${height}`];
 });
}),selectors);

test('on a phone the views\' Close, the Table\'s boxes and headings, the Calendar\'s and Timeline\'s ticks, a tile\'s menu and a card\'s pencil each give a finger 44 px of its own',async({browser})=>{
 const context:BrowserContext=await browser.newContext(phone);
 const page=await context.newPage();
 const t=catalogues.en;
 try {
  await signIn(page,'manager@example.com',frame);
  const request=page.request;
  const board=(await call(request,'POST','boards',{name:'Small targets'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const add=async(name:string)=>(await call(request,'POST',`lists/${list}/cards`,{name})).body.id as string;
  // Two cards of a name alone, one under the other: the shortest a card is.
  await add('Book'); await add('Call');
  const dated=await add('Design the landing page of the winter campaign');
  const today=new Date(); today.setUTCHours(10,0,0,0);
  const day=(from:number)=>new Date(today.getTime()+from*86400000).toISOString();
  expect((await call(request,'PATCH',`cards/${dated}`,{dates:{start:day(-5),due:day(0),repeat:null,reminder:null,zone}})).status).toBe(200);
  const checklist=(await call(request,'POST',`cards/${dated}/checklists`,{name:'Steps'})).body.made.id as string;
  const item=(await call(request,'POST',`checklists/${checklist}/items`,{name:'Photograph the venue'})).body;
  expect((await call(request,'PATCH',`items/${item.made?.id??item.id}`,{due:day(0)})).status).toBe(200);
  await page.goto(`${frame}/b/${board}`);
  const inner=page.frameLocator('iframe');
  const body=inner.locator('body');
  await expect(inner.locator('.list .card')).toHaveCount(3);
  await settled(inner.locator('#canvas'),'the board');
  expect.soft(await smallTargets(body,['.list .card .front-edit'])).toEqual([]);

  await showView(inner,t,'table');
  await expect(inner.locator('.board-table tbody tr')).toHaveCount(3);
  // No pointer rests on a phone's screen, so a row's handle and box are drawn without one.
  for(const part of ['.row-handle','.row-complete']) await expect.soft(inner.locator(part).first()).toHaveCSS('opacity','1');
  expect.soft(await smallTargets(body,['.table-view > .view-close','.row-handle','.row-complete','.table-th','.row-name','.table-tools .view-fab'])).toEqual([]);

  await showView(inner,t,'calendar');
  await expect(inner.locator('.cal-tick')).toBeVisible();
  // A checklist's item, like a card, stays inside its day.
  expect.soft(await inner.locator('.cal-item, .cal-card').evaluateAll(entries=>entries.flatMap(entry=>{
   const cell=entry.closest('.cal-cell')!.getBoundingClientRect();
   return [entry,...entry.querySelectorAll('*')].filter(part=>{ const box=part.getBoundingClientRect(); return box.width>0&&(box.left<cell.left-1||box.right>cell.right+1); }).map(part=>part.className);
  }))).toEqual([]);
  expect.soft(await smallTargets(body,['.calendar-view .view-close','.cal-complete','.cal-tick','.cal-card .cal-open','.cal-item .cal-open','.day-add'])).toEqual([]);

  await showView(inner,t,'timeline');
  await inner.locator('.timeline .view-select').first().selectOption('day');
  await expect(inner.locator('.timeline-complete')).toBeVisible();
  expect.soft(await smallTargets(body,['.timeline .view-close','.timeline-complete','.timeline-bar-name','.timeline .view-fab'])).toEqual([]);

  await showView(inner,t,'dashboard');
  await expect(inner.locator('.tile-menu-button').first()).toBeVisible();
  expect.soft(await smallTargets(body,['.dashboard > .view-close','.tile-menu-button'])).toEqual([]);
 } finally {
  await context.close();
 }
});
