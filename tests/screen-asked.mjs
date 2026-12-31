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
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return played('export {};');
 if(specifier==='@supabase/ssr') return played('export const createServerClient=()=>globalThis.__screen.client();');
 if(specifier==='next/headers') return played('export const cookies=async()=>({getAll:()=>[],set() {}}); export const headers=async()=>new Headers();');
 if(/^next\/(server|navigation)$/.test(specifier)) return next(`${specifier}.js`,context);
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(isFile(url)) return {url:url.href,shortCircuit:true,...(url.href.endsWith('.json')?{importAttributes:{type:'json'}}:{})}; }
 return next(specifier,context);
}});
const {NextRequest}=await import('next/server');
const {authorizationServerUrl}=await import('../lib/outside-assistant.mjs');

/** @typedef {Record<string,any>} Row */
const part=(/** @type {object} */ value)=>Buffer.from(JSON.stringify(value)).toString('base64url');
const tokenOf=(/** @type {string} */ person)=>`${part({alg:'HS256'})}.${part({sub:person,session_id:randomUUID(),aud:'authenticated',role:'authenticated',iss:authorizationServerUrl(),exp:Date.now()/1000+600})}.signature`;

/** One Company with a person of each Role, one who left, and one of another Company alone; a main Agent on its Engine. */
export async function companyAsked() {
 const company=randomUUID(), elsewhere=randomUUID(), agent=randomUUID(), profile=`main-${company.slice(0,8)}`;
 const people=/** @type {Record<string,string>} */(Object.fromEntries(['owner','manager','contributor','viewer','left','stranger'].map(who=>[who,randomUUID()])));
 const names=/** @type {Record<string,string>} */({owner:'Nour Adel',manager:'Sam Reed',contributor:'Lina Park',viewer:'Omid Vale',left:'Tess Moor',stranger:'Ivo Lund'});
 const engine=await engineServing(company);
 engine.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:engine.settings.key,config:{},credentials:{}});
 const member=(/** @type {string} */ who,/** @type {string} */ at,/** @type {string} */ role)=>({company_id:at,person_id:people[who],role,removed_at:null,people:{id:people[who],name:names[who],photo:who==='owner'?'photos/nour.png':null}});
 const rows=/** @type {Record<string,Row[]>} */({
  companies:[{id:company,slug:'saltmarsh',name:'Saltmarsh',work_mode:null,logo:null},{id:elsewhere,slug:'elsewhere',name:'Elsewhere',work_mode:null,logo:null}],
  members:[...['owner','manager','contributor','viewer'].map(role=>member(role,company,role)),member('stranger',elsewhere,'owner')],
  people:Object.entries(people).map(([who,id])=>({id,name:names[who],photo:null,username:null,reduce_motion:false,show_suggestions:true})),
  hermes_agents:[{id:agent,company_id:company,connection_id:randomUUID(),name:'Mira',is_default:true,requested_by:null,requester_opened_at:null,created_at:'2026-01-01T09:00:00.000Z'}],
  conversations:[],company_log:[],
 });
 /** What a function answers in place of its own answer below, by its name. @type {Record<string,(given:any)=>unknown>} */ const told={};
 /** The Company's Add-ons that are on. @type {string[]} */ const addons=[];
 /** The tables and functions that do not answer. @type {Set<string>} */ const down=new Set();
 /** What the database was asked, by name. @type {string[]} */ let asked=[];
 const failed={data:null,error:{code:'57014',message:'timeout'},status:500};
 const client=(/** @type {string|null} */ person)=>{
  const of=(/** @type {string} */ at)=>rows.members.some(row=>row.company_id===at&&row.person_id===person);
  const answers=/** @type {Record<string,(given:any)=>unknown>} */({
   session_person:()=>({id:person}),is_install_owner:()=>false,touch_member_activity:()=>null,
   company_app_agents:({c})=>of(c)?[{agent,name:'Mira',connection:null,profile,main:true,own:false}]:[],
   former_member_names:({c})=>c===company&&of(c)?[{person_id:people.left,name:names.left}]:[],
   addons_on:({c})=>of(c)?addons:[],
   removed_company:({target_slug})=>person===people.left&&target_slug==='saltmarsh'?'Saltmarsh':null,
   is_company_owner:({c})=>rows.members.some(row=>row.company_id===c&&row.person_id===person&&row.role==='owner'),
   conversation_can_write:({c})=>rows.members.some(row=>row.company_id===c&&row.person_id===person&&row.role!=='viewer'),
   // An Agent the reader does not see has no row, as the database answers it.
   agent_audience:({c,agent})=>of(c)&&rows.hermes_agents.some(row=>row.id===agent&&row.company_id===c)?[{others:true,everyone:true}]:[],
   company_engine_target:({c})=>of(c)?[{profile,profiles:[profile]}]:[],agent_face_states:()=>[],ready_role_looks:()=>[],company_key_profiles:()=>[{profile,kind:'space',agent:null,name:null}],...told,
  });
  return {
   auth:{getSession:async()=>({data:{session:person?{access_token:tokenOf(person)}:null}}),getUser:async()=>({data:{user:person?{id:person}:null}})},
   rpc:async(/** @type {string} */ name,/** @type {any} */ given)=>{ asked.push(name); return down.has(name)?failed:name in answers?{data:answers[name](given),error:null,status:200}:{data:null,error:{code:'PGRST202',message:name},status:404}; },
   from:(/** @type {string} */ table)=>{
    asked.push(table);
    let found=rows[table].filter(row=>table==='companies'?of(row.id):table==='people'?row.id!==people.left:of(row.company_id)), one=false, head=false;
    const query=/** @type {any} */({select:(/** @type {string} */ _columns,/** @type {{head?:boolean}} */ given)=>{ head=given?.head===true; return query; },order:()=>query,or:()=>query,
     not:(/** @type {string} */ column)=>{ found=found.filter(row=>row[column]!==null); return query; },limit:(/** @type {number} */ most)=>query.range(0,most-1),maybeSingle:()=>query.single(),
     eq:(/** @type {string} */ column,/** @type {unknown} */ value)=>{ found=found.filter(row=>row[column]===value); return query; },is:(/** @type {string} */ column,/** @type {unknown} */ value)=>query.eq(column,value),
     in:(/** @type {string} */ column,/** @type {unknown[]} */ values)=>{ found=found.filter(row=>values.includes(row[column])); return query; },
     range:(/** @type {number} */ from,/** @type {number} */ to)=>{ found=found.slice(from,to+1); return query; },single:()=>{ one=true; return query; },
     then:(/** @type {(answer:unknown)=>unknown} */ done)=>Promise.resolve(down.has(table)?failed:{data:head?null:one?found[0]??null:found,count:found.length,error:null,status:200}).then(done)});
    return query;
   },
  };
 };
 /** @param {string|null} who @param {()=>Promise<any>} work */
 const as=async(who,work)=>{ asked=[]; const person=who&&people[who]; /** @type {any} */(globalThis).__screen={client:()=>client(person)}; return work(); };
 return {company,agent,profile,people,rows,addons,down,told,engine,as,asked:()=>asked,
  /** The route's answer to `who`, signed out when null. @param {(request:any)=>Promise<Response>} route @param {string|null} who @param {string} query */
  ask:(route,who,query)=>as(who,async()=>{ const answer=await route(new NextRequest(`http://app.test/api/screens/asked${query}`)); return {status:answer.status,cache:answer.headers.get('cache-control'),body:await answer.json()}; }),
 };
}
