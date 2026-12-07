import { companyEngine } from './engine/handle.mjs';
import { workerUpkeep } from './upkeep-schedule.mjs';
import { runEnd } from './run-outcome.mjs';
import { logFallbackMove } from './fallback-model.mjs';

// The Runs the rows of Engine Conversations hold (#882, spec #864): a row holds its open Run until that Run's end is seen,
// and the Agent's face counts it as work (agent_work). The live read sees the end while its person has the Conversation
// open (app/api/conversation-live); one who left while it worked is not there to see it. So the worker asks the Engine
// how each held Run is, once a minute, and lets go of each that ended or that the Engine no longer knows (run-outcome's
// end); one still working, or an Engine that does not answer, is left as it is. A Run that failed or was stopped is kept
// as the row's unseen Run until its person's next open reads why; nothing else of the Run is kept.
// A Run is let go only when the pass before saw it ended too (#1949): its end is the live read's to see while its person
// has the Conversation open, which adds an Agent the main Agent made and tells the page (lib/made-agents.mjs). Let go the
// moment it ended, a page whose read came a moment later found no Run, and the Agent waited for the slow check. Which
// Runs were seen ended is kept in the worker's memory only: a restart waits one pass more.
const heldMemory={ended:new Set()};
/** @param {any} db the worker's database @param {{health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>,memory?:{ended:Set<string>}}} [options] */
export async function keepHeldConversationRuns(db,{health=workerUpkeep,memory=heldMemory}={}) {
 const done={released:0};
 /** @type {Set<string>} */ const ended=new Set();
 // A row this pass could not read keeps what an earlier pass saw of its Runs.
 const kept=(/** @type {string} */ conversation,/** @type {string[]} */ runs)=>{ for(const run of runs) if(memory.ended.has(`${conversation}|${run}`)) ended.add(`${conversation}|${run}`); };
 const {data:rows,error}=await db.rpc('held_conversation_runs');
 if(error) throw new Error(error.message);
 /** @type {Map<string,any>} */ const engines=new Map();
 for(const {company_id:company,conversation,profile,runs} of rows||[]) {
  if(!engines.has(company)) engines.set(company,await companyEngine(company));
  const engine=engines.get(company);
  if(!engine||!health.ready(engine.address)) { kept(conversation,runs||[]); continue; }
  const on=engine.on(profile); if(!on) { kept(conversation,runs||[]); continue; }
  for(const run of runs||[]) {
   const key=`${conversation}|${run}`;
   let read;
   try { read=await on.runs.read(run); } catch { read=null; }
   if(!read||read.state==='unreachable') { health.failed(engine.address); kept(conversation,runs.slice(runs.indexOf(run))); break; }
   health.answered(engine.address);
   const end=runEnd(read);
   if(!end) continue;
   if(!memory.ended.has(key)) { ended.add(key); continue; }
   // A Run the Company's Fallback model answered is logged in Activity once (#644): here, or by the live read that saw
   // its end first (app/api/conversation-live); the database keeps the first.
   await logFallbackMove(db,{company,run,result:read,engine:{models:()=>on.models.read(),fallbackChain:()=>on.models.fallbackChain()}});
   // One that did not finish stays as the row's unseen Run, so its person's next open says why (let_go_conversation_run).
   const {data:released,error:failed}=await db.rpc('let_go_conversation_run',{conversation,run,unfinished:end.end==='ended'&&!!end.outcome});
   if(failed) { ended.add(key); console.error('Conversation Run not let go:',conversation,failed.message); continue; }
   if(released) done.released++;
  }
 }
 memory.ended=ended;
 return done;
}
