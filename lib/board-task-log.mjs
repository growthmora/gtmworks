import { randomUUID } from 'node:crypto';

// One row of the Activity log for an act on a Task of the Engine's Kanban board (public.log_board_task, #2159): the
// person is the row's actor, and the Task is named by its id and its title as it was, never by a profile. A row is
// written once the Engine has done the act (#2159, #2161, #3339).
/**
 * @param {any} db the person's own session
 * @param {{company:string,act:'task_reclaimed'|'task_reassigned'|'run_terminated'|'task_archived'|'task_restored',agent:string|null,card:string,title:string}} line
 * @returns {Promise<boolean>} whether the row is in the log now
 */
export async function logBoardTask(db,{company,act,agent,card,title}) {
 const change=randomUUID();
 const call=()=>Promise.resolve().then(()=>db.rpc('log_board_task',{c:company,act,agent,task:card,title,change})).catch(()=>({error:{message:'unreachable'}}));
 /** @type {{error?:{message?:string}|null}} */
 let answer=await call();
 for(let attempt=1;answer.error&&attempt<3;attempt++) { await new Promise(done=>setTimeout(done,attempt*250)); answer=await call(); }
 if(answer.error) { console.error('Task act not logged:',company,act,answer.error.message||'unknown error'); return false; }
 return true;
}
