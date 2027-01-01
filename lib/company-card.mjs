import { companyEngine, seenAgents } from './engine/handle.mjs';
import { readHeldFor, readTaskWindow } from './engine/handle/task-window.mjs';
import { agentsByProfile, reachedWithoutAgent } from './company-board.mjs';
import { cardSymbol, columnOfCard } from './board-columns.mjs';
import { cardFileTags, fileTagName, takeFileTags } from './media-tags.mjs';
import { handedInFile, inAttachments, isAttachmentCopy, ownReplyFile } from './reply-files.mjs';
import { heldFiles, listOnce } from './held-files.mjs';
import { sharedSpace } from './shared-skills.mjs';
import { workFolder } from './agent-toolsets.mjs';
import { pictureType } from './file-preview.mjs';
import { reviewsOf, withoutPassLine } from './company-card-review.mjs';
import { restoresOf } from './company-card-restores.mjs';
import { isTaskId } from './task-id.mjs';
import { readBusinessLinesOn } from './business-lines.mjs';
import { cardLine } from './business-lines-skill.mjs';
import { limitStop } from './card-limit-stop.mjs';
import { runCause } from './run-cause.mjs';
import { spaceOfCompany } from './engine-read-plans.mjs';
import { heldFallbackModel } from './fallback-model.mjs';
import { subscriptionIds } from './subscription-providers.mjs';
import { nextDoneAt, personDone } from './card-done-line.mjs';

// A Card a Member opens (spec #831, #835): one task of the Company's Engine's own Kanban board, read whole through the
// Engine handle (GET /tasks/{id}) as the reader may see it, and made into what the Card window draws. gtmworks keeps
// none of it (ADR 0033): every read asks the Engine, and the browser keeps the last good read (ADR 0030).
//
// `db` is the signed-in person's own session, as for the board (lib/company-board.mjs): a Card given to an Agent hidden
// from the reader is missing for them, as it is not on their board, and so is a Card with no Agent the board would not
// show them (reachedWithoutAgent, #912); an Agent hidden from them that commented on a Card
// they see, ran it or made it is named as no one; a Card it waits for that they may not see has no id and no title. No
// answer names a profile, the Engine's address or its key.
//
// What is about people is gtmworks's row beside the Task (kanban_cards, #836): the person who made it. A Task is given to
// an Agent only (ADR 0050 item 5).

/** @typedef {{id:string,name:string}} Agent */

// A worker that broke inside itself (`managed_worker_failed`) leaves no reason in its Run: the pinned Engine writes it to its
// own log alone, so a Task of an Agent with no model provider read "Its worker stopped". gtmworks knows by itself that an
// Agent has none (docs/engine-probes/stopped-work.md).
const brokeInside=/\[managed worker lost: managed_worker_failed\]/;

/** Whether the profile has no model provider to run on now, as Settings › Providers judges it (lib/agents-answering.mjs):
 * no model, or neither an account nor a key left of its model's provider and no Fallback model to go on with. False for
 * whatever could not be read.
 * @param {any} engine @param {string} company @param {string} profile */
async function noProviderNow(engine,company,profile) {
 const on=engine.on(profile);
 const own=await on?.models.own();
 if(own?.state!=='found'||!own.held) return false;
 if(!own.current) return true;
 const [states,table,fallback]=await Promise.all([on.providers.accountStates(),engine.on('default')?.providers.keys({space:spaceOfCompany(company),profiles:[]}),heldFallbackModel(on)]);
 // A Company whose shared space is not made (`failed`, providers.mjs spaceState) holds no key.
 const keys=table?.state==='found'?table.keys:table?.state==='failed'?[]:null;
 if(states.state!=='found'||!keys||fallback.state!=='found'||fallback.value) return false;
 const {provider}=own.current;
 return [...subscriptionIds,...keys.map((/** @type {{provider:string}} */ key)=>key.provider)].includes(provider)
  &&!states.accounts.some((/** @type {{provider:string}} */ row)=>row.provider===provider)&&!keys.some((/** @type {{provider:string,set:boolean}} */ key)=>key.provider===provider&&key.set);
}

/** Why each of a Task's Runs failed (lib/run-cause.mjs): `noModel` for one whose worker broke inside itself and whose Agent
 * has no provider now. The Engine is asked only when a Run broke so.
 * @param {any} engine @param {string} company @param {{profile:string|null,outcome:string|null,error:string|null}[]} runs */
async function causeReader(engine,company,runs) {
 const gone=new Set();
 for(const profile of new Set(runs.filter(run=>brokeInside.test(run.error??'')).map(run=>run.profile)))
  if(profile&&await noProviderNow(engine,company,profile)) gone.add(profile);
 return (/** @type {{profile:string|null,outcome:string|null,error:string|null}} */ run)=>{ const cause=runCause(run);
  return cause==='worker'&&gone.has(run.profile)&&brokeInside.test(run.error??'')?'noModel':cause; };
}
/** @typedef {{id:string|null,title:string|null,column:string|null,done:boolean}} CardLink */
/** @typedef {'running'|'done'|'question'|'review'|'sentBack'|'passed'|'failed'|'stopped'|'cut'|'moved'|'limited'|'ended'} RunState */
/** @typedef {{agent:Agent|null}|{person:string}} Someone */
/** @typedef {{id:string,name:string}} Person */
/** @typedef {'ready'|'notNow'|'unservable'} CardFileState */
/** @typedef {{key:string,name:string,image:boolean,size:number|null,by:{agent:Agent|null}|{person:string}|null,at:number|null,from:'person'|'summary'|'run'|'comment',comment?:number,run?:number,state:CardFileState,again?:true}} CardFile */
/** @typedef {{id:string,title:string,column:string|null,archived:boolean,symbol:import('./board-columns.mjs').CardSymbol|null,agent:Agent|null,
 *  question:string|null,limit:{resetsAt:number|null}|null,cause:import('./run-cause.mjs').RunCause|null,held?:{cause:import('./run-cause.mjs').RunCause,resetsAt:number|null},line:import('./business-lines-skill.mjs').CardLine|null,madeBy:{agent:Agent}|{person:Person}|null,createdAt:number|null,completedAt:number|null,description:string,summary:string|null,latest:string|null,result:string|null,
 *  fieldsRead:boolean,priority:number,workspaceKind:string|null,workspacePath:string|null,skills:string[],goalMode:boolean,goalMaxTurns:number|null,modelOverride:string|null,providerOverride:string|null,effort:string|null,blocks:number,failures:number,
 *  waitsFor:CardLink[],waitedBy:CardLink[],childResults:{id:string,title:string,status:string,result:string|null}[],
 *  diagnostics:import('./engine/handle/task-window.mjs').TaskDiagnostic[],
 *  comments:{id:number,author:{agent:Agent|null}|{person:string},body:string,at:number|null}[],
 *  review:{state:'requested'|'passed'|'sentBack',by:Someone|null,text:string|null,at:number|null}|null,
 *  activity:{id:number,kind:string,at:number|null,agent:Agent|null,to?:{agent:Agent|null}|null,by?:string|null,what?:'title'|'description'|'both'|null,cut?:true,note?:string|null}[],
 *  steps:import('./engine/board.mjs').EngineStep[],
 *  runs:{id:number,n:number,agent:Agent|null,by?:{person:string},state:RunState,cause:import('./run-cause.mjs').RunCause|null,summary:string|null,startedAt:number|null,endedAt:number|null}[],
 *  files:CardFile[]}} CompanyCard */

const failedOutcomes=new Set(['crashed','timed_out','spawn_failed','gave_up']);
const stoppedOutcomes=new Set(['reclaimed','stale']);
/** A Run's state in the words of the approved Card (design-reference-card: RUN_TXT), from the Engine's status and outcome.
 * The Engine's outcomes are hermes_cli/kanban_db*.py's: `rate_limited` is a Run the provider's usage limit stopped, which
 * the Engine puts back to try again and does not count as a failure (#2794). An outcome not named here ended the Run in a
 * way gtmworks does not know, so it reads as ended, never as finished.
 * @param {{status:string,outcome:string|null,cut?:true}} run @returns {RunState} */
function runState({status,outcome,cut}) {
 if(outcome==='completed') return 'done';
 if(outcome==='rate_limited'||(!outcome&&status==='rate_limited')) return 'limited';
 if(outcome==='blocked') return 'question';
 if(outcome==='review_requested') return 'review';
 if(outcome==='changes_requested') return 'sentBack';
 if(outcome==='scheduled') return 'moved';
 if(outcome&&failedOutcomes.has(outcome)||['failed','crashed','timed_out'].includes(status)) return 'failed';
 if(cut) return 'cut';
 if(outcome&&stoppedOutcomes.has(outcome)||status==='released') return 'stopped';
 if(outcome) return 'ended';
 return status==='running'?'running':'done';
}

// A Card's files (#843), both ways. A person's is a Kanban attachment on the Engine, by its id (`a<id>`). An Agent's is
// named by a `MEDIA:` line (ADR 0028) in the Card's summary, an earlier Run's summary (#1435) or one of its own comments, and stays in that Agent's
// own work folder in the Company's work sandbox, or its own generated videos or images folder on the Engine (#1141,
// #1190): gtmworks keeps no copy, and reads it through the Engine's file routes when a person downloads it. Its key is
// where it was named (`s<n>`, the summary's n-th; `r<run>-<n>`; `c<comment>-<n>`), so the address a browser holds names no path, and
// the path is found again from the Engine's own text each time. A tag is resolved inside the Agent's own folders and the
// Company's shared one only (agentFileAt): one that names anything else is listed by its name and cannot be served. A file
// named again is listed where it was first met: the summary, then the Runs in order.
// A path an Agent wrote from the folder it works in, or a name alone beside one, is a file too when it is really there
// (#5772, nearTags): its number comes after those of the same text's tags, so a key given before does not move.
/** @typedef {{key:string,path:string,profile:string|null,from:'summary'|'run'|'comment',comment?:number,run?:number,at:number|null,handed?:string}} AgentFileTag */
// A restore's Run (#1357) is not an Agent's work: its files are not listed, as the Run is not.
// A file a worker handed in with kanban_complete(artifacts=[…]) (#2984) or kanban_request_review(artifacts=[…]) (#5018) is its
// Run's too, keyed by the event
// that carries it (`h<event>-<n>`, the n-th path). The Engine copies one into the Task's attachments only from the Task's
// scratch folder (kanban_db.py _persist_scratch_completion_artifacts), where the path becomes its own Kanban folder's: that
// one is the attachment already listed, and is not listed again. Any other path stays a string on the event, as one a
// worker wrote in the work sandbox does (`/work/<task>/…`): it is listed and read where it lies (handedInFile), its tag's
// `handed` naming the Card it was handed in on.
/** @param {import('./engine/board.mjs').EngineCardDetail} task @param {(name:string)=>boolean} isProfile @param {Set<number>} restored the restores' Runs
 * @returns {AgentFileTag[]} */
function agentFileTags(task,isProfile,restored) {
 const tags=/** @type {AgentFileTag[]} */([]);
 // The summary's Agent is the one whose Run wrote it, else the one the Card is given to: a bare path in either one's own
 // work folder is a file named as a tag is (#1319).
 const {paths}=takeFileTags(task.summary??'',summaryProfiles(task));
 paths.forEach((path,n)=>{
  const run=[...task.runs].reverse().find(found=>found.profile&&found.summary?.includes(path));
  // A Card not done yet (one waiting on a person) dates its summary's file by the Run that wrote it (#2786).
  tags.push({key:`s${n}`,path,profile:run?.profile??task.assignee,from:'summary',at:task.completedAt??run?.endedAt??null});
 });
 const fileOf=(/** @type {string|null} */ profile,/** @type {string} */ path)=>`${profile}\n${path}`;
 const listed=new Map(tags.map(tag=>[fileOf(tag.profile,tag.path),tag]));
 for(const run of task.runs.filter(run=>!restored.has(run.id))) {
  takeFileTags(run.summary??'',known([run.profile])).paths.forEach((path,n)=>{
   if(listed.has(fileOf(run.profile,path))) return;
   const tag=/** @type {AgentFileTag} */({key:`r${run.id}-${n}`,path,profile:run.profile,from:'run',run:run.id,at:run.endedAt});
   listed.set(fileOf(run.profile,path),tag); tags.push(tag);
  });
 }
 for(const comment of task.comments) {
  if(!isProfile(comment.author)) continue;
  takeFileTags(comment.body,[comment.author]).paths.forEach((path,n)=>tags.push({key:`c${comment.id}-${n}`,path,profile:comment.author,from:'comment',comment:comment.id,at:comment.at}));
 }
 const runProfile=new Map(task.runs.map(run=>[run.id,run.profile]));
 for(const event of task.events) {
  if(!event.artifacts||event.run!=null&&restored.has(event.run)) continue;
  const profile=(event.run!=null?runProfile.get(event.run):null)??task.assignee;
  event.artifacts.forEach((path,n)=>{
   if(path.startsWith(engineKanban)) return;
   // A path the summary or a Run already named keeps that one entry, its key and its words, and is read as handed in.
   const named=listed.get(fileOf(profile,path));
   if(named) { named.handed=task.id; return; }
   const tag=/** @type {AgentFileTag} */({key:`h${event.id}-${n}`,path,profile,from:'run',...event.run!=null?{run:event.run}:{},at:event.at,handed:task.id});
   listed.set(fileOf(profile,path),tag); tags.push(tag);
  });
 }
 return tags;
}
// The Engine's own Kanban folder (HERMES_HOME/kanban, its attachments under it), where an artifact it copied lies.
const engineKanban='/opt/data/kanban/';
/** Where an Agent's tag is read from: its Library root, folder and name in the Agent's own folders or in the shared folder of
 * the Card's own Company, or null. The shared folder is where the Agents work, and one of them named the file on the Card, so
 * it is its readers' to open (#5772), as it is a Team chat's (#4445); nothing lists that folder from a Card. A copy of what a
 * person sent in a private Conversation is not a Card's to hand over: everyone who sees the Card reads its files.
 * A file handed in on the Card (#2984) is read in the Company's work folder too, as handedInFile says.
 * @param {AgentFileTag} tag @param {string} company */
export const agentFileAt=(tag,company)=>{
 if(!tag.profile||!/^[A-Za-z0-9_-]{1,64}$/.test(tag.profile)) return null;
 const at=tag.handed?handedInFile(tag.path,tag.profile,tag.handed):ownReplyFile(tag.path,tag.profile);
 return at&&(!at.space||at.space===sharedSpace(company))&&!isAttachmentCopy(at)?at:null;
};
/** The full path a tag names, however it was written. @param {AgentFileTag} tag */
const fullPath=({path,profile})=>{ const inWork=path.replace(/^\/opt\/data(?=\/work\/)/,''); return inWork.startsWith('/')?inWork:`${workFolder}/${profile}/${inWork.replace(/^(?:\.\/)+/,'')}`; };

// The files Agents named on a Card with no full path (#5772), each looked for in its writer's own folder and then in the
// Company's shared one, by a listing of its folder (lib/held-files.mjs). `from`: the folders of an Agent, none for one
// whose files the reader cannot open; `held`: the full paths found there.
/** @typedef {{from:(profile:string|null)=>string[],held:ReadonlySet<string>}} NearFolders */
/** @typedef {{key:string,text:string,profiles:string[],tag:Omit<AgentFileTag,'key'|'path'>}} AgentText */
const nowhere=/** @type {NearFolders} */({from:()=>[],held:new Set()});
/** The texts an Agent wrote on a Card, each with the key its files begin with; never a person's.
 * @param {import('./engine/board.mjs').EngineCardDetail} task @param {(name:string)=>boolean} isProfile @param {Set<number>} restored @returns {AgentText[]} */
const agentTexts=(task,isProfile,restored)=>{
 const wrote=summaryRun(task);
 return [{key:'s',text:task.summary??'',profiles:summaryProfiles(task),tag:{profile:wrote?.profile??task.assignee,from:'summary',at:task.completedAt??wrote?.endedAt??null}},
  ...task.runs.filter(run=>!restored.has(run.id)).map(run=>({key:`r${run.id}-`,text:run.summary??'',profiles:known([run.profile]),tag:{profile:run.profile,from:/** @type {const} */('run'),run:run.id,at:run.endedAt}})),
  ...task.comments.filter(comment=>isProfile(comment.author)).map(comment=>({key:`c${comment.id}-`,text:comment.body,profiles:[comment.author],tag:{profile:comment.author,from:/** @type {const} */('comment'),comment:comment.id,at:comment.at}}))];
};
/** The tags of the files those texts name with no full path and that are there. One a Run names keeps the entry it has in the
 * summary, a Run or what was handed in; the summary's own words leave its chip in the result, though it was handed in too. @param {AgentText[]} texts @param {AgentFileTag[]} tags those of agentFileTags @param {NearFolders} near @returns {AgentFileTag[]} */
function nearTags(texts,tags,{from,held}) {
 const found=/** @type {AgentFileTag[]} */([]);
 const pathsFrom=(/** @type {AgentFileTag['from'][]} */ ...from)=>new Set(tags.filter(tag=>from.includes(tag.from)).map(fullPath));
 const summary=pathsFrom('summary'), listed=pathsFrom('summary','run');
 for(const {key,text,profiles,tag} of texts) {
  const {paths,near}=cardFileTags(text,profiles,{from:from(tag.profile),held});
  const own=tag.from==='comment'?new Set(paths.map(path=>fullPath({key,path,...tag}))):tag.from==='summary'?summary:listed;
  near.forEach(({at},n)=>{ if(!at||own.has(at)) return; own.add(at); listed.add(at); found.push({key:`${key}${paths.length+n}`,path:at,...tag}); });
 }
 return found;
}
/** Which of the files those texts name with no full path are there: each folder is listed once, by the Engine of the Agent
 * that wrote the path. @param {AgentText[]} texts @param {(profile:string|null)=>string[]} from @param {any} engine @param {string} company @returns {Promise<ReadonlySet<string>>} */
async function heldNear(texts,from,engine,company) {
 const looked=/** @type {Map<string,string[]>} */(new Map());
 for(const {text,profiles,tag} of texts) {
  const paths=tag.profile?cardFileTags(text,profiles,{from:from(tag.profile),held:nowhere.held}).near.flatMap(file=>file.looked):[];
  if(tag.profile&&paths.length) looked.set(tag.profile,[...looked.get(tag.profile)??[],...paths]);
 }
 const listings=new Map();
 const held=await Promise.all([...looked].map(([profile,paths])=>heldFiles(paths,{list:listOnce(engine.on(profile),listings)},{profile,company,refuses:inAttachments(profile)})));
 return new Set(held.flatMap(each=>[...each]));
}
/** The Run whose summary is the Card's own, the latest that has one. @param {import('./engine/board.mjs').EngineCardDetail} task */
const summaryRun=task=>task.runs.findLast(run=>run.profile&&run.summary?.trim()===task.summary?.trim());
// The Agents a Card's summary may name a file of: those whose Runs wrote one, and the one it is given to.
/** @param {import('./engine/board.mjs').EngineCardDetail} task @returns {string[]} */
const summaryProfiles=task=>known([...task.runs.map(run=>run.profile),task.assignee]);
/** @param {readonly (string|null|undefined)[]} profiles @returns {string[]} */
const known=profiles=>[...new Set(profiles.filter(/** @returns {profile is string} */profile=>!!profile))];
// A text an Agent wrote, as a person reads it: its tags out, and the bare paths in its own work folder (#1319), each file
// listed on its own. `writer` is the Agent whose folders its relative paths are looked for in (#5772).
/** @param {string} text @param {readonly (string|null|undefined)[]} profiles @param {NearFolders} near @param {string|null} [writer] */
const withoutFiles=(text,profiles,near,writer=profiles[0]??null)=>cardFileTags(text,known(profiles),{from:near.from(writer),held:near.held}).body;

// Whom Hermes names for a file nobody was named for: its dashboard, or since v1 the account its Engine runs as.
const unnamed=new Set(['dashboard','hermes']);

/**
 * A Card's files as its window lists them (#843): a person's attachments, then each file an Agent named, where it was
 * first met. `running` says whether the work sandbox answers, so an Agent's work-folder file can be read now. One that is
 * in the list before it, under another key, is `again`: drawn where it was named, and once in the list.
 * @param {import('./engine/board.mjs').EngineCardDetail} task @param {AgentFileTag[]} tags
 * @param {{company:string,isProfile:(name:string)=>boolean,agentOf:(profile:string|null|undefined)=>Agent|null,running:boolean}} reader
 * @returns {CardFile[]}
 */
function cardFiles(task,tags,{company,isProfile,agentOf,running}) {
 const listed=new Set();
 return [
  ...task.attachments.map(file=>({key:`a${file.id}`,name:file.name,image:!!pictureType(file.name),size:file.size,
   by:!file.by||unnamed.has(file.by)?null:file.by==='agent'||isProfile(file.by)?{agent:agentOf(file.by)}:{person:file.by},at:file.at,from:/** @type {const} */('person'),state:/** @type {const} */('ready')})),
  ...tags.map(tag=>{ const name=fileTagName(tag.path); const where=agentFileAt(tag,company);
   // One of an Agent hidden from the reader opens for no one, so it stands for no other.
   const by=agentOf(tag.profile); const path=where&&by?fullPath(tag):null; const again=!!path&&listed.has(path); if(path) listed.add(path);
   return {key:tag.key,name,image:!!pictureType(name),size:null,by:{agent:by},at:tag.at,from:tag.from,...tag.comment!=null?{comment:tag.comment}:{},...tag.run!=null?{run:tag.run}:{},
    state:/** @type {CardFileState} */(!where?'unservable':where.root!=='work'||running?'ready':'notNow'),...again?{again:/** @type {const} */(true)}:{}}; }),
 ];
}

/**
 * The Library's Task files (#2786): every file an Agent made on a Card of the Company's boards that the reader sees, as
 * the board shows them (readCompanyBoard: a Card of an Agent hidden from them is not theirs, and one with no Agent is
 * shown as their Role allows), each read whole from the Engine (GET /tasks/{id}) and kept nowhere. A file of an Agent
 * hidden from them is not listed, nor one no Agent's own folder holds (`unservable`). Of a board's Cards only those the Engine
 * says may have such a file are read (#4814), or every one where its plugin cannot say it yet. A file named by a relative path
 * is the open Card's alone (#5772): whether it is there takes a listing of its folder, which no list of every Card asks. `waiting` is the board's own: the
 * Task's state waits on the reader; `me` is the reader, whose Role shows a Card with no Agent. `cards` is what each board answered, the boards whose read failed left out, and
 * `failed` says whether any did. An archived Task's files are listed too, its Card marked `archived` (#3189, `includeArchived`);
 * an archive too large to read with its board leaves the live files listed and `failed` true.
 * @param {any} db the reader's own session @param {{company:string,me:string,boards:string[],read:(board:string)=>Promise<{state:string,cards?:{id:string,title:string,agent:Agent|null,assigned?:boolean,waits?:{mine:boolean}|null}[],archivedCards?:{id:string,title:string,agent:Agent|null,assigned?:boolean,waits?:{mine:boolean}|null}[],archiveFailed?:boolean}>}} target
 * @returns {Promise<{files:{key:string,name:string,image:boolean,at:number|null,agent:Agent,card:{id:string,title:string,board:string,archived:boolean},waiting:boolean}[],failed:boolean}>}
 */
export async function readTaskLibrary(db,{company,me,boards,read}) {
 const [seen,removed]=await Promise.all([seenAgents(db,company),removedAgents(db,company)]);
 if(!seen) return {files:[],failed:true};
 let failed=false;
 const files=[];
 for(const board of boards) {
  const [engine,shown]=await Promise.all([companyEngine(company,{reader:db,board}),read(board)]);
  if(!engine||shown.state!=='found'||!shown.cards) { failed=true; continue; }
  const named=await engine.board.withFiles();
  if(named.state!=='found'&&named.state!=='older') { failed=true; continue; }
  if(shown.archiveFailed) failed=true;
  const {byProfile,companyProfiles,hidden}=agentsByProfile(seen,engine.profiles);
  const agentOf=(/** @type {string|null|undefined} */ profile)=>profile?byProfile.get(profile)??(companyProfiles.has(profile)?null:removed.get(profile)??null):null;
  const isProfile=(/** @type {string} */ name)=>companyProfiles.has(name)||byProfile.has(name)||/^(ag|co)-[0-9a-f]{32}$/.test(name);
  const cards=[...shown.cards,...(shown.archivedCards??[])].filter(card=>named.state==='older'||named.cards.has(card.id));
  for(let at=0;at<cards.length;at+=libraryLanes) await Promise.all(cards.slice(at,at+libraryLanes).map(async card=>{
   const task=await engine.board.task(card.id);
   if(task.state!=='found') { if(task.state!=='missing') failed=true; return; }
   // The Task is read again after the board: one given since to an Agent hidden from the reader is not theirs, and one
   // newly with no Agent (`assigned` is whether the board saw one) is theirs only as the board's Role rule says of a Card
   // with no Agent, as openCompanyCard says of its window.
   if(hidden(task.card.assignee)) return;
   if(!task.card.assignee&&card.assigned) {
    const loose=await reachedWithoutAgent(db,engine,{company,me,seen,known:new Map([[task.card.id,task.card]]),cards:[task.card],board});
    if(!loose) { failed=true; return; }
    if(!loose.has(task.card.id)) return;
   }
   const tags=agentFileTags(task.card,isProfile,restoresOf(task.card).runs);
   for(const file of cardFiles(task.card,tags,{company,isProfile,agentOf,running:true})) {
    const agent=file.by&&'agent' in file.by?file.by.agent:null;
    if(!agent||file.state==='unservable'||file.again) continue;
    files.push({key:file.key,name:file.name,image:file.image,at:file.at??task.card.createdAt,agent,card:{id:card.id,title:card.title,board,archived:task.card.status==='archived'},waiting:card.waits?.mine===true});
   }
  }));
 }
 return {files,failed};
}
// How many Cards the Library reads from the Engine at once.
const libraryLanes=6;

/**
 * The Card, the Engine's task it is drawn from and the Company's Engine, as the reader may see it: the one read both the
 * Card window and a file's address go through, so a file is only ever served from a Card its reader sees.
 * `me` is the reader, whose Role shows a Card with no Agent. `near` says whether the files Agents named with no full path are
 * looked for (#5772): in every text (`true`), or in the one text the file of this key was named in.
 * @param {any} db the reader's own session @param {{company:string,card:unknown,me:string,board?:string}} target @param {{sandbox?:boolean,near?:boolean|string}} [options]
 * @returns {Promise<{state:'found',card:CompanyCard,task:import('./engine/board.mjs').EngineCardDetail,engine:NonNullable<Awaited<ReturnType<typeof companyEngine>>>,tags:AgentFileTag[]}|{state:'invalid'|'missing'|'noEngine'|'refused'|'unreachable'|'failed'}>}
 */
export async function openCompanyCard(db,{company,card:id,me,board='default'},{sandbox=false,near:asked=false}={}) {
 if(!isTaskId(id)) return {state:'invalid'};
 const [engine,seen]=await Promise.all([companyEngine(company,{reader:db,board}),seenAgents(db,company)]);
 if(!engine) return {state:'noEngine'};
 if(!seen) return {state:'failed'};
 // The board says which linked Cards the reader sees, as it holds each one's Agent; a Card it cannot vouch for is hidden.
 const [read,everyCard,row,removed,lines,shape,window]=await Promise.all([engine.board.task(id),engine.board.read(),rowOf(db,company,id,board),removedAgents(db,company),readBusinessLinesOn(engine,company),engine.board.workflow(),readTaskWindow(company,id,board)]);
 if(read.state!=='found') return {state:read.state==='invalid'?'invalid':read.state};
 // The workflow is what the window offers a person to move a Task with, not what makes the Task readable: a Task still
 // opens, its comments and files with it, while the workflow alone does not answer.
 const workflow=shape.state==='found'?shape.workflow:{columns:[],manual:{},archived:'archived'};
 if(row===false) return {state:'failed'};
 const task=read.card;
 const {byProfile,hidden,companyProfiles}=agentsByProfile(seen,engine.profiles);
 if(hidden(task.assignee)) return {state:'missing'};
 // A Card with no Agent, this one or one it is linked to, is reached only as the board shows it. When the database does
 // not answer, a Card with an Agent still opens as before, its links with no Agent named as no Card.
 const linked=new Set([...task.waitsFor,...task.waitedBy].map(other=>other.id));
 const loose=await reachedWithoutAgent(db,engine,{company,me,seen,known:new Map([[task.id,task]]),
  cards:[task,...(everyCard.cards??[]).filter(other=>!other.assignee&&linked.has(other.id))],board})??(task.assignee?new Set():null);
 if(!loose) return {state:'failed'};
 if(!task.assignee&&!loose.has(task.id)) return {state:'missing'};
 // A removed Agent's profile went with it (#1099); its Look keeps its name, so the Card's history still draws it.
 const agentOf=(/** @type {string|null|undefined} */ profile)=>profile?byProfile.get(profile)??(companyProfiles.has(profile)?null:removed.get(profile)??null):null;
 // A profile's name is never shown: an author that is one (the Company's, or any Agent's or Company's by its shape) is
 // its Agent, or no one; any other author is the person's name gtmworks wrote on the comment.
 const isProfile=(/** @type {string} */ name)=>companyProfiles.has(name)||byProfile.has(name)||/^(ag|co)-[0-9a-f]{32}$/.test(name);
 const seenOnBoard=new Map((everyCard.cards??[]).filter(other=>other.assignee?!hidden(other.assignee):loose.has(other.id)).map(other=>[other.id,other]));
 const link=(/** @type {{id:string,title:string,status:string}} */ other)=>{
  const done=other.status==='done'||other.status==='archived';
  const shown=seenOnBoard.get(other.id);
  return shown?{id:other.id,title:other.title||shown.title,column:columnOfCard(workflow,{status:other.status}),done}:{id:null,title:null,column:null,done};
 };
 const runAgent=new Map(task.runs.map(run=>[run.id,agentOf(run.profile)]));
 const status=task.status;
 // The Card's latest review (#839): who passed it or sent it back, an Agent or a person by name. A Card sent back shows
 // so until it starts again, and one passed shows the tick once it is done.
 // A restore from the archive (#1357): the Engine's moves for it are one line, and the Run it made for a done Card none.
 const restores=restoresOf(task);
 const {review,passes,returns}=reviewsOf(task,isProfile,restores.runs);
 const column=columnOfCard(workflow,task);
 const symbol=status==='archived'?null:cardSymbol(task)??(review?.state==='sentBack'&&status==='ready'?{kind:/** @type {const} */('sentBack')}:review?.state==='passed'&&status==='done'?{kind:/** @type {const} */('passed')}:null);
 const passedBy=review?.state==='passed'?review.person:null;
 const named=agentFileTags(task,isProfile,restores.runs);
 // The folders an Agent's relative paths are looked for in: none for an Agent hidden from the reader or gone.
 const texts=asked?agentTexts(task,isProfile,restores.runs).filter(({key})=>asked===true||asked.replace(/\d+$/,'')===key):[];
 const from=(/** @type {string|null} */ profile)=>asked&&profile&&agentOf(profile)&&engine.on(profile)?[`${workFolder}/${profile}`,`${workFolder}/${sharedSpace(company)}`]:[];
 // Whether the work sandbox answers, asked once and only for a Card that names a file of an Agent's work folder: with it
 // stopped, that file is listed and says it cannot be read now. A video or an image the Engine generated is read from
 // the Engine itself (its images and videos roots), sandbox or not (#1421).
 const sandboxOf=async(/** @type {AgentFileTag|undefined} */ first)=>sandbox&&first?(await engine.on(first.profile)?.files.sandbox())?.state==='running':true;
 const firstWork=named.find(tag=>agentFileAt(tag,company)?.root==='work');
 const [held,answers]=await Promise.all([heldNear(texts,from,engine,company),sandboxOf(firstWork)]);
 const near={from,held}; const writer=summaryRun(task)?.profile??task.assignee; const found=nearTags(texts,named,near); const tags=[...named,...found];
 const running=firstWork?answers:await sandboxOf(found[0]);
 const files=cardFiles(task,tags,{company,isProfile,agentOf,running});
 const waitsFor=task.waitsFor.map(link); const waitedBy=task.waitedBy.map(link);
 const lastRun=task.runs.filter(run=>!restores.runs.has(run.id)).at(-1);
 // The window's own fields are the Engine's task read; a child's result is shown only for a child the reader sees (#905).
 const fields=window.state==='found'?window.fields:{priority:0,workspaceKind:null,workspacePath:null,skills:[],goalMode:false,goalMaxTurns:null,modelOverride:null,providerOverride:null,effort:null,blocks:0,failures:0,result:null,childResults:[],diagnostics:[]};
 const visibleChildren=new Set(waitedBy.map(other=>other.id).filter(Boolean));
 // A Task with a model of its own does not run on its Agent's.
 const causeOf=await causeReader(engine,company,fields.modelOverride?[]:task.runs.filter(run=>!restores.runs.has(run.id)));
 const childResults=fields.childResults.filter(child=>visibleChildren.has(child.id));
 const question=symbol?.kind==='question'?questionOf(task,near):null;
 const cause=(symbol?.kind==='failed'||symbol?.kind==='reviewFailed')&&lastRun&&(runState(lastRun)==='failed'||runState(lastRun)==='limited')?causeOf(lastRun):null;
 // A Card the Engine put back because the model provider did not take its last try (#5382): why, from its worker's log.
 const heldFor=task.held?await readHeldFor(company,task.id,board):null;
 return {state:'found',task,engine,tags,workflow,card:{id:task.id,title:task.title,column,archived:status==='archived',
  symbol,
  question,
  // A Card stopped after failed Runs whose last one met the provider's usage limit says so, and when it resets (#2984).
  limit:symbol?.kind==='failed'&&lastRun&&(cause==='limit'||cause==='provider')?limitStop({state:runState(lastRun),error:lastRun.error,endedAt:lastRun.endedAt}):null,
  cause,
  ...heldFor?{held:{cause:heldFor.cause,resetsAt:heldFor.resetsIn!==null&&lastRun?.endedAt!=null?Math.round(lastRun.endedAt+heldFor.resetsIn):null}}:{},
  agent:agentOf(task.assignee),
  // The Card's Business line (#1158); none when the Company has no line, or while its lines are not read.
  line:cardLine(task.tenant,lines.lines??[]),
  madeBy:row?.made_by?{person:{id:String(row.made_by),name:String(row.maker?.name??'')}}:agentOf(task.createdBy)?{agent:/** @type {Agent} */(agentOf(task.createdBy))}:null,
  createdAt:task.createdAt,completedAt:task.completedAt,description:task.body,summary:status==='done'&&task.summary?withoutFiles(passedBy?withoutPassLine(task.summary):task.summary,summaryProfiles(task),near,writer)||null:null,
  latest:status==='done'||status==='archived'?null:latestOf(task,[question,review?.text],near),
  result:status==='done'&&fields.result?withoutFiles(passedBy?withoutPassLine(fields.result):fields.result,summaryProfiles(task),near,writer)||null:null,
  fieldsRead:window.state==='found',priority:fields.priority,workspaceKind:fields.workspaceKind,workspacePath:fields.workspacePath,skills:fields.skills,
  goalMode:fields.goalMode,goalMaxTurns:fields.goalMaxTurns,modelOverride:fields.modelOverride,providerOverride:fields.providerOverride,effort:fields.effort,blocks:fields.blocks,failures:fields.failures,
  waitsFor,waitedBy,childResults,diagnostics:fields.diagnostics.map(flag=>flag.cause==='worker'&&lastRun&&causeOf(lastRun)==='noModel'?{...flag,cause:/** @type {const} */('noModel')}:flag),
  comments:task.comments.map(comment=>({id:comment.id,author:isProfile(comment.author)?{agent:agentOf(comment.author)}:{person:comment.author},body:isProfile(comment.author)?withoutFiles(comment.body,[comment.author],near):comment.body,at:comment.at})),
  review:review&&{state:review.state,by:review.person?{person:review.person}:review.profile||review.state!=='sentBack'?{agent:agentOf(review.profile)}:null,
   text:review.text?withoutFiles(review.text,[review.profile],near)||null:null,at:review.at},
  // A restore cut short keeps the clearings that left the Card with no Agent, drawn after it and at its time (#1562), so
  // the Activity's days never put one before it (a clearing a second before a move out past midnight).
  activity:task.events.filter(event=>!restores.hidden.has(event.id)).flatMap(event=>[event,...(restores.after.get(event.id)??[]).map(cleared=>({...cleared,at:event.at}))]).map(event=>{
   if(restores.restored.has(event.id)) return {id:event.id,kind:'restored',at:event.at,agent:null};
   const agent=event.run!=null?runAgent.get(event.run)??null:null;
   // A pass names the reviewing Agent, whose Run it was, or the person; a person's return names them.
   if(event.kind==='completed'&&event.run!=null&&passes.has(event.run)) { const by=passes.get(event.run); return by?{id:event.id,kind:'passed',at:event.at,agent:null,by}:{id:event.id,kind:'passed',at:event.at,agent}; }
   // A person's Complete (lib/company-card-edit.mjs, the bulk bar) closes the Run with gtmworks's own line naming them,
   // then their note, and writes the line under their name (#2984): the Activity names them, not the Agent the Run was
   // given to, and shows where the work went. An Agent's summary that copies the line stays the Agent's.
   if(event.kind==='completed') {
    const done=personDone(event.run!=null?task.runs.find(run=>run.id===event.run)?.summary:null,{comments:task.comments,at:event.at,until:nextDoneAt(task.events,event),isProfile});
    if(done) return {id:event.id,kind:event.kind,at:event.at,agent:null,...done};
   }
   if(event.kind==='review_reopened'&&returns.has(event.id)) return {id:event.id,kind:event.kind,at:event.at,agent:null,by:returns.get(event.id)};
   if(event.kind==='assigned') return {id:event.id,kind:event.kind,at:event.at,agent,to:event.assignee?{agent:agentOf(event.assignee)}:null};
   if(event.kind==='blocked'&&event.made) return {id:event.id,kind:'madeWaiting',at:event.at,agent};
   if(event.kind==='commented') { const by=event.author??''; return isProfile(by)?{id:event.id,kind:event.kind,at:event.at,agent:agentOf(by),by:null}:{id:event.id,kind:event.kind,at:event.at,agent,by:by||null}; }
   // An edit of the title or description names who made it (#2977): the person gtmworks's plugin wrote on it, or, for the
   // Engine's edit_task (field names, no run), the Agent whose Run of the Card was open then. The Engine's own dashboard
   // edit (no fields) names no one.
   if(event.kind==='edited') {
    const what=editedWhat(event.fields);
    const by=event.author??'';
    if(by) return isProfile(by)?{id:event.id,kind:event.kind,at:event.at,agent:agentOf(by),by:null,what}:{id:event.id,kind:event.kind,at:event.at,agent:null,by,what};
    // Only an edit of the title or description is read this way: a Business line change (`tenant`, gtmworks-plugin/lines.py)
    // is a person's, named in its own comment, never the open Run's Agent (#2984).
    const open=!agent&&event.run==null&&what&&event.at!=null?runOpenAt(task.runs,event.at):null;
    return {id:event.id,kind:event.kind,at:event.at,agent:agent??(open?agentOf(open.profile):null),what};
   }
   return {id:event.id,kind:event.kind,at:event.at,agent,...event.cut?{cut:event.cut}:{}};
  }),
  steps:task.steps,
  // A Run's words keep each file's name where its line was (#1435): its files are in the Card's list, not beside the
  // Run, so the name says which one it meant. The summary and comments draw their files beside them, so lose the line.
  runs:task.runs.filter(run=>!restores.runs.has(run.id)).map((run,index)=>{ const by=passes.get(run.id); const summary=run.summary?cardFileTags(by?withoutPassLine(run.summary):run.summary,known([run.profile]),{from:from(run.profile),held},{named:true}).body||null:null;
   return by?{id:run.id,n:index+1,agent:null,by:{person:by},state:/** @type {RunState} */('passed'),cause:null,summary,startedAt:run.startedAt,endedAt:run.endedAt}
    :{id:run.id,n:index+1,agent:agentOf(run.profile),state:passes.has(run.id)?'passed':runState(run),cause:!passes.has(run.id)&&runState(run)==='failed'?causeOf(run):null,summary,startedAt:run.startedAt,endedAt:run.endedAt}; }),
  files}};
}

// The Engine's own line for a move made from its dashboard, which is no word of the Agent's.
const moveLine=/^(?:status changed to \w+ \(dashboard\/direct\)|task archived with run still active)$/;
/** What a Task's Agent last said of a Task not done yet (#4908), as a person reads it; null when it said nothing, or when the
 * window already says it as the question asked or the review's own text. @param {import('./engine/board.mjs').EngineCardDetail} task
 * @param {(string|null|undefined)[]} said @param {NearFolders} near */
function latestOf(task,said,near) {
 if(!task.summary||moveLine.test(task.summary.trim())||said.some(text=>text?.trim()===task.summary?.trim())) return null;
 const text=withoutFiles(task.summary,summaryProfiles(task),near,summaryRun(task)?.profile??task.assignee)||null;
 return said.some(other=>other&&text&&other.trim()===text.trim())?null:text;
}

/** Which of a Task's own texts an edit changed, by the Engine's field names; null for another field or none named.
 * @param {string[]|null|undefined} fields @returns {'title'|'description'|'both'|null} */
function editedWhat(fields) {
 const title=!!fields?.includes('title'), body=!!fields?.includes('body');
 return title&&body?'both':title?'title':body?'description':null;
}

/** The Card's Run open at `at` (started then or before, not yet ended), the latest such; null for none.
 * @param {import('./engine/board.mjs').EngineRun[]} runs @param {number} at */
function runOpenAt(runs,at) {
 return runs.filter(run=>run.profile&&run.startedAt!=null&&run.startedAt<=at&&(run.endedAt==null||run.endedAt>=at)).at(-1)??null;
}

/**
 * What a Card waiting on a person asks (#838, #1822): the reason its Agent stopped with, its latest stopped Run's summary.
 * A Card with no such Run, as one its Agent made already waiting (kanban_create with initial_status="blocked"), waits on
 * the latest comment its Agent, the one it is given to or the one that made it, wrote on it. Null for neither.
 * @param {import('./engine/board.mjs').EngineCardDetail} task @param {NearFolders} near @returns {string|null}
 */
function questionOf(task,near) {
 const asked=task.runs.filter(run=>run.outcome==='blocked').at(-1);
 if(asked) return asked.summary;
 const own=new Set(known([task.assignee,task.createdBy]));
 const said=task.comments.filter(comment=>own.has(comment.author)).at(-1);
 return said?withoutFiles(said.body,[said.author],near)||null:null;
}

/**
 * The Card window's read: the Card as the reader may see it, with its files and whether an Agent's can be read now.
 * @param {any} db the reader's own session @param {{company:string,card:unknown,me:string,board?:string}} target
 * @returns {Promise<{state:'found',card:CompanyCard,columns:import('./engine/board.mjs').EngineWorkflowColumn[],manual:Record<string,string[]>}|{state:'invalid'|'missing'|'noEngine'|'refused'|'unreachable'|'failed'}>}
 */
export async function readCompanyCard(db,target) {
 const read=await openCompanyCard(db,target,{sandbox:true,near:true});
 return read.state==='found'?{state:'found',card:read.card,columns:read.workflow.columns,manual:read.workflow.manual}:read;
}

// The Company's removed Agents by the profile each had, as their Looks keep them (agent_looks.kept_name, #702): every
// Member reads every Look. Empty when the database does not answer: the history then draws them as no one, as before.
/** @param {any} db @param {string} company @returns {Promise<Map<string,Agent>>} */
async function removedAgents(db,company) {
 const {data,error}=await Promise.resolve().then(()=>db.from('agent_looks').select('agent_id,kept_name').eq('company_id',company).not('kept_name','is',null))
  .catch(failure=>({data:null,error:failure}));
 if(error||!Array.isArray(data)) return new Map();
 return new Map(data.filter(row=>typeof row?.agent_id==='string'&&typeof row.kept_name==='string')
  .map(row=>[`ag-${row.agent_id.replaceAll('-','')}`,{id:row.agent_id,name:row.kept_name}]));
}
/** gtmworks's row beside one Card, null when it has none, false when the database does not answer.
 * @param {any} db @param {string} company @param {string} id @param {string} board */
async function rowOf(db,company,id,board) {
 const {data,error}=await Promise.resolve().then(()=>db.from('kanban_cards').select('made_by,maker:people!kanban_cards_made_by_fkey(name)')
  .eq('company_id',company).eq('board',board).eq('task_id',id).maybeSingle()).catch(failure=>({data:null,error:failure}));
 return error?false:data??null;
}
