import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { engineServing } from './engine-records.mjs';

// A screen's route asked as a person asks it (#5781, docs/agents/screen-reads.md): the app's own modules, from the route to
// the Role, over a database of rows that answers as the signed-in person's own (another Company's rows are never theirs) and
// a fake Engine. Only the browser's cookie and the client that carries it are replaced.
const root=pathToFileURL(`${process.cwd()}/`), isFile=(/** @type {URL} */ url)=>existsSync(url)&&statSync(url).isFile();
const played=(/** @type {string} */ source)=>({url:`data:text/javascript,${encodeURIComponent(source)}`,shortCircuit:true});
const ssr=import.meta.resolve('@supabase/ssr');
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return played('export {};');
 // The cookie's own helpers stay the package's, which this module names by its file.
 if(specifier==='@supabase/ssr') return played(`export * from ${JSON.stringify(ssr)}; export const createServerClient=()=>globalThis.__screen.client();`);
 if(specifier==='next/headers') return played('export const cookies=async()=>({getAll:()=>[],get() {},set() {}}); export const headers=async()=>new Headers();');
 if(/^next\/(server|navigation)$/.test(specifier)) return next(`${specifier}.js`,context);
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(isFile(url)) return {url:url.href,shortCircuit:true,...(url.href.endsWith('.json')?{importAttributes:{type:'json'}}:{})}; }
 return next(specifier,context);
}});
const {NextRequest}=await import('next/server');
const {authorizationServerUrl}=await import('../lib/outside-assistant.mjs');
const {routePermissions}=await import('../lib/route-permissions.mjs');

/** @typedef {Record<string,any>} Row */
const part=(/** @type {object} */ value)=>Buffer.from(JSON.stringify(value)).toString('base64url');
// The columns a read names, as the database answers no other: `*` or none is every one. An embedded row is answered under
// its alias, else its table's name, whatever relationship it names (`requester:people!a_key(name)`).
/** @param {Row} row @param {string} [columns] @returns {Row} */
const chosen=(row,columns)=>!columns||columns.includes('*')?row:Object.fromEntries((columns.match(/[^,(]+(?:\([^)]*\))?/g)??[]).flatMap(column=>{
 const [,alias,table,inner]=/^\s*(?:(\w+):)?(\w+)(?:!\w+)*(?:\((.*)\))?\s*$/s.exec(column)??assert.fail(`a column this helper cannot read: ${column}`), name=alias??table; if(!(name in row)) return [];
 return [[name,inner&&row[name]?chosen(row[name],inner):row[name]]];
}));
/** A column's value, or a key's inside one (`details->>part`). @param {Row} row @param {string} column */
const valueOf=(row,column)=>{ const [name,key]=column.split('->>'); return key?row[name]?.[key]:row[name]; };
const tokenOf=(/** @type {string} */ person)=>`${part({alg:'HS256'})}.${part({sub:person,session_id:randomUUID(),aud:'authenticated',role:'authenticated',iss:authorizationServerUrl(),exp:Date.now()/1000+600})}.signature`;

/** One Company with a person of each Role, one who left, one of another Company alone, and a Guest, who is a Member of none; a main Agent on its Engine. */
export async function companyAsked() {
 const company=randomUUID(), elsewhere=randomUUID(), agent=randomUUID(), profile=`main-${company.slice(0,8)}`;
 const people=/** @type {Record<string,string>} */(Object.fromEntries(['owner','manager','contributor','viewer','left','stranger','guest'].map(who=>[who,randomUUID()])));
 const names=/** @type {Record<string,string>} */({owner:'Nour Adel',manager:'Sam Reed',contributor:'Lina Park',viewer:'Omid Vale',left:'Tess Moor',stranger:'Ivo Lund',guest:'Pia Holt'});
 const engine=await engineServing(company);
 engine.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:engine.settings.key,config:{},credentials:{}});
 const member=(/** @type {string} */ who,/** @type {string} */ at,/** @type {string} */ role)=>({company_id:at,person_id:people[who],role,removed_at:null,people:{id:people[who],name:names[who],photo:who==='owner'?'photos/nour.png':null}});
 const rows=/** @type {Record<string,Row[]>} */({
  companies:[{id:company,slug:'saltmarsh',name:'Saltmarsh',work_mode:null,logo:null},{id:elsewhere,slug:'elsewhere',name:'Elsewhere',work_mode:null,logo:null}],
  members:[...['owner','manager','contributor','viewer'].map(role=>member(role,company,role)),member('stranger',elsewhere,'owner')],
  people:Object.entries(people).map(([who,id])=>({id,name:names[who],photo:null,username:null,reduce_motion:false,show_suggestions:true})),
  hermes_agents:[{id:agent,company_id:company,connection_id:randomUUID(),name:'Mira',is_default:true,requested_by:null,requester_opened_at:null,created_at:'2026-01-01T09:00:00.000Z'}],
  conversations:[],agent_looks:[],company_log:[],company_knowledge_edits:[],numbers_layouts:[],waiting_items:[],
 });
 /** The Agents the reader is shown, by their Engine profile. */ const shown=[{agent,name:'Mira',connection:null,profile,main:true,own:false}];
 /** What a database function answers the reader; one not named here is not there. @type {Record<string,(given:any,person:string|null)=>unknown>} */ const functions={};
 /** The Company's Add-ons that are on. @type {string[]} */ const addons=[];
 /** The tables and functions that do not answer; `count <table>` is a table's count alone. @type {Set<string>} */ const down=new Set();
 /** What the database was asked, by name. @type {string[]} */ let asked=[];
 /** Who made the install, and each person's grants to Outside assistants. */ const install={owner:/** @type {string|null} */(null)}, grants=/** @type {Record<string,Row[]>} */({});
 const failed={data:null,error:{code:'57014',message:'timeout'},status:500};
 const client=(/** @type {string|null} */ person)=>{
  const of=(/** @type {string} */ at)=>rows.members.some(row=>row.company_id===at&&row.person_id===person);
  const answers=/** @type {typeof functions} */({
   session_person:()=>({id:person}),is_install_owner:()=>person!==null&&person===install.owner,touch_member_activity:()=>null,
   company_app_agents:({c})=>of(c)?shown:[],
   former_member_names:({c})=>c===company&&of(c)?[{person_id:people.left,name:names.left}]:[],
   addons_on:({c})=>of(c)?addons:[],
   removed_company:({target_slug})=>person===people.left&&target_slug==='saltmarsh'?'Saltmarsh':null,
   is_company_owner:({c})=>rows.members.some(row=>row.company_id===c&&row.person_id===person&&row.role==='owner'),
   conversation_can_write:({c})=>rows.members.some(row=>row.company_id===c&&row.person_id===person&&row.role!=='viewer'),
   // An Agent the reader does not see has no row, as the database answers it.
   agent_audience:({c,agent})=>of(c)&&rows.hermes_agents.some(row=>row.id===agent&&row.company_id===c)?[{others:true,everyone:true}]:[],
   company_engine_target:({c})=>of(c)?[{profile,profiles:[profile]}]:[],agent_face_states:()=>[],ready_role_looks:()=>[],company_key_profiles:()=>[{profile,kind:'space',agent:null,name:null}],
   ...functions,
  });
  return {
   auth:{getSession:async()=>({data:{session:person?{access_token:tokenOf(person)}:null}}),getUser:async()=>({data:{user:person?{id:person}:null}}),
    oauth:{listGrants:async()=>{ asked.push('listGrants'); return down.has('listGrants')?failed:{data:grants[person??'']??[],error:null}; }}},
   rpc:async(/** @type {string} */ name,/** @type {any} */ given)=>{ asked.push(name); return down.has(name)?failed:name in answers?{data:answers[name](given,person),error:null,status:200}:{data:null,error:{code:'PGRST202',message:name},status:404}; },
   from:(/** @type {string} */ table)=>{
    asked.push(table);
    let found=rows[table].filter(row=>table==='companies'?of(row.id):table==='people'?row.id!==people.left:'company_id' in row?of(row.company_id):row.person_id===person), one=false, most=Infinity;
    let columns=/** @type {string|undefined} */(undefined), head=false;
    const as=(/** @type {unknown} */ like,/** @type {string} */ value)=>typeof like==='number'?Number(value):value;
    const keep=(/** @type {(row:Row)=>boolean} */ held)=>{ found=found.filter(held); return query; };
    const query=/** @type {any} */({select:(/** @type {string} */ names,/** @type {{head?:boolean}} */ options)=>{ columns=names; head=options?.head===true; return query; },order:()=>query,
     not:(/** @type {string} */ column,/** @type {string} */ _is,/** @type {unknown} */ value)=>keep(row=>valueOf(row,column)!==value),
     eq:(/** @type {string} */ column,/** @type {unknown} */ value)=>keep(row=>valueOf(row,column)===value),
     gte:(/** @type {string} */ column,/** @type {string} */ value)=>keep(row=>row[column]>=value),lt:(/** @type {string} */ column,/** @type {string} */ value)=>keep(row=>row[column]<value),
     lte:(/** @type {string} */ column,/** @type {string} */ value)=>keep(row=>row[column]<=value),
     or:(/** @type {string} */ any)=>{
      const parts=any.match(/and\([^)]*\)|[^,]+/g)?.map(part=>part.replace(/^and\(|\)$/g,'').split(',').map(one=>/^(\w+)\.(lt|eq)\."?(.+?)"?$/.exec(one)??assert.fail(one)))??[];
      return keep(row=>parts.some(all=>all.every(([,column,op,value])=>op==='lt'?row[column]<as(row[column],value):row[column]===as(row[column],value))));
     },
     limit:(/** @type {number} */ count)=>{ most=count; return query; },maybeSingle:()=>query.single(),is:(/** @type {string} */ column,/** @type {unknown} */ value)=>query.eq(column,value),
     in:(/** @type {string} */ column,/** @type {unknown[]} */ values)=>keep(row=>values.includes(row[column])),
     range:(/** @type {number} */ from,/** @type {number} */ to)=>{ found=found.slice(from,to+1); return query; },single:()=>{ one=true; return query; },
     then:(/** @type {(answer:unknown)=>unknown} */ done)=>Promise.resolve(down.has(table)||head&&down.has(`count ${table}`)?failed:{data:head?null:one?found[0]?chosen(found[0],columns):null:found.slice(0,most).map(row=>chosen(row,columns)),count:found.length,error:null,status:200}).then(done)});
    return query;
   },
  };
 };
 /** @param {string|null} who @param {()=>Promise<any>} work */
 const as=async(who,work)=>{ asked=[]; const person=who&&people[who]; /** @type {any} */(globalThis).__screen={client:()=>client(person)}; return work(); };
 /** One more Agent every reader is shown, on an Engine profile of its own, where its Routines are; `at` is that profile's door. @param {string} name */
 const ownAgent=name=>{
  const id=randomUUID(), own=`ag-${id.replaceAll('-','')}`;
  engine.settings.profiles.set(own,{soul:'',provider:'auto',model:'',key:engine.settings.key,config:{},credentials:{}});
  shown.push({agent:id,name,connection:null,profile:own,main:false,own:true});
  rows.hermes_agents.push({id,company_id:company,connection_id:randomUUID(),name,is_default:false,requested_by:null,requester_opened_at:null});
  return {agent:id,profile:own,at:/** @type {any} */({address:engine.address,managementAddress:engine.managementAddress,profile:own,key:engine.settings.key})};
 };
 return {company,agent,profile,people,rows,addons,functions,install,grants,ownAgent,down,engine,as,asked:()=>asked,
  /** The route's answer to `who`, signed out when null. @param {(request:any)=>Promise<Response>} route @param {string|null} who @param {string} query */
  ask:(route,who,query)=>as(who,async()=>{ const answer=await route(new NextRequest(`http://app.test/api/screens/asked${query}`)); return {status:answer.status,cache:answer.headers.get('cache-control'),body:await answer.json()}; }),
 };
}

/** The proofs every screen's read owes at its route (docs/agents/screen-reads.md, step 7).
 * @param {Awaited<ReturnType<typeof companyAsked>>} place
 * @param {{screen:string,GET:(request:any)=>Promise<Response>,query:string,back:string,reads:(()=>Promise<unknown>)[],unread?:string[]}} proof `query`: the
 * address asked, after its Company's slug; `back`: where signing in returns to; `reads`: the read itself, for each address whose data differs;
 * `unread`: what else of the database fails the whole screen. */
export function provesScreen(place,{screen,GET,query,back,reads,unread=[]}) {
 const ask=(/** @type {string|null} */ who,slug='saltmarsh')=>place.ask(GET,who,`?slug=${slug}${query}`), said=(/** @type {unknown} */ body)=>({status:200,cache:'no-store',body});
 test(`${screen}: its route is in the permission table`,()=>assert.deepEqual(/** @type {Record<string,unknown>} */(routePermissions)[`app/api/screens/${screen}/route.ts`],{GET:'public'}));
 test(`${screen}: each Role is answered the screen, as itself`,async()=>{
  for(const role of ['owner','manager','contributor','viewer']) { const {status,cache,body}=await ask(role); assert.deepEqual([status,cache,body.kind,body.person],[200,'no-store','screen',place.people[role]],role); }
 });
 test(`${screen}: a signed-out reader is sent to sign in, with the way back`,async()=>assert.deepEqual(await ask(null),said({kind:'go',to:`/sign-in?next=${encodeURIComponent(back)}`})));
 test(`${screen}: a removed Member is sent where they are told so`,async()=>assert.deepEqual(await ask('left'),said({kind:'go',to:'/no-company?removed=Saltmarsh'})));
 test(`${screen}: a person of another Company, and an address of none, is "not found"`,async()=>{ for(const slug of ['saltmarsh','nowhere','']) assert.deepEqual(await ask('stranger',slug),said({kind:'missing'}),slug); });
 test(`${screen}: a read that failed is 503, and never signed out or "not found"`,async t=>{
  t.mock.method(console,'error',()=>{});
  for(const name of ['session_person','companies','members',...unread]) {
   place.down.add(name);
   try { assert.deepEqual(await ask('owner'),{status:503,cache:'no-store',body:{error:'screenUnread'}},name); } finally { place.down.delete(name); }
  }
 });
 test(`${screen}: every value of the read is one JSON carries unchanged`,async()=>{
  for(const who of ['owner','manager','contributor','viewer','left','stranger',null]) for(const [at,read] of reads.entries()) { const given=await place.as(who,read); assert.deepStrictEqual(JSON.parse(JSON.stringify(given)),given,`${who} ${at}`); }
 });
}
