import { randomUUID } from 'node:crypto';
import { seenAgents } from './engine/handle.mjs';
import { nameOf, reach, wrote } from './company-card-talk.mjs';
import { reassignTask, readHomeChannels, setHomeSubscription, terminateRun, triageTask } from './engine/handle/task-recovery.mjs';
import { isUuid } from './uuid.mjs';

// A Member who may write recovers a Task from its window (spec #2118, #2159): Specify and Decompose a Task in Triage,
// reclaim or reassign one its warning flags name, end a running Run, and turn on or off each notification toggle the
// Engine shows for the messaging platforms it has connected. Each is the Engine's own act on its Kanban board
// (plugins/kanban/dashboard/plugin_api.py in the pinned release); gtmworks adds only what is about people:
//
// - the Role, checked by the route before anything here (a Member who is not a Viewer);
// - the person's name, which the Engine records as the author of Specify's and Decompose's audit comment and as the reason
//   of a reclaim, a reassign and a terminate, as it records no identity on a write;
// - one row of the Activity log under their name for a reclaim, a reassign and a terminate (log_board_task), written once
//   the Engine has done the act.
//
// `db` is the signed-in person's own session. A Task of an Agent hidden from them is missing, as it is not on their board
// (reach), and nothing is written to it. A reassign names an Agent the person sees. No answer names a profile, the
// Engine's address or its key, or a messaging platform's chat.

/** @typedef {{state:import('./company-card-talk.mjs').Refused}} Refused */

/** The Agent a profile is, as the reader sees them; null when they see none. @param {Awaited<ReturnType<typeof seenAgents>>} seen @param {string|null} profile */
const agentOfProfile=(seen,profile)=>profile?seen?.find(row=>row.profile===profile)?.agent??null:null;

/**
 * The one Activity log row of an act, tried again a moment later with the same change id; whether it is in the log now.
 * @param {any} db @param {{company:string,act:'task_reclaimed'|'task_reassigned'|'run_terminated',agent:string|null,card:string,title:string}} line
 */
async function logTaskAct(db,{company,act,agent,card,title}) {
 const change=randomUUID();
 const call=()=>Promise.resolve().then(()=>db.rpc('log_board_task',{c:company,act,agent,task:card,title,change})).catch(()=>({error:{message:'unreachable'}}));
 /** @type {{error?:{message?:string}|null}} */
 let answer=await call();
 for(let attempt=1;answer.error&&attempt<3;attempt++) { await new Promise(done=>setTimeout(done,attempt*250)); answer=await call(); }
 if(answer.error) { console.error('Task act not logged:',company,act,answer.error.message||'unknown error'); return false; }
 return true;
}

/**
 * Specify or Decompose a Task in Triage, as the Engine's own auxiliary model does it, with the person's name as the
 * author. A model that does not answer well leaves the Task in Triage and says why (declined).
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,act:'specify'|'decompose',board?:string}} asked
 * @returns {Promise<{state:'done',title:string|null,children:number}|{state:'declined',reason:string}|{state:'notTriage'}|Refused>}
 */
export async function triageCard(db,{company,person,card,act,board='default'}) {
 const found=await reach(db,company,card,person,board);
 if('state' in found) return found;
 const {task}=found;
 if(task.status!=='triage') return {state:'notTriage'};
 const author=await nameOf(db,person);
 if(!author) return {state:'failed'};
 const done=await triageTask(company,{id:task.id,act,author,board});
 if(done.state==='declined') return done;
 if(done.state!=='done') return wrote(done.state);
 return {state:'done',title:done.title,children:done.children.length};
}

/**
 * Takes a Task back from its Agent: the Engine ends its worker and its open Run and puts the Task back to ready. A Task
 * with no claim to release is idle.
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,board?:string}} asked
 * @returns {Promise<{state:'reclaimed',logged:boolean}|{state:'idle'}|Refused>}
 */
export async function reclaimCard(db,{company,person,card,board='default'}) {
 const found=await reach(db,company,card,person,board);
 if('state' in found) return found;
 const {engine,task}=found;
 const [name,seen]=await Promise.all([nameOf(db,person),seenAgents(db,company)]);
 if(!name||!seen) return {state:'failed'};
 const stopped=await engine.board.stop({id:task.id,reason:`Reclaimed by ${name}`});
 if(stopped.state==='idle') return {state:'idle'};
 if(stopped.state!=='stopped') return wrote(stopped.state);
 const logged=await logTaskAct(db,{company,act:'task_reclaimed',agent:agentOfProfile(seen,task.assignee),card:task.id,title:task.title});
 return {state:'reclaimed',logged};
}

/**
 * Gives a Task to another Agent the person sees, reclaiming its open Run first when `reclaimFirst`, as Hermes's recovery
 * does for a Task still running. The Engine refuses a Task still running when it is not asked to reclaim.
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,agent:unknown,reclaimFirst:unknown,board?:string}} asked
 * @returns {Promise<{state:'reassigned',logged:boolean}|{state:'refused',detail:string}|{state:'assigneeInvalid'}|Refused>}
 */
export async function reassignCard(db,{company,person,card,agent:asked,reclaimFirst,board='default'}) {
 if(!isUuid(asked)||typeof reclaimFirst!=='boolean'&&reclaimFirst!==undefined) return {state:'invalid'};
 // The database writes an id in lower case, whatever case the caller sent.
 const agent=asked.toLowerCase();
 const found=await reach(db,company,card,person,board);
 if('state' in found) return found;
 const {engine,task}=found;
 const [name,seen]=await Promise.all([nameOf(db,person),seenAgents(db,company)]);
 if(!name||!seen) return {state:'failed'};
 const profile=seen.find(row=>row.agent===agent&&typeof row.profile==='string')?.profile??null;
 if(!profile) return {state:'assigneeInvalid'};
 const done=await reassignTask(company,{id:task.id,profile,reclaimFirst:reclaimFirst===true,reason:`Reassigned by ${name}`,board});
 if(done.state==='refused') return done;
 if(done.state!=='reassigned') return wrote(done.state);
 await engine.board.dispatch();
 const logged=await logTaskAct(db,{company,act:'task_reassigned',agent,card:task.id,title:task.title});
 return {state:'reassigned',logged};
}

/**
 * Ends one of the Task's Runs that is still open: the Engine ends its worker as a reclaim does. A Run of another Task, or
 * one that already ended, is not this person's to end (missing, ended).
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,run:unknown,board?:string}} asked
 * @returns {Promise<{state:'terminated',logged:boolean}|{state:'ended'}|Refused>}
 */
export async function terminateCardRun(db,{company,person,card,run,board='default'}) {
 if(!Number.isSafeInteger(run)) return {state:'invalid'};
 const found=await reach(db,company,card,person,board);
 if('state' in found) return found;
 const {task}=found;
 const open=task.runs.find(one=>one.id===run);
 if(!open) return {state:'missing'};
 if(open.endedAt!=null) return {state:'ended'};
 const [name,seen]=await Promise.all([nameOf(db,person),seenAgents(db,company)]);
 if(!name||!seen) return {state:'failed'};
 const done=await terminateRun(company,{run:/** @type {number} */(run),reason:`Ended by ${name}`,board});
 if(done.state==='ended') return {state:'ended'};
 if(done.state!=='terminated') return wrote(done.state);
 const logged=await logTaskAct(db,{company,act:'run_terminated',agent:agentOfProfile(seen,open.profile??task.assignee),card:task.id,title:task.title});
 return {state:'terminated',logged};
}

/**
 * The notification toggles the Task window shows: the messaging platforms the Engine has connected, each with whether the
 * Task is subscribed to it. None when the Engine has connected none.
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,board?:string}} asked
 * @returns {Promise<{state:'found',channels:{platform:string,name:string,subscribed:boolean}[]}|Refused>}
 */
export async function cardChannels(db,{company,person,card,board='default'}) {
 const found=await reach(db,company,card,person,board);
 if('state' in found) return found;
 const read=await readHomeChannels(company,found.task.id,board);
 return read.state==='found'?read:wrote(read.state);
}

/**
 * Subscribes the Task to a connected platform's home channel, or unsubscribes it, on the Engine. A platform the Engine has
 * no home channel for is refused (noHome).
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,platform:unknown,on:unknown,board?:string}} asked
 * @returns {Promise<{state:'set'|'noHome'}|Refused>}
 */
export async function setCardChannel(db,{company,person,card,platform,on,board='default'}) {
 if(typeof platform!=='string'||typeof on!=='boolean') return {state:'invalid'};
 const found=await reach(db,company,card,person,board);
 if('state' in found) return found;
 const done=await setHomeSubscription(company,{id:found.task.id,platform,on,board});
 return done.state==='set'||done.state==='noHome'?done:wrote(done.state);
}
