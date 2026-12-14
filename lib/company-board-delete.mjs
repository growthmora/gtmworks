import { randomUUID } from 'node:crypto';
import { deleteTask } from './engine/handle/task-delete.mjs';
import { readCompanyBoard } from './company-board.mjs';
import { readTaskWindow } from './engine/handle/task-window.mjs';
import { taskIdsOf } from './company-board-bulk.mjs';
import { serviceDb } from './company-engine.mjs';
import { isUuid } from './uuid.mjs';

// Deleting Tasks for good (spec #2118, #2161; ADR 0050 items 3 and 6; the Engine's own page: the Trash drop zone,
// deleteTask, deleteSelected, DELETE /tasks/{id}): an Administrator or a Manager deletes the Tasks they chose, from the
// Trash zone, from the Task window or from the bulk bar. The Engine does the delete, a Task at a time as its own page does
// it (it has no bulk delete), and a Task's comments, files, Runs and links go with it: there is no way back, so the one
// confirmation (app/board-delete.tsx) says so before this is reached. gtmworks writes no rule of the Engine's; what it adds is
// what is about people (ADR 0033):
// - the Role, checked by the route before anything here (an Administrator or a Manager), and again by the database's own function,
//   which refuses every other person;
// - one row of the Activity log under the person's name with the Task's title as it was (log_task_deleted), written once
//   the Engine has deleted it, in the same step that forgets gtmworks's own row beside the Task (public.kanban_cards), with
//   the server's own client: the function is the server's alone, so no session can put a delete in the log that the Engine
//   did not do (#3357);
// - the Tasks are those on the reader's board as they read it (lib/company-board.mjs): one gone from it meanwhile, an
//   archived one, or one of an Agent hidden from them, is left and named, never deleted.
//
// `db` is the signed-in person's own session. No answer names a profile, the Engine's address or its key.

/** @typedef {{id:string,why:'missing'|'engine'}} Left */
/** @typedef {{state:'done',deleted:string[],left:Left[],unlogged:string[]}|{state:'invalid'|'noEngine'|'refused'|'unreachable'|'failed'}} DeleteAnswer */

/**
 * The one Activity log row of a delete, tried again a moment later with the same change id; whether it is in the log now.
 * @param {any} store the server's own database client
 * @param {{company:string,person:string,board:string,card:string,title:string,agent:string|null}} line
 */
async function logTaskDeleted(store,{company,person,board,card,title,agent}) {
 if(!store) { console.error('Task delete not logged: no server database',company); return false; }
 const change=randomUUID();
 const call=()=>Promise.resolve().then(()=>store.rpc('log_task_deleted',{c:company,board,task:card,title,agent,change,person})).catch(()=>({error:{message:'unreachable'}}));
 /** @type {{error?:{message?:string}|null}} */
 let answer=await call();
 for(let attempt=1;answer.error&&attempt<3;attempt++) { await new Promise(done=>setTimeout(done,attempt*250)); answer=await call(); }
 if(answer.error) { console.error('Task delete not logged:',company,answer.error.message||'unknown error'); return false; }
 return true;
}

/**
 * Whether the Engine itself says it no longer holds the Task, in any state (an archived Task is still held): its own read of
 * the Task answers 404. The board read cannot say it, as it leaves archived Tasks and those of Agents hidden from the reader out.
 * @param {string} company @param {string} card @param {string} board
 */
async function goneFromEngine(company,card,board) {
 return (await readTaskWindow(company,card,board)).state==='missing';
}

/**
 * Deletes the Tasks `cards` of the Company's board for good, as the reader `person` may reach them.
 * @param {any} db the reader's own session @param {{company:string,person:string,cards:unknown,board?:string}} request
 * @param {{store?:any}} [server] the server's own client, which writes each deleted Task's Activity row (#3357)
 * @returns {Promise<DeleteAnswer>}
 */
export async function deleteCompanyCards(db,{company,person,cards,board:boardSlug='default'},{store=serviceDb()}={}) {
 const ids=taskIdsOf(cards);
 if(!isUuid(company)||!ids) return {state:'invalid'};
 const board=await readCompanyBoard(db,{company,me:person,board:boardSlug});
 if(board.state!=='found') return {state:board.state};
 const shown=new Map(board.cards.map(card=>[card.id,card]));
 /** @type {Left[]} */
 const left=ids.filter(id=>!shown.has(id)).map(id=>({id,why:'missing'}));
 const targets=ids.filter(id=>shown.has(id));
 /** @type {string[]} */
 const deleted=[];
 /** @type {string[]} */
 const unlogged=[];
 /** @type {'refused'|'unreachable'|'failed'|'noEngine'|'invalid'|null} */
 let halted=null;
 for(const [at,id] of targets.entries()) {
  let done=await deleteTask(company,id,boardSlug);
  // An answer lost after the Engine took the delete (a connection that closed, a reply that never came) leaves the Task
  // gone and unnamed: the Engine is asked for the Task itself, and one it no longer holds, in any state, that was on the board a
  // moment ago was deleted by this request, so it is logged as one. A Task already gone is never here: it was not on the first read.
  if((done.state==='unreachable'||done.state==='failed')&&await goneFromEngine(company,id,boardSlug)) done={state:'deleted'};
  if(done.state==='missing') { left.push({id,why:'missing'}); continue; }
  if(done.state!=='deleted') {
   // The Engine does not answer or refuses: the Tasks after this one are not asked, so a stopped Engine costs one wait.
   halted=done.state;
   left.push(...targets.slice(at).map(rest=>({id:rest,why:/** @type {const} */('engine')})));
   break;
  }
  deleted.push(id);
  const card=/** @type {import('./company-board.mjs').BoardCard} */(shown.get(id));
  if(!await logTaskDeleted(store,{company,person,board:boardSlug,card:id,title:card.title,agent:card.agent?.id??null})) unlogged.push(id);
 }
 if(halted&&!deleted.length) return {state:halted};
 return {state:'done',deleted,left,unlogged};
}
