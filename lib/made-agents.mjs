import { companyEngine } from './engine/handle.mjs';
import { isAgentProfile, isMainAgentProfile } from './agent-toolsets.mjs';
import { workerUpkeep } from './upkeep-schedule.mjs';
import { adoptAgentActs, madeAgentTool } from './agent-acts.mjs';

// The Agents a Company's main Agent made on its Engine (#885, spec #865), added to gtmworks's own list. The main Agent
// makes one with gtmworks's plugin tool (lib/engine/gtmworks-plugin/), which makes the Agent's profile inside the Engine;
// gtmworks keeps no copy of what it was told. It learns the result in two ways:
//  - the Conversation's live read sees the tool's call end in the Run's events, or the main Agent's Run end
//    (app/api/conversation-live), and asks here at once for the profiles that Conversation's own calls made, naming the
//    Owner whose ask it was, so the new Agent is in the sidebar before the reply ends;
//  - the slow check for drift (keepMadeAgents, every five minutes, never on a page read) adds one that was missed, as
//    when nobody had the Conversation open, naming no one.
// Either way the Engine's own list of profiles is read through the Engine handle (plugin.madeAgents: each Agent's profile
// with a name to show, which only the tool gives a profile), and the database adds each one it lacks
// (adopt_engine_agents), with its automatic Look and a line in the Activity log. The tool gives the new profile none of
// the Company's keys (#992): in a Company holding a Provider's or a tool's key the database adds it waiting for them, and
// the worker's key-giving pass (lib/company-profiles.mjs releaseKeyWaits) gives its profile the shared space's keys and
// the main Agent's model, then ends the wait. No key passes through gtmworks's database.
// The same two reads write what the main Agent's team tools carried out (#1134, lib/agent-acts.mjs): the live read of a
// Conversation's own session, and the slow check for every act. The plugin keeps each act and gtmworks's database writes
// the Activity log row, with the Administrator the session was marked for; gtmworks keeps no table for it.

// The line a Conversation's live read tells its page when the Agents the tool made were added, or the Agents the removal
// tool removed (#1136) left gtmworks's lists (app/api/conversation-live): the page draws itself again either way.
/** @typedef {{made:string[],removed?:string[]}} LiveMade */

/** The profiles a session's calls of the tool made, as their answers in the session say (the plugin answers each call with
 * its JSON, `{"success": true, "profile": ...}`), from the session's newest `pages` pages of messages (one, for the live
 * read of a turn just ended, by default); none when it cannot be read.
 * @param {any} on the profile the session is on @param {string} session @param {{pages?:number}} [read]
 * @returns {Promise<Set<string>>} */
export async function madeIn(on,session,{pages=1}={}) {
 const made=new Set();
 for(let page=0,offset=0;page<pages;page++) {
  // As far back as one read goes: a message sent into the turn starts another, and the call may stand before it (#5142).
  const read=await on.sessions.messages(session,{offset,enough:()=>false});
  if(read?.state!=='found') break;
  const messages=[...read.prefix??[],...read.messages];
  for(const message of messages) {
   if(message?.role!=='tool'||message.tool_name!==madeAgentTool||typeof message.content!=='string') continue;
   try { const answer=JSON.parse(message.content); if(answer?.success===true&&typeof answer.profile==='string') made.add(answer.profile); } catch { /* not the tool's answer */ }
  }
  if(!read.more) break;
  offset+=messages.length;
 }
 return made;
}

/** The Agents the Engine holds that the Company's list lacks, added. Answers the ids added, none when the Engine could
 * not be read. With `from` (a Conversation's session and the profile it is on), only the profiles that session's own calls
 * of the tool made are added, naming `owner`: an Agent made in another session, or another Company's on an Engine it
 * shares, is never credited to this Owner. Without it (the slow check), every one the Engine lists is added, naming no one.
 * With `listedBefore` (the profiles the slow check's last pass saw listed), only those are added, and it is set to the
 * profiles listed now: an Agent made since that pass waits for the next one, whose acts read comes first, so its make
 * act names who asked for it before it could be added naming no one (#1353 review). A profile in `unread` (one whose
 * make act the acts read left unread) waits too.
 * @param {any} service a service-role client
 * @param {{company:string,owner?:string|null,engine?:any,from?:{on:any,session:string},listedBefore?:Set<string>,unread?:string[]}} made
 * @returns {Promise<string[]>} */
export async function adoptMadeAgents(service,{company,owner=null,engine,from,listedBefore,unread=[]}) {
 const named=from?await madeIn(from.on,from.session):null;
 if(named&&!named.size) return [];
 const companyEngineHandle=engine===undefined?await companyEngine(company):engine;
 const read=await companyEngineHandle?.on('default')?.plugin.madeAgents();
 if(read?.state!=='found') return [];
 let agents=named?read.agents.filter(agent=>named.has(agent.profile)):read.agents;
 if(listedBefore) {
  const before=new Set(listedBefore);
  listedBefore.clear(); for(const agent of agents) listedBefore.add(agent.profile);
  agents=agents.filter(agent=>before.has(agent.profile)&&!unread.includes(agent.profile));
 }
 if(!agents.length) return [];
 const {data,error}=await service.rpc('adopt_engine_agents',{c:company,profiles:agents,owner:from?owner:null});
 if(error) throw new Error(error.message);
 return Array.isArray(data)?data:[];
}

/** The saves the Company's Agents other than the main Agent made by themselves (#1568), written once each; the number
 * written. The main Agent's are read with its team tools' acts.
 * @param {any} db @param {{company:string,engine:any,memory:{acts?:Map<string,number>},key:string}} read */
async function agentSaves(db,{company,engine,memory,key}) {
 const {data,error}=await db.from('hermes_agents').select('profile').eq('company_id',company);
 if(error) throw new Error(error.message);
 let written=0;
 for(const {profile} of /** @type {{profile:string}[]} */(data||[])) {
  if(!isAgentProfile(profile)) continue;
  const at=`${key}|${profile}`;
  const acts=await adoptAgentActs(db,{company,engine,profile,since:memory.acts?.get(at)??0});
  memory.acts?.set(at,acts.cursor);
  written+=acts.written;
 }
 return written;
}

// The slow check (ADR 0031 item 4): once every five minutes, each Company whose main Agent has a profile of its own
// (engine_tools_due names it). An Engine that serves more than one Company
// is never read for this, since a profile on it may be another Company's; the install gives each Company its own (ADR
// 0018). An Engine that does not answer is left alone a while (lib/upkeep-schedule.mjs). Kept in the worker's memory
// only; a restart checks at once.
const driftMemory={drift:0,acts:new Map(),listed:new Map()};
const driftEvery=300000;
/** @param {any} db the worker's database @param {{memory?:{drift:number,acts?:Map<string,number>,listed?:Map<string,Set<string>>},health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>,now?:()=>number}} [options] */
export async function keepMadeAgents(db,{memory=driftMemory,health=workerUpkeep,now=Date.now}={}) {
 const done={added:0,acts:0};
 if(memory.drift&&now()-memory.drift<driftEvery) return done;
 memory.drift=now();
 const {data:due,error}=await db.rpc('engine_tools_due');
 if(error) throw new Error(error.message);
 const companies=[...new Set((due||[]).filter((/** @type {any} */ row)=>isMainAgentProfile(row.profile)).map((/** @type {any} */ row)=>String(row.company_id)))];
 const engines=new Map();
 for(const company of companies) { const engine=await companyEngine(company); if(engine) engines.set(company,engine); }
 const served=new Map();
 for(const engine of engines.values()) served.set(engine.address,(served.get(engine.address)??0)+1);
 for(const [company,engine] of engines) {
  if(served.get(engine.address)!==1||!health.ready(engine.address)) continue;
  try {
   // What the main Agent's team tools carried out, which the Conversation did not see written (#1134). The cursor is kept
   // in the worker's memory only: a restart reads from the start and the database writes each act once. Read first: the
   // make tool's act names the Administrator who asked for an Agent nobody had open (#1353), which the list below cannot.
   const key=`${engine.address}|${company}`;
   const acts=await adoptAgentActs(db,{company,engine,since:memory.acts?.get(key)??0,pending:true});
   memory.acts?.set(key,acts.cursor);
   // An Agent whose make act the acts read left unread waits for the next pass, so it is never added naming no one before
   // its act names who asked for it; the rest are added as before. When the unread acts could not even be read, every
   // one waits. An Agent made after the acts read waits too: only one the last pass already saw listed is added naming
   // no one (listedBefore).
   memory.listed??=new Map();
   const listedBefore=memory.listed.get(key)??new Set();
   memory.listed.set(key,listedBefore);
   const added=acts.unread?await adoptMadeAgents(db,{company,engine,listedBefore,unread:acts.unread}):[];
   // Every other Agent's own saves (#1568), each kept on its own profile: read from where that profile's last read
   // stopped. A profile that does not answer is read again next pass.
   const saves=await agentSaves(db,{company,engine,memory,key});
   health.answered(engine.address);
   done.added+=added.length+acts.added.length;
   done.acts+=acts.written+saves;
  } catch(failure) { health.failed(engine.address); console.error('Made Agents not added:',company,/** @type {any} */(failure)?.message||'unknown error'); }
 }
 return done;
}
