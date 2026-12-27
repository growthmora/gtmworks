import { companyEngine, seenAgents } from './engine/handle.mjs';
import { cardSymbol, columnOfCard, waitsOn, waitsOnReader } from './board-columns.mjs';
import { readCompanyBoards } from './company-boards.mjs';
import { roleAtLeast } from './member-roles.mjs';
import { readBusinessLinesOn } from './business-lines.mjs';
import { cardLine } from './business-lines-skill.mjs';
import { staleIn, staleOf } from './board-stale.mjs';
import { anyAgent, takeFileTags } from './media-tags.mjs';
import { memberRole } from './shared-reads.mjs';

// The board a Member reads (spec #831, #834; the Kanban board, #2154; several boards, #2162): the Company's Engine's own
// Kanban board the person chose in their browser, read through the Engine handle as the reader may see it, and made into
// what the board draws. Its columns, their order,
// their labels and the moves a person may ask for are the Engine's own workflow (GET /workflow), never a table here.
// gtmworks keeps none of it (ADR 0033): every read asks the Engine, and the browser keeps the last good read (ADR 0030).
//
// `db` is the signed-in person's own session. The Company's Engine is found for a Member only, with every Engine profile
// of the Company (company_engine_target), and the Agents they see with the profile each runs on (company_app_agents). A
// Task given to a profile of the Company whose Agent is hidden from the reader is not on their board, as an Agent hidden
// from them is missing everywhere (ADR 0031); one given to a profile that is no Agent of the Company's (the Engine's
// own) shows no Agent. No answer names a profile, the Engine's address or its key.

/** @typedef {import('./engine/board.mjs').EngineWorkflow} EngineWorkflow */
// A description is sent whole up to the room a Task's description has when it is made (lib/company-board-cards.mjs), so
// search reads it as the Engine's own page does; a result, which no limit bounds on the Engine, is sent up to the same room.
// The latest summary needs none: the Engine's board answers its first 200 characters.
const searchTextLimit=20000;
// A Run no worker has reported on for this many seconds has gone quiet (Hermes Desktop: ui.tsx arcState).
const quietAfter=120;
// A result or a summary an Agent wrote, as a person reads it in the Task window (lib/company-card.mjs withoutFiles): its file
// tags out and each bare path in an Agent's work folder named by its file, so the board names no path or profile. The board
// serves no file, so it reads every Agent's folder (`anyAgent`): a path an earlier Agent wrote before the Task was given to
// another goes too. The text is cut after its paths are out, so no half of one is left at the cut.
/** @param {string} text */
export const asRead=text=>takeFileTags(text,anyAgent).body.slice(0,searchTextLimit);
// A Task's Business line is the Engine's `tenant` mapped to one of the Company's lines, Whole Company or a name that is
// not a line (#1158, lib/business-lines-skill.mjs cardLine): the board and its filter go by the line.
// Whom a Task waits on (#841): a Member by name (`person`), or every Administrator and Manager (`person` null), and
// whether that is the reader (`mine`); null when it waits on no one. Worked out on each read, never kept.
/** @typedef {{mine:boolean,person:{id:string,name:string}|null,writers?:true}} CardWaits */
// The one Task type of the board, here and in the browser (app/board-read.ts, #905). The board read always answers every
// field; the browser draws a Task without the ones it may do without (`?`).
// `completedAt` is when the Engine finished it (its completed_at, epoch seconds), and `stoppedAt` when it stopped it (its
// latest `gave_up`, `blocked` or `crashed` event, or its latest Run's end), which Numbers' agents' week reads (#3284, #3339).
// What a face adds to it (#2156), as the Engine's own page draws a Task: its priority, its children done of all, the Tasks
// it is linked to, its warnings (severity, kinds and when, no more), `needsAssignee` (Ready with no Agent, or with one removed
// since, #4251: the dispatcher skips it), `staleIn` (the seconds until that border next changes or its Run goes quiet, so the board reads again when one is due) and `stale` (the amber or red border the Engine gives it by its age and status, lib/board-stale.mjs) and its
// description, its result and its latest Run's summary, which search reads with its id, title, Agent and line (#2941).
// What it says of its Run and its block (#4908): `runAt` is when its current Run began, `quiet` whether that Run's worker has
// not been heard from for two minutes, by the Engine's own heartbeat (as Hermes Desktop has it: ui.tsx arcState), and
// `blockKind` what holds a blocked Task, in the Engine's kinds. `taker` is the board's default Agent, which the dispatcher
// gives a Ready Task with none (kanban.default_assignee), so that Task needs none; with no name when the reader does not
// see that Agent. While the Engine does not say whether it has one, the Task says neither. `held` is a Task the model provider
// did not take, which the Engine tries again by itself (#5382, lib/engine/board.mjs).
/** @typedef {{count:number,severity:'warning'|'error'|'critical',kinds:string[],latestAt:number}} CardWarnings */
/** @typedef {{id:string,title:string,column:string,symbol:import('./board-columns.mjs').CardSymbol|null,agent:{id:string,name:string}|null,waits?:CardWaits|null,comments:number,createdAt?:number|null,completedAt?:number|null,stoppedAt?:number|null,line?:import('./business-lines-skill.mjs').CardLine|null,
 * priority?:number,progress?:{done:number,total:number}|null,linked?:number,warnings?:CardWarnings|null,needsAssignee?:boolean,taker?:{id:string,name:string}|null,runAt?:number|null,quiet?:boolean,blockKind?:string|null,held?:true,assigned?:boolean,stale?:'amber'|'red'|null,staleIn?:number|null,description?:string,result?:string,summary?:string,
 * made?:true,board?:{slug:string,name:string}}} BoardCard */
// A line as the board offers it (#1158): its slug, the Task's tenant, and its name. Its description stays in its Skill.
/** @typedef {{slug:string,name:string}} BoardLine */

/**
 * `me` is the reader, whom the answer says each Task does or does not wait on, and whose Role shows a Task with no
 * Agent (shownWithoutAgent; null: a read for no one, which says no Task waits on the reader and shows no such Task).
 * @param {any} db the reader's own session @param {{company:string,me:string|null,board?:string,week?:boolean,includeArchived?:boolean}} target
 * The answer carries the Company's lines (none when it has none), read from its shared space with the board: a board
 * whose lines the Engine does not answer is not read, so the browser keeps its last good read whole. It carries the
 * Engine's workflow too, so the columns are the Engine's in the Engine's order. `week` adds what Numbers' agents' week
 * needs (#3339): when each stopped Card stopped, and the Tasks the Engine finished in the last 30 days that a person has
 * since archived (#3369: the seven-day week filters its own, and a 30-day Numbers period counts them), live and archived
 * membership from the week read's one Engine answer (no read that does not show that week pays for them). The same
 * hidden-Agent rule filters both lists. `includeArchived` adds every archived Card the reader may see, apart from the live ones, for the
 * Library (#3189), which lists a file of an archived Task too; `archiveFailed` says the archive was too much to read
 * with the live board, so the live Cards are still there and the Library says some files may be missing.
 * `orchestrator` says whether the Engine breaks a new Triage Task up by itself (auto_decompose, #4908), which every Role
 * reads; null when the Engine did not say.
 * @returns {Promise<{state:'found',orchestrator?:{auto:boolean}|null,cards:BoardCard[],archivedCards?:BoardCard[],archiveFailed?:boolean,archivedDone?:BoardCard[],main:{id:string,name:string}|null,lines:BoardLine[],columns:import('./engine/board.mjs').EngineWorkflowColumn[],manual:Record<string,string[]>,archived:string}|{state:'noEngine'|'refused'|'unreachable'|'failed'}>}
 */
export async function readCompanyBoard(db,{company,me,board='default',week=false,includeArchived=false}) {
 const reads=companyReads(db,company,companyEngine(company,{reader:db,board}));
 return await boardOf(db,{company,me,board,week,includeArchived},reads);
}

// What a board's read asks that is the Company's and not the one board's: its Engine, the Agents the reader sees, its
// Members, its Business lines and the Engine's one workflow. Every board of a Company is read with the same (#4510).
/** @param {any} db @param {string} company @param {ReturnType<typeof companyEngine>} engine */
function companyReads(db,company,engine) {
 const shared={engine,seen:seenAgents(db,company),people:activeMembers(db,company),
  named:engine.then(found=>found?readBusinessLinesOn(found,company):null),shape:engine.then(found=>found?found.board.workflow():null)};
 // A board that ends before it waits for one of these leaves no failure of it unheard: each board that waits still sees it.
 for(const read of Object.values(shared)) Promise.resolve(read).catch(()=>{});
 return shared;
}

// `words` off leaves out what search alone reads, each Task's description, result and summary, which are cleaned one by one.
/** @param {any} db @param {{company:string,me:string|null,board:string,week?:boolean,includeArchived?:boolean,words?:boolean}} target @param {ReturnType<typeof companyReads>} shared */
async function boardOf(db,{company,me,board,week=false,includeArchived=false,words=true},shared) {
 const [found,seen,rows,people]=await Promise.all([shared.engine,shared.seen,cardRows(db,company,board),shared.people]);
 if(!found) return {state:'noEngine'};
 const engine={profiles:found.profiles,board:found.boardFor(board)};
 if(!seen||!rows||!people) return {state:'failed'};
 const reader={me:me??'',role:me?people.get(me)?.role:null};
 const ids=new Set(people.keys());
 // The page's board alone asks the orchestration settings: the read of every board draws no Task that waits for an Agent.
 const [first,named,shape,settings]=await Promise.all([engine.board.read(week?{week:true}:includeArchived?{includeArchived:true}:undefined),shared.named,shared.shape,
  words?found.board.orchestration.read():null]);
 const orchestration=settings?.state==='found'?settings.settings:null;
 if(!named||!shape) return {state:'noEngine'};
 let read=first;
 let archiveFailed=false;
 // The archive rides the live board's one answer (#3189): an answer over the Engine client's size limit loses every live
 // Card with it, so the board is read again without the archive, and the Library says some files may be missing.
 if(includeArchived&&read.state==='failed') { archiveFailed=true; read=await engine.board.read(); }
 if(read.state!=='found') return {state:read.state};
 if(!named.lines) return {state:named.state==='refused'?'refused':named.state==='failed'?'failed':'unreachable'};
 if(shape.state!=='found') return {state:shape.state==='refused'?'refused':shape.state==='failed'?'failed':'unreachable'};
 const workflow=shape.workflow;
 const lines=named.lines.map(line=>({slug:line.slug,name:line.name}));
 const {byProfile,hidden}=agentsByProfile(seen,engine.profiles);
 const everything=includeArchived?[...read.cards,...(read.archived??[])]:read.cards;
 const loose=await shownWithoutAgent(engine,{cards:everything,rows,role:reader.role,seen:new Set(byProfile.keys())});
 /** @type {BoardCard[]} */
 const cards=[];
 // An Agent's own profile the Company no longer has: the Agent was removed for good, and its profile with it (#1099).
 const kept=new Set(engine.profiles);
 const gone=(/** @type {string} */ profile)=>/^ag-[0-9a-f]{32}$/.test(profile)&&!kept.has(profile);
 const now=Math.floor(Date.now()/1000);
 // A default Agent removed for good takes nothing (#4251), so the board has none.
 const taker=orchestration?.defaultAssignee&&!gone(orchestration.defaultAssignee)?byProfile.get(orchestration.defaultAssignee)??{id:'',name:''}:null;
 /** @type {BoardCard[]} */
 const archivedCards=[];
 for(const card of everything) {
  const archived=card.status==='archived';
  const column=archived?workflow.archived:columnOfCard(workflow,card);
  const agent=card.assignee?byProfile.get(card.assignee)??null:null;
  if(!column||hidden(card.assignee)||!card.assignee&&!loose.has(card.id)) continue;
  const row=rows.get(card.id);
  const waits=waitsOn({status:card.status,blockLoop:card.blockLoop,reviewFailed:card.reviewFailed,gaveUp:card.gaveUp,failures:card.failures,maker:row?.maker??null},ids);
  const on=waits&&'person' in waits?waits.person:null;
  const running=card.status==='running'; const loosely=card.status==='ready'&&!card.assignee;
  const quietIn=running&&card.beatAt!==null?card.beatAt+quietAfter-now:null;
  const due=[staleIn(card.status,card.age),quietIn].filter(seconds=>seconds!==null&&seconds>0);
  (archived?archivedCards:cards).push({id:card.id,title:card.title,column,symbol:cardSymbol(card),agent,
   waits:waits&&{mine:waitsOnReader(waits,reader),person:on?{id:on,name:people.get(on)?.name??''}:null,...'writers' in waits?{writers:true}:{}},comments:card.comments,createdAt:card.createdAt,completedAt:card.completedAt,stoppedAt:card.stoppedAt,line:cardLine(card.tenant,lines),
   priority:card.priority,progress:card.progress,linked:card.linked,warnings:card.warnings,needsAssignee:loosely?!!orchestration&&!taker:card.status==='ready'&&gone(card.assignee),taker:loosely?taker:null,
   runAt:running?card.runAt:null,quiet:quietIn!==null&&quietIn<=0,blockKind:card.status==='blocked'?card.blockKind:null,...card.held?{held:/** @type {const} */(true)}:{},assigned:!!card.assignee,stale:staleOf(card.status,card.age),staleIn:due.length?Math.min(.../** @type {number[]} */(due)):null,
   ...me&&row?.maker===me?{made:true}:{},...words?{description:card.body.slice(0,searchTextLimit),result:asRead(card.result),summary:asRead(card.latestSummary)}:{}});
 }
 // The Tasks the Engine finished in the last thirty days that a person has since archived (#3339, #3369), from the same
 // one Engine answer as the live Cards, under the board's one rule for an Agent hidden from the reader. Numbers' agents'
 // week reads them beside the live board's, so archiving a finished Task changes no line of it, and Numbers' own figures
 // count the chosen period's from them. A finished Task with no Agent is none of the week (lib/numbers.mjs agentsWeek),
 // so it costs no read of its own. A read that does not show the week carries none, and the browser keeps its last good
 // week.
 const since=Math.floor(Date.now()/1000)-30*86400;
 /** @type {BoardCard[]} */
 const archivedDone=(week?read.archived??[]:[])
  .filter(card=>!!card.assignee&&!hidden(card.assignee)&&card.completedAt!=null&&card.completedAt>=since)
  .map(card=>({id:card.id,title:card.title,column:'done',symbol:null,agent:byProfile.get(/** @type {string} */(card.assignee))??null,comments:0,
   createdAt:card.createdAt,completedAt:card.completedAt,stoppedAt:card.stoppedAt}));
 // The Company's main Agent, whom an empty board names (design-reference-card: .board-bare).
 const main=seen.find(row=>row.main===true);
 return {state:'found',cards,...words?{orchestrator:orchestration?{auto:orchestration.autoDecompose}:null}:{},...includeArchived?{archivedCards,...archiveFailed?{archiveFailed:true}:{}}:{},...week?{archivedDone}:{},main:main?{id:main.agent,name:String(main.name??'')}:null,lines,columns:workflow.columns,manual:workflow.manual,archived:workflow.archived};
}

// A Company's boards are read a few at a time (#3338): one page asks every board, and a Company with many of them must
// not open a read of each on its Engine at once.
const boardLanes=4;

/**
 * Every board of the Company's Engine, read at once (#3338): the Cards of all of them as the reader may see them, each
 * naming its board and opening on it, and the Engine's one workflow (its columns are the same on every board). What
 * waits on the reader is worked out on each Card as the board read works it out, so the menu's count, Waiting on you,
 * Home and Numbers never miss a Card of another board. `week` reads each board's week with it (#3339): when each stopped
 * Card stopped, and the Tasks finished this week a person has since archived, each naming its board. The read is whole:
 * when any board does not answer, the answer is that board's state and no Card is read, so a screen shows its last good
 * read rather than a list one board short. No Card carries its description, result or summary, which none of them shows.
 * @param {any} db the reader's own session @param {{company:string,me:string|null,week?:boolean}} target
 * @returns {Promise<{state:'found',cards:BoardCard[],archivedDone?:BoardCard[],boards:{slug:string,name:string}[],lines:BoardLine[],columns:import('./engine/board.mjs').EngineWorkflowColumn[],manual:Record<string,string[]>,archived:string}|{state:'noEngine'|'refused'|'unreachable'|'failed'}>}
 */
export async function readCompanyCards(db,{company,me,week=false}) {
 const listed=await readCompanyBoards(db,{company});
 if(listed.state!=='found') return {state:listed.state==='invalid'?'failed':listed.state};
 const boards=listed.boards.filter(board=>!board.archived);
 const shared=companyReads(db,company,companyEngine(company,{reader:db}));
 /** @type {any[]} */
 const reads=[];
 for(let at=0;at<boards.length;at+=boardLanes)
  reads.push(...await Promise.all(boards.slice(at,at+boardLanes).map(board=>boardOf(db,{company,me,board:board.slug,week,words:false},shared).catch(()=>({state:'failed'})))));
 /** @type {any} */ const unread=reads.find(read=>read.state!=='found');
 if(unread) return {state:unread.state};
 /** @type {BoardCard[]} */
 const cards=reads.flatMap((read,at)=>read.cards.map(card=>({...card,board:{slug:boards[at].slug,name:boards[at].name}})));
 /** @type {BoardCard[]} */
 const archivedDone=reads.flatMap((read,at)=>(read.archivedDone??[]).map((/** @type {BoardCard} */ card)=>({...card,board:{slug:boards[at].slug,name:boards[at].name}})));
 const first=/** @type {any} */ (reads[0]??{});
 return {state:'found',cards,...week?{archivedDone}:{},boards:boards.map(({slug,name})=>({slug,name})),lines:first.lines,columns:first.columns,manual:first.manual,archived:first.archived};
}

/**
 * The ids of the Tasks the reader may see on each of these boards, archived ones too (#5283): what says whether a line of the
 * Activity log may open its Task. A board the Engine no longer lists has none: its Tasks left with it. One that did not
 * answer within `wait` milliseconds, or whose archive was too much to read, is left out: it cannot say that a Task is not
 * there, and it holds back no other board's answer.
 * @param {any} db the reader's own session @param {{company:string,me:string,boards:string[],wait:number}} target
 * @returns {Promise<Map<string,Set<string>>>}
 */
export async function readTasksSeen(db,{company,me,boards,wait}) {
 const shared=companyReads(db,company,companyEngine(company,{reader:db}));
 /** @type {Map<string,Set<string>>} */
 const seen=new Map();
 const reading=(async()=>{
  const listed=await readCompanyBoards(db,{company});
  const held=listed.state==='found'?new Set(listed.boards.map(board=>board.slug)):null;
  const there=boards.filter(board=>{ if(!held||held.has(board)) return true; seen.set(board,new Set()); return false; });
  for(let at=0;at<there.length;at+=boardLanes) await Promise.all(there.slice(at,at+boardLanes).map(async board=>{
   const read=/** @type {any} */(await boardOf(db,{company,me,board,includeArchived:true,words:false},shared).catch(()=>null));
   if(read?.state==='found'&&!read.archiveFailed) seen.set(board,new Set([...read.cards,...read.archivedCards].map(card=>card.id)));
  }));
 })().catch(()=>{});
 /** @type {ReturnType<typeof setTimeout>|undefined} */
 let timer;
 await Promise.race([reading,new Promise(done=>{ timer=setTimeout(done,wait); })]);
 clearTimeout(timer);
 // A copy: what answers after the wait changes nothing already given.
 return new Map(seen);
}

// The Agents the reader sees, by the Engine profile each runs on (company_app_agents through seenAgents), and whether a
// profile is one of the Company's (company_engine_target) whose Agent is hidden from them: the one read the board, the
// archived list and the Card window make of them (#905). A profile that is no Agent of the Company's (the Engine's own)
// is not hidden; it shows no Agent.
/**
 * @param {{agent:string,name?:unknown,profile?:unknown}[]} seen @param {string[]} profiles the Company's Engine profiles
 * @returns {{byProfile:Map<string,{id:string,name:string}>,hidden:(profile:string|null|undefined)=>boolean,companyProfiles:Set<string>}}
 */
export function agentsByProfile(seen,profiles) {
 const companyProfiles=new Set(profiles);
 /** @type {Map<string,{id:string,name:string}>} */
 const byProfile=new Map();
 for(const row of seen) if(typeof row.profile==='string'&&!byProfile.has(row.profile)) byProfile.set(row.profile,{id:row.agent,name:String(row.name??'')});
 return {byProfile,companyProfiles,hidden:profile=>!!profile&&!byProfile.has(profile)&&companyProfiles.has(profile)};
}

// A Card with no Agent fails closed (#842, Omar 2026-11-27): gtmworks cannot tell an Agent hidden from the reader by the
// Card's assignee, as there is none, for instance while a restore holds it with no Agent so nothing starts it
// (lib/engine/board.mjs restoreCard), or after a restore the Engine refused part way. An Administrator sees every such
// Card. Anyone else sees one only when gtmworks's own row is beside it (a Card the board made, which keeps who made
// it), and, when the reader does not see every Agent of the Company, the Card was never one of an Agent hidden
// from them: the Engine's own record of it (whom it was given to when made and on each change, and the profile of each
// Run) names no such Agent. A row alone is no leave, whatever it says: the board makes one for a Card it gives an Agent
// too. A Card the Engine does not answer for is not shown. The board, the archived list and every path that reaches a
// Card by its id read this one rule.
/**
 * The ids of the Cards among `cards` that have no Agent and that the reader may see.
 * @param {{profiles:string[],board:{tasks:(ids:string[])=>Promise<Map<string,{state:string,card:any}>>}}} engine
 * @param {{cards:{id:string,assignee:string|null}[],rows:Map<string,unknown>,role:string|null|undefined,seen:Set<string>,known?:Map<string,any>}} reader
 * @returns {Promise<Set<string>>}
 */
export async function shownWithoutAgent(engine,{cards,rows,role,seen,known}) {
 const loose=cards.filter(card=>!card.assignee);
 if(roleAtLeast(role,'owner')) return new Set(loose.map(card=>card.id));
 const hidden=new Set(engine.profiles.filter(profile=>!seen.has(profile)));
 const shown=new Set(); const asked=[];
 for(const card of loose) {
  const row=rows.get(card.id);
  if(!row) continue;
  if(!hidden.size) shown.add(card.id); else asked.push(card.id);
 }
 // All of them in one read (#4510). A Card whose Engine record the caller already read whole (`known`) is not asked again.
 const unread=asked.filter(id=>!known?.has(id));
 const reads=unread.length?await engine.board.tasks(unread):null;
 for(const id of asked) {
  const read=known?.has(id)?{state:'found',card:known.get(id)}:reads?.get(id);
  if(read?.state!=='found') continue;
  const had=[...read.card.events.map((/** @type {{assignee?:string|null}} */ event)=>event.assignee),...read.card.runs.map((/** @type {{profile:string|null}} */ run)=>run.profile)];
  if(!had.some(profile=>typeof profile==='string'&&hidden.has(profile))) shown.add(id);
 }
 return shown;
}

// The paths that reach a Task by its id (#912): the Task window and its files (lib/company-card.mjs), its edits
// (lib/company-card-edit.mjs), its comments, answers, Stop, Continue and review (lib/company-card-talk.mjs) and its
// Assignee (lib/company-board-cards.mjs). Each keeps its own check of a Task's Agent; a Task with no
// Agent they reach only as the board shows it, by the one rule above, so a Task missing from the board is missing by
// its id too.
/**
 * The ids of the Cards among `cards` that have no Agent and that the reader `me` may reach by id; null when the database
 * does not answer. Only a Card with no Agent costs a read of the reader's Role and of gtmworks's rows.
 * @param {any} db the reader's own session @param {{profiles:string[],board:{tasks:(ids:string[])=>Promise<Map<string,{state:string,card:any}>>}}} engine
 * @param {{company:string,me:string,cards:{id:string,assignee:string|null}[],seen:{profile?:unknown}[],known?:Map<string,any>,board?:string}} reader
 * @returns {Promise<Set<string>|null>}
 */
export async function reachedWithoutAgent(db,engine,{company,me,cards,seen,known,board='default'}) {
 if(!cards.some(card=>!card.assignee)) return new Set();
 const [role,rows]=await Promise.all([roleOf(db,company,me),cardRows(db,company,board)]);
 if(role===null||!rows) return null;
 const profiles=new Set(seen.map(row=>row.profile).filter(profile=>typeof profile==='string'));
 return shownWithoutAgent(engine,{cards,rows,role,seen:/** @type {Set<string>} */(profiles),known});
}

/** The reader's Role in the Company, undefined when they are no active Member of it, null when the database does not
 * answer. @param {any} db @param {string} company @param {string} me @returns {Promise<string|undefined|null>} */
async function roleOf(db,company,me) {
 if(typeof me!=='string'||!me) return undefined;
 const {data,error}=await Promise.resolve().then(()=>memberRole(db,company,me))
  .catch(failure=>({data:null,error:failure}));
 return error?null:typeof data?.role==='string'?data.role:undefined;
}

/** The Company's active Members by id, with their Role and name (#841): whom a Card may wait on, the reader among them;
 * null when the database does not answer. @param {any} db @param {string} company
 * @returns {Promise<Map<string,{role:string,name:string}>|null>} */
export async function activeMembers(db,company) {
 const {data,error}=await Promise.resolve().then(()=>db.from('members').select('person_id,role,people(name)').eq('company_id',company).is('removed_at',null))
  .catch(failure=>({data:null,error:failure}));
 if(error||!Array.isArray(data)) return null;
 return new Map(data.map((/** @type {any} */ row)=>[String(row.person_id),{role:String(row.role),name:String(row.people?.name??'')}]));
}

// PostgREST answers 1,000 rows at most (supabase/config.toml max_rows), and a short answer is no error: a board of more
// Tasks than that, its archived ones among them, would lose the rest of its rows, and with them its Tasks with no Agent.
const rowPage=1000;
/** What gtmworks keeps beside each Task of the Company, by its task id (#836): the person who made it; null when the
 * database does not answer. A former Member keeps their name.
 * @param {any} db @param {string} company @param {string} [board]
 * @returns {Promise<Map<string,{maker:string|null}>|null>} */
export async function cardRows(db,company,board='default') {
 const asked=()=>db.from('kanban_cards').select('task_id,made_by').eq('company_id',company).eq('board',board);
 const read=async(/** @type {any} */ query)=>{ const {data,error}=await Promise.resolve(query).catch(failure=>({data:null,error:failure})); return error||!Array.isArray(data)?null:data; };
 /** @type {any[]|null} */
 let data=null;
 try {
  data=await read(asked());
  // As many as one answer holds: there may be more, so they are read again a page at a time, in one order (#4249).
  if(data&&data.length>=rowPage) {
   data=[];
   for(let from=0;;from+=rowPage) {
    const page=await read(asked().order('task_id').range(from,from+rowPage-1));
    if(!page) return null;
    data.push(...page);
    if(page.length<rowPage) break;
   }
  }
 } catch { return null; }
 if(!data) return null;
 return new Map(data.map((/** @type {any} */ row)=>[row.task_id,{maker:row.made_by?String(row.made_by):null}]));
}
