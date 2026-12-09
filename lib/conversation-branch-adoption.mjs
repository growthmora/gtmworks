import { randomUUID } from 'node:crypto';
import { companyEngine } from './engine/handle.mjs';
import { workerUpkeep } from './upkeep-schedule.mjs';

// #1694: a branch is two writes (lib/conversation-branch.ts): the Engine copies the session (session.branch) and gtmworks
// keeps the row that says whose the copy is. A second write refused or interrupted, as when the person became a Viewer
// between them or the server stopped, leaves the Engine's copy with no row: no list shows it, and the drift check that
// forgets a row whose session is gone starts from rows, so it never finds one. This slow check adopts the copy by making
// the missing row, never by deleting or archiving anything: its person and Agent are the parent row's, its session is the
// Engine's. Only a session the Engine marks as a branch (model_config._branched_from, hermes_state_sessions.py
// _is_explicit_branch_session, recorded in docs/engine-probes/branch-child.md) whose parent a row holds
// and that is over an hour old is adopted: a compression continuation, a background or a sub-agent child carries another
// mark and is left as it is, and so is a branch whose row is still being written. An Engine that does not answer is left
// alone a while (lib/upkeep-schedule.mjs), and a profile whose list cannot be read to its end changes nothing. Kept in
// the worker's memory only; a restart checks at once.
const branchesMemory={drift:0};
const branchEvery=300000;
const page=100, pages=50;
const anHour=3600000;
// PostgREST answers 1,000 rows at most (supabase/config.toml max_rows): the whole list is read a page at a time, in its
// fixed order, so a group behind the first page is never missed.
const driftPage=1000;

/** Every session of a profile, archived ones too, by id, or null when the list could not be read to its end. A profile
 * the Engine no longer knows is empty, so an Agent deleted there adopts nothing.
 * @param {any} on @returns {Promise<Map<string,any>|null>} */
async function listedSessions(on) {
 const held=new Map();
 for(let at=0;at<pages;at++) {
  const read=await on.sessions.list({offset:at*page,limit:page});
  if(read.state==='missing') return new Map();
  if(read.state!=='found') return null;
  for(const session of read.sessions) held.set(session.id,session);
  if(read.sessions.length<page||(at+1)*page>=read.total) return held;
 }
 return null;
}

/** @param {any} db the worker's database @param {{memory?:{drift:number},health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>,now?:()=>number}} [options] */
export async function keepBranchConversations(db,{memory=branchesMemory,health=workerUpkeep,now=Date.now}={}) {
 const done={adopted:0,refused:0};
 if(memory.drift&&now()-memory.drift<branchEvery) return done;
 memory.drift=now();
 // The rows' sessions by profile, an hour old or more, as the drift check reads them: a branch newer than its row's write
 // is never a candidate, so a row being made right now is not taken for a missing one.
 const groups=[];
 for(let from=0;;from+=driftPage) {
  const {data,error}=await db.rpc('conversation_drift').range(from,from+driftPage-1);
  if(error) throw new Error(error.message);
  groups.push(...(data||[]));
  if((data||[]).length<driftPage) break;
 }
 /** @type {Map<string,any>} */ const engines=new Map();
 for(const {company_id:company,profile,sessions} of groups) {
  if(!profile) continue;
  if(!engines.has(company)) engines.set(company,await companyEngine(company));
  const engine=engines.get(company);
  if(!engine||!health.ready(engine.address)) continue;
  const on=engine.on(profile); if(!on) continue;
  let listed;
  try { listed=await listedSessions(on); } catch { listed=null; }
  if(!listed) { health.failed(engine.address); continue; }
  health.answered(engine.address);
  const held=new Set(sessions||[]);
  const at=now();
  for(const session of listed.values()) {
   if(held.has(session.id)||!session.parent||!held.has(session.parent)||session.branchedFrom!==session.parent) continue;
   const started=Date.parse(session.started??''); if(!Number.isFinite(started)||started>at-anHour) continue;
   const {data:kept,error:failed}=await db.rpc('adopt_branch_conversation',{c:company,parent:session.parent,session:session.id,conversation:randomUUID()});
   if(failed) { done.refused++; console.error('Conversation branch not adopted:',company,failed.message); continue; }
   if(typeof kept==='string'&&kept) done.adopted++;
   else { done.refused++; console.error('Conversation branch not adopted:',company,session.id); }
  }
 }
 return done;
}
