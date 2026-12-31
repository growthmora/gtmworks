import { randomUUID } from 'node:crypto';
import { companyEngine, seenAgents } from './engine/handle.mjs';
import { agentsByProfile, readCompanyBoard } from './company-board.mjs';
import { boardSlugOf } from './board-slug.mjs';
import { boardArchiveLimit } from './board-archive-limit.mjs';
import { isUuid } from './uuid.mjs';

// The Company's Kanban boards (#2162): the Engine's own list, for the switcher every Member uses, and the acts an
// Administrator or a Manager makes — make, change, archive, export and import — each on the Engine and then one row of
// the Activity log under the person's name. A board is the Engine's (ADR 0033): gtmworks keeps no board, no board name
// and no archive, only who did what. The board a person reads and writes is their own browser's choice, sent as `board`
// on every Kanban call; nothing here switches the Engine's current board for anyone.

// The Engine's own cap for a file its dashboard writes is 100 MiB (web_server.py _MANAGED_FILE_MAX_BYTES); gtmworks's
// own cap is below the install's gateway and proxy limits (lib/board-archive-limit.mjs).
const nameLimit=80;

/** A board's name as the Engine reads it, or null for an empty or too long one. @param {unknown} value */
function boardNameOf(value) {
 const name=typeof value==='string'?value.trim():'';
 return name&&name.length<=nameLimit&&!/[\u0000-\u001f\u007f]/.test(name)?name:null;
}

// What a person sets on a board beside its name (#4908). An icon is one emoji, whose parts and skin tones make it several
// characters; a folder is a path on the Engine's disk, which the Engine alone checks.
const descriptionLimit=300, iconLimit=16, folderLimit=1000;
const plain=(/** @type {unknown} */ value,/** @type {number} */ limit)=>typeof value==='string'&&value.trim().length<=limit&&!/[\u0000-\u001f\u007f]/.test(value.trim())?value.trim():null;
/** The fields a request names, each trimmed, an empty one kept as the way to clear it; null when one cannot be a board's.
 * @param {{description?:unknown,icon?:unknown,folder?:unknown,project?:unknown}} sent @returns {import('./engine/board.mjs').BoardFields|null} */
function fieldsOf({description,icon,folder,project}) {
 const read=Object.entries({description:[description,descriptionLimit],icon:[icon,iconLimit],folder:[folder,folderLimit],project:[project,200]})
  .filter(([,[value]])=>value!==undefined&&value!==null).map(([key,[value,limit]])=>[key,plain(value,/** @type {number} */(limit))]);
 return read.some(([,value])=>value===null)?null:Object.fromEntries(read);
}
/** A board as a screen reads it. @param {import('./engine/board.mjs').EngineBoard} board */
const shownBoard=({archived:_,...board})=>board;

/** A board's name as the Activity log writes it, shorter than a name a person may type on the Engine's own dashboard.
 * @param {unknown} value */
const nameForLog=value=>{ const name=(typeof value==='string'?value:'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,nameLimit); return name||null; };

/** The Engine's boards, or why they could not be read. A board's default work folder is a path on the server, so it is
 * answered only when asked for, for a person who may write (`folders`), whose New task starts with it (#4908).
 * @param {any} db the reader's own session @param {{company:string,folders?:boolean}} target */
export async function readCompanyBoards(db,{company,folders=false}) {
 if(!isUuid(company)) return {state:'invalid',boards:null};
 const engine=await companyEngine(company,{reader:db});
 if(!engine) return {state:'noEngine',boards:null};
 const read=await engine.boards.list();
 if(read.state!=='found') return {state:read.state==='refused'?'refused':read.state==='unreachable'?'unreachable':'failed',boards:null};
 return {state:'found',boards:read.boards.map(board=>{ const {folder,...shown}=shownBoard(board); return folders?{...shown,folder}:shown; })};
}

/** What the board page starts from (#4908): the Engine's own defaults, and the Projects it lists for a board's settings, none
 * when it cannot list them. @param {any} db the reader's own session @param {{company:string}} target */
export async function readCompanyBoardStart(db,{company}) {
 if(!isUuid(company)) return {state:'invalid'};
 const engine=await companyEngine(company,{reader:db});
 if(!engine) return {state:'noEngine'};
 const [read,listed]=await Promise.all([engine.boards.defaults(),engine.boards.projects()]);
 if(read.state!=='found') return {state:read.state};
 return {state:'found',defaults:read.defaults,projects:listed.projects??[]};
}

/** The Engine and the Company's board slug, or why not. @param {any} db @param {unknown} company @param {unknown} slug */
async function boardAct(db,company,slug) {
 if(!isUuid(company)) return {state:'invalid'};
 const chosen=boardSlugOf(slug);
 if(!chosen) return {state:'invalid'};
 const engine=await companyEngine(company,{reader:db});
 return engine?{state:'found',engine,slug:chosen}:{state:'noEngine'};
}

/** One board act written in the Activity log under the signed-in person's name, through the database's Role check. */
async function logged(db,{company,act,slug,name,oldName=null}) {
 const {error}=await db.rpc('log_board_act',{c:company,act,slug,name,old_name:oldName});
 return !error;
}

// An Engine act that answered and then failed to reach the Activity log is held here for a short while, so the person's
// retry writes the one row the act earned; a board the Engine never held has no such act and writes none. Held in this
// process only (shortcut: a restart between the act and its retry forgets it, store the obligation if that ever matters).
const owedActs=new Map();
const owedHold=10*60*1000;
const owedKey=(company,act,slug)=>`${company}\n${act}\n${slug}`;
function oweAct(company,act,slug,entry) { owedActs.set(owedKey(company,act,slug),{...entry,at:Date.now()}); }
function owedAct(company,act,slug) {
 const key=owedKey(company,act,slug); const entry=owedActs.get(key);
 if(!entry) return null;
 if(Date.now()-entry.at>owedHold) { owedActs.delete(key); return null; }
 return entry;
}
const clearOwed=(company,act,slug)=>owedActs.delete(owedKey(company,act,slug));

/** Makes a board with the Engine's slug, a name and what else a person set on it. @param {any} db the maker's own session
 * @param {{company:string,slug:unknown,name:unknown,description?:unknown,icon?:unknown,folder?:unknown,project?:unknown}} board */
export async function makeCompanyBoard(db,{company,slug,name,...sent}) {
 const found=boardSlugOf(slug)?await boardAct(db,company,slug):{state:'invalid'};
 if(found.state!=='found') return {state:found.state};
 const chosenName=boardNameOf(name); const fields=fieldsOf(sent);
 if(!chosenName||!fields) return {state:'invalid'};
 // The Engine's POST /boards is idempotent under a slug it holds: it answers that board as if it were new. So a slug a live
 // board has is refused here before it is asked, and no row is written for a board nobody made. One an archived board left is
 // free again (#4908): the Engine moved that board's folder aside, and makes a new one there.
 const held=await found.engine.boards.list();
 if(held.state!=='found') return {state:held.state==='refused'?'refused':held.state==='unreachable'?'unreachable':'failed'};
 if(held.boards.some(one=>one.slug===found.slug)) return {state:'taken'};
 const made=await found.engine.boards.make({slug:found.slug,name:chosenName,...fields});
 if(made.state!=='made') return {state:made.state==='invalid'||made.state==='folderInvalid'||made.state==='refused'?made.state:'unreachable'};
 if(!await logged(db,{company,act:'board_made',slug:made.board.slug,name:made.board.name})) return {state:'failed'};
 return {state:'made',board:shownBoard(made.board)};
}

/** Changes a board: its name, or what else a person set on it, only what is named; its slug stays. A new name is a rename in
 * the Activity log, any other change one line that names the board. @param {any} db
 * @param {{company:string,board:unknown,name?:unknown,was?:unknown,description?:unknown,icon?:unknown,folder?:unknown,project?:unknown}} change */
export async function editCompanyBoard(db,{company,board,name,was,...sent}) {
 const found=await boardAct(db,company,board);
 if(found.state!=='found') return {state:found.state};
 const chosenName=name===undefined?undefined:boardNameOf(name); const fields=fieldsOf(sent);
 if(chosenName===null||!fields) return {state:'invalid'};
 const before=await found.engine.boards.list();
 const held=before.state==='found'?before.boards.find(one=>one.slug===found.slug):null;
 const current=nameForLog(held?.name);
 if(!held||!current) return {state:'missing'};
 // The name the person read, sent back, is the row's name before only when it is the name the Engine holds; a request
 // naming anything else writes the Engine's own name. A retry after the Engine renamed and the row did not write keeps
 // the name held for it, so the row says what the rename replaced.
 const retry=chosenName?owedAct(company,'board_renamed',found.slug):null;
 const wasName=nameForLog(was);
 const oldName=retry&&retry.name===chosenName?retry.oldName:wasName===current?wasName:current;
 const renames=!!chosenName&&oldName!==chosenName;
 const now={description:held.description,icon:held.icon,folder:held.folder,project:held.project?.id??''};
 // A change the Engine took whose line was not written is owed it, though a retry finds nothing left to change.
 const owed=owedAct(company,'board_edited',found.slug);
 const changed=Object.fromEntries(Object.entries(fields).filter(([key,value])=>value!==now[/** @type {keyof typeof now} */(key)]));
 const edits=Object.keys(changed).length>0;
 if(!renames&&!edits&&!owed) return {state:'edited',board:shownBoard(held)};
 let answered=held;
 if(renames||edits) {
  const edited=await found.engine.boards.edit({slug:found.slug,...renames?{name:chosenName}:{},...changed});
  if(edited.state!=='edited') return {state:['missing','invalid','folderInvalid','refused'].includes(edited.state)?edited.state:'unreachable'};
  answered={...edited.board,total:held.total};
 }
 const inLog=nameForLog(answered.name)??found.slug;
 // Each line that is not written is owed, whichever of the two it is, so a retry writes just the one that is missing.
 let whole=true;
 if(renames) {
  if(await logged(db,{company,act:'board_renamed',slug:found.slug,name:inLog,oldName})) clearOwed(company,'board_renamed',found.slug);
  else { oweAct(company,'board_renamed',found.slug,{name:inLog,oldName}); whole=false; }
 }
 if(edits||owed) {
  if(await logged(db,{company,act:'board_edited',slug:found.slug,name:inLog})) clearOwed(company,'board_edited',found.slug);
  else { oweAct(company,'board_edited',found.slug,{name:inLog}); whole=false; }
 }
 return whole?{state:'edited',board:shownBoard(answered)}:{state:'failed'};
}

/** Stops each Run open on a board about to be archived, as Stop on its Task does: the Engine's archive moves the board's
 * folder and ends no Run, so its Agent would go on working, spending and writing, on a board nobody can open to stop it.
 * @param {any} board the Engine's board handle @returns {Promise<'stopped'|'refused'|'unreachable'>} */
async function stopWork(board) {
 const read=await board.read();
 if(read.state!=='found') return read.state==='refused'?'refused':'unreachable';
 for(const card of read.cards.filter(card=>card.status==='running')) {
  const held=await board.hold({id:card.id,reason:'Its board was archived',assignee:card.assignee});
  if(!['stopped','idle','missing'].includes(held.state)) return held.state==='refused'?'refused':'unreachable';
 }
 return 'stopped';
}

/** Archives a board: it leaves gtmworks with its Tasks, an Agent working on one of them is stopped, and its files stay on
 * the server. @param {any} db
 * @param {{company:string,board:unknown,name:unknown}} gone */
export async function archiveCompanyBoard(db,{company,board,name}) {
 const found=await boardAct(db,company,board);
 if(found.state!=='found') return {state:found.state};
 if(found.slug==='default') return {state:'invalid'};
 const listed=await found.engine.boards.list();
 if(listed.state!=='found') return {state:listed.state==='refused'?'refused':'unreachable'};
 const held=listed.boards.find(one=>one.slug===found.slug);
 const written=nameForLog(held?.name)??boardNameOf(name)??found.slug;
 // A board already gone, a retry's, has no work to stop.
 const stopped=held?await stopWork(found.engine.boardFor(found.slug)):'stopped';
 if(stopped!=='stopped') return {state:stopped};
 const archived=await found.engine.boards.archive({slug:found.slug});
 // An Engine refusal is still a refusal. Its 404 is a board that is not there: it writes a row only when this process saw
 // this same archive answer and the row did not write, so a retry completes the act and a slug that never was writes none.
 if(archived.state!=='archived'&&archived.state!=='missing') return {state:archived.state==='invalid'?'invalid':archived.state==='refused'?'refused':'unreachable'};
 const retry=archived.state==='missing'?owedAct(company,'board_archived',found.slug):null;
 if(archived.state==='missing'&&retry?.name!==nameForLog(name)) return {state:'missing'};
 const loggedName=retry?.name??written;
 if(!await logged(db,{company,act:'board_archived',slug:found.slug,name:loggedName})) { oweAct(company,'board_archived',found.slug,{name:loggedName}); return {state:'failed'}; }
 clearOwed(company,'board_archived',found.slug);
 return {state:'archived'};
}

// The Engine's archive holds every Task of the board, those of Agents hidden from the reader too, and nothing can be left
// out of it: a person who does not see every Task there, live and archived, by the board's own rule, is given none of it.
/** @param {any} db @param {{company:string,slug:string,me:string}} reader @returns {Promise<'whole'|'unseen'|'unreachable'>} */
async function seesWholeBoard(db,{company,slug,me}) {
 const [engine,seen]=await Promise.all([companyEngine(company,{reader:db,board:slug}),seenAgents(db,company)]);
 if(!engine||!seen) return 'unreachable';
 const {byProfile}=agentsByProfile(seen,engine.profiles);
 if(engine.profiles.every(profile=>byProfile.has(profile))) return 'whole';
 const [all,own]=await Promise.all([engine.board.read({includeArchived:true}),readCompanyBoard(db,{company,me,board:slug,includeArchived:true})]);
 if(all.state!=='found'||own.state!=='found'||own.archiveFailed) return 'unreachable';
 const shown=new Set([...own.cards,...(own.archivedCards??[])].map(card=>card.id));
 return [...all.cards,...(all.archived??[])].every(card=>shown.has(card.id))?'whole':'unseen';
}

/** Writes the board to an archive on the Engine and answers it as a stream for the browser to save. `me` is the person who
 * asks. @param {any} db @param {{company:string,board:unknown,me:string}} exported */
export async function exportCompanyBoard(db,{company,board,me}) {
 const found=await boardAct(db,company,board);
 if(found.state!=='found') return {state:found.state};
 const sees=await seesWholeBoard(db,{company,slug:found.slug,me});
 if(sees!=='whole') return {state:sees};
 const output=`/opt/data/kanban/board-exports/gtmworks-${randomUUID()}.tar.gz`;
 const written=await found.engine.boards.export({slug:found.slug,output});
 if(written.state!=='exported') { await found.engine.boards.removeArchive(output); return {state:written.state==='missing'?'missing':written.state==='invalid'?'invalid':written.state==='refused'?'refused':'unreachable'}; }
 const archive=await found.engine.boards.download(written.path);
 if(!archive?.body) { await found.engine.boards.removeArchive(written.path); return {state:'failed'}; }
 const listed=await found.engine.boards.list();
 const name=nameForLog(listed.state==='found'?listed.boards.find(one=>one.slug===found.slug)?.name:null)??found.slug;
 if(!await logged(db,{company,act:'board_exported',slug:found.slug,name})) { await archive.body.cancel().catch(()=>{}); await found.engine.boards.removeArchive(written.path); return {state:'failed'}; }
 return {state:'exported',body:archive.body,path:written.path,name,engine:found.engine};
}

/** Imports an archive as a new board, uploading it to the Engine first and removing the file whatever the answer. It says when the
 * Engine gave the board another slug than the archive's, and what the Engine left out or changed (#4908).
 * @param {any} db @param {{company:string,file:{body:Uint8Array,slug?:string|null}}} imported */
export async function importCompanyBoard(db,{company,file}) {
 if(!isUuid(company)||!file?.body?.byteLength||file.body.byteLength>boardArchiveLimit) return {state:'invalid'};
 const slug=file.slug==null||file.slug===''?null:boardSlugOf(file.slug);
 if(slug===null&&file.slug!=null&&file.slug!=='') return {state:'invalid'};
 const engine=await companyEngine(company,{reader:db});
 if(!engine) return {state:'noEngine'};
 const path=`/opt/data/kanban/board-imports/gtmworks-${randomUUID()}.tar.gz`;
 try {
  const put=await engine.boards.upload({path,body:file.body});
  if(put.state!=='uploaded') return {state:put.state==='refused'?'refused':'unreachable'};
  const read=await engine.boards.import({archive:path,...slug?{slug}:{}});
  if(read.state!=='imported') return {state:read.state==='invalid'?'invalid':read.state==='missing'?'invalid':read.state==='refused'?'refused':'unreachable'};
  const name=nameForLog(read.board.name)??read.board.slug;
  if(!await logged(db,{company,act:'board_imported',slug:read.board.slug,name})) return {state:'failed'};
  return {state:'imported',board:read.board,renamed:read.renamed,warnings:read.warnings};
 } finally {
  await engine.boards.removeArchive(path);
 }
}
