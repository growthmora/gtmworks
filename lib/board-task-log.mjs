import { randomUUID } from 'node:crypto';

// One row of the Activity log for an act on a Task of the Engine's Kanban board (public.log_board_task, #2159): the person
// is the row's actor, and the Task is named by its id, its board's slug
// (#5283: its line in the log opens it) and its title as it was, never by a profile. The function is the
// server's alone (#3357): it cannot see whether the Engine act happened, so only the route that has just answered the
// Engine's own act writes the row, with the person its Role check named. A signed-in session cannot put a Task act in the
// log at all.
/**
 * @param {any} store the server's own database client
 * @param {{company:string,person:string,act:'task_reclaimed'|'task_reassigned'|'run_terminated'|'task_archived'|'task_restored',agent:string|null,board:string,card:string,title:string}} line
 * @returns {Promise<boolean>} whether the row is in the log now
 */
export async function logBoardTask(store,{company,person,act,agent,board,card,title}) {
 if(!store) { console.error('Task act not logged: no server database',company,act); return false; }
 const change=randomUUID();
 const call=()=>Promise.resolve().then(()=>store.rpc('log_board_task',{c:company,person,act,agent,board,task:card,title,change})).catch(()=>({error:{message:'unreachable'}}));
 /** @type {{error?:{message?:string}|null}} */
 let answer=await call();
 for(let attempt=1;answer.error&&attempt<3;attempt++) { await new Promise(done=>setTimeout(done,attempt*250)); answer=await call(); }
 if(answer.error) { console.error('Task act not logged:',company,act,answer.error.message||'unknown error'); return false; }
 return true;
}

/**
 * The title a row of a Task with no Agent on the board may carry. A row naming no Agent is read by every Member, and the
 * Task's own record may name an Agent hidden from some of them (every assignee it had, and the profile of every Run, which
 * unassigning keeps): its title is kept only when that record names no Agent of the Company at all (#3339; the same rule
 * as the delete's row, #2528).
 * @param {{profiles:string[],board:{task:(id:string)=>Promise<{state:string,card?:any}>}}} engine
 * @param {{card:string,title:string}} task
 * @returns {Promise<string>}
 */
export async function titledForLog(engine,{card,title}) {
 if(!title) return '';
 const read=await engine.board.task(card).catch(()=>null);
 if(read?.state!=='found') return '';
 const named=[...read.card.events.map((/** @type {{assignee?:string|null}} */ event)=>event.assignee),
  ...read.card.runs.map((/** @type {{profile:string|null}} */ run)=>run.profile)];
 return named.some(profile=>typeof profile==='string'&&engine.profiles.includes(profile))?'':title;
}
