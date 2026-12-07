import { createClient } from '@supabase/supabase-js';
import { companyEngine } from './engine/handle.mjs';
import { supabaseSettings } from './supabase-settings.mjs';
import { beginRoutinesRead, endRoutinesRead, holdRoutineAnswer, longestRun } from './running-routines.mjs';

// A running Routine is its Agent's work (#699, spec #694), and gtmworks keeps no copy of it (ADR 0016). The Engine runs it,
// so the web server reads which Routines each Agent's profile of a Company runs now, through the read the worker's loop
// used until #1035 (routine_agents, then the Engine's own list per profile), and holds the answer in memory
// (lib/running-routines.mjs). The sidebar's poll answers at once with what is held and asks for a read behind it, so the
// poll never waits on the Engine; with nobody polling, nothing calls this and nothing is read. An Agent is working while
// one of its Routines runs, and an answer older than two minutes counts as none, as the database did while it kept the set.
// A run the Engine still lists as active six hours after it started is one it lost (its session never ended), so it never
// holds its Agent working.
const ownProfile=/^(co|ag)-[0-9a-f]{32}$/;
// PostgREST answers 1,000 rows at most (supabase/config.toml max_rows): a Company's list is read a page at a time.
const page=1000;

// One service-role client for the module, made on first use, like lib/company-engine.mjs: the Agents' profiles are read
// with the worker's own list, which no Member may read.
let service;
export const serviceDb=()=>{
 if(service!==undefined) return service;
 const url=supabaseSettings().url, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 service=url&&key?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}):null;
 return service;
};

/**
 * A Company's Agents on an Engine profile of their own (routine_agents), the first on each profile first, read with the
 * service role. The database selects the Company's own rows, a page at a time: PostgREST answers 1,000 rows at most
 * (supabase/config.toml max_rows). Throws when the database does not answer. The projects' read behind the sidebar's
 * poll reads the same list (lib/project-marks.mjs, #1692).
 * @param {any} db @param {string} company @returns {Promise<{company_id:string,agent_id:string,profile:string}[]>}
 */
export async function companyAgents(db,company) {
 company=String(company).toLowerCase();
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

/**
 * One read for a Company, by Engine profile: each Agent on a profile of its own, the first on it (routine_agents), with
 * the Routines its Engine runs now and their runs' starts. Each answer is dated when that profile's own read answered,
 * so a later profile's slow read cannot make it look newer; `onAnswer` is given each one as it arrives, so a long read
 * cannot let an early answer expire before it is seen. A profile the Engine does not answer for is left out, so its
 * last answer is kept to age out (lib/running-routines.mjs), and a run the Engine still lists as active six hours after
 * it started is not counted. Answers null when the read cannot be made at all (no database, or no Engine); throws when
 * the database does not answer, as the worker's pass did.
 * @param {string} company @param {{db?:any,now?:()=>Date,onAnswer?:(profile:string,answer:{agent:string,at:number,runs:{routine_id:string,started_at:string}[]})=>void}} [options]
 * @returns {Promise<Record<string,{agent:string,at:number,runs:{routine_id:string,started_at:string}[]}>|null>}
 */
export async function readCompanyRoutines(company,{db=serviceDb(),now=()=>new Date(),onAnswer}={}) {
 company=String(company).toLowerCase();
 if(!db) return null;
 const engine=await companyEngine(company);
 if(!engine) return null;
 const agents=await companyAgents(db,company);
 const profiles={}; const seen=new Set();
 for(const agent of agents) {
  if(seen.has(agent.profile)) continue;
  seen.add(agent.profile);
  const read=await engine.on(agent.profile).routines.running();
  if(read.state!=='found') continue;
  const at=now().getTime();
  const answer={agent:agent.agent_id,at,runs:read.running.filter(run=>at-Date.parse(run.startedAt)<longestRun)
   .map(run=>({routine_id:run.id,started_at:run.startedAt}))};
  profiles[agent.profile]=answer;
  onAnswer?.(agent.profile,answer);
 }
 return profiles;
}

/**
 * Asks a Company's Engine for its running Routines behind a page, and answers at once (#1035): one read at a time, and
 * one attempt per 15 seconds, whether it answered or failed. Each profile's answer is published as its own read returns,
 * so a long read cannot hide an early one; a profile that failed keeps its last answer, which counts until two minutes
 * after it was read.
 * @param {string} company @param {{db?:any}} [options] @returns {Promise<void>}
 */
export async function refreshCompanyRoutines(company,{db}={}) {
 if(!beginRoutinesRead(company)) return;
 try {
  endRoutinesRead(company,await readCompanyRoutines(company,{db,onAnswer:(profile,answer)=>holdRoutineAnswer(company,profile,answer)}));
 } catch { endRoutinesRead(company,null); }
}
