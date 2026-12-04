// A Card brought back from the archive (#842, #1357), as the Card window reads it. The Engine has no move from the
// archive to done, so a restore (lib/engine/board.mjs restoreCard) is a sequence of the Engine's own moves, each of which
// it records: the Agent cleared, the move out of the archive, a done Card completed again with its own summary (or a
// stopped Card parked) and the Agent given back. The completion is a Run the Engine makes for it, which has no profile
// and which no claim names. Those records stay as the Engine wrote them; gtmworks reads them as one act, the restore,
// told only from what the Engine recorded: the events straight after an `archived` one, in the restore's order, the
// steps after the move out made within the same minute (one restore's moves follow each other at once).
const sameAct=60;

/**
 * The restores in a Card's history: the Runs the Engine made for them, which are no work of an Agent; each move out of
 * the archive, read as `restored`; and the restores' other events, left out.
 * @param {import('./engine/board.mjs').EngineCardDetail} task
 * @returns {{runs:Set<number>,restored:Set<number>,hidden:Set<number>}}
 */
export function restoresOf(task) {
 const claimed=new Set(task.events.filter(event=>event.kind==='claimed'&&event.run!=null).map(event=>event.run));
 const unnamed=new Set(task.runs.filter(run=>!run.profile&&!claimed.has(run.id)).map(run=>run.id));
 const runs=new Set(); const restored=new Set(); const hidden=new Set();
 // Where the reading is: in the archive, then each step of a restore in its order, then nowhere.
 /** @type {'archived'|'out'|'landed'|null} */ let at=null;
 // The Agent this restore cleared, which it then gives back (null when it cleared none); when it moved the Card out; the
 // Card's Agent.
 /** @type {string|null} */ let cleared=null; /** @type {number|null} */ let outAt=null; /** @type {string|null} */ let holder=null;
 task.events.forEach((event,index)=>{
  const had=holder;
  if(event.kind==='created'||event.kind==='assigned') holder=event.assignee??null;
  if(event.kind==='archived') { at='archived'; cleared=null; return; }
  if(at==='archived') {
   // The Agent cleared just before the move out, so nothing starts it on the way (once more for each move refused).
   if(event.kind==='assigned'&&!event.assignee&&clearsBeforeMove(task.events,index)) { hidden.add(event.id); cleared??=had; }
   else if(event.kind==='status') { restored.add(event.id); at='out'; outAt=event.at; }
   return;
  }
  if(at===null) return;
  const step=event.at!=null&&outAt!=null&&event.at-outAt<=sameAct;
  // Its landing: done again, or parked. A restore that kept its Agent lands with the move out, so a park after it is a
  // person's Stop, which needs an Agent.
  const landing=event.kind==='completed'&&event.run!=null&&unnamed.has(event.run)||event.kind==='scheduled'&&event.run==null;
  if(step&&at==='out'&&(cleared||!holder)&&landing) {
   if(event.kind==='completed') runs.add(/** @type {number} */(event.run));
   hidden.add(event.id); at='landed'; return;
  }
  // The Agent given back ends the restore; a Card given to any other Agent is a person's change of hands.
  if(step&&cleared&&event.kind==='assigned'&&event.assignee===cleared) hidden.add(event.id);
  at=null;
 });
 return {runs,restored,hidden};
}

/** Whether the events from `index` on are Agent clearings up to a move. @param {import('./engine/board.mjs').EngineEvent[]} events @param {number} index */
function clearsBeforeMove(events,index) {
 let next=index+1;
 while(events[next]?.kind==='assigned'&&!events[next].assignee) next++;
 return events[next]?.kind==='status';
}
