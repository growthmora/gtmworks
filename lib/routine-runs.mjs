import { companyEngine } from './engine/handle.mjs';

// A running Routine is its Agent's work (#699, spec #694). The Engine schedules and runs a Routine and gtmworks keeps no
// copy of it (ADR 0016), so each pass of the worker's own loop (worker/index.mjs, every 15 seconds) reads which
// Routines each Agent's own profile runs now and keeps that whole set in the database (keep_running_routines), where
// the state read counts it as working (agent_work). A Routine that ended is left out of the next set.
// Bounded both ways. The database counts a set only while this pass keeps refreshing it (two minutes), so a worker that
// stopped or an Engine that went away leaves no Agent working longer than that; a profile the Engine did not answer for
// keeps nothing, so its last set ages out there. And a run the Engine still lists as active this long after it started
// is one it lost (its session never ended), so it is not kept and never holds its Agent working.
const ownProfile=/^(co|ag)-[0-9a-f]{32}$/;
const longestRun=6*3600*1000;
const page=1000;

// One pass over every Agent on a profile of its own (routine_agents), each profile once, for the first Agent on it.
// Answers how many sets were kept.
/** @param {any} service @param {{now?:()=>Date}} [options] */
export async function keepRunningRoutines(service,{now=()=>new Date()}={}) {
 // PostgREST answers 1,000 rows at most (supabase/config.toml max_rows): the install-wide list is read a page at a time,
 // in its own fixed order, until a page comes back short.
 const agents=[];
 for(let from=0;;from+=page) {
  const {data,error}=await service.rpc('routine_agents').range(from,from+page-1);
  if(error) throw new Error(error.message);
  agents.push(...(data||[]));
  if((data||[]).length<page) break;
 }
 let kept=0;
 const seen=new Set();
 for(const agent of agents) {
  if(!ownProfile.test(agent.profile)||seen.has(agent.profile)) continue;
  seen.add(agent.profile);
  const at=(await companyEngine(agent.company_id))?.on(agent.profile);
  if(!at) continue;
  const read=await at.routines.running();
  if(read.state!=='found') continue;
  const running=read.running.filter(run=>now().getTime()-Date.parse(run.startedAt)<longestRun).map(run=>({routine_id:run.id,started_at:run.startedAt}));
  const {error:failed}=await service.rpc('keep_running_routines',{c:agent.company_id,at_profile:agent.profile,agent:agent.agent_id,running});
  if(failed) { console.error('Running Routines not kept:',agent.company_id,failed.message); continue; }
  kept+=1;
 }
 return kept;
}
