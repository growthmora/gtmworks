// A Card brought back from the archive (#842, #1357), as the Card window reads it. The Engine has no move from the
// archive to done, so a restore (lib/engine/board.mjs restoreCard) is a sequence of the Engine's own moves, each of which
// it records: the Agent cleared, the move out of the archive, a done Card completed again with its own summary (or a
// stopped Card parked) and the Agent given back. The completion is a Run the Engine makes for it, which has no profile
// and which no claim names. Those records stay as the Engine wrote them; gtmworks reads them as one act, the restore,
// told only from what the Engine recorded: the events straight after an `archived` one, in the restore's order.

/**
 * The restores in a Card's history: the Runs the Engine made for them, which are no work of an Agent, and each of their
 * events, the move out of the archive read as `restored` and the rest left out (null).
 * @param {import('./engine/board.mjs').EngineCardDetail} task
 * @returns {{runs:Set<number>,events:Map<number,'restored'|null>}}
 */
export function restoresOf(task) {
 const claimed=new Set(task.events.filter(event=>event.kind==='claimed'&&event.run!=null).map(event=>event.run));
 const unnamed=new Set(task.runs.filter(run=>!run.profile&&!claimed.has(run.id)).map(run=>run.id));
 const runs=new Set(); const events=new Map();
 // Where the reading is: in the archive, then each step of a restore in its order, then nowhere.
 /** @type {'archived'|'out'|'landed'|null} */ let at=null;
 // Whether this restore cleared the Agent, which it then gives back; and the Agent the Card is on.
 let cleared=false; /** @type {string|null} */ let holder=null;
 task.events.forEach((event,index)=>{
  if(event.kind==='created'||event.kind==='assigned') holder=event.assignee??null;
  if(event.kind==='archived') { at='archived'; cleared=false; return; }
  if(at==='archived') {
   // The Agent cleared just before the move out, so nothing starts it on the way.
   if(event.kind==='assigned'&&!event.assignee&&task.events[index+1]?.kind==='status') { events.set(event.id,null); cleared=true; }
   else if(event.kind==='status') { events.set(event.id,'restored'); at='out'; }
   return;
  }
  // Its landing: done again, or parked. A restore that kept its Agent lands with the move out, so a park after it is a
  // person's Stop, which needs an Agent.
  if(at==='out'&&(cleared||!holder)&&(event.kind==='completed'&&event.run!=null&&unnamed.has(event.run)||event.kind==='scheduled'&&event.run==null)) {
   if(event.kind==='completed') runs.add(/** @type {number} */(event.run));
   events.set(event.id,null); at='landed'; return;
  }
  // The Agent given back ends the restore.
  if((at==='out'||at==='landed')&&cleared&&event.kind==='assigned'&&event.assignee) events.set(event.id,null);
  at=null;
 });
 return {runs,events};
}
