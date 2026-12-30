import { companyEngine, seenAgents } from './engine/handle.mjs';
import { readBusinessLinesOn } from './business-lines.mjs';
import { cardLine } from './business-lines-skill.mjs';
import { activeMembers, agentsByProfile, asRead, cardRows, readCompanyBoard, shownWithoutAgent } from './company-board.mjs';
import { searchedText } from './board-search.mjs';
import { holdsWords } from './arabic-search.mjs';
import { named } from '../addons/plan-board/public/meant.mjs';
import { bulkCompanyCards, taskIdsOf } from './company-board-bulk.mjs';
import { readCompanyBoards } from './company-boards.mjs';
import { inLanes } from './upkeep-schedule.mjs';
import { logBoardTask, titledForLog } from './board-task-log.mjs';
import { serviceDb } from './company-engine.mjs';
import { isUuid } from './uuid.mjs';

// Archiving and restoring Cards on the board (spec #831, #842; design-reference-card: cwArchive, cwUndo, cwRestore, the
// board's archive icon). A Card is archived with the Engine's own archived status, never deleted, and gtmworks keeps no
// copy of it or of where it was: the Engine's events say that when it is restored (lib/engine/board.mjs).
//
// - Archiving takes the Cards on the reader's board as they read it now (lib/company-board.mjs): a Card that is gone
//   from it meanwhile, or of an Agent hidden from them, is left and named. An Agent working on a Card, or waiting on a
//   person's answer, is stopped only once the person confirmed (`stop`); until then the answer names each thing that
//   stops, and nothing is archived. The Engine stops the open Run in the archive itself.
// - Restoring puts each archived Card the reader may see back where it was, and asks the dispatcher for nothing, so no
//   Run starts from it (where each Card goes back is lib/engine/board.mjs restoreCard's). The Undo of an archive also
//   gives the work back to an Agent that was working on it when the archive stopped it (`undo`), as the reference's
//   Undo does.
// - The archived list is every archived Card the reader may see, newest made first, fifty at a time, searched in the seven
//   fields the live board's search reads (lib/board-search.mjs, #2984) as the interface reads a search (lib/arabic-search.mjs).
// - The search box finds an archived Card by its title, whichever board it was on: the same Cards, of every board, by name
//   alone (`readArchivedNames`, #5276).
// - Archiving and restoring each write one row of the Activity log a Task under the person's name, with its id and its
//   title as it was (log_board_task, #3339), since the Engine's own `archived` event names no actor. The row is the
//   server's own write (#3357), never the reader's own session's. A Task with no
//   Agent carries its title only when its record names no Agent of the Company's, since a row naming no Agent is read by
//   every Member (lib/board-task-log.mjs titledForLog); a row the log does not keep leaves the act as it was and is named
//   in `unlogged`.
//
// `db` is the signed-in person's own session and `me` that person: the route has checked their Role first (Owner, Manager
// or Contributor to archive or restore, any Member to read the list). A Card with no Agent is theirs to see by the board's
// one rule (lib/company-board.mjs shownWithoutAgent). No answer names a profile, the Engine's address or its key.

const archivedPage=50;
// Every board's archive is a read of its own on the Company's one Engine, so a few go at a time (as lib/company-board.mjs).
const boardLanes=4;

/** @typedef {import('./archive-stops').ArchiveStop} ArchiveStop */
/**
 * Archives the Cards on the reader's board: the Engine's own bulk act, once for the whole selection (lib/company-board-bulk.mjs),
 * with a line under the person's name on each Card archived. Without `stop`, a Card an Agent works on or that waits on a
 * person's answer archives nothing and answers what would stop.
 * @param {any} db the reader's own session @param {{company:string,me:string,cards:unknown,stop?:unknown,board?:string}} request
 * @param {{store?:any}} [server] the server's own client, which writes each archived Task's Activity row (#3357)
 * @returns {Promise<{state:'archived',archived:string[],left:string[],unlogged:string[]}|{state:'stops',stops:ArchiveStop[]}|{state:'invalid'|'noEngine'|'refused'|'unreachable'|'failed'}>}
 */
export async function archiveCompanyCards(db,{company,me,cards,stop,board='default'},{store=serviceDb()}={}) {
 const done=await bulkCompanyCards(db,{company,person:me,cards,act:{archive:true,stop},board},{store});
 return done.state==='done'?{state:'archived',archived:done.changed,left:done.left.map(one=>one.id),unlogged:done.unlogged}:done;
}

/**
 * The archived Cards the reader `me` may see, as the Engine holds them: none of an Agent hidden from them, and one with no
 * Agent only by the board's rule (shownWithoutAgent). `every` is what a read of every board asks once for all of them; such a
 * read names Cards only, and leaves their Business lines unread.
 * @param {any} db @param {string} company @param {string} me @param {string} board
 * @param {{engine:ReturnType<typeof companyEngine>,seen:ReturnType<typeof seenAgents>,people:ReturnType<typeof activeMembers>}|null} every
 */
async function seenArchived(db,company,me,board='default',every=null) {
 const [engine,seen,rows,people]=await Promise.all([every?every.engine.then(found=>found&&{...found,board:found.boardFor(board)}):companyEngine(company,{reader:db,board}),
  every?every.seen:seenAgents(db,company),cardRows(db,company,board),every?every.people:activeMembers(db,company)]);
 if(!engine) return /** @type {const} */({state:'noEngine'});
 if(!seen||!rows||!people) return /** @type {const} */({state:'failed'});
 const role=people.get(me)?.role;
 const [read,named]=await Promise.all([engine.board.archived(),every?null:readBusinessLinesOn(engine,company)]);
 if(read.state!=='found') return {state:read.state};
 const {byProfile,hidden}=agentsByProfile(seen,engine.profiles);
 const loose=await shownWithoutAgent(engine,{cards:read.cards,rows,role,seen:new Set(byProfile.keys())});
 const cards=read.cards.filter(card=>card.assignee?!hidden(card.assignee):loose.has(card.id))
  .map(card=>({...card,agent:card.assignee?byProfile.get(card.assignee)??null:null}));
 return /** @type {const} */({state:'found',engine,cards,rows,lines:named?.lines??[]});
}

/**
 * Restores the archived Cards the reader may see (lib/engine/board.mjs restoreCard). An `undo` puts a Card that was
 * being worked on back to ready and asks the dispatcher for a tick, so its Agent goes on as before the archive.
 * @param {any} db the reader's own session @param {{company:string,me:string,cards:unknown,undo?:unknown,board?:string}} request
 * @param {{store?:any}} [server] the server's own client, which writes each restored Task's Activity row (#3357)
 * @returns {Promise<{state:'restored',restored:string[],left:string[],unlogged:string[]}|{state:'invalid'|'noEngine'|'refused'|'unreachable'|'failed'}>}
 */
export async function restoreCompanyCards(db,{company,me,cards,undo,board='default'},{store=serviceDb()}={}) {
 const ids=taskIdsOf(cards);
 if(!isUuid(company)||!ids) return {state:'invalid'};
 const found=await seenArchived(db,company,me,board);
 if(found.state!=='found') return {state:found.state};
 const archived=new Set(found.cards.map(card=>card.id));
 const restored=[]; const left=ids.filter(id=>!archived.has(id)); let working=false;
 // Each Card is some five calls to the Engine, so many go a few at a time, as the log's rows do below.
 const there=ids.filter(id=>archived.has(id));
 for(let at=0;at<there.length;at+=8) {
  const some=there.slice(at,at+8);
  const done=await Promise.all(some.map(id=>found.engine.board.restore(id,{resume:undo===true})));
  some.forEach((id,n)=>{ const one=done[n]; if(one.state==='restored') { restored.push(id); working||=one.was==='running'; } else left.push(id); });
 }
 if(undo===true&&working) await found.engine.board.dispatch();
 // One Activity row a restored Task under the person's name (log_board_task, #3339): the Engine's `archived` event names
 // no actor, so the archive and the restore are gtmworks's to say. A row the log does not keep leaves the restore as it
 // was and is named in `unlogged`.
 /** @type {string[]} */
 const unlogged=[];
 const logOne=async id=>{
  const card=found.cards.find(one=>one.id===id);
  const title=!card?.agent&&card?.title?await titledForLog(found.engine,{card:id,title:card.title}):card?.title??'';
  if(!await logBoardTask(store,{company,person:me,act:'task_restored',agent:card?.agent?.id??null,board,card:id,title})) unlogged.push(id);
 };
 // A few at a time: a batch of two hundred never waits the log's retry pause for each Task in turn.
 for(let at=0;at<restored.length;at+=8) await Promise.all(restored.slice(at,at+8).map(logOne));
 return {state:'restored',restored,left,unlogged};
}

/** @typedef {{id:string,title:string,agent:{id:string,name:string}|null,line:import('./business-lines-skill.mjs').CardLine|null,createdAt:number|null}} ArchivedCard */
/**
 * The archived list from its start: the first `count` (fifty when none is said), newest made first, those whose seven searched fields (its id, title,
 * description, result, latest summary, Agent and Business line, lib/board-search.mjs) hold `query` when it is given.
 * `total` is every archived Card the reader may see, `next` how many to ask for to read
 * fifty more, or null at the end: the list is always read from its start, so one archived or restored meanwhile moves no
 * place in it, and none is skipped or read twice.
 * @param {any} db the reader's own session @param {{company:string,me:string,query?:unknown,count?:unknown,board?:string}} request
 * @returns {Promise<{state:'found',cards:ArchivedCard[],total:number,next:number|null}|{state:'invalid'|'noEngine'|'refused'|'unreachable'|'failed'}>}
 */
export async function readArchivedCards(db,{company,me,query='',count=archivedPage,board='default'}) {
 const shown=Number(count);
 if(!isUuid(company)||typeof query!=='string'||query.length>200||!Number.isSafeInteger(shown)||shown<1) return {state:'invalid'};
 const found=await seenArchived(db,company,me,board);
 if(found.state!=='found') return {state:found.state};
 const all=[...found.cards].sort((a,b)=>(b.createdAt??0)-(a.createdAt??0)||(a.id<b.id?1:-1));
 // A result or summary is read as the live board reads it (asRead): an Agent's file paths out, so no path or profile is found.
 const matched=query.trim()?named(all,query,(card,words)=>holdsWords(searchedText({id:card.id,title:card.title,description:card.body,result:asRead(card.result),
  summary:asRead(card.latestSummary),agent:card.agent,line:cardLine(card.tenant,found.lines)}),words)):all;
 const cards=matched.slice(0,shown).map(card=>({id:card.id,title:card.title,agent:card.agent,
  // An archived Card keeps its tenant: a line removed since shows as a name that is not a line (#1158).
  line:cardLine(card.tenant,found.lines),createdAt:card.createdAt}));
 return {state:'found',cards,total:all.length,next:shown<matched.length?shown+archivedPage:null};
}

/**
 * Every archived Card the reader may see, on whichever board of the Company's it was (an archived board's are left out, as
 * readCompanyCards leaves them), by its id, its title and its board alone, newest made first: what the search box finds it by
 * (#5276). The read is whole: when any board does not answer, the answer is that board's state, never a list one board short.
 * @param {any} db the reader's own session @param {{company:string,me:string}} reader
 * @returns {Promise<{state:'found',cards:{id:string,title:string,board:{slug:string,name:string}}[]}|{state:'invalid'|'noEngine'|'refused'|'unreachable'|'failed'}>}
 */
export async function readArchivedNames(db,{company,me}) {
 const listed=await readCompanyBoards(db,{company});
 if(listed.state!=='found') return {state:listed.state};
 const every={engine:companyEngine(company,{reader:db}),seen:seenAgents(db,company),people:activeMembers(db,company)};
 /** @type {{id:string,title:string,createdAt:number|null,board:{slug:string,name:string}}[]} */
 const cards=[];
 /** @type {{state:'noEngine'|'refused'|'unreachable'|'failed'}|null} */
 let unread=null;
 await inLanes(listed.boards.filter(board=>!board.archived),boardLanes,async({slug,name})=>{
  const found=await seenArchived(db,company,me,slug,every);
  if(found.state==='found') cards.push(...found.cards.map(({id,title,createdAt})=>({id,title,createdAt,board:{slug,name}})));
  else unread={state:found.state};
 });
 return unread??{state:'found',cards:cards.sort((a,b)=>(b.createdAt??0)-(a.createdAt??0)||(a.id<b.id?1:-1)).map(({id,title,board})=>({id,title,board}))};
}
