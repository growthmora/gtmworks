import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { engineServing } from './engine-records.mjs';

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
/** @param {string} company */
async function place(company) {
 const fake=await engineServing(company);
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
