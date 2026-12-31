import { companyEngine, seenAgents } from './engine/handle.mjs';
import { bulkTasks } from './engine/handle/task-bulk.mjs';
import { canMove } from './board-columns.mjs';
import { bulkLimit } from './task-id.mjs';
import { activeMembers, readCompanyBoard } from './company-board.mjs';
import { agentProfile, assigneeOf } from './company-board-cards.mjs';
import { isTaskId } from './task-id.mjs';
import { isUuid } from './uuid.mjs';
import { doneByLine, doneBySummary } from './card-done-line.mjs';
import { logBoardTask, titledForLog } from './board-task-log.mjs';
import { serviceDb } from './company-engine.mjs';

// The bulk bar's acts (spec #2118, #2160; the Engine's own page: BulkActionBar, POST /tasks/bulk): one act applied to every
// Task a person selected, as the Engine's own bulk route applies it, in one call for the whole selection. gtmworks writes no
// loop of its own over the Tasks and no rule of the Engine's: the Engine decides Task by Task (one Task's refusal never
// stops another), answers one result for each, and gtmworks reads which Tasks changed from them.
//
// The act is one of: a status (the bulk bar's → todo, → ready, Block, Unblock and Complete, and a drag of several selected
// Tasks into a column), an archive, a priority, or an Agent (with "Stop running work first" to stop a running Task's Run before it
// changes hands).
// - A status goes only to a Task the Engine's own manual allow-list takes from where it is (lib/board-columns.mjs
//   canMove), the same refusal a single Task gets (lib/company-card-edit.mjs); a Task already there is left alone, and so
//   is one that is no longer in the column the person saw it in (`was`, by Task), named as moved. The Engine's own refusal
//   still decides: a Task waiting for an open one is not done, and it says it waits.
// - An archive names, without archiving, what it would stop (an Agent at work, a question waiting on a person) until
//   `stop` says the person confirmed (the one confirmation, app/board-archive.tsx).
// - The Tasks are those on the reader's board as they read it (lib/company-board.mjs): one gone from it meanwhile, or of an
//   Agent hidden from them, is left and named, never changed.
// - Each Task that changed gets one comment under the person's name, so the Task's own log and the Activity say who did
//   it (the Engine records no identity on a write, ADR 0050 item 6), and each archived Task one row of the Activity log
//   under the person's name with its title (log_board_task, #3339: the Engine's `archived` event names no actor), written
//   with the server's own client, since the function is the server's alone (#3357); a row
//   the log does not keep leaves the Task's change as it was and is named in `unlogged`, for the person to be told. The
//   dispatcher is asked for one tick when a Task may have become startable.
//
// `db` is the signed-in person's own session: the route has checked their Role (Owner, Manager or Contributor) before
// anything here reaches the Engine. No answer names a profile, the Engine's address or its key.

const most=bulkLimit;
const priorityLimit=1_000_000;
const textLimit=20000;
const noteLimit=500;

/** @typedef {import('./archive-stops').ArchiveStop} ArchiveStop */
/** @typedef {'missing'|'engine'|'waits'|'busy'|'moved'} LeftWhy */
/** @typedef {{id:string,why:LeftWhy}} Left */
/** @typedef {{status:unknown,was?:unknown,summary?:unknown}|{archive:true,stop?:unknown}|{priority:unknown}|{assignee:unknown,reclaimFirst?:unknown}} BulkAct */
/** @typedef {{state:'done',changed:string[],left:Left[],unnamed:string[],unlogged:string[]}|{state:'stops',stops:ArchiveStop[]}|{state:'invalid'|'noEngine'|'refused'|'unreachable'|'failed'}} BulkAnswer */

/** The Tasks a request names: one to two hundred distinct task ids, or null. @param {unknown} cards */
export function taskIdsOf(cards) {
 if(!Array.isArray(cards)||!cards.length||cards.length>most||!cards.every(isTaskId)) return null;
 return [...new Set(/** @type {string[]} */(cards))];
}

/** Why the Engine left a Task as it was, from the line it answered. @param {string} error @param {boolean} assigning @returns {LeftWhy} */
const whyLeft=(error,assigning)=>/not found/i.test(error)?'missing':/parent/i.test(error)?'waits':assigning?'busy':'engine';

/**
 * Applies one act to the Tasks `cards` on the Company's board, as the reader `person` may reach them.
 * @param {any} db the reader's own session @param {{company:string,person:string,cards:unknown,act:BulkAct,board?:string}} request
 * @param {{store?:any}} [server] the server's own client, which writes an archived Task's Activity row (#3357)
 * @returns {Promise<BulkAnswer>}
 */
export async function bulkCompanyCards(db,{company,person,cards,act,board:boardSlug='default'},{store=serviceDb()}={}) {
 const ids=taskIdsOf(cards);
 if(!isUuid(company)||!ids||!act||typeof act!=='object') return {state:'invalid'};
 const [board,engine,seen,people]=await Promise.all([readCompanyBoard(db,{company,me:person,board:boardSlug}),companyEngine(company,{reader:db,board:boardSlug}),seenAgents(db,company),activeMembers(db,company)]);
 if(board.state!=='found') return {state:board.state};
 if(!engine) return {state:'noEngine'};
 if(!seen||!people) return {state:'failed'};
 const shown=new Map(board.cards.map(card=>[card.id,card]));
 /** @type {Left[]} */
 const left=ids.filter(id=>!shown.has(id)).map(id=>({id,why:/** @type {LeftWhy} */('missing')}));
 let targets=ids.filter(id=>shown.has(id));
 const name=people.get(person)?.name.trim().slice(0,200)||'';
 /** @type {Parameters<typeof bulkTasks>[1]} */
 let asked={ids:[]};
 /** What each changed Task's comment says (none: it is said already), and whether the dispatcher is asked for a tick. */
 let note='';
 /** @type {(changed:string[])=>boolean} */
 let wakes=()=>false;
 let assigning=false;

 if('archive' in act) {
  if(act.archive!==true) return {state:'invalid'};
  /** @type {ArchiveStop[]} */
  const stops=targets.map(id=>/** @type {import('./company-board.mjs').BoardCard} */(shown.get(id))).flatMap(card=>{
   const kind=card.symbol?.kind==='working'?'run':card.symbol?.kind==='question'?'question':null;
   return kind?[{about:card.id,kind,title:card.title,agent:card.agent?.name??null,agent_id:card.agent?.id??null}]:[];
  });
  if(stops.length&&act.stop!==true) return {state:'stops',stops};
  asked={ids:targets,archive:true}; note=`Archived by ${name}`;
 } else if('status' in act) {
  const to=act.status;
  const workflow={columns:board.columns,manual:board.manual,archived:board.archived};
  if(typeof to!=='string'||!to||to===workflow.archived||!workflow.columns.some(column=>column.key===to)) return {state:'invalid'};
  const summary=typeof act.summary==='string'?act.summary.trim():'';
  if(summary.length>textLimit) return {state:'invalid'};
  // A Task already in the column is left alone; one the Engine's allow-list does not take from where it is is refused as a
  // single Task is (a refusal the board says in its words, not a change someone else made meanwhile).
  const columnNow=(/** @type {string} */ id)=>/** @type {any} */(shown.get(id)).column;
  const was=act.was&&typeof act.was==='object'?/** @type {Record<string,unknown>} */(act.was):{};
  // An Undo names each column the dispatcher alone may have carried a Task to since (undoSeen).
  const movedSince=(/** @type {string} */ id)=>{ const saw=[was[id]].flat().filter(one=>typeof one==='string'); return saw.length>0&&!saw.includes(columnNow(id)); };
  // One already in the column asked for is told of only when a completion's note was meant for it.
  for(const id of targets) if(movedSince(id)&&(columnNow(id)!==to||summary)) left.push({id,why:'moved'});
  // An Undo to Ready of a Task already started again is where it asked: its Run is not stopped to put it there.
  const startedAgain=(/** @type {string} */ id)=>Array.isArray(was[id])&&to==='ready'&&columnNow(id)==='running';
  const moving=targets.filter(id=>!movedSince(id)&&columnNow(id)!==to&&!startedAgain(id));
  for(const id of moving) if(!canMove(workflow,columnNow(id),to)) left.push({id,why:'engine'});
  targets=moving.filter(id=>canMove(workflow,columnNow(id),to));
  // The Engine completes only with a line of evidence: it names the person, and the typed summary follows it as it does
  // from the Task window (lib/company-card-edit.mjs); the result is the typed summary alone.
  asked={ids:targets,status:to,...to==='done'?{summary:doneBySummary(name,summary),...summary?{result:summary}:{}}:{}};
  note=to==='done'?doneByLine(name):`Status changed to ${to} by ${name}`;
  // A Task that is done frees those waiting for it; one made ready starts only when it has an Agent.
  wakes=changed=>to==='done'||to==='ready'&&changed.some(id=>!!shown.get(id)?.agent);
 } else if('priority' in act) {
  const priority=act.priority;
  if(typeof priority!=='number'||!Number.isSafeInteger(priority)||Math.abs(priority)>priorityLimit) return {state:'invalid'};
  asked={ids:targets,priority}; note=`Priority changed to ${priority} by ${name}`;
 } else if('assignee' in act) {
  const who=assigneeOf(act.assignee);
  if(who===undefined||act.reclaimFirst!==undefined&&typeof act.reclaimFirst!=='boolean') return {state:'invalid'};
  const profile=who?agentProfile(seen,who):null;
  if(who&&!profile) return {state:'invalid'};
  const agent=who?String(seen.find(row=>row.agent===who)?.name??''):'';
  assigning=true; wakes=()=>!!profile;
  asked={ids:targets,assignee:profile,...act.reclaimFirst===true?{reclaimFirst:true}:{}};
  note=profile?`Given to ${agent} by ${name}`:`Unassigned by ${name}`;
 } else return {state:'invalid'};

 /** @type {string[]} */
 const changed=[];
 if(targets.length) {
  const done=await bulkTasks(company,asked,boardSlug);
  if(done.state!=='done') return {state:done.state==='invalid'?'invalid':done.state};
  const results=new Map(done.results.map(row=>[row.id,row]));
  for(const id of targets) {
   const row=results.get(id);
   if(row?.ok) changed.push(id); else left.push({id,why:whyLeft(row?.error??'',assigning)});
  }
 }
 // One comment under the person's name on each Task that changed; the Activity reads who did it from it. A comment the
 // Engine does not take changes nothing already done: the Task is named in `unnamed`, for the person to be told.
 /** @type {string[]} */
 const unnamed=[];
 if(note&&name) for(let at=0;at<changed.length;at+=8) await Promise.all(changed.slice(at,at+8).map(async id=>{
  const written=await engine.board.comment({id,author:name,body:note.slice(0,noteLimit)});
  if(written.state!=='commented') unnamed.push(id);
 }));
 /** @type {string[]} */
 const unlogged=[];
 if('archive' in act) {
  const logOne=async id=>{
   const card=/** @type {import('./company-board.mjs').BoardCard} */(shown.get(id));
   // A row naming no Agent is read by every Member, so a Task with no Agent carries its title only when its record names
   // no Agent of the Company's at all (lib/board-task-log.mjs titledForLog).
   const title=card.agent||!card.title?card.title:await titledForLog(engine,{card:id,title:card.title});
   if(!await logBoardTask(store,{company,person,act:'task_archived',agent:card.agent?.id??null,board:boardSlug,card:id,title})) unlogged.push(id);
  };
  // A few at a time: a batch of two hundred never waits the log's retry pause for each Task in turn.
  for(let at=0;at<changed.length;at+=8) await Promise.all(changed.slice(at,at+8).map(logOne));
 }
 if(changed.length&&wakes(changed)) await engine.board.dispatch();
 return {state:'done',changed,left,unnamed,unlogged};
}
