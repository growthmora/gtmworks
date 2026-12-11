import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { dbContainerOf, photosHostOf } from './lane.mjs';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

// #1389 (spec #1365 stories 49, 73 and 74): a Plan card's location, the board's Map view and Company views. A Member sets
// a card's location by searching for a place or pressing it on the map, its badge on the card's front, and takes it off;
// the Map view shows the board's cards with a location as pins on the install's map, street or satellite, with their
// attribution, and adds a card where the map is pressed; Company views show a table or a calendar of the cards across the
// boards a person picks, only boards they may see. Through gtmworks's gate, in English and in Arabic. The install's map is
// the lane's fake (playwright.config.ts): tiles at :8647, the place search at :8648, so no test reaches OpenStreetMap.
const people={ reviewer:'20000000-0000-0000-0000-000000000003', manager:'20000000-0000-0000-0000-000000000002', viewer:'20000000-0000-0000-0000-000000000004' };
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const catalogues=cataloguesOf('addons/plan-board/messages');
const en=catalogues.en;
const ar=catalogues.ar;
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qAtc',sql],{encoding:'utf8'}).trim();
const fill=(said:string,...values:Array<string|number>)=>said.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));

const museum={name:'Egyptian Museum',address:'Egyptian Museum, Tahrir, Cairo, Egypt',lat:30.0478,lng:31.2336};
const tahrir={name:'Tahrir Square',address:'Tahrir Square, Cairo, Egypt'};
/** Every path the fakes were asked for, and the place search's own. */
const asked:string[]=[];
let tiles:Server, places:Server;
/** Searches for "slow" held by the fake until a spec lets them answer. */
const slowHeld:Array<()=>void>=[];
const letSlowAnswer=()=>{ for(const answer of slowHeld.splice(0)) answer(); };
// A transparent pixel, every tile of the fake.
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 tiles=createServer((request,response)=>{ asked.push(`tile ${request.url}`); response.writeHead(200,{'content-type':'image/png','access-control-allow-origin':'*'}).end(pixel); });
 places=createServer((request,response)=>{
  const url=new URL(request.url??'/','http://places');
  asked.push(`place ${url.pathname} ${url.searchParams.get('accept-language')} ${request.headers['user-agent']}`);
  if(url.pathname==='/reverse') return response.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({lat:url.searchParams.get('lat'),lon:url.searchParams.get('lon'),name:tahrir.name,display_name:tahrir.address}));
  const answer=()=>{
   const found=/museum/i.test(url.searchParams.get('q')??'')?[{lat:String(museum.lat),lon:String(museum.lng),name:museum.name,display_name:museum.address}]:[];
   response.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(found));
  };
  if(/slow/i.test(url.searchParams.get('q')??'')) slowHeld.push(answer); else answer();
 });
 await new Promise<void>(resolve=>tiles.listen(8647,photosHostOf(),()=>resolve()));
 await new Promise<void>(resolve=>places.listen(8648,photosHostOf(),()=>resolve()));
});
test.afterAll(async()=>{ await new Promise(resolve=>tiles?.close(resolve)); await new Promise(resolve=>places?.close(resolve)); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext({viewport:{width:1400,height:900}});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text&&answer.headers()['content-type']?.includes('json')?JSON.parse(text):text||null};
}
const entries=(card:string)=>JSON.parse(query(`select coalesce(json_agg(json_build_object('kind',kind,'before',before,'after',after) order by id),'[]') from plan_board.activity where card_id='${card}'`));

test('through the gate, a card\'s location is set and taken off while the board has the Map on, places are searched by the gate, and Company views show only boards the person reads (#1389)',async({browser})=>{
 const member=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  const board=(await call(member.request,'POST','boards',{name:'Shoots'})).body.id as string;
  const list=(await call(member.request,'POST',`boards/${board}/lists`,{name:'Planned'})).body.id as string;
  const card=(await call(member.request,'POST',`lists/${list}/cards`,{name:'Museum shoot'})).body.id as string;
  // The Map is off: a location is neither set nor added with a card.
  expect(await call(member.request,'PUT',`cards/${card}/location`,museum)).toEqual({status:403,body:{error:'featureOff'}});
  expect(await call(member.request,'POST',`lists/${list}/cards`,{name:'Off',location:museum})).toEqual({status:403,body:{error:'featureOff'}});
  expect((await call(member.request,'PATCH',`boards/${board}/features`,{feature:'map',on:true})).status).toBe(200);
  // Set: the card holds it, others read it, and its entry says what it was and is.
  const set=await call(member.request,'PUT',`cards/${card}/location`,{...museum,name:`  ${museum.name} `});
  expect(set.status).toBe(200);
  expect(set.body.location).toEqual(museum);
  expect((await call(other.request,'GET',`boards/${board}`)).body.lists[0].cards[0].location).toEqual(museum);
  expect(entries(card).at(-1)).toEqual({kind:'card.location_set',before:{location:null},after:{location:museum}});
  // The same again writes nothing; a location that is not one is refused; a Company Viewer changes nothing.
  expect((await call(member.request,'PUT',`cards/${card}/location`,museum)).status).toBe(200);
  expect(entries(card).filter((one:{kind:string})=>one.kind==='card.location_set')).toHaveLength(1);
  for(const wrong of [{},{name:'x',lat:91,lng:0},{name:'',lat:1,lng:1},{name:'x',lat:'1',lng:1}]) expect(await call(member.request,'PUT',`cards/${card}/location`,wrong),JSON.stringify(wrong)).toEqual({status:400,body:{error:'locationInvalid'}});
  expect((await call(viewer.request,'PUT',`cards/${card}/location`,museum)).status).toBe(403);
  // Taken off, with its entry.
  const off=await call(member.request,'DELETE',`cards/${card}/location`);
  expect([off.status,off.body.location]).toEqual([200,null]);
  expect(entries(card).at(-1)).toEqual({kind:'card.location_removed',before:{location:museum},after:{location:null}});
  // A card added at a point of the map has it, in its one entry.
  const at=await call(member.request,'POST',`lists/${list}/cards`,{name:'Square shoot',location:{...tahrir,lat:30.0444,lng:31.2357}});
  expect(at.status).toBe(201);
  expect(entries(at.body.id)).toEqual([{kind:'card.created',before:null,after:{name:'Square shoot',list,position:at.body.position,location:{...tahrir,lat:30.0444,lng:31.2357}}}]);
  // A copy of the board, with its cards, keeps each card's location and the Map on.
  const copy=(await call(member.request,'POST',`boards/${board}/copy`,{name:'Shoots copy'})).body.id as string;
  expect(query(`select string_agg(location_name,',' order by name) from plan_board.cards where board_id='${copy}' and location_name is not null`)).toBe(tahrir.name);
  expect(query(`select map from plan_board.boards where id='${copy}'`)).toBe('t');
  // A card copied to a board whose Map is off goes without its location.
  const plain=(await call(member.request,'POST','boards',{name:'Plain'})).body.id as string;
  const plainList=(await call(member.request,'POST',`boards/${plain}/lists`,{name:'Here'})).body.id as string;
  const copied=(await call(member.request,'POST',`cards/${at.body.id}/copy`,{name:'Square copy',board:plain,list:plainList,position:1,keep:[]})).body.id as string;
  expect(query(`select coalesce(location_name,'none') from plan_board.cards where id='${copied}'`)).toBe('none');
  // The Map is a view a person may leave the board in.
  expect(await call(member.request,'PUT',`boards/${board}/view`,{view:'map'})).toEqual({status:200,body:{id:board,view:'map'}});

  // Places are the gate's to search, in the person's language, naming gtmworks; a Company Viewer, who sets no location, is refused.
  // The search is kept a day, and the web server outlives a repeat of this file: each run asks its own words, so the fake
  // is really asked and a warmed answer is not what the run reads (#2364).
  const search=`museum ${randomUUID()}`;
  expect(await call(member.request,'GET',`places?q=${encodeURIComponent(search)}`)).toEqual({status:200,body:{places:[museum]}});
  expect(asked.at(-1)).toMatch(/^place \/search en gtmworks/);
  expect((await call(member.request,'GET','places?lat=30.0444&lng=31.2357')).body.places[0].name).toBe(tahrir.name);
  for(const wrong of ['','lat=30','lat=x&lng=1','lat=91&lng=0','lat=1&lng=181']) expect(await call(member.request,'GET',`places?${wrong}`),wrong).toEqual({status:400,body:{error:'placeInvalid'}});
  expect(await call(viewer.request,'GET',`places?q=${encodeURIComponent(search)}`)).toEqual({status:403,body:{error:'readOnly'}});

  // Company views: every board the person reads is picked until they pick; another person's private board is never offered.
  const hidden=(await call(other.request,'POST','boards',{name:'Hidden plans',visibility:'private'})).body.id as string;
  expect((await call(other.request,'POST',`boards/${hidden}/lists`,{name:'Secret'})).status).toBe(201);
  const views=(await call(member.request,'GET','company-views')).body;
  expect(views.view).toBe('table');
  expect(views.boards.map((one:{id:string})=>one.id)).toContain(board);
  expect(views.boards.map((one:{id:string})=>one.id)).not.toContain(hidden);
  expect(views.picked).toEqual(views.boards.map((one:{id:string})=>one.id));
  // Picked: the board alone, as a calendar, kept for them; its cards with their board and list.
  const chosen=await call(member.request,'PUT','company-views',{boards:[board],view:'calendar'});
  expect(chosen.status).toBe(200);
  expect([chosen.body.picked,chosen.body.view]).toEqual([[board],'calendar']);
  expect(chosen.body.cards.map((one:{name:string,board:{name:string},list:{name:string}})=>[one.name,one.board.name,one.list.name]).sort()).toEqual([['Museum shoot','Shoots','Planned'],['Square shoot','Shoots','Planned']]);
  expect(query(`select view||' '||array_length(boards,1) from plan_board.company_views where person_id='${people.reviewer}'`)).toBe('calendar 1');
  expect((await call(other.request,'GET','company-views')).body.view).toBe('table');
  // A board they do not read is refused as missing; a view that is not one is refused.
  expect((await call(member.request,'PUT','company-views',{boards:[board,hidden],view:'table'})).status).toBe(404);
  expect(await call(member.request,'PUT','company-views',{boards:[board],view:'map'})).toEqual({status:400,body:{error:'viewInvalid'}});
  // A Company Viewer keeps theirs too.
  expect((await call(viewer.request,'PUT','company-views',{boards:[board],view:'table'})).status).toBe(200);
 } finally {
  query(`delete from plan_board.company_views where person_id in ('${people.reviewer}','${people.viewer}')`);
  for(const one of [member,other,viewer]) await one.context.close();
 }
});

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`a Member sets a card's location, sees it on the Map view, adds a card from the map and opens Company views, in ${language==='ar'?'Arabic':'English'} (#1389)`,async({browser})=>{
  query(`update public.people set language='${language}' where id in ('${people.reviewer}')`);
  // The place search is kept a day and the web server outlives a repeat: this run's search words are its own, and a
  // held answer a failed run left is let go.
  const search=`${randomUUID()}`;
  for(const answer of slowHeld.splice(0)) answer();
  const {context,page,request}=await signedIn(browser,'reviewer@example.com');
  try {
   const board=(await call(request,'POST','boards',{name:`Map ${language}`})).body.id as string;
   const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Shoots'})).body.id as string;
   const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Museum shoot'})).body.id as string;
   expect((await call(request,'PATCH',`boards/${board}/features`,{feature:'map',on:true})).status).toBe(200);

   await page.goto(`${frame}/c/${card}`);
   const inner=page.frameLocator('iframe');
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   const open=inner.locator('.card-window');
   // ---------- the card's location: searched ----------
   await open.getByRole('button',{name:t.location,exact:true}).click();
   const popover=open.getByRole('dialog',{name:t.location});
   // A search that answers after its popover was closed and opened again is let go: the popover opened afresh stays empty.
   await popover.getByRole('searchbox',{name:t.locationSearch}).fill(`slow museum ${language} ${search}`);
   await popover.getByRole('searchbox',{name:t.locationSearch}).press('Enter');
   await expect.poll(()=>slowHeld.length).toBe(1);
   await open.getByRole('button',{name:t.location,exact:true}).click();
   await expect(popover).toHaveCount(0);
   await open.getByRole('button',{name:t.location,exact:true}).click();
   const slow=page.waitForResponse(response=>response.url().includes('places?q=slow'));
   letSlowAnswer();
   await slow;
   // Two frames, so the page has read the late answer before the popover is looked at.
   await inner.locator('html').evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   await expect(inner.locator('#status')).toHaveText('');
   await expect(popover.getByRole('button',{name:new RegExp(museum.name)})).toHaveCount(0);
   await expect(popover.getByRole('searchbox',{name:t.locationSearch})).toHaveValue('');
   // Closed by Escape instead, a search answering while the popover is closed says nothing either.
   await popover.getByRole('searchbox',{name:t.locationSearch}).fill(`slow museum ${language} closed ${search}`);
   await popover.getByRole('searchbox',{name:t.locationSearch}).press('Enter');
   await expect(popover.getByRole('button',{name:t.search})).toBeDisabled();
   await popover.getByRole('searchbox',{name:t.locationSearch}).press('Escape');
   await expect(popover).toHaveCount(0);
   const closed=page.waitForResponse(response=>response.url().includes('places?q=slow')&&response.url().includes('closed'));
   await expect.poll(()=>slowHeld.length).toBe(1);
   letSlowAnswer();
   await closed;
   await inner.locator('html').evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   await expect(inner.locator('#status')).toHaveText('');
   await open.getByRole('button',{name:t.location,exact:true}).click();
   await expect(popover.getByRole('button',{name:new RegExp(museum.name)})).toHaveCount(0);
   await popover.getByRole('searchbox',{name:t.locationSearch}).fill(`museum ${search}`);
   await popover.getByRole('searchbox',{name:t.locationSearch}).press('Enter');
   await popover.getByRole('button',{name:new RegExp(museum.name)}).click();
   await expect(inner.locator('#status')).toHaveText(fill(t.locationSetTo,museum.name));
   const section=open.locator('.card-location');
   await expect(section.getByRole('heading',{name:t.location})).toBeVisible();
   await expect(section.locator('.location-name')).toHaveText(museum.name);
   await expect(section.locator('.map-credit')).toHaveText('© OpenStreetMap contributors');
   await expect.poll(()=>query(`select location_name from plan_board.cards where id='${card}'`)).toBe(museum.name);
   // Its badge on the card's front.
   const front=inner.locator(`#canvas [data-card="${card}"]`);
   await expect(front.getByRole('img',{name:fill(t.locationBadge,museum.name)})).toBeAttached();
   await page.screenshot({path:test.info().outputPath(`location-${language}.png`)});
   // Taken off, then set by pressing a point of the map, which the place search names.
   await section.getByRole('button',{name:t.locationRemove}).click();
   await expect(inner.locator('#status')).toHaveText(t.locationRemoved);
   await expect(open.locator('.card-location')).toHaveCount(0);
   await expect(front.locator('.badge-location')).toHaveCount(0);
   await open.getByRole('button',{name:t.location,exact:true}).click();
   const pick=open.getByRole('application',{name:t.locationPickMap});
   await expect(pick).toBeVisible();
   await pick.click();
   await expect(inner.locator('#status')).toHaveText(fill(t.locationSetTo,tahrir.name));
   await expect.poll(()=>query(`select location_name from plan_board.cards where id='${card}'`)).toBe(tahrir.name);
   // The point is the one pressed: the pick map's centre, where it opens on the world (20°, 0°).
   expect(query(`select abs(location_lng)<1 and abs(location_lat-20)<1 from plan_board.cards where id='${card}'`)).toBe('t');
   await open.getByRole('button',{name:t.closeCard}).click();
   await expect(open).toHaveCount(0);

   // ---------- the Map view ----------
   await inner.getByRole('button',{name:t.views,exact:true}).click();
   await expect(inner.locator('.views-menu .views-item')).toHaveText([t.viewBoard,t.viewTable,t.viewCalendar,t.viewTimeline,t.viewDashboard,t.viewMap]);
   await expect(inner.locator('.views-menu')).not.toContainText(/Premium|Upgrade|بريميوم|ترقية/i);
   await inner.locator('.views-menu .views-item[data-view="map"]').click();
   const map=inner.getByRole('application',{name:t.mapOfBoard});
   await expect(map).toBeVisible();
   await expect(map).toHaveAttribute('dir','ltr');
   await expect(inner.locator('.map-count')).toHaveText(fill(t.mapCount,1,0));
   const pin=map.getByRole('button',{name:fill(t.mapPin,'Museum shoot',tahrir.name,'Shoots')});
   await expect(pin).toBeVisible();
   // Its tiles are the install's, credited; satellite where the install has it.
   await expect(inner.locator('.board-map .map-credit')).toHaveText('© OpenStreetMap contributors');
   await expect.poll(()=>asked.some(one=>/^tile \/\d+\/\d+\/\d+\.png$/.test(one))).toBe(true);
   const mapView=inner.locator('.map-view');
   await mapView.getByRole('button',{name:t.mapSatellite}).click();
   await expect(inner.locator('.board-map .map-credit')).toHaveText('Imagery © Lane fake');
   await expect.poll(()=>asked.some(one=>one.startsWith('tile /sat/'))).toBe(true);
   await mapView.getByRole('button',{name:t.viewMap,exact:true}).click();
   // A pin opens its card.
   await pin.click();
   await expect(inner.locator('.card-window')).toBeVisible();
   await inner.locator('.card-window').getByRole('button',{name:t.closeCard}).click();
   // A card added where the map is pressed, in the list chosen.
   await map.click({position:{x:120,y:120}});
   const composer=inner.locator('.map-composer');
   await expect(composer.locator('.map-composer-place')).toHaveText(tahrir.name);
   await composer.getByRole('textbox',{name:t.enterCardName}).fill('Square interview');
   await composer.getByRole('button',{name:t.addCard}).click();
   await expect(inner.locator('#status')).toHaveText(fill(t.mapCardAdded,'Square interview',tahrir.name));
   await expect(map.getByRole('button',{name:fill(t.mapPin,'Square interview',tahrir.name,'Shoots')})).toBeAttached();
   await expect.poll(()=>query(`select location_name||' '||list_id from plan_board.cards where name='Square interview' and board_id='${board}'`)).toBe(`${tahrir.name} ${list}`);
   await page.screenshot({path:test.info().outputPath(`map-${language}.png`)});
   // The board opens again in the Map view.
   await page.reload();
   await expect(page.frameLocator('iframe').getByRole('application',{name:t.mapOfBoard})).toBeVisible();

   // ---------- Company views ----------
   const dated=(await call(request,'POST',`lists/${list}/cards`,{name:'Dated reel',due:new Date().toISOString()})).body.id as string;
   await page.goto(`${frame}/views`);
   const views=page.frameLocator('iframe');
   await expect(views.getByRole('heading',{name:t.viewTable,level:1})).toBeVisible();
   // No billing entry appears (#2360).
   expect(await views.locator('body').innerText()).not.toMatch(/billing|premium|upgrade|فاتورة|ترقية/i);
   // Trello's filter popover holds the boards the table and calendar show (#2360).
   await views.getByRole('button',{name:t.filter}).click();
   await expect(views.getByRole('dialog',{name:t.filter})).toBeVisible();
   await views.getByRole('button',{name:t.companyViewsNone}).click();
   await expect(views.locator('#company-empty')).toHaveText(t.companyViewsPick);
   await views.getByRole('checkbox',{name:`Map ${language}`}).check();
   await views.locator('#company-views-filter-close').click();
   await expect(views.getByRole('dialog',{name:t.filter})).toBeHidden();
   const table=views.getByRole('table',{name:t.companyViewsTable});
   await expect(table.locator('tbody tr')).toHaveCount(3);
   await expect(table.locator('thead th')).toHaveText([t.columnCard,t.list,t.columnBoard,t.labels,t.members,t.dueDate].map(word=>new RegExp(`^${word}`)));
   // Sorted by the card's name.
   await table.getByRole('button',{name:fill(t.sortByColumn,t.columnCard)}).click();
   await expect(table.locator('tbody th')).toHaveText(['Dated reel','Museum shoot','Square interview']);
   await expect(table.locator(`tr[data-card="${dated}"] td`).nth(1)).toHaveText(`Map ${language}`);
   // The calendar, kept for the person.
   await views.getByRole('button',{name:t.viewCalendar}).click();
   await expect(views.getByRole('link',{name:fill(t.companyViewsCardOn,'Dated reel',`Map ${language}`)})).toBeVisible();
   await expect.poll(()=>query(`select view from plan_board.company_views where person_id='${people.reviewer}'`)).toBe('calendar');
   await page.screenshot({path:test.info().outputPath(`company-views-${language}.png`)});
   await page.reload();
   await expect(page.frameLocator('iframe').getByRole('button',{name:t.viewCalendar})).toHaveAttribute('aria-pressed','true');
  } finally {
   query(`delete from plan_board.company_views where person_id='${people.reviewer}'`);
   await context.close();
  }
 });
}
