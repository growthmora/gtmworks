import { test, expect, freshSeed, laneRows } from './fresh-seed';
import { devices, type APIRequestContext, type BrowserContext, type CDPSession, type FrameLocator, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { messages as appMessages } from '../lib/i18n.mjs';
const gtmworksEn = appMessages.en;
const gtmworksAr = appMessages.ar;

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
// and its notifications reach the phone by the browser's push once the person allows them. In English and in Arabic.
const people={ owner:'20000000-0000-0000-0000-000000000001', manager:'20000000-0000-0000-0000-000000000002' };
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const zone='Africa/Cairo';
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qAtc',sql],{encoding:'utf8'}).trim();
/** A day in Cairo, as YYYY-MM-DD, `days` calendar days from today there. */
const dayIn=(days:number)=>{
 const [year,month,date]=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).split('-').map(Number);
 return new Date(Date.UTC(year,month-1,date+days)).toISOString().slice(0,10);
};

test.describe.configure({mode:'serial'});
// The phone's notifications are the browser's own: the suite's headless shell refuses every site notifications, so this
// file runs in Chromium's own headless mode, as the notifications' own file does (tests/plan-board-notifications.spec.ts).
test.use({channel:'chromium'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

/** A phone: an Android phone's screen, its touch and its browser. */
const {defaultBrowserType:_browser,...phone}=devices['Pixel 5'];
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
/** The browser's push, as headless Chromium has no push service: a subscription with its own keys, as one gives it. */
const pushService=()=>{
 const b64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const unb64=(text:string)=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),char=>char.charCodeAt(0)).buffer;
 let held:unknown=null;
 PushManager.prototype.getSubscription=async function() { return held as PushSubscription|null; };
 PushManager.prototype.subscribe=async function(options?:PushSubscriptionOptionsInit) {
  const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const point=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
  const auth=crypto.getRandomValues(new Uint8Array(16));
  const endpoint=`https://push.invalid/send/${b64(crypto.getRandomValues(new Uint8Array(12)))}`;
  held={endpoint,options:{applicationServerKey:unb64(String(options?.applicationServerKey))},toJSON:()=>({endpoint,keys:{p256dh:b64(point),auth:b64(auth)}}),unsubscribe:async()=>{ held=null; return true; }};
  return held as PushSubscription;
 };
};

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
  async carry(what:Locator,where:()=>Promise<{x:number,y:number}|null>,side?:'left'|'right'|'down') {
   const box=(await what.boundingBox())!;
   at={x:box.x+box.width/2,y:box.y+Math.min(box.height/2,20)};
   await touch('touchStart',at.x,at.y);
   // Held still until the page has picked it up.
   await expect(inner.locator('body.dragging')).toHaveCount(1);
   const {width,height}=page.viewportSize()!;
   // The side the finger waits at, and how far in: the board scrolls faster the nearer the finger is to its side.
   let toward:'left'|'right'|'down'|'up'|undefined=side, inset=6;
   // The finger keeps on, a frame at a time, for at most twenty seconds of real time.
   const until=Date.now()+20000;
   while(Date.now()<until) {
    const point=await where();
    // Found: off the edge at once, so the board stops, then onto it where it now is.
    if(point) {
     await glide(point,1); const settled=await steady(where);
     if(settled) { await glide(settled,4); await nextFrame(page); await touch('touchEnd'); return; }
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

for(const language of ['en','ar'] as const) {
 const t=language==='ar'?catalogues.ar:catalogues.en;
 const gtmworks=language==='ar'?gtmworksAr:gtmworksEn;
 test(`on a phone a Member installs the Plan board, uses every screen with a finger, drags cards, lists, items and dates, and gets its notifications, in ${language==='en'?'English':'Arabic'}`,async({browser})=>{
  // Every screen and every drag of the board in one journey: about a minute on a quiet machine.
  test.setTimeout(150_000);
  query(`update public.people set language='${language}' where id='${people.manager}'`);
  query('delete from plan_board.push_subscriptions');
  query(`update plan_board.person_settings set layout=null where person_id='${people.manager}'`);
  const context:BrowserContext=await browser.newContext(phone);
  const page=await context.newPage();
  try {
   await signIn(page,'manager@example.com',frame);
   await context.grantPermissions(['notifications'],{origin:new URL(page.url()).origin});
   await context.addInitScript(pushService);
   const request=page.request;
   // A board with three lists, each wider than half the phone, and a card due today.
   const name=`Phone ${language}`;
   const board=(await call(request,'POST','boards',{name})).body.id as string;
   const listIds:string[]=[];
   for(const list of ['Ideas','Doing','Done']) listIds.push((await call(request,'POST',`boards/${board}/lists`,{name:list})).body.id);
   const [ideas,doing]=listIds;
   const card=async(list:string,cardName:string,more={})=>(await call(request,'POST',`lists/${list}/cards`,{name:cardName,...more})).body.id as string;
   const one=await card(ideas,'One');
   await card(ideas,'Two');
   await card(doing,'Three');
   const today=dayIn(0);
   const reel=await card(doing,'Reel',{due:`${today}T10:00:00.000Z`});
   const steps=(await call(request,'POST',`cards/${one}/checklists`,{name:'Steps'})).body.made.id as string;
   for(const item of ['Draft','Edit','Post']) expect((await call(request,'POST',`checklists/${steps}/items`,{name:item})).status).toBe(201);
   const spare=(await call(request,'POST',`cards/${one}/checklists`,{name:'Later'})).body.made.id as string;
   expect((await call(request,'POST',`checklists/${spare}/items`,{name:'Boost'})).status).toBe(201);
   const read=async()=>(await call(request,'GET',`boards/${board}`)).body as {lists:Array<{name:string,cards:Array<{name:string}>}>};
   const order=async()=>(await read()).lists.map(list=>[list.name,list.cards.map(one=>one.name)]);

   // Installed: the page offers the Plan board's own web app, in the person's language, which opens on their boards.
   const manifestLink=await page.locator('link[rel="manifest"]').getAttribute('href');
   expect(manifestLink).toBe(`/api/plan-board/manifest?company=rs-learning&lang=${language}`);
   await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
   const manifest=await (await page.request.get(manifestLink!,{headers:{cookie:''}})).json();
   expect(manifest).toMatchObject({name:gtmworks.planBoard,short_name:gtmworks.planBoard,description:gtmworks.planBoardInstalled,lang:language,dir:language==='ar'?'rtl':'ltr',
    start_url:frame,scope:frame,display:'standalone'});
   expect(manifest.icons.map((icon:{sizes:string,purpose?:string})=>`${icon.sizes}${icon.purpose?` ${icon.purpose}`:''}`)).toEqual(['192x192','512x512','512x512 maskable']);
   expect(await page.locator('meta[name="mobile-web-app-capable"], meta[name="apple-mobile-web-app-capable"]').count()).toBeGreaterThan(0);
   await page.goto(manifest.start_url);
   const inner=page.frameLocator('iframe');
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   const tile=inner.locator(`.board-tiles a[href$="b/${board}"], .boards a[href$="b/${board}"]`).first();
   await expect(tile).toBeVisible();
   await fitsThePhone(inner);
   await page.screenshot({path:test.info().outputPath(`home-${language}.png`)});
   // The keyboard's hint is not offered to a finger.
   await expect(inner.locator('#shortcuts-hint')).toBeHidden();

   // The board, opened with a tap.
   // A tap the page took before its scripts were all there opens nothing: it is tapped again until the board opens.
   await expect(async()=>{
    if(!page.url().endsWith(`/b/${board}`)) await tile.tap({timeout:2000});
    await expect(page).toHaveURL(new RegExp(`${frame}/b/${board}$`),{timeout:3000});
   }).toPass({timeout:20000});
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
   const towardEnd=language==='ar'?1:-1;
   await hand.swipe({x:oneBox.x+oneBox.width/2,y:oneBox.y+10},{x:oneBox.x+oneBox.width/2+towardEnd*160,y:oneBox.y+12});
   await expect.poll(scrolled).toBeGreaterThan(60);
   expect(await order()).toEqual(before);
   await toStart();

   // A card held still is picked up and carried to Doing, off the screen: the board scrolls to it at its side.
   const endSide=language==='ar'?'left':'right';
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
   const startSide=language==='ar'?'right':'left';
   // Let go where it stands once it is the first: Ideas steps aside by a list's width as it passes it, so a finger aimed
   // at Ideas chases a place that jumps away from it while the board still scrolls (#1950).
   const first=inner.locator('#canvas .list').first();
   await hand.carry(lists.nth(1).locator('.list-head'),async()=>
    await first.evaluate(list=>list.classList.contains('is-drag-src'))?onScreen(page,first.locator('.list-head'),20)():null,startSide);
   await expect.poll(async()=>(await read()).lists.map(list=>list.name)).toEqual(['Doing','Ideas','Done']);
   await page.screenshot({path:test.info().outputPath(`board-${language}.png`)});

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
   await expect.poll(()=>laneRows(`select name from plan_board.checklist_items where checklist_id='${steps}' order by position`).map(row=>row.name)).toEqual(['Post','Draft','Edit']);
   // A checklist held still by its head is carried above the other.
   const checklists=open.locator('section.checklist');
   await expect(checklists.locator('.checklist-head')).toHaveText([/Steps/,/Later/]);
   await checklists.nth(0).evaluate(section=>section.scrollIntoView({block:'start'}));
   await hand.carry(checklists.nth(1).locator('.checklist-mark'),async()=>{ const box=await checklists.nth(0).boundingBox(); return box?{x:box.x+box.width/2,y:box.y+8}:null; });
   await expect(checklists.locator('.checklist-head')).toHaveText([/Later/,/Steps/]);
   await expect.poll(()=>laneRows(`select name from plan_board.checklists where card_id='${one}' order by position`).map(row=>row.name)).toEqual(['Later','Steps']);
   await page.screenshot({path:test.info().outputPath(`card-${language}.png`)});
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
   for(const [button,panel] of [['#board-menu-button','.board-menu'],['#share-button','.share'],['#filter-button','.filter-panel']] as const) {
    await inner.locator(button).tap();
    const shown=inner.locator(panel);
    await expect(shown).toBeVisible();
    await fitsThePhone(inner);
    const box=(await shown.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x+box.width).toBeLessThanOrEqual(phone.viewport.width+0.5);
    // Nothing of the board's head shows through it: what is at its middle is the panel's own.
    expect(await shown.evaluate(element=>{ const box=element.getBoundingClientRect(); const at=document.elementFromPoint(box.left+box.width/2,box.top+Math.min(box.height/2,200)); return !!at&&element.contains(at); })).toBe(true);
    await page.screenshot({path:test.info().outputPath(`${panel.slice(1)}-${language}.png`)});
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
   await page.screenshot({path:test.info().outputPath(`table-${language}.png`)});
   // The Calendar: Reel, held still, is carried to another day, and is due that day.
   await showView(inner,t,'calendar');
   const calendar=inner.locator('.calendar-view');
   await expect(calendar.locator(`[data-day="${today}"] .cal-card`)).toHaveText(['Reel']);
   await fitsThePhone(inner);
   // The month's last day is below the phone's screen: carried down to it, the view scrolls until it is under the finger.
   const days=calendar.locator('[data-day]'), count=await days.count();
   const last=days.nth((await days.nth(count-1).getAttribute('data-day'))===today?count-2:count-1);
   const lastDay=(await last.getAttribute('data-day'))!;
   await inner.locator('#canvas').evaluate(element=>{ element.scrollTop=0; });
   await calendar.locator(`[data-day="${today}"] .cal-card`).scrollIntoViewIfNeeded();
   const height=page.viewportSize()!.height;
   const below=async()=>{ const box=await last.boundingBox(); return box&&box.y>=edgeClear&&box.y+box.height<=height-edgeClear?{x:box.x+box.width/2,y:box.y+box.height/2}:null; };
   expect(await below()).toBeNull();
   await hand.carry(calendar.locator(`[data-day="${today}"] .cal-card .cal-open`),below,'down');
   await expect(calendar.locator(`[data-day="${lastDay}"] .cal-card`)).toHaveText(['Reel']);
   await expect.poll(()=>query(`select to_char(due_at at time zone '${zone}','YYYY-MM-DD') from plan_board.cards where id='${reel}'`)).toBe(lastDay);
   await page.screenshot({path:test.info().outputPath(`calendar-${language}.png`)});
   await showView(inner,t,'board');

   // The Drawer and the Planner, from the bar under the board, each take the phone's screen alone and fit it.
   const bar=inner.getByRole('navigation',{name:t.split});
   for(const [button,panel] of [[t.drawer,'#drawer-panel'],[t.planner,'#planner-panel']] as const) {
    await bar.getByRole('button',{name:button}).tap();
    await expect(inner.locator(panel)).toBeVisible();
    await expect(inner.locator('#board-panel')).toBeHidden();
    await fitsThePhone(inner);
    await page.screenshot({path:test.info().outputPath(`${panel.slice(1)}-${language}.png`)});
   }
   await bar.getByRole('button',{name:t.splitBoard,exact:true}).tap();
   await expect(inner.locator('#board-panel')).toBeVisible();

   // The person's own pages and the search fit the phone.
   for(const path of ['cards','activity','settings','search?q=One']) {
    await page.goto(`${frame}/${path}`);
    await expect(inner.locator('h1')).toBeVisible();
    await fitsThePhone(inner);
   }

   // Notifications: the bell offers them for this phone; allowed, this phone is the Member's, in their language.
   await page.goto(frame);
   await inner.locator('#bell').tap();
   const bell=inner.getByRole('dialog',{name:t.notificationsTitle});
   await expect(bell).toBeVisible();
   await fitsThePhone(inner);
   await bell.getByRole('button',{name:t.phoneOn}).tap();
   await expect(bell.getByText(t.phoneIsOn)).toBeVisible();
   await expect(bell.getByRole('button',{name:t.phoneOff})).toBeVisible();
   expect(laneRows('select person_id,language,endpoint like \'https://push.invalid/send/%\' as push from plan_board.push_subscriptions'))
    .toEqual([{person_id:people.manager,language,push:true}]);
   // A push the phone is brought is shown by the Plan board's worker, and opens its card under the Plan board's address.
   const registrations:Array<{registrationId:string,scopeURL:string,isDeleted:boolean}>=[];
   const versions:Array<{registrationId:string,status:string}>=[];
   const logged:string[]=[];
   context.on('console',message=>{ logged.push(message.text()); });
   cdp.on('ServiceWorker.workerRegistrationUpdated',({registrations:updated})=>registrations.push(...updated));
   cdp.on('ServiceWorker.workerVersionUpdated',({versions:updated})=>versions.push(...updated));
   await cdp.send('ServiceWorker.enable');
   await expect.poll(()=>registrations.filter(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`)).length,{timeout:10000}).toBeGreaterThan(0);
   const registration=registrations.find(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`))!;
   // A push delivered while the worker is still installing is dropped, so it is brought once the worker is active.
   await expect.poll(()=>versions.some(one=>one.registrationId===registration.registrationId&&one.status==='activated'),{timeout:10000}).toBe(true);
   await cdp.send('ServiceWorker.deliverPushMessage',{origin:new URL(registration.scopeURL).origin,registrationId:registration.registrationId,
    data:JSON.stringify({title:name,body:'One',path:`c/${one}`,tag:`card-${one}`,lang:language,for:people.manager})});
   const addonFrame=page.frames().find(one=>one.url().includes(addon))!;
   const shown=()=>addonFrame.evaluate(async()=>(await (await navigator.serviceWorker.getRegistration(new URL('sw.js',document.baseURI).href))!.getNotifications()).map(one=>[one.title,one.body,one.dir,one.data.url]));
   try {
    await expect.poll(shown,{timeout:10000}).toEqual([[name,'One',language==='ar'?'rtl':'ltr',new URL(`${frame}/c/${one}`,page.url()).href]]);
   } catch(error) {
    // What the worker and the browser held when the push was not shown (#2101): a failure names them, not only its absence.
    const held=await Promise.all(context.serviceWorkers().map(worker=>worker.evaluate(async()=>{ const own=(self as unknown as {registration:ServiceWorkerRegistration}).registration; return {scope:own.scope,permission:Notification.permission,shown:(await own.getNotifications()).length}; }).catch(failure=>String(failure))));
    throw new Error(`${(error as Error).message}\nworkers: ${JSON.stringify(held)}\nregistrations: ${JSON.stringify(registrations)}\nversions: ${JSON.stringify(versions)}\ndelivered to: ${registration.registrationId}\nconsole: ${JSON.stringify(logged.slice(-10))}`);
   }
   // The installed app's scope holds the card's address, so the notification opens in it.
   expect(`${frame}/c/${one}`.startsWith(manifest.scope)).toBe(true);
   await page.screenshot({path:test.info().outputPath(`bell-${language}.png`)});
   await bell.getByRole('button',{name:t.phoneOff}).tap();
   await expect(bell.getByText(t.phoneTurnedOff)).toBeVisible();
   expect(laneRows('select count(*)::int as n from plan_board.push_subscriptions')).toEqual([{n:0}]);
  } finally {
   query(`update public.people set language='en' where id='${people.manager}'`);
   await context.close();
  }
 });
}

for(const language of ['en','ar'] as const) {
 const t=language==='ar'?catalogues.ar:catalogues.en;
 test(`on a phone the Owner's guests and import pages fit the screen, in ${language==='en'?'English':'Arabic'}`,async({browser})=>{
  query(`update public.people set language='${language}' where id='${people.owner}'`);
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
    await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
    await fitsThePhone(inner);
    await page.screenshot({path:test.info().outputPath(`${path}-${language}.png`)});
   }
  } finally {
   query(`update public.people set language='en' where id='${people.owner}'`);
   await context.close();
  }
 });
}

test('on a phone one finger carries at a time: a sticker pressed by another leaves a carried card alone, a card held while a sticker moves is not picked up, a second finger on a sticker or a Table row moves nothing',async({browser})=>{
 query(`update public.people set language='en' where id='${people.manager}'`);
 // The phone journey before this one leaves the split screen in the panel it tapped last; on a phone that panel can cover
 // the board's cards (#2115).
 query(`update plan_board.person_settings set layout=null where person_id='${people.manager}'`);
 const context:BrowserContext=await browser.newContext(phone);
 const page=await context.newPage();
 try {
  await signIn(page,'manager@example.com',frame);
  const request=page.request;
  const board=(await call(request,'POST','boards',{name:'Two fingers'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  for(const name of ['One','Two']) await call(request,'POST',`lists/${ideas}/cards`,{name});
  const two=laneRows(`select id from plan_board.cards where list_id='${ideas}' and name='Two'`)[0].id as string;
  const star=(await call(request,'POST',`cards/${two}/stickers`,{sticker:'star',x:80,y:50,rotate:0})).body.sticker as string;
  const order=()=>laneRows(`select name from plan_board.cards where list_id='${ideas}' order by position`).map(row=>row.name);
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

  // One finger holds One still and carries it; another presses Two's sticker and drags it. One is still carried, and
  // let go below Two, it is saved there; the sticker has not moved.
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
  expect(laneRows(`select x::float as x from plan_board.card_stickers where id='${star}'`)).toEqual([{x:80}]);

  // The other way: a finger moves the sticker first; another held still on One picks nothing up, and the sticker is
  // saved where its finger lets it go.
  await expect(inner.locator('body.dragging')).toHaveCount(0);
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
  await expect.poll(()=>laneRows(`select x::float as x from plan_board.card_stickers where id='${star}'`)[0].x).toBeLessThan(80);
  expect(order()).toEqual(['Two','One']);
  const stickerAt=()=>laneRows(`select x::float as x from plan_board.card_stickers where id='${star}'`)[0].x as number;
  await expect(inner.locator('body.dragging')).toHaveCount(0);

  // Two fingers on one sticker: only the first moves it. The second, moved the other way, changes nothing, and the
  // sticker is saved where the first lets go, further left.
  const was=stickerAt();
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
  const holding=await middle(inner.locator('.card',{hasText:'One'}).locator('.card-name'),0);
  await inner.locator('body').evaluate(body=>{ body.dataset.others=''; window.addEventListener('pointerdown',event=>{ if(!event.isPrimary) body.dataset.others=String(event.pointerId); },true); });
  await fingers('touchStart',[holding]);
  await fingers('touchStart',[holding,{x:holding.x,y:holding.y+200,id:1}]);
  await inner.locator('body').evaluate(body=>{ window.dispatchEvent(new PointerEvent('pointerup',{pointerId:Number(body.dataset.others),pointerType:'touch',isPrimary:false})); });
  await expect(inner.locator('body.dragging')).toHaveCount(1);
  await fingers('touchEnd',[]);
  await expect(inner.locator('body.dragging')).toHaveCount(0);
  expect(order()).toEqual(['Two','One']);

  // Two fingers on two rows' handles of the Table: the first to move carries its row, and the other, moved after it,
  // carries nothing, so the first row is saved where it is let go.
  const t=catalogues.en;
  await showView(inner,t,'table');
  const rows=inner.locator('.board-table tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.locator('th')).toHaveText([/Two/,/One/]);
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
