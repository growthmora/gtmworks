import { pauseOf, wholeTeam } from './agent-paused.mjs';
import { companyProfile } from './agent-toolsets.mjs';
import { serviceDb } from './company-engine.mjs';
import { companyEngine } from './engine/handle.mjs';
import { readWhole } from './read-whole.mjs';
import words from './messages/agent-pause.en.json' with { type: 'json' };

// A Pause of a Company's Agents, or of one (#5938, ADR 0105). The stop is Hermes's own, and gtmworks's plugin keeps what stands
// beside it and ends what runs (gtmworks-plugin/pause.py), so it holds while gtmworks is down. What is about people is kept here: who
// pressed, when and why, for the line on every screen, one line of each press and lift in the Activity log, and an alert to the
// Administrators when the main Agent pressed it by itself. All of it is what the plugin last said, given to the database whole
// (keep_agent_pauses), which writes each thing once: after a person's press in gtmworks at once, as the main Agent's tool answers in a
// chat (app/api/conversation-live), and every few seconds by the worker for the rest.

/** What the plugin said, kept; answers whether it changed what people see. @param {any} service @param {string} company
 * @param {Extract<import('./engine/pause.mjs').Pauses,{state:'found'}>} said */
async function keep(service,company,{now,standing,said}) {
 const {data,error}=await service.rpc('keep_agent_pauses',{c:company,read_at:now,standing,said});
 if(error) throw error;
 return data===true;
}

/** What the Engine says of the Company's Pauses, kept. Answers whether it changed anything, and false when it could not be asked:
 * what was kept stands. @param {any} service a service-role client @param {{company:string,engine?:any,since?:number}} asked */
export async function keepPauses(service,{company,engine,since}) {
 const on=(engine??await companyEngine(company))?.on(companyProfile(company));
 if(!on) return false;
 let after=since;
 if(after===undefined) { const {data,error}=await service.from('agent_pauses').select('seq').eq('company_id',company).maybeSingle(); if(error) throw error; after=Number(data?.seq)||0; }
 let read=await on.plugin.pauses(after);
 // A store put back from a backup counts from an earlier line: all of it is read, and a line the log has is not written again.
 if(read.state==='found'&&read.last<after) read=await on.plugin.pauses(0);
 return read.state==='found'?keep(service,company,read):false;
}

/** The worker's pass over every Company with an Engine. @param {any} db @param {{company?:typeof companyEngine}} [options] */
export async function keepAgentPauses(db,{company:engineOf=companyEngine}={}) {
 const [companies,kept]=await Promise.all([readWhole(()=>db.from('companies').select('id').not('engine_id','is',null).order('id')),
  readWhole(()=>db.from('agent_pauses').select('company_id,seq').order('company_id'))]);
 if(companies.error||kept.error) throw companies.error??kept.error;
 const since=new Map(kept.data.map((/** @type {any} */ row)=>[row.company_id,Number(row.seq)||0]));
 await Promise.all(companies.data.map(async(/** @type {{id:string}} */ {id})=>{
  const engine=await engineOf(id);
  if(engine) await keepPauses(db,{company:id,engine,since:since.get(id)??0});
 }).map((/** @type {Promise<void>} */ pass)=>pass.catch(failure=>{ console.error('Pauses not kept:',failure?.message||'unknown error'); })));
}

/** A person pauses or lifts, when their Role may (the caller checks it). `profile`: the one Agent's, the whole team without it.
 * @param {any} service @param {{company:string,profile?:string,person:string,act:'pause'|'lift',reason?:string,engine?:any}} pressed
 * `changed` is false when it stood so already; `standing`: what stands now.
 * @returns {Promise<{state:'done',changed:boolean,standing:import('./engine/pause.mjs').Standing[]}|{state:'older'|'unreachable'|'missing'}>} */
export async function pressPause(service,{company,profile=wholeTeam,person,act,reason='',engine}) {
 const on=(engine??await companyEngine(company))?.on(companyProfile(company));
 if(!on) return {state:'unreachable'};
 const said=await on.plugin.pause({act,scope:profile,person,reason});
 if(said.state!=='found') return {state:said.state==='refused'?'unreachable':said.state};
 // It stands in the Engine from here on: a database that could not take it is given it again by the worker.
 await keep(service,company,said).catch(failure=>{ console.error('Pause not kept:',failure?.message||'unknown error'); });
 return {state:'done',changed:said.changed,standing:said.standing};
}

/** Whether an Agent's work is held now, asked of its Engine, for what starts work of it by itself. An Engine that could not say has not said so.
 * @param {any} engine the Company's @param {string} company @param {string} profile @returns {Promise<boolean>} */
export async function heldNow(engine,company,profile) {
 const main=companyProfile(company); const read=await engine.on(main)?.plugin.pauses(Number.MAX_SAFE_INTEGER);
 return read?.state==='found'&&!!pauseOf(read.standing.map((/** @type {import('./engine/pause.mjs').Standing} */ one)=>({agent:one.scope===wholeTeam?null:one.scope,person:one.person})),profile,profile===main);
}

// The words Hermes's own /pause takes for a lift (agent/estop.py pause_command).
const lifts=new Set(['off','resume','stop','disengage']);
/** `/pause [why]` and `/pause off`, typed in a chat by a person whose Role may: the whole team, as the Agents page pauses it.
 * @param {{company:string,person:string,name:string,arg:string,service?:any,engine?:any}} typed
 * @returns {Promise<{state:'output',name:string,output:string}|{state:'failed',error:string,status:number}>} */
export async function pauseByCommand({company,person,name,arg,service=serviceDb(),engine}) {
 const act=lifts.has(arg.trim().toLowerCase())?'lift':'pause';
 const done=await pressPause(service,{company,person,act,engine,...(act==='pause'?{reason:arg}:{})});
 if(done.state!=='done') return {state:'failed',error:done.state==='older'?'agentsOlder':'agentPauseFailed',status:done.state==='older'?409:503};
 const output=words[act==='lift'?done.changed?'pauseCommandLifted':'pauseCommandNone':done.changed?'pauseCommandPaused':'pauseCommandAlready'];
 return {state:'output',name,output:act==='lift'&&done.standing.length?`${output} ${words.pauseCommandOthers}`:output};
}
