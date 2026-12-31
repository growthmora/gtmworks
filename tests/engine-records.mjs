import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import { encryptSecret } from '../lib/agent-crypto.mjs';
import { forgetEngineRecords } from '../lib/company-engine.mjs';
import { forgetListeners } from '../lib/engine/transport.mjs';
import { fakeHermes } from './fake-hermes.mjs';
import { installTaskWindowFake, withTaskWindow } from './task-window-fake.mjs';
import { withEngineCapabilities } from '../lib/engine/handle.mjs';

// The Engine record as the server reads it (#782): the handle finds a Company's Engine only in the database, through the
// service-role client (lib/company-engine.mjs), so a node test gives it one the same way: a small PostgREST of its own
// that answers the two reads of lib/engine-record.mjs, `companies.engine_id` and `company_engines.address,key_encrypted`,
// with the key encrypted as the install encrypts it. Importing this file points the service-role client at it, so it is
// imported before any module reads a record.
const encryption=Buffer.alloc(32,11).toString('base64');
/** @type {Map<string,{address:string,key:string}>} */
const records=new Map();
/** What company_model_access answers of a Company (#4988): the profiles, the shared space and the Providers' switches; null
 * when it does not answer. One not in it has nothing made and nothing switched off.
 * @type {Map<string,{profile:string|null,profiles:string[],space:string|null,order:object[]}|null>} */
export const modelAccess=new Map();
/** The rows of who is still to be told in a Team chat (#5132, lib/team-chat-told.mjs), as the database keeps them: a row read has its
 * Agent's profile from `agentProfiles`. `away`: how many requests on them are still to fail. @type {{rows:any[],away:number}} */
export const awaited={rows:[],away:0};
/** @type {Map<string,string>} */
export const agentProfiles=new Map();
/** Whether a row is one the address's filters ask for, of those lib/team-chat-told.mjs asks by. @param {any} row @param {URLSearchParams} asked */
const matches=(row,asked)=>[...asked].every(([column,filter])=>{
 const [,op,value]=/^(eq|lt|is|not\.cs)\.(.*)$/s.exec(filter)??[];
 if(!op||!(column in row)) return true;
 if(op==='eq') return String(row[column])===value;
 if(op==='lt') return Date.parse(row[column])<Date.parse(value);
 if(op==='is') return row[column]===null;
 return !row[column].includes(JSON.parse(value.slice(1,-1)));
});
/** @param {string} method @param {URLSearchParams} asked @param {any} body @returns {any[]} */
function awaitedRows(method,asked,body) {
 if(method==='POST') {
  const there=awaited.rows.some(row=>row.agent_id===body.agent_id&&row.run_id===body.run_id); if(!there) awaited.rows.push(body);
  return [];
 }
 const found=awaited.rows.filter(row=>matches(row,asked));
 if(method==='DELETE') awaited.rows=awaited.rows.filter(row=>!found.includes(row));
 if(method==='PATCH') for(const row of found) Object.assign(row,body);
 return found.map(row=>({...row,hermes_agents:{profile:agentProfiles.get(row.agent_id)??null}}));
}
/** What the server's own client is answered by a database function a test names here (`undefined`: it does not answer); any
 * other answers no row.
 * @type {Map<string,(args:any)=>unknown>} */
export const rpcAnswers=new Map();
let reads=0;
/** The database functions called since the file started, in order. @type {{name:string,args:any}[]} */
export const rpcsAsked=[];
const server=createServer((request,response)=>{
 const url=new URL(request.url??'/','http://records.test');
 const id=/^eq\.(.+)$/.exec(url.searchParams.get('id')??'')?.[1]??'';
 const one=String(request.headers.accept??'').includes('vnd.pgrst.object');
 const send=(/** @type {unknown[]} */ rows)=>{
  response.writeHead(200,{'Content-Type':'application/json'});
  response.end(JSON.stringify(one?rows[0]??null:rows));
 };
 // The takeover's own reads (#4494): every Company's id, and what is told to the database about people.
 if(url.pathname==='/rest/v1/companies'&&!id) return send([...records.keys()].sort().map(key=>({id:key})));
 if(url.pathname.startsWith('/rest/v1/rpc/')) {
  let raw=''; request.on('data',chunk=>{ raw+=chunk; });
  request.on('end',()=>{ rpcsAsked.push({name:url.pathname.slice('/rest/v1/rpc/'.length),args:JSON.parse(raw||'{}')});
   // Whoever wrote a message may still send (#4324).
   if(url.pathname.endsWith('/conversation_writer_may_send')) { response.writeHead(200,{'Content-Type':'application/json'}); response.end('true'); }
   else if(url.pathname.endsWith('/company_model_access')) { response.writeHead(200,{'Content-Type':'application/json'}); const {c}=JSON.parse(raw); response.end(JSON.stringify(modelAccess.has(c)?modelAccess.get(c):{profile:null,profiles:[],space:null,order:[]})); }
   else if(rpcAnswers.has(url.pathname.slice('/rest/v1/rpc/'.length))) {
    const {name,args}=/** @type {{name:string,args:any}} */(rpcsAsked.at(-1)); const answer=rpcAnswers.get(name)?.(args);
    response.writeHead(answer===undefined?500:200,{'Content-Type':'application/json'}); response.end(JSON.stringify(answer===undefined?{message:'down'}:answer));
   }
   else send([]);
  });
  return;
 }
 if(url.pathname==='/rest/v1/team_chat_awaited') {
  let raw=''; request.on('data',chunk=>{ raw+=chunk; });
  request.on('end',()=>{
   if(awaited.away>0) { awaited.away--; response.writeHead(500,{'Content-Type':'application/json'}); response.end('{"message":"down"}'); return; }
   send(awaitedRows(request.method??'GET',url.searchParams,raw?JSON.parse(raw):null));
  });
  return;
 }
 if(url.pathname==='/rest/v1/conversations') return send([]);
 if(url.pathname==='/rest/v1/companies') { reads++; return send(records.has(id)?[{engine_id:id}]:[]); }
 if(url.pathname==='/rest/v1/company_engines') {
  const found=records.get(id);
  // Encrypted with the key the reading process holds now, as the install encrypts with its own.
  return send(found?[{address:found.address,key_encrypted:encryptSecret(found.key,process.env.WEBHOOK_ENCRYPTION_KEY||encryption)}]:[]);
 }
 response.writeHead(404,{'Content-Type':'application/json'}); response.end('{"message":"not here"}');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
server.unref();
process.env.NEXT_PUBLIC_SUPABASE_URL=`http://127.0.0.1:${/** @type {any} */(server.address()).port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY='test-service-role';
process.env.WEBHOOK_ENCRYPTION_KEY=encryption;

/** Gives the Company this Engine as its record (null: no Engine). Each change is seen at once. @param {string} company @param {{address:string,key?:string}|null} engine */
export function engineRecord(company,engine) {
 if(engine) records.set(company,{address:engine.address,key:engine.key??'test-only-key'});
 else records.delete(company);
 forgetEngineRecords(); forgetListeners();
}
/** How many times a Company's record was read since the file started. */
export const recordReads=()=>reads;

// A fake Engine as a Company's record names it: its API listener at the record's address and its management listener on
// port 9119 of the same host, where the transport finds it. Each fake takes a loopback address of its own, so two at once
// (two files, or two Companies of one test) never share the port.
/** @param {Parameters<typeof fakeHermes>[0]} [options] */
export async function companyHermes(options={}) {
 const host=`127.${randomInt(1,255)}.${randomInt(0,256)}.${randomInt(1,255)}`;
 return fakeHermes({...options,host,managementPort:9119});
}
/** A fake Engine serving the Company, its record written. @param {string} company @param {Parameters<typeof fakeHermes>[0]} [options] */
export async function engineServing(company,options={}) {
 const fake=await companyHermes(options);
 engineRecord(company,fake);
 return fake;
}
/** A fake Engine with the Task window's routes (#2158), its record written. @param {string} company @param {Parameters<typeof fakeHermes>[0]} [options] */
export async function engineServingWithTaskWindow(company,options={}) {
 installTaskWindowFake();
 return withTaskWindow(await engineServing(company,options));
}

// A test that made one driver call answer its own way (a race, a refusal at one step) gives that stub here, as it gave it
// before #782, by the names `calls` maps to the profile handle's methods (`{delete:'routines.remove'}`): each stub is
// called with the profile's connection first, as a driver function is, and may call the real driver with it, which
// reaches the wire fake. Only the named stubs change; every other call goes to the Engine as ever.
/** @template T @param {Record<string,string>} calls @param {Record<string,Function>|null|undefined} stub @param {()=>T} work @returns {T} */
export function withDriver(calls,stub,work) {
 if(!stub) return work();
 return withEngineCapabilities(connection=>{
  /** @type {Record<string,Record<string,Function>>} */
  const over={};
  for(const [name,path] of Object.entries(calls)) {
   if(typeof stub[name]!=='function') continue;
   const [capability,method]=path.split('.');
   (over[capability]??={})[method]=(/** @type {any[]} */ ...args)=>stub[name](connection,...args);
  }
  return over;
 },work);
}
/** Runs `work` while the Company has no Engine record, then gives it back the one it had (a test's "no Engine").
 * @template T @param {string} company @param {()=>Promise<T>} work @returns {Promise<T>} */
export async function withNoEngine(company,work) {
 const had=records.get(company)??null;
 engineRecord(company,null);
 try { return await work(); } finally { engineRecord(company,had); }
}
