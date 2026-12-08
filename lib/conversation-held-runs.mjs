import { companyEngine } from './engine/handle.mjs';
import { workerUpkeep } from './upkeep-schedule.mjs';
import { runEnd } from './run-outcome.mjs';
import { logFallbackMove } from './fallback-model.mjs';
import { adoptMadeAgents } from './made-agents.mjs';
import { adoptAgentActs } from './agent-acts.mjs';

// The Runs the rows of Engine Conversations hold (#882, spec #864): a row holds its open Run until that Run's end is seen,
// and the Agent's face counts it as work (agent_work). The live read sees the end while its person has the Conversation
// open (app/api/conversation-live); one who left while it worked is not there to see it. So the worker asks the Engine
// how each held Run is, once a minute, and lets go of each that ended or that the Engine no longer knows (run-outcome's
// end); one still working, or an Engine that does not answer, is left as it is. A Run that failed or was stopped is kept
// as the row's unseen Run until its person's next open reads why; nothing else of the Run is kept. The Run that ended
// may have made an Agent or changed one through the main Agent's tools (#885, #1134): the same reads the live view makes
// at a Run's end add it before the row lets the Run go, so a page that opens after this pass has it in the sidebar
// rather than after the five-minute check (#1567, #1625).
/** @param {any} db the worker's database @param {{health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>}} [options] */
export async function keepHeldConversationRuns(db,{health=workerUpkeep}={}) {
 const done={released:0};
 const {data:rows,error}=await db.rpc('held_conversation_runs');
 if(error) throw new Error(error.message);
 /** @type {Map<string,any>} */ const engines=new Map();
 for(const {company_id:company,conversation,profile,runs} of rows||[]) {
  if(!engines.has(company)) engines.set(company,await companyEngine(company));
  const engine=engines.get(company);
  if(!engine||!health.ready(engine.address)) continue;
  const on=engine.on(profile); if(!on) continue;
  // The Conversation's session and person, read once, only when a Run of it ended.
  let held=null;
  for(const run of runs||[]) {
   let read;
   try { read=await on.runs.read(run); } catch { read=null; }
   if(!read||read.state==='unreachable') { health.failed(engine.address); break; }
   health.answered(engine.address);
   const end=runEnd(read);
   if(!end) continue;
   held??=(await db.from('conversations').select('hermes_session_id,person_id').eq('id',conversation).maybeSingle()).data??null;
   if(held?.hermes_session_id) {
    try {
     await adoptMadeAgents(db,{company,owner:held.person_id,from:{on,session:held.hermes_session_id}});
     await adoptAgentActs(db,{company,from:{on,session:held.hermes_session_id}});
    } catch(failure) { console.error('Made Agent not added:',company,/** @type {any} */(failure)?.message||'unknown error'); }
   }
   // A Run the Company's Fallback model answered is logged in Activity once (#644): here, or by the live read that saw
   // its end first (app/api/conversation-live); the database keeps the first.
   await logFallbackMove(db,{company,run,result:read,engine:{models:()=>on.models.read(),fallbackChain:()=>on.models.fallbackChain()}});
   // One that did not finish stays as the row's unseen Run, so its person's next open says why (let_go_conversation_run).
   const {data:released,error:failed}=await db.rpc('let_go_conversation_run',{conversation,run,unfinished:end.end==='ended'&&!!end.outcome});
   if(failed) { console.error('Conversation Run not let go:',conversation,failed.message); continue; }
   if(released) done.released++;
  }
 }
 return done;
}
