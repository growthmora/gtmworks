import { AsyncLocalStorage } from 'node:async_hooks';
import { createClient } from '@supabase/supabase-js';
import { engineRecord } from './engine-record.mjs';
import { supabaseSettings } from './supabase-settings.mjs';

// One server-role client for the module, made on first use, so every call answers from the same connection as the rest of
// the server code; a module run with no database at all (a unit test) has no client and answers no Engine. The address is
// read at run time through `supabaseSettings`, never from a literal `process.env.NEXT_PUBLIC_*`: Next.js inlines those in
// the build, and one app build serves every local test lane.
let service;
export const serviceDb=()=>{
 if(service) return service;
 // No key yet is not kept: a process given it later (a test that sets its lane's) makes the client then.
 const url=supabaseSettings().url, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 service=url&&key?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}):undefined;
 return service??null;
};

// An Agent's own Engine profile, as the database names one.
const ownProfile=/^(co|ag)-[0-9a-f]{32}$/;
// PostgREST answers 1,000 rows at most (supabase/config.toml max_rows): a Company's list is read a page at a time.
const page=1000;
/**
 * A Company's Agents on an Engine profile (routine_agents), the first on each profile first, read with the server role
 * (no Member may read the list). The database selects the Company's own rows, a page at a time, and a row of another
 * Company or with no profile of its own is left out here too. Read behind the sidebar's poll for the Routines each
 * profile runs (lib/routine-runs.mjs, #1035) and the marks of each Agent's projects (lib/project-marks.mjs, #1692).
 * Throws when the database does not answer.
 * @param {any} db @param {string} company @returns {Promise<{company_id:string,agent_id:string,profile:string}[]>}
 */
export async function companyAgents(db,company) {
 const agents=[];
 const query=db.rpc('routine_agents').eq('company_id',company);
 for(let from=0;;from+=page) {
  const {data,error}=await query.range(from,from+page-1);
  if(error) throw new Error(error.message);
  agents.push(...(data||[]));
  if((data||[]).length<page) break;
 }
 return agents.filter(agent=>agent.company_id===company&&ownProfile.test(agent.profile));
}

// One module answers "the Engine of this Company" (ADR 0018): its address and the key that opens it. The database's Engine
// record for the Company is the only source; with no Company, or none the record can give (the Engine is not made or not
// running, or this install cannot decrypt it), the answer is null, which every caller shows as its one state (`noEngine`),
// never an exception. A module given a database client uses it; otherwise the server's own service-role client does. A
// module with no database at all (a unit test) has no Engine to answer.
// The record is read once per request, not once per helper (#771): the answer for a Company is kept two seconds by the
// client that read it, so one page's or one request's helpers share one read, and a change to an Engine is seen by the
// next request. A read that failed, or found no Engine, is not kept: an Engine made a moment ago is found at once.
// A worker pass reads each Company's record once however long it lasts (#781): `enginePass` keeps every answer, none
// included, until the pass ends, and the next pass reads again.
let kept=new WeakMap();
const keptFor=2000;
/** Forgets every kept answer, so the next read asks the database (tests that change a record). */
export function forgetEngineRecords() { kept=new WeakMap(); }
/** @type {AsyncLocalStorage<Map<string,Promise<{address:string,key:string}|null>>>} */
const pass=/** @type {any} */(globalThis)[Symbol.for('gtmworks.enginePass')]??=new AsyncLocalStorage();
/** Runs one worker pass, in which each Company's Engine record is read once. @template T @param {()=>Promise<T>} work @returns {Promise<T>} */
export function enginePass(work) { return pass.run(new Map(),work); }
/** @param {string|null|undefined} company @param {any} [db] @returns {Promise<{address:string,key:string}|null>} */
export async function engineOf(company,db=null) {
 const store=db??serviceDb();
 if(!store) return null;
 const inPass=pass.getStore();
 if(inPass) {
  const key=String(company);
  if(!inPass.has(key)) inPass.set(key,engineRecord(store,company));
  return inPass.get(key)??null;
 }
 if(!kept.has(store)) kept.set(store,new Map());
 const answers=kept.get(store); const key=String(company);
 const known=answers.get(key);
 if(known&&Date.now()-known.at<keptFor) return known.read;
 const read=engineRecord(store,company);
 answers.set(key,{at:Date.now(),read});
 read.then(found=>{ if(!found) answers.delete(key); },()=>answers.delete(key));
 return read;
}

// Whether this install keeps each Company's profiles on its own Engines (#342, ADR 0018). A hosted install keeps none.
// Which Engine serves a Company is that Company's record's answer (engineOf); the install's environment names no Engine,
// so it tells this one thing and nothing else.
/** @param {Record<string,string|undefined>} env @returns {boolean} */
export function selfHosted(env=process.env) {
 return env.GTMWORKS_SELF_HOSTED==='true';
}
