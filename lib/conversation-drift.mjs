import { companyEngine } from './engine/handle.mjs';
import { workerUpkeep } from './upkeep-schedule.mjs';

// The rows gtmworks keeps for Conversations (#881, spec #864: whose it is, with which Agent, the Engine's session id).
// A Conversation is its Engine session, so a row whose session the Engine no longer holds, as when its Agent was
// deleted there, is forgotten by this slow check for drift (ADR 0031 item 4): one pass every five minutes, never on a
// page read, and only a session the Engine answers not found for on its own. A session an hour old or less is never asked about (conversation_drift), so a session chosen before its
// first Run is never taken for gone. A row whose Agent is gone from gtmworks is forgotten without asking (decision
// 0074: deleting an Agent deletes its Conversations). A profile the Engine answers with something other than its list
// forgets nothing, and an Engine that does not answer is left alone a while (lib/upkeep-schedule.mjs). Kept in the
// worker's memory only; a restart checks at once.
const driftMemory={drift:0};
const driftEvery=300000;

/** @param {any} db the worker's database @param {{memory?:{drift:number},health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>,now?:()=>number}} [options] */
export async function keepConversationRows(db,{memory=driftMemory,health=workerUpkeep,now=Date.now}={}) {
 const done={forgotten:0};
 if(memory.drift&&now()-memory.drift<driftEvery) return done;
 memory.drift=now();
 const {data:rows,error}=await db.rpc('conversation_drift');
 if(error) throw new Error(error.message);
 /** @type {Map<string,any>} */ const engines=new Map();
 for(const {company_id:company,profile,sessions} of rows||[]) {
  let gone=/** @type {string[]} */(sessions||[]);
  if(profile) {
   if(!engines.has(company)) engines.set(company,await companyEngine(company));
   const engine=engines.get(company);
   if(!engine||!health.ready(engine.address)) continue;
   const on=engine.on(profile); if(!on) continue;
   // The rows' own sessions are asked for by their ids, archived ones too, so what else the profile holds is never read. A
   // profile the Engine does not know holds none of them.
   const read=await on.sessions.named(gone).catch(()=>({state:'unreachable'}));
   // A plugin of an earlier release is an Engine that answers and is about to be updated: the next pass asks it.
   if(read.state==='older') continue;
   if(read.state!=='found'&&read.state!=='missing') { health.failed(engine.address); continue; }
   health.answered(engine.address);
   const held=new Set(read.state==='found'?read.sessions.map((/** @type {{id:string}} */ session)=>session.id):[]);
   // A row is forgotten for good, so each session the store did not hold is asked for once more on its own, and only one the
   // Engine answers 404 for is gone.
   const unseen=gone.filter(session=>!held.has(session));
   const answers=await Promise.all(unseen.map(async session=>[session,await on.sessions.held(session).catch(()=>'unreachable')]));
   gone=answers.flatMap(([session,answer])=>answer==='missing'?[session]:[]);
  }
  if(!gone.length) continue;
  const {data:forgotten,error:failed}=await db.rpc('forget_conversations',{c:company,sessions:gone});
  if(failed) { console.error('Conversation rows not forgotten:',company,failed.message); continue; }
  done.forgotten+=Number(forgotten)||0;
 }
 return done;
}
