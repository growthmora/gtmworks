import { createClient } from '@supabase/supabase-js';
import { companyEngine } from './engine/handle.mjs';
import { supabaseSettings } from './supabase-settings.mjs';
import { beginRoutinesRead, endRoutinesRead } from './running-routines.mjs';

// A running Routine is its Agent's work (#699, spec #694), and gtmworks keeps no copy of it (ADR 0016). The Engine runs it,
// so the web server reads which Routines each Agent's profile of a Company runs now, through the read the worker's loop
// used until #1035 (routine_agents, then the Engine's own list per profile), and holds the answer in memory
// (lib/running-routines.mjs). The sidebar's poll answers at once with what is held and asks for a read behind it, so the
// poll never waits on the Engine; with nobody polling, nothing calls this and nothing is read. An Agent is working while
// one of its Routines runs, and an answer older than two minutes counts as none, as the database did while it kept the set.
// A run the Engine still lists as active six hours after it started is one it lost (its session never ended), so it never
// holds its Agent working.
const ownProfile=/^(co|ag)-[0-9a-f]{32}$/;
const longestRun=6*3600*1000;
// PostgREST answers 1,000 rows at most (supabase/config.toml max_rows): the install-wide list is read a page at a time.
const page=1000;

// One service-role client for the module, made on first use, like lib/company-engine.mjs: the Agents' profiles are read
// with the worker's own list, which no Member may read.
let service;
const serviceDb=()=>{
 if(service!==undefined) return service;
 const url=supabaseSettings().url, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 service=url&&key?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}):null;
 return service;
};

/**
 * One read for a Company: each Agent on a profile of its own, the first on it (routine_agents), with the Routines its
 * Engine runs now and their runs' starts. A profile or Company the Engine does not answer for is left out, and a run the
 * Engine still lists as active six hours after it started is not counted. Answers nothing when there is no database or
 * no Engine; throws when the database does not answer, as the worker's pass did.
 * @param {string} company @param {{db?:any,now?:()=>Date}} [options]
 * @returns {Promise<Record<string,{routine_id:string,started_at:string}[]>>}
 */
export async function readCompanyRoutines(company,{db=serviceDb(),now=()=>new Date()}={}) {
 if(!db) return {};
 const engine=await companyEngine(company);
 if(!engine) return {};
 const agents=[];
 for(let from=0;;from+=page) {
  const {data,error}=await db.rpc('routine_agents').range(from,from+page-1);
  if(error) throw new Error(error.message);
  agents.push(...(data||[]));
  if((data||[]).length<page) break;
 }
 const running={}; const seen=new Set();
 for(const agent of agents) {
  if(agent.company_id!==company||!ownProfile.test(agent.profile)||seen.has(agent.profile)) continue;
  seen.add(agent.profile);
  const read=await engine.on(agent.profile).routines.running();
  if(read.state!=='found') continue;
  const live=read.running.filter(run=>now().getTime()-Date.parse(run.startedAt)<longestRun)
   .map(run=>({routine_id:run.id,started_at:run.startedAt}));
  if(live.length) running[agent.agent_id]=live;
 }
 return running;
}

/**
 * Asks a Company's Engine for its running Routines behind a page, and answers at once (#1035): one read at a time, once
 * per 15 seconds while the held answer is fresh. A read that failed keeps the last answer, which then counts as none two
 * minutes after it was read.
 * @param {string} company @param {{db?:any}} [options] @returns {Promise<void>}
 */
export async function refreshCompanyRoutines(company,{db}={}) {
 if(!beginRoutinesRead(company)) return;
 try { endRoutinesRead(company,await readCompanyRoutines(company,{db})); }
 catch { endRoutinesRead(company,null); }
}
