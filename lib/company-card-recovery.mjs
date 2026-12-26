import { seenAgents } from './engine/handle.mjs';
import { logBoardTask } from './board-task-log.mjs';
import { serviceDb } from './company-engine.mjs';
import { commentLimit, nameOf, reach, wrote } from './company-card-talk.mjs';
import { reassignTask, readHomeChannels, setHomeSubscription, estimateTask, terminateRun, triageTask } from './engine/handle/task-recovery.mjs';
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
//   the Engine has done the act, with the server's own client: the function is the server's alone, so no session can put a
//   Task act in the log that the Engine did not do (#3357).
//
// `db` is the signed-in person's own session. A Task of an Agent hidden from them is missing, as it is not on their board
// (reach), and nothing is written to it. A reassign names an Agent the person sees. No answer names a profile, the
// Engine's address or its key, or a messaging platform's chat.

/** @typedef {{state:import('./company-card-talk.mjs').Refused}} Refused */

/** The Agent a profile is, as the reader sees them; null when they see none. @param {Awaited<ReturnType<typeof seenAgents>>} seen @param {string|null} profile */
const agentOfProfile=(seen,profile)=>profile?seen?.find(row=>row.profile===profile)?.agent??null:null;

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
 * A rough guess of a Task's work (#4908): of a Task the person sees, or of a title and description not yet added.
 * @param {any} db the person's own session @param {{company:string,person:string,card?:unknown,title?:unknown,description?:unknown,board?:string}} asked
 * @returns {Promise<{state:'estimated',tokens:number|null,size:'S'|'M'|'L'|null,why:string|null}|{state:'declined'}|Refused>}
 */
export async function estimateCard(db,{company,person,card,title,description='',board='default'}) {
 let asked;
 if(card===undefined) {
  if(typeof title!=='string'||!title.trim()||title.length>500||typeof description!=='string'||description.length>20000) return {state:'invalid'};
  asked={title:title.trim(),body:description,board};
 } else {
  const found=await reach(db,company,card,person,board);
  if('state' in found) return found;
  asked={id:found.task.id,board};
 }
 const guessed=await estimateTask(company,asked);
 return guessed.state==='estimated'||guessed.state==='declined'?guessed:wrote(guessed.state);
}

/**
 * Takes a Task back from its Agent: the Engine ends its worker and its open Run and puts the Task back to ready. A Task
 * with no claim to release is idle.
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,board?:string}} asked
 * @param {{store?:any}} [server] the server's own client, which writes the Activity row (#3357)
 * @returns {Promise<{state:'reclaimed',logged:boolean}|{state:'idle'}|Refused>}
 */
export async function reclaimCard(db,{company,person,card,board='default'},{store=serviceDb()}={}) {
 const found=await reach(db,company,card,person,board);
 if('state' in found) return found;
 const {engine,task}=found;
 const [name,seen]=await Promise.all([nameOf(db,person),seenAgents(db,company)]);
 if(!name||!seen) return {state:'failed'};
 const stopped=await engine.board.stop({id:task.id,reason:`Reclaimed by ${name}`});
 if(stopped.state==='idle') return {state:'idle'};
 if(stopped.state!=='stopped') return wrote(stopped.state);
 const logged=await logBoardTask(store,{company,person,act:'task_reclaimed',agent:agentOfProfile(seen,task.assignee),board,card:task.id,title:task.title});
 return {state:'reclaimed',logged};
}

/**
 * A note for a running Task, and the Task started again with it in one act (#4908; Hermes Desktop's "Requeue with note"):
 * the comment under the person's name, the Engine's reclaim, then the Task ready and a tick asked for. A step that fails
 * ends it there and says which (`halfway`): `note` when nothing was done, `stop` when the note is on the Task and its Run
 * goes on, `start` when the Run ended and the Task waits.
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,note:unknown,board?:string}} asked
 * @param {{store?:any}} [server] the server's own client, which writes the Activity row (#3357)
 * @returns {Promise<{state:'restarted',logged:boolean}|{state:'halfway',at:'note'|'stop'|'start'}|{state:'idle'}|Refused>}
 */
export async function restartCard(db,{company,person,card,note,board='default'},{store=serviceDb()}={}) {
 const text=typeof note==='string'?note.trim():'';
 if(!text) return {state:'invalid'};
 if(text.length>commentLimit) return {state:'tooLong'};
 const found=await reach(db,company,card,person,board);
 if('state' in found) return found;
 const {engine,task}=found;
 if(task.status!=='running') return {state:'idle'};
 const [name,seen]=await Promise.all([nameOf(db,person),seenAgents(db,company)]);
 if(!name||!seen) return {state:'failed'};
 if((await engine.board.comment({id:task.id,author:name,body:text})).state!=='commented') return {state:'halfway',at:'note'};
 const stopped=await engine.board.stop({id:task.id,reason:`Started again by ${name} with a note`});
 // A Run that ended by itself meanwhile has nothing to stop: the Task starts again only if it waits to, never one it finished
 // or stopped on a question.
 if(stopped.state!=='stopped'&&stopped.state!=='idle') return {state:'halfway',at:'stop'};
 const logged=stopped.state==='idle'||await logBoardTask(store,{company,person,act:'task_reclaimed',agent:agentOfProfile(seen,task.assignee),board,card:task.id,title:task.title});
 const now=await engine.board.task(task.id);
 if(now.state!=='found') return {state:'halfway',at:'start'};
 if(now.card.status!=='running') {
  if(now.card.status!=='ready'&&(stopped.state==='idle'||(await engine.board.move({id:task.id,status:'ready'})).state!=='moved')) return {state:'halfway',at:'start'};
  await engine.board.dispatch();
 }
 return {state:'restarted',logged};
}

/**
 * Gives a Task to another Agent the person sees, reclaiming its open Run first when `reclaimFirst`, as Hermes's recovery
 * does for a Task still running. The Engine refuses a Task still running when it is not asked to reclaim.
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,agent:unknown,reclaimFirst:unknown,board?:string}} asked
 * @param {{store?:any}} [server] the server's own client, which writes the Activity row (#3357)
 * @returns {Promise<{state:'reassigned',logged:boolean}|{state:'refused',detail:string}|{state:'assigneeInvalid'}|Refused>}
 */
export async function reassignCard(db,{company,person,card,agent:asked,reclaimFirst,board='default'},{store=serviceDb()}={}) {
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
 const logged=await logBoardTask(store,{company,person,act:'task_reassigned',agent,board,card:task.id,title:task.title});
 return {state:'reassigned',logged};
}

/**
 * Ends one of the Task's Runs that is still open: the Engine ends its worker as a reclaim does. A Run of another Task, or
 * one that already ended, is not this person's to end (missing, ended).
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,run:unknown,board?:string}} asked
 * @param {{store?:any}} [server] the server's own client, which writes the Activity row (#3357)
 * @returns {Promise<{state:'terminated',logged:boolean}|{state:'ended'}|Refused>}
 */
export async function terminateCardRun(db,{company,person,card,run,board='default'},{store=serviceDb()}={}) {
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
 const logged=await logBoardTask(store,{company,person,act:'run_terminated',agent:agentOfProfile(seen,open.profile??task.assignee),board,card:task.id,title:task.title});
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
