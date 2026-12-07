import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameThroughGate, mapLayerOf, mapLayersOf, visitorPath } from '../addons/plan-board/contract.mjs';
import { forgetPlaces, mapHeader, mapLayers, placeFrom, placeSearch, searchPlaces } from '../lib/plan-board-map.mjs';
import { locationOf } from '../addons/plan-board/store/map.mjs';

// #1389 (spec #1365 stories 49 and 73): the install's map, with no database: the layers the gate tells the Add-on, the
// address of the place search, the gate's calls of it within its usage limits, and a location as the Add-on keeps it.
// The same through the gate and in the browser is tests/plan-board-map.spec.ts.
const key='a'.repeat(64);
const gate=(more={})=>({'x-gtmworks-gate':key,'x-gtmworks-person':'20000000-0000-0000-0000-000000000001','x-gtmworks-company':'10000000-0000-0000-0000-000000000001',
 'x-gtmworks-role':'contributor','x-gtmworks-language':'en','x-gtmworks-theme':'device','x-forwarded-prefix':'/c/rs-learning/plan/addon',...more});

test('the install\'s map is OpenStreetMap\'s street tiles, with their attribution, until the install names others; satellite only where it has one (#1389)',()=>{
 assert.deepEqual(mapLayers({}),{street:{tiles:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',attribution:'© OpenStreetMap contributors',link:'https://www.openstreetmap.org/copyright',maxZoom:19},satellite:null});
 const named=mapLayers({PLAN_BOARD_MAP_TILES:'https://tiles.example/{z}/{x}/{y}.png',PLAN_BOARD_MAP_ATTRIBUTION:'© Tiles Example, © OpenStreetMap contributors',
  PLAN_BOARD_MAP_SATELLITE:'https://sat.example/{z}/{y}/{x}.jpg',PLAN_BOARD_MAP_SATELLITE_ATTRIBUTION:'Imagery © Sat Example'});
 assert.deepEqual(named,{street:{tiles:'https://tiles.example/{z}/{x}/{y}.png',attribution:'© Tiles Example, © OpenStreetMap contributors',link:null,maxZoom:19},
  satellite:{tiles:'https://sat.example/{z}/{y}/{x}.jpg',attribution:'Imagery © Sat Example',link:null,maxZoom:19}});
 // An address that is not https, lacks a place or a satellite layer without its attribution is left out.
 assert.equal(mapLayers({PLAN_BOARD_MAP_TILES:'http://tiles.example/{z}/{x}/{y}.png'}).street.tiles,'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
 assert.equal(mapLayers({PLAN_BOARD_MAP_TILES:'https://tiles.example/{z}/{x}.png'}).street.tiles,'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
 assert.equal(mapLayers({PLAN_BOARD_MAP_SATELLITE:'https://sat.example/{z}/{y}/{x}.jpg'}).satellite,null);
 // Another's tiles are credited as their terms ask, never as OpenStreetMap's alone: with no attribution of their own they are not drawn.
 assert.equal(mapLayers({PLAN_BOARD_MAP_TILES:'https://tiles.example/{z}/{x}/{y}.png'}).street.tiles,'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
 assert.equal(mapLayerOf({tiles:'javascript:{z}{x}{y}',attribution:'x'}),null);
 // A test's fake on this machine is plain http.
 assert.equal(mapLayers({PLAN_BOARD_MAP_TILES:'http://127.0.0.140:8648/{z}/{x}/{y}.png',PLAN_BOARD_MAP_ATTRIBUTION:'Fake'}).street.tiles,'http://127.0.0.140:8648/{z}/{x}/{y}.png');
});

test('the gate tells the Add-on the map\'s layers, and nothing but the gate\'s key makes it believe them (#1389)',()=>{
 assert.equal(cameThroughGate(gate(),key)?.map,null);
 const told=cameThroughGate(gate({'x-gtmworks-map':mapHeader({})}),key);
 assert.equal(told?.map?.street.tiles,'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
 assert.equal(told?.map?.satellite,null);
 // Whether places are searched, so the page offers the search only where there is one.
 assert.equal(told?.map?.search,true);
 assert.equal(cameThroughGate(gate({'x-gtmworks-map':mapHeader({PLAN_BOARD_MAP_SEARCH:'off'})}),key)?.map?.search,false);
 assert.equal(mapLayersOf('not json'),null);
 assert.equal(mapLayersOf(Buffer.from(JSON.stringify({street:{tiles:'data:{z}{x}{y}',attribution:'x'}})).toString('base64url')),null);
 assert.equal(cameThroughGate(gate({'x-gtmworks-gate':'b'.repeat(64),'x-gtmworks-map':mapHeader({})}),key),null);
 // A visitor reads the map's page module and draws its tiles, and searches no places.
 assert.ok(visitorPath.test('/page/map-view.js'));
 assert.ok(!visitorPath.test('/api/places'));
});

test('the place search is OpenStreetMap\'s Nominatim, another https address the install names, or off (#1389)',()=>{
 assert.equal(placeSearch({}),'https://nominatim.openstreetmap.org');
 assert.equal(placeSearch({PLAN_BOARD_MAP_SEARCH:'https://places.example/'}),'https://places.example');
 assert.equal(placeSearch({PLAN_BOARD_MAP_SEARCH:'off'}),null);
 assert.equal(placeSearch({PLAN_BOARD_MAP_SEARCH:'http://places.example'}),null);
 assert.equal(placeSearch({PLAN_BOARD_MAP_SEARCH:'http://127.0.0.140:8647'}),'http://127.0.0.140:8647');
});

test('a place is searched by its words or its point, in the person\'s language, named as the search says, kept a day and asked a second apart (#1389)',async()=>{
 forgetPlaces();
 /** @type {Array<{url:string,at:number,agent:string|null}>} */
 const asked=[];
 const fake=async(/** @type {string} */ url,/** @type {RequestInit} */ init)=>{
  asked.push({url,at:Date.now(),agent:new Headers(init.headers).get('user-agent')});
  if(url.includes('/reverse')) return Response.json({lat:'30.0444',lon:'31.2357',name:'',display_name:'Tahrir Square, Cairo, Egypt'});
  return Response.json([{lat:'30.0478',lon:'31.2336',name:'Egyptian Museum',display_name:'Egyptian Museum, Tahrir, Cairo, Egypt'},{lat:'x',lon:'1',name:'broken'}]);
 };
 const found=await searchPlaces('https://places.example',{q:'  egyptian   museum ',language:'ar'},/** @type {any} */(fake));
 assert.deepEqual(found,{places:[{name:'Egyptian Museum',address:'Egyptian Museum, Tahrir, Cairo, Egypt',lat:30.0478,lng:31.2336}]});
 assert.match(asked[0].url,/^https:\/\/places\.example\/search\?q=egyptian\+museum&format=jsonv2&limit=5&accept-language=ar$/);
 assert.match(String(asked[0].agent),/^gtmworks/);
 // Asked again, it is the answer kept: the search is not asked.
 assert.deepEqual(await searchPlaces('https://places.example',{q:'egyptian museum',language:'ar'},/** @type {any} */(fake)),found);
 assert.equal(asked.length,1);
 // A point is named by the search's address when it has no name; it waits a second after the last request.
 const at=await searchPlaces('https://places.example',{lat:'30.0444',lng:'31.2357',language:'en'},/** @type {any} */(fake));
 assert.deepEqual(at,{places:[{name:'Tahrir Square',address:'Tahrir Square, Cairo, Egypt',lat:30.0444,lng:31.2357}]});
 assert.ok(asked[1].at-asked[0].at>=1000,`asked ${asked[1].at-asked[0].at} ms apart`);
 // Nothing usable asked, or a search that does not answer well, is no answer.
 assert.equal(await searchPlaces('https://places.example',{q:' ',language:'en'},/** @type {any} */(fake)),null);
 assert.equal(await searchPlaces('https://places.example',{lat:'91',lng:'0',language:'en'},/** @type {any} */(fake)),null);
 assert.equal(await searchPlaces('https://places.example',{q:'down',language:'en'},/** @type {any} */(async()=>new Response('no',{status:503}))),null);
 forgetPlaces();
});

test('the same search asked twice at once asks the place search once, and requests stay a second apart however late their timers fire (#1389)',async()=>{
 forgetPlaces();
 /** @type {number[]} */
 const at=[];
 const fake=async()=>{ at.push(Date.now()); return Response.json([{lat:'1',lon:'2',name:'Somewhere'}]); };
 const [one,two]=await Promise.all([searchPlaces('https://places.example',{q:'same',language:'en'},/** @type {any} */(fake)),searchPlaces('https://places.example',{q:'same',language:'en'},/** @type {any} */(fake))]);
 assert.deepEqual(one,two);
 assert.equal(at.length,1);
 // Two more, with the event loop held past both their turns: still a second apart.
 const both=Promise.all([searchPlaces('https://places.example',{q:'first',language:'en'},/** @type {any} */(fake)),searchPlaces('https://places.example',{q:'second',language:'en'},/** @type {any} */(fake))]);
 const until=Date.now()+2500; while(Date.now()<until) { /* the event loop is held */ }
 await both;
 assert.equal(at.length,3);
 assert.ok(at[2]-at[1]>=1000,`asked ${at[2]-at[1]} ms apart`);
 forgetPlaces();
});

test('a place\'s point is a real one, and its name and address are trimmed (#1389)',()=>{
 // A point that is not there is none, not the place at 0, 0.
 assert.equal(placeFrom({lat:null,lon:null,name:'Museum'}),null);
 assert.equal(placeFrom({lat:'',lon:'1',name:'Museum'}),null);
 assert.deepEqual(placeFrom({lat:0,lon:'0',name:'Null Island'}),{name:'Null Island',address:'',lat:0,lng:0});
 assert.equal(placeFrom({lat:'95',lon:'0',name:'x'}),null);
 assert.equal(placeFrom({lat:'1',lon:'1',name:'',display_name:''}),null);
 assert.deepEqual(placeFrom({lat:'1',lon:'2',name:' A \n place ',display_name:'A place, Somewhere'}),{name:'A place',address:'A place, Somewhere',lat:1,lng:2});
});

test('a location is kept with its name, its address and its point, or refused (#1389)',()=>{
 assert.deepEqual(locationOf({name:' Egyptian Museum ',address:'Tahrir, Cairo',lat:30.0478,lng:31.2336}),{name:'Egyptian Museum',address:'Tahrir, Cairo',lat:30.0478,lng:31.2336});
 assert.deepEqual(locationOf({name:'Point',lat:0,lng:-180}),{name:'Point',address:'',lat:0,lng:-180});
 for(const wrong of [null,'x',{name:'',lat:1,lng:1},{name:'a',lat:91,lng:1},{name:'a',lat:1,lng:'1'},{name:'a'.repeat(201),lat:1,lng:1},{name:'a',address:'b'.repeat(501),lat:1,lng:1},{name:'a',lat:Number.NaN,lng:1}])
  assert.throws(()=>locationOf(wrong),{reason:'locationInvalid'},JSON.stringify(wrong));
});
