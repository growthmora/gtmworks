// Who stopped a Turn of an Agent's Team chat, drawn beside the Engine's own line for it (#2082, ADR 0041 items 5 and 7).
//
// gtmworks keeps one row for a stop: the Member, the Turn's execution generation and the moment (team_chat_stops). The
// Engine's session keeps the line that closes a stopped Turn (lib/stopped-turn.ts) with its own time, and no number of the
// Turn on it, so the two are joined by the moment: the Engine writes its line within moments of the interrupt it answered.
// shortcut: a stop is joined to the line nearest in time within a minute and a half, nearest pairs first, each stop to one line. Upgrade when
// the pinned Engine names the Turn's execution generation on its stored rows; the row already holds it.

/** How far apart a stop and the Engine's line for it may be (ms): the interrupt answers at once, and the Engine's own line is
 * written as the Turn ends, within a few seconds (docs/engine-probes/team-chat-viewer.md, question 2). */
export const stopWindow=90*1000;

/** The name of who stopped each stopped Turn's line. The pairs of a line and a stop within the window are taken nearest
 * first, each line and each stop once, so a line no stop was kept for (a stop from elsewhere, or a name that could not be kept)
 * never takes the name of the stop that belongs to the line beside it; a line with no stop left has none, and a stop equally
 * near two lines names neither.
 * @param {{id:number,at:string}[]} lines the Engine's lines for stopped Turns, by message id and ISO time
 * @param {{at:string,name:string}[]} stops
 * @param {{from?:number,to?:number}} [reach] the moments the page's lines can answer for: a stop outside it may belong to a
 * line on a page not read, so it names none here (#2725)
 * @returns {Map<number,string>} */
export function namedStops(lines,stops,reach={}) {
 const free=stops.flatMap(stop=>{ const at=Date.parse(stop.at); return Number.isFinite(at)&&stop.name&&at>=(reach.from??-Infinity)&&at<=(reach.to??Infinity)?[{at,name:stop.name}]:[]; });
 const pairs=[];
 for(const line of lines) {
  const at=Date.parse(line.at);
  if(!Number.isFinite(at)) continue;
  free.forEach((stop,index)=>{ const apart=Math.abs(stop.at-at); if(apart<=stopWindow) pairs.push({line:line.id,stop:index,apart,at}); });
 }
 pairs.sort((a,b)=>a.apart-b.apart||a.at-b.at);
 // A stop equally near two lines cannot say which is its own: it names neither, and takes no other line's place (#2745).
 const nearest=new Map();
 for(const pair of pairs) {
  const found=nearest.get(pair.stop);
  if(!found) nearest.set(pair.stop,{apart:pair.apart,lines:[pair.line]});
  else if(found.apart===pair.apart) found.lines.push(pair.line);
 }
 const named=new Map(); const used=new Set(); const unsure=new Set();
 for(const [stop,{lines:tied}] of nearest) if(tied.length>1) { used.add(stop); tied.forEach(line=>unsure.add(line)); }
 for(const pair of pairs) {
  if(named.has(pair.line)||used.has(pair.stop)||unsure.has(pair.line)) continue;
  named.set(pair.line,free[pair.stop].name); used.add(pair.stop);
 }
 return new Map([...named].sort((a,b)=>lines.findIndex(line=>line.id===a[0])-lines.findIndex(line=>line.id===b[0])));
}
