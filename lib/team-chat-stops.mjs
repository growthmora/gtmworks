// Who stopped a Turn of an Agent's Team chat, drawn beside the Engine's own line for it (#2082, ADR 0041 items 5 and 7).
//
// gtmworks keeps one row for a stop: the Member, the Turn's execution generation and the moment (team_chat_stops). The
// Engine's session keeps the line that closes a stopped Turn (lib/stopped-turn.ts) with its own time, and no number of the
// Turn on it, so the two are joined by the moment: the Engine writes its line within moments of the interrupt it answered.
// shortcut: a stop is joined to the line nearest in time within a minute and a half, each stop to one line. Upgrade when
// the pinned Engine names the Turn's execution generation on its stored rows; the row already holds it.

/** How far apart a stop and the Engine's line for it may be (ms): the interrupt answers at once, and the Engine's own line is
 * written as the Turn ends, within a few seconds (docs/engine-probes/team-chat-viewer.md, question 2). */
export const stopWindow=90*1000;

/** The name of who stopped each stopped Turn's line. Lines are taken oldest first, each taking the nearest stop not taken
 * by an earlier line; a line with no stop within the window has none.
 * @param {{id:number,at:string}[]} lines the Engine's lines for stopped Turns, by message id and ISO time
 * @param {{at:string,name:string}[]} stops
 * @returns {Map<number,string>} */
export function namedStops(lines,stops) {
 const free=stops.flatMap(stop=>{ const at=Date.parse(stop.at); return Number.isFinite(at)&&stop.name?[{at,name:stop.name}]:[]; });
 const named=new Map();
 for(const line of [...lines].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))) {
  const at=Date.parse(line.at);
  if(!Number.isFinite(at)) continue;
  let best=-1;
  free.forEach((stop,index)=>{ if(Math.abs(stop.at-at)<=stopWindow&&(best<0||Math.abs(stop.at-at)<Math.abs(free[best].at-at))) best=index; });
  if(best>=0) { named.set(line.id,free[best].name); free.splice(best,1); }
 }
 return named;
}
