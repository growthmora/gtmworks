import { companyEngine, seenAgents } from './engine/handle.mjs';
import { knownEffort } from './engine-effort.mjs';
import { editTaskFields } from './engine/handle/task-window.mjs';
import { canMove, columnOfCard } from './board-columns.mjs';
import { tickTodo } from './card-description.mjs';
import { reachedWithoutAgent } from './company-board.mjs';
import { isTaskId } from './task-id.mjs';
import { readBusinessLinesOn } from './business-lines.mjs';
import { isUuid } from './uuid.mjs';
import { doneByLine, doneBySummary } from './card-done-line.mjs';

// A Task changed after it is made (spec #831, #837; the Kanban board #2154): its title, its description or one to-do of
// it, its column, the Tasks it waits for, on the Company's Engine's own board.
//
// - Each change sends the Engine only its own field, so a rename never writes the description and the reverse. A title
//   or a description is changed only from what the person read (`was`): one another person or the Agent changed since
//   is not written over (stale), and a to-do is ticked on the Engine's description as it is now, its other lines as
//   they are. Each is written through gtmworks's plugin, whose `edited` event names the person, never the text (#2977,
//   lib/engine/plugin.mjs editCardText), so the Card window's Activity says who edited it.
// - A column is the Engine's own status (#2154): the move a person may ask for is the Engine's manual allow-list, read
//   from GET /workflow, and the Engine's refusal still decides (a Task waiting for an open one is not done). Leaving
//   Review reopens a Task and Blocked or Scheduled to Ready unblocks it, because the Engine does it, never a rule here.
//   It names the column the person saw it in (`was`): a Task its Agent or another person has moved since is left where it
//   is (stale), so a move picked from an old view does not reopen one just finished.
// - A Task's Business line (#1162, spec #1050) is the Engine's `tenant`, which no Engine route changes: gtmworks's plugin
//   sets it to one of the Company's lines, read from its business-lines Skill, or to none (Whole Company, `line: null`),
//   and in the same write leaves one comment in the fixed, countable form naming the person (lib/engine/plugin.mjs
//   changeCardLine). A typed name, a slug no line has and an old name that is not a line are refused; a Card under such
//   a name is moved under a line like any other. The Engine logs it as an edit of the Card.
// - After a change that can make a Card startable (into Planned with an Agent, into Done which frees the Cards waiting
//   for it, a Card it waited for taken away), the Engine's dispatcher is asked for a tick, so its Agent starts at once.
//
// `db` is the signed-in person's own session: the route has checked their Role (Owner, Manager or Contributor) before
// anything here reaches the Engine, and the row's policies check it again (ADR 0004). A Card of an Agent hidden from the
// reader is not theirs to change (missing), nor to wait for, and nor is a Card with no Agent the board would not show
// them (reachedWithoutAgent, #912). No answer names a profile, the Engine's address or its key.

const titleLimit=500;
const descriptionLimit=20000;
// How many times a tick is put on a description that keeps changing under it.
const tickTries=8;

/** @typedef {{title:unknown,was:unknown}|{description:unknown,was:unknown}|{tick:unknown}|{column:unknown,was?:unknown,summary?:unknown,fromWindow?:unknown}|{waitFor:unknown}|{stopWaitingFor:unknown}|{child:unknown}|{stopChild:unknown}|{priority:unknown}|{model:{provider:unknown,model:unknown}|null}|{line:unknown}} CardChange */
/** @typedef {{state:'changed',same?:true}|{state:'refused',why:'waits'|'link'|'engine'}|{state:'invalid'|'stale'|'missing'|'noEngine'|'unreachable'|'failed'|'notKept'}} ChangeAnswer */

/**
 * One change to one Card on the board.
 * @param {any} db the reader's own session @param {{company:string,person:string,card:unknown,change:CardChange,board?:string}} target
 * @returns {Promise<ChangeAnswer>}
 */
export async function changeCompanyCard(db,{company,person,card,change,board='default'}) {
 if(!isUuid(company)||!isTaskId(card)||!change||typeof change!=='object') return {state:'invalid'};
 const [engine,seen]=await Promise.all([companyEngine(company,{reader:db,board}),seenAgents(db,company)]);
 if(!engine) return {state:'noEngine'};
 if(!seen) return {state:'failed'};
 const seenProfiles=new Set(seen.map(row=>row.profile));
 // A Card as the reader may reach it: on the Engine, and not given to an Agent of the Company hidden from them.
 const reach=async(/** @type {string} */ id)=>{
  const read=await engine.board.task(id);
  if(read.state!=='found') return read.state==='missing'||read.state==='invalid'?'missing':'unreachable';
  const task=read.card;
  if(task.status==='archived'||task.assignee&&engine.profiles.includes(task.assignee)&&!seenProfiles.has(task.assignee)) return 'missing';
  if(task.assignee) return task;
  const loose=await reachedWithoutAgent(db,engine,{company,me:person,cards:[task],seen,known:new Map([[task.id,task]]),board});
  return !loose?'failed':loose.has(task.id)?task:'missing';
 };
 const task=await reach(card);
 if(typeof task==='string') return {state:task};
 // A field the Engine itself refuses (an archived Task, a model it will not take) says so as a refusal, not as a change
 // someone else made meanwhile.
 const field=edited=>edited.state==='edited'?{state:'changed'}:edited.state==='refused'?{state:'refused',why:'engine'}:edited.state==='invalid'?{state:'invalid'}:{state:edited.state};

 // A title or description is written through gtmworks's plugin, whose `edited` event names the person (#2977): over the
 // text they read, so one changed meanwhile is stale, and no text is kept by gtmworks or in the event.
 /** @param {{title:string,was:string}|{body:string,was:string}} text @returns {Promise<{state:string}>} */
 const editText=async text=>{ const name=await nameOf(db,person); return name?engine.board.editText({card,person:name,...text}):{state:'failed'}; };
 /** @param {{state:string}} edited @returns {ChangeAnswer} */
 const written=edited=>/** @type {ChangeAnswer} */(edited.state==='edited'?{state:'changed'}:edited.state==='refused'?{state:'failed'}:{state:edited.state});

 if('title' in change) {
  const title=typeof change.title==='string'?change.title.trim():'';
  if(!title||title.length>titleLimit||typeof change.was!=='string') return {state:'invalid'};
  if(task.title!==change.was.trim()) return task.title===title?{state:'changed',same:true}:{state:'stale'};
  return written(await editText({title,was:task.title}));
 }
 if('description' in change) {
  if(typeof change.description!=='string'||change.description.length>descriptionLimit||typeof change.was!=='string') return {state:'invalid'};
  if(task.body!==change.was) return task.body===change.description?{state:'changed',same:true}:{state:'stale'};
  return written(await editText({body:change.description,was:task.body}));
 }
 if('tick' in change) {
  const tick=/** @type {any} */(change.tick);
  if(!tick||!Number.isSafeInteger(tick.index)||tick.index<0||typeof tick.text!=='string'||typeof tick.done!=='boolean') return {state:'invalid'};
  // A tick is one line of the description as it is now, so one saved between this read and its write (another to-do ticked
  // right after it, the Agent's own edit) is no refusal: the Task is read again and the line ticked on what it says then
  // (#4209). A to-do no longer there, or worded otherwise, still is.
  for(let now=task,tried=1;;tried++) {
   const body=tickTodo(now.body,tick.index,tick.text,tick.done);
   if(body===null) return {state:'stale'};
   if(body===now.body) return {state:'changed',same:true};
   const edited=await editText({body,was:now.body});
   if(edited.state!=='stale'||tried===tickTries) return written(edited);
   const again=await reach(card);
   if(typeof again==='string') return {state:again};
   now=again;
  }
 }
 if('column' in change) {
  const to=change.column;
  if(typeof to!=='string'||!to) return {state:'invalid'};
  const shape=await engine.board.workflow();
  if(shape.state!=='found') return {state:shape.state==='refused'?'failed':'unreachable'};
  const workflow=shape.workflow;
  if(to===workflow.archived||!workflow.columns.some(column=>column.key===to)) return {state:'invalid'};
  const summary=typeof change.summary==='string'?change.summary.trim():'';
  if(summary.length>descriptionLimit) return {state:'invalid'};
  if(columnOfCard(workflow,task)===to) {
   // A completion's note is not added to a Task already done, so it is told as made only when the Task holds it.
   if(to==='done'&&summary&&task.summary!==doneBySummary(await nameOf(db,person),summary)) return {state:'stale'};
   return {state:'changed',same:true};
  }
  // An Undo names each column the dispatcher alone may have carried the Task to since (undoSeen).
  const saw=[change.was].flat().filter(one=>typeof one==='string');
  if(saw.length&&!saw.includes(columnOfCard(workflow,task)??'')) return {state:'stale'};
  // An Undo to Ready of a Task already started again is where it asked: its Run is not stopped to put it there.
  if(Array.isArray(change.was)&&to==='ready'&&task.status==='running') return {state:'changed',same:true};
  // The move a person may ask for is the Engine's own manual allow-list (#2154), never a rule written here.
  if(!canMove(workflow,task.status,to)) return {state:'refused',why:'engine'};
  /** @param {Awaited<ReturnType<typeof engine.board.edit>>} moved @returns {ChangeAnswer|null} */
  const refusedBy=moved=>moved.state==='edited'?null:moved.state==='refused'?{state:'refused',why:/parent/i.test(moved.detail)?'waits':'engine'}
   :{state:moved.state==='invalid'?'invalid':moved.state};
  // The Engine completes only a ready, running, blocked or review Task, and one not in review only with a line of
  // evidence (complete_task): the line names the person who completed it, and the window's typed summary follows it.
  // The result is the typed summary alone.
  const name=to==='done'||change.fromWindow===true?await nameOf(db,person):null;
  const evidence=doneBySummary(name,summary);
  const moved=to==='done'
   ?await editTaskFields(company,{id:card,status:'done',summary:evidence,...summary?{result:summary}:{},board})
   :await engine.board.edit({id:card,status:to});
  // An answer lost on the way (#2660) may hide a completion the Engine made: the Task is read again, and one done with
  // this request's own line (the person's name and their summary, written in the same edit as the status) was completed
  // by this request, so it is told as made and its caller logs the act once. Told as a failure, the retry would find the
  // Task already done and the move would have no Activity row. A Task done by anyone else's completion, or any other
  // column (a status alone says nothing of who set it), stays a failure, so no act is credited to the wrong person.
  const landed=moved.state==='unreachable'&&to==='done'&&!!name&&await completedWith(engine,card,evidence);
  const refused=landed?null:refusedBy(moved);
  if(refused) return refused;
  // A window act names the person in the Task's comments, as a comment and a review do; a board drop keeps its own. A
  // completion, from anywhere, writes its line under their name: the Activity names them only with it (card-done-line.mjs),
  // and one the Engine does not take leaves the completion its Agent's there, never someone else's.
  if(to==='done'&&name) await engine.board.comment({id:card,author:name,body:doneByLine(name)});
  else if(change.fromWindow===true&&name) await engine.board.comment({id:card,author:name,body:`Status changed to ${to} by ${name}`});
  if(to==='done'||to==='ready'&&task.assignee) await engine.board.dispatch();
  return {state:'changed'};
 }
 if('priority' in change) {
  if(!Number.isSafeInteger(change.priority)||Math.abs(/** @type {number} */(change.priority))>1_000_000) return {state:'invalid'};
  const priority=/** @type {number} */(change.priority);
  const edited=await editTaskFields(company,{id:card,priority,board});
  if(edited.state!=='edited') return field(edited);
  const name=await nameOf(db,person);
  if(name) await engine.board.comment({id:card,author:name,body:`Priority changed to ${priority} by ${name}`});
  return {state:'changed'};
 }
 if('model' in change) {
  const asked=change.model;
  const name=await nameOf(db,person);
  if(asked===null) {
   const edited=await editTaskFields(company,{id:card,clearModel:true,board});
   if(edited.state!=='edited') return field(edited);
   if(name) await engine.board.comment({id:card,author:name,body:`Model cleared by ${name}`});
   return {state:'changed'};
  }
  if(!asked||typeof asked!=='object') return {state:'invalid'};
  const model=typeof asked.model==='string'?asked.model.trim():'';
  const provider=typeof asked.provider==='string'?asked.provider.trim():'';
  if(!model||model.length>200||provider.length>100) return {state:'invalid'};
  const edited=await editTaskFields(company,{id:card,model,provider:provider||null,board});
  if(edited.state!=='edited') return field(edited);
  if(name) await engine.board.comment({id:card,author:name,body:`Model changed to ${provider?`${provider}: `:''}${model} by ${name}`});
  return {state:'changed'};
 }
 if('effort' in change) {
  const effort=change.effort===null?null:knownEffort(change.effort)??undefined;
  if(effort===undefined) return {state:'invalid'};
  const edited=await editTaskFields(company,{id:card,effort,board});
  if(edited.state!=='edited') return field(edited);
  const name=await nameOf(db,person);
  if(name) await engine.board.comment({id:card,author:name,body:effort?`Thinking changed to ${effort} by ${name}`:`Thinking cleared by ${name}`});
  return {state:'changed'};
 }
 if('child' in change||'stopChild' in change) {
  const adding='child' in change; const other=adding?change.child:/** @type {any} */(change).stopChild;
  if(!isTaskId(other)||other===card) return {state:'invalid'};
  /** @type {{id:string,assignee:string|null}|null} */ let child=null;
  if(adding) {
   const read=await reach(other);
   if(typeof read==='string') return {state:read};
   const linked=await engine.board.link({parent:card,child:other});
   if(linked.state!=='linked') return linked.state==='refused'?{state:'refused',why:'link'}:{state:linked.state};
   const name=await nameOf(db,person);
   if(name) await engine.board.comment({id:card,author:name,body:`Child linked: ${other} by ${name}`});
   return {state:'changed'};
  }
  const unlinked=await engine.board.unlink({parent:card,child:other});
  if(unlinked.state!=='unlinked') return {state:unlinked.state};
  const read=await reach(other); if(typeof read!=='string') child={id:read.id,assignee:read.assignee};
  const name=await nameOf(db,person);
  if(name) await engine.board.comment({id:card,author:name,body:`Child unlinked: ${other} by ${name}`});
  if(child?.assignee) await engine.board.dispatch();
  return {state:'changed'};
 }
 if('waitFor' in change||'stopWaitingFor' in change) {
  const adding='waitFor' in change; const other=adding?change.waitFor:/** @type {any} */(change).stopWaitingFor;
  if(!isTaskId(other)||other===card) return {state:'invalid'};
  if(adding) {
   const parent=await reach(other);
   if(typeof parent==='string') return {state:parent};
   const linked=await engine.board.link({parent:other,child:card});
   return linked.state==='linked'?{state:'changed'}:linked.state==='refused'?{state:'refused',why:'link'}:{state:linked.state};
  }
  const unlinked=await engine.board.unlink({parent:other,child:card});
  if(unlinked.state!=='unlinked') return {state:unlinked.state};
  if(task.assignee) await engine.board.dispatch();
  return {state:'changed'};
 }
 if('line' in change) {
  const line=change.line;
  if(line!==null&&(typeof line!=='string'||!line)) return {state:'invalid'};
  const named=await readBusinessLinesOn(engine,company);
  if(!named.lines) return {state:named.state==='refused'||named.state==='failed'?'failed':'unreachable'};
  if(line!==null&&!named.lines.some(one=>one.slug===line)) return {state:'invalid'};
  if((task.tenant??null)===line) return {state:'changed',same:true};
  const name=await nameOf(db,person);
  if(!name) return {state:'failed'};
  const moved=await engine.board.changeLine({card,line,person:name});
  return moved.state==='changed'?{state:'changed'}:moved.state==='unchanged'?{state:'changed',same:true}:moved.state==='archived'?{state:'missing'}:moved.state==='refused'?{state:'failed'}:{state:moved.state};
 }
 return {state:'invalid'};
}

/** Whether the Engine holds Task `card` done with this completion's own line as its latest summary.
 * @param {{board:{task:(id:string)=>Promise<any>}}} engine @param {string} card @param {string} evidence */
async function completedWith(engine,card,evidence) {
 const read=await engine.board.task(card);
 return read.state==='found'&&read.card.status==='done'&&read.card.summary===evidence;
}

/** The signed-in person's name, which the line a Card done by hand carries; null when the database does not answer.
 * @param {any} db @param {string} person */
async function nameOf(db,person) {
 const {data,error}=await Promise.resolve().then(()=>db.from('people').select('name').eq('id',person).maybeSingle()).catch(failure=>({data:null,error:failure}));
 const name=typeof data?.name==='string'?data.name.trim().slice(0,200):'';
 return error||!name?null:name;
}
