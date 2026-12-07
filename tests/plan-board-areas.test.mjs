import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { areaRoutes, areaStores } from '../addons/plan-board/areas.mjs';
import { assetsName } from '../addons/plan-board/assets.mjs';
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
 assert.ok(named.has('boards')&&named.has('drawer')&&named.has('migrate'),[...named.keys()].join(' '));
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
  writeFileSync(join(copy,'messages/demo-area.ar.json'),JSON.stringify({demoAreaTitle:'مساحة تجريبية'}));
  writeFileSync(join(copy,'public/page/demo-area.js'),'export const start=()=>{};\n');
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
   const ask=(/** @type {string} */ path,language='en')=>fetch(`http://127.0.0.1:${port}${path}`,{headers:{'x-gtmworks-gate':key,'x-gtmworks-person':person,'x-gtmworks-company':company,
    'x-gtmworks-role':'contributor','x-gtmworks-language':language,'x-gtmworks-theme':'device','x-forwarded-prefix':'/c/rs-learning/plan/addon'}});
   const answered=await ask('/api/demo-area');
   assert.equal(answered.status,200);
   assert.deepEqual(await answered.json(),{hello:person});
   for(const [language,said] of [['en','A demo area'],['ar','مساحة تجريبية']]) {
    const home=await (await ask('/',language)).text();
    assert.ok(home.includes(said),`${language}: the area's words are on the page`);
    assert.ok(home.includes(`<link rel="stylesheet" href="${assetsPath}/demo-area.css">`),`${language}: the area's look is linked`);
    assert.ok(home.includes(`<script type="module" src="${assetsPath}/app.js">`),`${language}: the page's script is linked under the files' name`);
   }
   const script=await ask('/page/demo-area.js');
   assert.equal(script.status,200);
   assert.match(script.headers.get('content-type')??'',/javascript/);
   assert.equal(script.headers.get('cache-control'),'no-store','a file at its own address is asked for each time');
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
