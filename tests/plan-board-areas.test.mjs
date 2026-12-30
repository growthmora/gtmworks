import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { areaRoutes, areaStores, pageAreas, pageAreasModule, startMoments } from '../addons/plan-board/areas.mjs';
import { assetsName } from '../addons/plan-board/assets.mjs';
import { visitorPath } from '../addons/plan-board/contract.mjs';
import { id } from '../addons/plan-board/routes/requests.mjs';

// A Plan board feature is files of its own (#1821): its routes, its store, its words, its page module and its look are
// found by their folders (addons/plan-board/areas.mjs, messages.mjs), so a pull request that adds one edits none of the
// files every other one edits, and one's merge leaves the others without a conflict.
const root='addons/plan-board';
const sample='0a1b2c3d-4e5f-4061-8273-8495a6b7c8d9';

// A number's id, as a notification's (#1377).
const number='(\\d{1,18})';

/** The path a route's pattern answers, made of its own words and an id wherever it names one; null when it is more than that. @param {RegExp} pattern */
function pathOf(pattern) {
 const source=pattern.source;
 if(!source.startsWith('^')||!source.endsWith('$')) return null;
 const path=source.slice(1,-1).split(id).join(sample).split(number).join('1234').replace(/\\([/.-])/g,'$1');
 return /^[a-z0-9/.-]+$/i.test(path)?path:null;
}

test('each route of an area is its own words and ids, and no path is answered by two routes, so the order areas are found in changes nothing (#1821)',async()=>{
 const areas=await areaRoutes();
 assert.ok(areas.length>20,`${areas.length} areas' routes`);
 const routes=areas.flatMap(area=>area.value.map(route=>({file:area.file,method:route[0],pattern:route[1]})));
 for(const route of routes) assert.ok(pathOf(route.pattern),`${route.file}: ${route.method} ${route.pattern} is more than words and ids`);
 for(const route of routes) {
  const path=/** @type {string} */(pathOf(route.pattern));
  const answering=routes.filter(other=>other.method===route.method&&other.pattern.test(path)).map(other=>`${other.file} ${other.pattern}`);
  assert.deepEqual(answering,[`${route.file} ${route.pattern}`],`${route.method} ${path}`);
 }
});

test('no two areas of the store name one method, so the order they are put together in changes nothing (#1821)',async()=>{
 const stores=await areaStores();
 assert.ok(stores.length>20,`${stores.length} areas' stores`);
 const frame={inCompany:async()=>{},pool:{end:async()=>{}},watchers:new Map()};
 /** @type {Map<string,string>} */
 const named=new Map();
 for(const store of stores) for(const method of Object.keys(store.value(frame))) {
  assert.ok(!named.has(method),`${method} is in both ${named.get(method)} and ${store.file}`);
  named.set(method,store.file);
 }
 assert.ok(named.has('boards')&&named.has('settings')&&named.has('migrate'),[...named.keys()].join(' '));
});

test('a new area of the Plan board is added by its own files alone: its route answers, its store method is there, its words, page module and look reach the page (#1821)',async()=>{
 // The copy stays under the checkout, so it finds the packages the Add-on's own modules find.
 mkdirSync('node_modules/.cache',{recursive:true});
 const copy=mkdtempSync(resolve('node_modules/.cache/plan-board-area-'));
 try {
  cpSync(root,copy,{recursive:true,filter:from=>!from.split('/').includes('node_modules')});
  // The demo area: new files only. No file of the Add-on is edited.
  writeFileSync(join(copy,'routes/demo-area.mjs'),"export const demoAreaRoutes=[['GET',/^\\/api\\/demo-area$/,async(store,by)=>[200,await store.demoHello(by)]]];\n");
  writeFileSync(join(copy,'store/demo-area.mjs'),"export const demoAreaStore=()=>({demoHello:async by=>({hello:by.person})});\n");
  writeFileSync(join(copy,'messages/demo-area.en.json'),JSON.stringify({demoAreaTitle:'A demo area'}));
  writeFileSync(join(copy,'public/page/demo-area.js'),"export const starts = { when: 'board' };\nexport const start=()=>{};\n");
  writeFileSync(join(copy,'public/demo-area.css'),'.demo-area { color: inherit; }\n');

  const {boardStore}=await import(pathToFileURL(join(copy,'db.mjs')).href);
  const store=boardStore('postgres://nobody@127.0.0.1:1/nothing');
  try { assert.equal(typeof store.demoHello,'function'); assert.equal(typeof store.boards,'function'); } finally { await store.end(); }

  const {planBoardServer}=await import(pathToFileURL(join(copy,'app.mjs')).href);
  // The page links its files under a name made from all of them (#1887): the new area's files make a new one.
  const {assetsPath}=await import(pathToFileURL(join(copy,'assets.mjs')).href);
  assert.match(assetsPath,/^assets\/[0-9a-f]{16}$/);
  assert.notEqual(assetsPath,`assets/${assetsName}`,'a new file names the files anew');
  const key=randomBytes(32).toString('hex');
  const person='20000000-0000-0000-0000-000000000004', company='10000000-0000-0000-0000-000000000001';
  const server=planBoardServer({key,store:{boards:async()=>[],board:async()=>null,make:async()=>{ throw new Error('none'); },demoHello:async(/** @type {{person:string}} */ by)=>({hello:by.person})}});
  await new Promise(done=>server.listen(0,'127.0.0.1',()=>done(undefined)));
  try {
   const port=/** @type {import('node:net').AddressInfo} */(server.address()).port;
   const ask=(/** @type {string} */ path)=>fetch(`http://127.0.0.1:${port}${path}`,{headers:{'x-gtmworks-gate':key,'x-gtmworks-person':person,'x-gtmworks-company':company,
    'x-gtmworks-role':'contributor','x-forwarded-prefix':'/c/pq-learning/plan/addon'}});
   const answered=await ask('/api/demo-area');
   assert.equal(answered.status,200);
   assert.deepEqual(await answered.json(),{hello:person});
   const home=await (await ask('/')).text();
   assert.ok(home.includes('A demo area'),'the area\'s words are on the page');
   // The page's one stylesheet (#2801) holds the area's look, joined in after the board's own.
   const sheet=/<link rel="stylesheet" href="([^"]+)">/.exec(home)?.[1]??'';
   assert.ok(sheet.startsWith(`${assetsPath}/sheets`),'the page links its one stylesheet');
   assert.ok((await (await ask(`/${sheet}`)).text()).includes('/* demo-area.css */\n.demo-area { color: inherit; }'),'the area\'s look is in the page\'s stylesheet');
   assert.ok(home.includes(`<script type="module" src="${assetsPath}/built/home.js">`),'the page\'s one script is linked under the files\' name');
   const script=await ask('/page/demo-area.js');
   assert.equal(script.status,200);
   assert.match(script.headers.get('content-type')??'',/javascript/);
   assert.equal(script.headers.get('cache-control'),'no-store','a file at its own address is asked for each time');
   // Its page module is an area of a board's page, read and started with the board's own parts, before the board menu (#1829).
   const areas=await (await ask('/page/areas.js')).text();
   // And the board's page runs it: its bundle's board chunk holds it (#3452).
   assert.ok((await (await ask(`/${assetsPath}/built/board.js`)).text()).includes('// page/demo-area.js\n'),'the board\'s chunk holds the new area');
   assert.ok(areas.includes("from './demo-area.js'")&&areas.indexOf("'./demo-area.js'")<areas.indexOf("'./board-menu.js'"),areas);
   const look=await ask(`/${assetsPath}/demo-area.css`);
   assert.equal(look.status,200);
   assert.match(look.headers.get('content-type')??'',/text\/css/);
   assert.equal(look.headers.get('cache-control'),'private, max-age=31536000, immutable','a file under the files\' name is kept');
   assert.equal(await look.text(),'.demo-area { color: inherit; }\n');
   assert.equal((await ask(`/assets/${assetsName}/demo-area.css`)).status,404,'under another release\'s name, nothing');
   assert.equal((await ask(`/${assetsPath}/nothing.css`)).status,404);
  } finally { server.closeAllConnections(); server.close(); }
 } finally { rmSync(copy,{recursive:true,force:true}); }
});

const page=`${root}/public/page`;
/** A page module's source. @param {string} name */
const source=name=>readFileSync(`${page}/${name}.js`,'utf8');

/** The areas page/areas.js imports, in its order. */
const imported=()=>[...pageAreasModule().matchAll(/^import \* as area\d+ from '\.\/([a-z-]+)\.js';$/gm)].map(found=>found[1]);

test('every page module with a start is an area of a board\'s page, which page/areas.js imports, and page/start.js names none of them (#1829)',()=>{
 const starting=readdirSync(page).filter(file=>/^export (?:async )?(?:function start\(|const start = )/m.test(readFileSync(`${page}/${file}`,'utf8'))).map(file=>file.slice(0,-3));
 assert.ok(starting.length>10,starting.join(' '));
 const areas=pageAreas().map(area=>area.name);
 for(const name of starting) assert.ok(areas.includes(name),`page/${name}.js has a start and says no \`starts\`, so a board's page never starts it`);
 assert.deepEqual(imported(),areas,'page/areas.js imports every area, in the order they start');
 assert.ok(!readdirSync(page).includes('areas.js'),'page/areas.js is written by the Add-on, and no file of public/page/ takes its name');
 const start=source('start');
 assert.deepEqual([...start.matchAll(/^import .*$/gm)].map(found=>found[0]),["import { areas } from './areas.js';"],'page/start.js imports no area by name');
 for(const name of areas) assert.ok(!start.includes(`'./${name}.js'`),`page/start.js names ${name}`);
 assert.match(start,/^for \(const area of areas\) area\.start\?\.\(\);$/m,'page/start.js starts every area page/areas.js reads');
});

test('the board\'s page areas start in the order its parts need (#1829)',()=>{
 const order=imported(), at=(/** @type {string} */ name)=>{ const index=order.indexOf(name); assert.ok(index>=0,name); return index; };
 // An area that adds its panel to the board menu when it starts does so before the menu is first drawn; the board's
 // sharing buttons go among its tools before the menu's.
 const panelsAtStart=order.filter(name=>/^[ \t]+morePanels\.push\(|^export const start = \(\) => morePanels\.push\(/m.test(source(name)));
 // The board's Stickers panel (#2448) and Report abuse (#2450) are two more, and the schedule list's (#5556) another.
 assert.deepEqual([...panelsAtStart].sort(),['abuse-reports','automation','board-background','board-export','board-stickers','custom-fields','features','schedule']);
 for(const name of [...panelsAtStart,'sharing']) assert.ok(at(name)<at('board-menu'),`${name} before the board menu`);
 assert.ok(at('features')<at('custom-fields'),'Custom Fields\' item follows Board features\'');
 assert.ok(at('custom-fields')<at('automation'),'Automation\'s item follows Custom Fields\' (#1392)');
 // Templates, collections, the calendar link and Email-to-board (#1396) add theirs while they are read, in that order;
 // page/areas.js reads every area before page/start.js starts any.
 const panelsWhileRead=order.filter(name=>/^morePanels\.push\(/m.test(source(name)));
 // The content reviewer's panel (#5555) comes after them.
 assert.deepEqual(panelsWhileRead,['templates','collections','calendar','board-email','content']);
 // (Static imports, so the page's later script, app.js, still runs after every area has started.)
 assert.doesNotMatch(source('start'),/\bawait\b|import\(/,'page/start.js reads its areas by static imports alone');
 // Under the board's head: the templates' banner, then the filter's, then the closed board's, each put right after the
 // head when its area starts; the filter's button first among the board's tools, put there after the menu's.
 assert.ok(at('board-menu')<at('filter')&&at('filter')<at('templates'));
 assert.ok(at('filter')<at('bulk'),'the filter starts before the selection, as it always has');
 assert.equal(order.at(-1),'live','the live socket starts last');
 assert.deepEqual(startMoments,['board','menu-panels','menu','after-menu','last']);
});

test('a page area that says a moment that is not one, starts after no area or a later one, in a circle, or last beside the live socket, stops the page from being drawn (#1829)',()=>{
 mkdirSync('node_modules/.cache',{recursive:true});
 const copy=mkdtempSync(resolve('node_modules/.cache/plan-board-page-areas-'));
 try {
  mkdirSync(join(copy,'public/page'),{recursive:true});
  const areas=(/** @type {Record<string,string>} */ said)=>{
   rmSync(join(copy,'public/page'),{recursive:true,force:true}); mkdirSync(join(copy,'public/page'));
   for(const [name,starts] of Object.entries(said)) writeFileSync(join(copy,'public/page',`${name}.js`),`export const starts = ${starts};\nexport const start = () => {};\n`);
   return ()=>pageAreas(copy).map(area=>area.name);
  };
  assert.deepEqual(areas({b:"{ when: 'board' }",a:"{ when: 'menu' }",c:"{ when: 'board', after: ['d'] }",d:"{ when: 'board' }"})(),['b','d','c','a']);
  assert.throws(areas({a:"{ when: 'soon' }"}),/starts when 'soon'/);
  assert.throws(areas({a:"{ when: 'board', after: ['z'] }"}),/after z, which is no area/);
  assert.throws(areas({a:"{ when: 'board', after: ['b'] }",b:"{ when: 'last' }"}),/after b, which starts at a later moment/);
  assert.throws(areas({a:"{ when: 'board', after: ['b'] }",b:"{ when: 'board', after: ['a'] }"}),/in a circle: a, b/);
  assert.throws(areas({live:"{ when: 'last' }",zoo:"{ when: 'last' }"}),/page\/live\.js and page\/zoo\.js both start last/);
 } finally { rmSync(copy,{recursive:true,force:true}); }
});

test('a visitor is passed the page\'s own files by the rule they are served by, and no API route but a board\'s read, its Dashboard and its files (#1829, #1388)',async()=>{
 const own=[...readdirSync(`${root}/public`).filter(name=>/^[a-z-]+\.(?:css|js|mjs)$/.test(name)).map(name=>`/${name}`),
  ...readdirSync(`${root}/public/styles`).filter(name=>/^[a-z-]+\.css$/.test(name)).map(name=>`/styles/${name}`),
  ...readdirSync(page).map(name=>`/page/${name}`)];
 assert.ok(own.length>40,`${own.length} files`);
 for(const path of own) assert.ok(visitorPath.test(path),path);
 const routes=(await areaRoutes()).flatMap(area=>area.value.map(route=>/** @type {string} */(pathOf(route[1]))));
 assert.ok(routes.length>100,`${routes.length} routes`);
 const passed=[...new Set(routes.filter(path=>visitorPath.test(path)))].sort();
 assert.deepEqual(passed,[`/api/boards/${sample}`,`/api/boards/${sample}/dashboard`],'a visitor reaches a public board\'s read and its Dashboard (#1388) alone of the API\'s routes');
 assert.ok(visitorPath.test(`/api/files/${sample}`),'and its files');
 for(const path of ['/../app.css','/page/../app.mjs','/a/b.css','/page/a/b.js','/styles/a/b.css','/routes/boards.mjs','/store/frame.mjs','/migrations/0001.sql','/messages/board.en.json',
  '/.css','/a.b.css','/app.css/x','/app.json','/page/start.mjs','/stickers/a/b.svg',`/api/boards/${sample}/members`,`/api/boards/${sample}/export.csv`,'/api/me','/api/photos'])
  assert.ok(!visitorPath.test(path),path);
});

test('no script of the page asks which window made an element: one the page around the frame was handed first is no Element of the frame\'s (#5266)',()=>{
 const folder=join(root,'public');
 const scripts=readdirSync(folder,{recursive:true}).map(String).filter(file=>/\.m?js$/.test(file));
 assert.ok(scripts.length>20,`${scripts.length} scripts`);
 const asking=scripts.filter(file=>/\binstanceof\s+(?:\w+\.)*(?:(?:HTML|SVG)\w*|Element|Node|Text|Document|DocumentFragment|ShadowRoot|EventTarget)\b/.test(readFileSync(join(folder,file),'utf8')));
 assert.deepEqual(asking,[],'ask the element itself: within(target, selector) of page/shared.js');
});
