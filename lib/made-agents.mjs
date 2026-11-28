import { companyEngine } from './engine/handle.mjs';
import { isMainAgentProfile } from './agent-toolsets.mjs';
import { workerUpkeep } from './upkeep-schedule.mjs';

// The Agents a Company's main Agent made on its Engine (#885, spec #865), added to gtmworks's own list. The main Agent
// makes one with gtmworks's plugin tool (lib/engine/gtmworks-plugin/), which makes the Agent's profile inside the Engine;
// gtmworks keeps no copy of what it was told. It learns the result in two ways:
//  - the Conversation's live read sees the tool's call end in the Run's events (app/api/conversation-live) and asks here
//    at once, naming the Owner whose ask it was, so the new Agent is in the sidebar before the reply ends;
//  - the slow check for drift (keepMadeAgents, every five minutes, never on a page read) adds one that was missed, as
//    when nobody had the Conversation open, naming no one.
// Either way the Engine's own list of profiles is read through the Engine handle (plugin.madeAgents: each Agent's profile
// with a name to show, which only the tool gives a profile), and the database adds each one it lacks
// (adopt_engine_agents), with its automatic Look and a line in the Activity log.

// The plugin's tool (lib/engine/gtmworks-plugin/__init__.py TOOL), as a Run's events name its call.
export const madeAgentTool='gtmworks_make_agent';
// The line a Conversation's live read tells its page when the Agents the tool made were added (app/api/conversation-live).
/** @typedef {{made:string[]}} LiveMade */

/** The Agents the Engine holds that the Company's list lacks, added. Answers the ids added, none when the Engine could
 * not be read. @param {any} service a service-role client @param {{company:string,owner?:string|null,engine?:any}} made
 * @returns {Promise<string[]>} */
export async function adoptMadeAgents(service,{company,owner=null,engine}) {
 const at=engine===undefined?await companyEngine(company):engine;
 const read=await at?.on('default')?.plugin.madeAgents();
 if(read?.state!=='found'||!read.agents.length) return [];
 const {data,error}=await service.rpc('adopt_engine_agents',{c:company,profiles:read.agents,owner});
 if(error) throw new Error(error.message);
 return Array.isArray(data)?data:[];
}

// The slow check (ADR 0031 item 4): once every five minutes, each Company whose main Agent has a profile of its own
// (engine_tools_due names it, as for the plugin, lib/main-agent-plugin.mjs). An Engine that serves more than one Company
// is never read for this, since a profile on it may be another Company's; the install gives each Company its own (ADR
// 0018). An Engine that does not answer is left alone a while (lib/upkeep-schedule.mjs). Kept in the worker's memory
// only; a restart checks at once.
const driftMemory={drift:0};
const driftEvery=300000;
/** @param {any} db the worker's database @param {{memory?:{drift:number},health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>,now?:()=>number}} [options] */
export async function keepMadeAgents(db,{memory=driftMemory,health=workerUpkeep,now=Date.now}={}) {
 const done={added:0};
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
   const added=await adoptMadeAgents(db,{company,engine});
   health.answered(engine.address);
   done.added+=added.length;
  } catch(failure) { health.failed(engine.address); console.error('Made Agents not added:',company,/** @type {any} */(failure)?.message||'unknown error'); }
 }
 return done;
}
