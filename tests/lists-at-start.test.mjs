import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { engineRecord, engineServing } from './engine-records.mjs';

// #4510: a web process reads the sidebar's lists as it starts (lib/lists-at-start.ts), so the first page after an update asks
// the Engine for none of them. Next's own resolution, for the modules a page imports without `.ts`.
const root=pathToFileURL(`${process.cwd()}/`);
const file=(/** @type {URL} */ url)=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {readLists}=await import('../lib/lists-at-start.ts');
const {listBegan,noteSession,sessionFor}=await import('../lib/conversation-list.ts');
const {heldWords,refreshWords}=await import('../lib/session-words.ts');
const {measuredRead}=await import('../lib/settings-part-kept.mjs');

const said=(/** @type {string} */ role,/** @type {string} */ content,/** @type {number} */ timestamp)=>({id:timestamp,role,content,timestamp,...(role==='assistant'?{finish_reason:'stop'}:{})});
// What the start may read: the Companies and their Agents' profiles, and nothing of a person's.
const database=(/** @type {string} */ company,/** @type {{agent:string,profile:string}[]} */ agents)=>{
 const read=/** @type {string[]} */([]);
 const rows={companies:[{id:company}],hermes_agents:agents.map(({agent,profile})=>({id:agent,profile,company_id:company}))};
 return {read,from:(/** @type {string} */ table)=>{
  read.push(table);
  const query=/** @type {any} */({});
  for(const step of ['select','eq','order','range','not','is','in','limit']) query[step]=()=>query;
  query.then=(/** @type {(value:unknown)=>unknown} */ done)=>done(table in rows?{data:/** @type {any} */(rows)[table],error:null}:{data:null,error:{message:`${table} is not the start's to read`}});
  return query;
 },rpc:async(/** @type {string} */ name)=>name==='company_app_agents'?{data:agents.map(row=>({...row,name:row.profile})),error:null}:{data:null,error:{message:'none'}}};
};
/** The Companies this file made an Engine's record for. @type {string[]} */
const placed=[];
/** @param {string} company */
async function place(company) {
 const fake=await engineServing(company); placed.push(company);
 const agents=['ads','seo'].map(name=>({agent:randomUUID(),profile:`${company.slice(0,8)}-${name}`}));
 for(const {profile} of agents) {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  for(const name of ['one','two']) fake.settings.sessions.set(`${profile}-${name}`,{profile,messages:[said('user',`Opening of ${name}`,1000),said('assistant',`Which plan for ${name}?`,1001)]});
 }
 const asked=()=>fake.settings.managementRequests.splice(0).map(request=>String(request.path).split('?')[0].split('/').pop()).filter(name=>name?.startsWith('session-')).sort();
 return {fake,agents,asked,db:/** @type {any} */(database(company,agents))};
}

test('the start reads each Agent\'s sessions and last words once, and the first page then asks the Engine for none of them',async()=>{
 const company=randomUUID(); const {fake,agents,asked,db}=await place(company);
 try {
  asked();
  assert.deepEqual(await readLists(db),[]);
  assert.deepEqual(asked(),['session-list','session-list','session-words','session-words']);
  assert.deepEqual([...new Set(db.read)].sort(),['companies','hermes_agents'],'no person\'s rows are read');
  for(const {agent,profile} of agents) {
   const held=await sessionFor(db,company,agent,`${profile}-one`);
   assert.equal(held?.preview,'Opening of one');
   const chat={id:randomUUID(),session:`${profile}-one`,profile,moved:`${new Date(held?.at??0).toISOString()} ${held?.messages}`};
   await refreshWords(company,[chat],listBegan);
   assert.deepEqual(heldWords(company,chat),{asks:true,words:'Which plan for one?'});
  }
  assert.deepEqual(asked(),[],'a first page draws from what the start read');
 } finally { await fake.close(); }
});

test('a session the start did not list is asked for, and what was renamed since the start is drawn so',async()=>{
 const company=randomUUID(); const {fake,agents:[{agent,profile}],asked,db}=await place(company);
 try {
  await readLists(db); asked();
  noteSession(company,profile,`${profile}-two`,{title:'Spring ads'});
  assert.equal((await sessionFor(db,company,agent,`${profile}-two`))?.title,'Spring ads');
  assert.deepEqual(asked(),[]);
  fake.settings.sessions.set(`${profile}-new`,{profile,messages:[said('user','Written since',2000)]});
  assert.equal((await sessionFor(db,company,agent,`${profile}-new`))?.preview,'Written since');
  assert.deepEqual(asked(),['session-list']);
  // That read found something written: of the rest of the Agent's list nothing is held any more, as before.
  await sessionFor(db,company,agent,`${profile}-one`);
  assert.deepEqual(asked(),['session-list']);
 } finally { await fake.close(); }
});

test('a Company whose Engine does not answer is named, so the start asks again, and one read by a page meanwhile is not',async()=>{
 const company=randomUUID(); const {fake,agents,asked,db}=await place(company);
 const gone=randomUUID();
 try {
  assert.deepEqual(await readLists(db,[gone]),[gone],'no Engine of its own yet');
  for(const {agent,profile} of agents) await sessionFor(db,company,agent,`${profile}-one`);
  asked();
  assert.deepEqual(await readLists(db,[company]),[]);
  assert.deepEqual(asked(),[]);
 } finally { await fake.close(); }
});

// #5517: the list is every reader's, so a browser that left the Settings part whose read began it (the part asked again as a
// chat's first message landed) does not end it: it was held as an Engine that failed, and the chat was missing for 15 s.
test('a list a left Settings read began is read to its end, and the next reader finds a chat just started in it',async()=>{
 const company=randomUUID(); const {fake,agents:[{agent,profile}],asked,db}=await place(company);
 try {
  await sessionFor(db,company,agent,`${profile}-one`);
  fake.settings.sessions.set(`${profile}-new`,{profile,messages:[said('user','First words',2000)]});
  asked();
  const left=new AbortController(); left.abort();
  await measuredRead(()=>sessionFor(db,company,agent,`${profile}-new`),{signal:left.signal});
  assert.equal((await sessionFor(db,company,agent,`${profile}-new`))?.preview,'First words');
  assert.deepEqual(asked(),['session-list'],'one read, which both share');
 } finally { await fake.close(); }
});

// #5321: a page process (GTMWORKS_WEB_ROLE=page) opens nothing at its start, so it reads the lists as it takes over. The
// start is the app's own (instrumentation.ts), and the takeover its own question (lib/takeover.mjs), asked of a stand-in
// for the process that holds. Every request of the database is counted, and the Engine's by the fake itself.
/** @param {'owner'|'page'} role @param {(at:{fake:any,agents:{agent:string,profile:string}[],tables:string[],lists:()=>string[],heard:()=>number})=>Promise<void>} work */
async function started(role,work) {
 for(const gone of placed.splice(0)) engineRecord(gone,null);
 const company=randomUUID(); const {fake,agents}=await place(company);
 /** @type {Map<string,unknown>} */(/** @type {any} */(globalThis)[Symbol.for('gtmworks.sessionLists')]).clear();
 const before={role:process.env.GTMWORKS_WEB_ROLE,runtime:process.env.NEXT_RUNTIME,fetch:globalThis.fetch};
 const tables=/** @type {string[]} */([]);
 globalThis.fetch=async(input,init)=>{
  const url=new URL(input instanceof Request?input.url:String(input));
  if(url.origin!==process.env.NEXT_PUBLIC_SUPABASE_URL) return before.fetch(input,init);
  tables.push(url.pathname.split('/').pop()??'');
  if(url.pathname==='/rest/v1/hermes_agents') return Response.json(url.searchParams.get('company_id')===`eq.${company}`?agents.map(({profile})=>({profile})):[]);
  return before.fetch(input,init);
 };
 try {
  process.env.NEXT_RUNTIME='nodejs'; process.env.GTMWORKS_WEB_ROLE=role;
  fake.settings.managementRequests.splice(0);
  await (await import('../instrumentation.ts')).register();
  const lists=()=>fake.settings.managementRequests.map((/** @type {any} */ request)=>String(request.path).split('?')[0].split('/').pop()).filter((/** @type {string} */ name)=>name==='session-list');
  await work({fake,agents,tables,lists,heard:()=>fake.settings.managementRequests.length+fake.settings.chat.heard.length});
 } finally {
  globalThis.fetch=before.fetch;
  for(const [name,value] of [['GTMWORKS_WEB_ROLE',before.role],['NEXT_RUNTIME',before.runtime]]) if(value===undefined) delete process.env[/** @type {string} */(name)]; else process.env[/** @type {string} */(name)]=value;
  await fake.close();
 }
}
const waits=(/** @type {number} */ ms)=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(/** @type {()=>boolean} */ check,/** @type {string} */ what) { for(const ends=Date.now()+8000;!check();await waits(10)) if(Date.now()>ends) assert.fail(`waited for ${what}`); }

test('a page process asks the database and the Engine for nothing as it starts, and reads the lists once as it takes over',async()=>{
 await started('page',async({agents,tables,lists,heard})=>{
  await waits(500);
  assert.deepEqual([tables,heard()],[[],0],'its start asks for nothing');
  const {createServer}=await import('node:http');
  const {holdingAnswer}=await import('../lib/takeover.mjs');
  const {giveTurns,packRecord,recordFormat}=await import('../lib/engine/turns/handover.mjs');
  const {giveScreens}=await import('../lib/screen-stream.mjs');
  const {ownerKey}=await import('../lib/open-turns-read.mjs');
  // The process that holds, with nothing under way: it refuses the first takeover, and gives at the second.
  const asked=/** @type {string[]} */([]); let refuses=true;
  const record={format:recordFormat,turns:await giveTurns(),answers:{},screens:giveScreens()};
  const holder=createServer(async(request,response)=>{
   let raw=''; for await(const part of request) raw+=part;
   const {ask}=JSON.parse(raw); asked.push(ask);
   response.writeHead(ask==='give'&&refuses?403:200).end(packRecord(ask==='warm'?{format:recordFormat,sessions:[]}:ask==='give'?record:{state:'given'}));
  });
  await new Promise(resolve=>holder.listen(0,'127.0.0.1',()=>resolve(undefined)));
  try {
   const from=`http://127.0.0.1:${/** @type {any} */(holder.address()).port}`;
   const take=async()=>JSON.parse((await holdingAnswer(await ownerKey(),async()=>({ask:'take',from,me:'http://127.0.0.1:1'}))).text).outcome;
   assert.equal(await take(),'refused');
   await until(()=>lists().length===agents.length,'each Agent\'s list');
   refuses=false;
   assert.equal(await take(),'took');
   assert.deepEqual(asked,['warm','give','warm','give','took']);
   await waits(300);
   assert.equal(lists().length,agents.length,'each Agent\'s list is read once');
   assert.equal(tables.filter(table=>table==='hermes_agents').length,1,'the reader runs once, whatever was tried before');
  } finally { holder.close(); }
 });
});

test('an owner reads the lists as it starts',async()=>{
 await started('owner',async({agents,lists})=>{ await until(()=>lists().length===agents.length,'each Agent\'s list'); });
});

test('a reader that fails, or none, never fails the takeover',async()=>{
 const {readListsAtTakeover}=await import('../lib/takeover.mjs');
 const slot=Symbol.for('gtmworks.listsAtTakeover'), held=/** @type {any} */(globalThis);
 const errors=console.error; const said=/** @type {any[]} */([]); console.error=(...words)=>{ said.push(words); };
 try {
  held[slot]=()=>{ throw new Error('no reader'); };
  readListsAtTakeover();
  assert.equal(said.length,1);
  readListsAtTakeover();
  assert.equal(said.length,1,'it was let go of');
 } finally { console.error=errors; }
});
