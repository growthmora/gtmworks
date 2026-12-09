// A Card brought back from the archive (#842, #1357), as the Card window reads it. The Engine has no move from the
// archive to done, so a restore (lib/engine/board.mjs restoreCard) is a sequence of the Engine's own moves, each of which
// it records: the Agent cleared, the move out of the archive, a done Card completed again with its own summary (or a
// stopped Card parked) and the Agent given back. The completion is a Run the Engine makes for it, which has no profile
// and which no claim names. Those records stay as the Engine wrote them; gtmworks reads them as one act, the restore,
// told only from what the Engine recorded: the events straight after an `archived` one, in the restore's order, the
// steps after the move out made within the same minute (one restore's moves follow each other at once). A restore cut
// short never gives the Agent back (#1562): its clearings then stay, drawn after the restore as what left the Card
// with no Agent.
import { blockLoopTriage, statusLeft as leftAfter } from './kanban-lifecycle.mjs';

const sameAct=60;
// What a restore brings a Card back to after the move out (lib/engine/board.mjs restoreTarget): done again or parked,
// only for a Card that was done or stopped (blocked, in review, parked, handed to a person after a block loop, or being
// worked) when it was archived; any other lands with the move out.
const landsAfterMove=new Set(['done','blocked','review','scheduled','running',blockLoopTriage]);

/**
 * The restores in a Card's history: the Runs the Engine made for them, which are no work of an Agent; each move out of
 * the archive, read as `restored`; the restores' other events, left out where they were (a restore's clearings too);
 * and, by the move out of a restore that gave no Agent back, those clearings again, to draw after it.
 * @param {import('./engine/board.mjs').EngineCardDetail} task
 * @returns {{runs:Set<number>,restored:Set<number>,hidden:Set<number>,after:Map<number,import('./engine/board.mjs').EngineEvent[]>}}
 */
export function restoresOf(task) {
 const claimed=new Set(task.events.filter(event=>event.kind==='claimed'&&event.run!=null).map(event=>event.run));
 const unnamed=new Set(task.runs.filter(run=>!run.profile&&!claimed.has(run.id)).map(run=>run.id));
 const runs=new Set(); const restored=new Set(); const hidden=new Set(); const after=new Map();
 // The restore under way's clearings, held until it gives the Agent back, and its move out.
 /** @type {import('./engine/board.mjs').EngineEvent[]} */ let clearings=[]; /** @type {number|null} */ let outId=null;
 // A restore that ends without giving the Agent back keeps its clearings, drawn after its move out (a clearing is held
 // only when a move out follows it).
 const settle=()=>{ if(clearings.length&&outId!=null) after.set(outId,clearings); clearings=[]; outId=null; };
 // Where the reading is: in the archive, then each step of a restore in its order, then nowhere.
 /** @type {'archived'|'out'|'landed'|null} */ let at=null;
 // The Agent this restore cleared, which it then gives back (null when it cleared none); when it moved the Card out; the
 // Card's Agent.
 /** @type {string|null} */ let cleared=null; /** @type {number|null} */ let outAt=null; /** @type {string|null} */ let holder=null;
 // The status the Card's events leave it in, and whether the restore under way lands after its move out.
 /** @type {string|null} */ let was=null; let lands=false;
 task.events.forEach((event,index)=>{
  const had=holder;
  if(event.kind==='created'||event.kind==='assigned') holder=event.assignee??null;
  if(at===null) was=statusLeft(event,was);
  if(event.kind==='archived') { settle(); at='archived'; cleared=null; lands=!!was&&landsAfterMove.has(was); return; }
  if(at==='archived') {
   // The Agent cleared just before the move out, so nothing starts it on the way (once more for each move refused).
   if(event.kind==='assigned'&&!event.assignee&&clearsBeforeMove(task.events,index)) { hidden.add(event.id); clearings.push(event); cleared??=had; }
   else if(event.kind==='status') { restored.add(event.id); at='out'; outAt=event.at; outId=event.id; }
   return;
  }
  if(at===null) return;
  const step=event.at!=null&&outAt!=null&&event.at-outAt<=sameAct;
  // Its landing: done again, or parked, for a Card that was done or stopped. A restore that kept its Agent lands with the
  // move out, so a park after it is a person's Stop, which needs an Agent.
  const landing=event.kind==='completed'&&event.run!=null&&unnamed.has(event.run)||event.kind==='scheduled'&&event.run==null;
  if(step&&at==='out'&&lands&&(cleared||!holder)&&landing) {
   if(event.kind==='completed') runs.add(/** @type {number} */(event.run));
   hidden.add(event.id); at='landed'; return;
  }
  // The Agent given back ends the restore; a Card given to any other Agent is a person's change of hands.
  if(step&&cleared&&event.kind==='assigned'&&event.assignee===cleared) { hidden.add(event.id); clearings=[]; }
  else was=statusLeft(event,was);
  settle(); at=null;
 });
 settle();
 return {runs,restored,hidden,after};
}

/**
 * The status an event leaves the Card in, by its kind, or `was` for one that changes none. A person's move (`status`) and
 * a Card made are to triage, todo or ready, none of which lands after a restore's move out, so they read as none.
 * @param {import('./engine/board.mjs').EngineEvent} event @param {string|null} was
 */
const statusLeft=(event,was)=>event.kind==='created'||event.kind==='status'?null:leftAfter(event,was);

/** Whether the events from `index` on are Agent clearings up to a move. @param {import('./engine/board.mjs').EngineEvent[]} events @param {number} index */
function clearsBeforeMove(events,index) {
 let next=index+1;
 while(events[next]?.kind==='assigned'&&!events[next].assignee) next++;
 return events[next]?.kind==='status';
}
