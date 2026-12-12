// The join of a Team chat's rows to the Engine's session by the moment (#2082, #2834): gtmworks keeps who stopped a Turn or
// answered a prompt with the moment, and the Engine's stored rows carry no generation or prompt id to join them by, so each row
// is joined to the session's line nearest it in time, within a window. Who stopped (lib/team-chat-stops.mjs) and who answered
// (lib/team-chat-answers.mjs) each say how far a row is from a line; this takes the pairs.

/** The name of each line, from the rows nearest it. The pairs within `window` are taken nearest first, each line and each row
 * once, so a line no row was kept for never takes the name of the row that belongs to the line beside it; a row equally near
 * two lines names neither, and takes no other line's place (#2745). A row with no time or no name, or outside `reach`, names
 * nothing: outside the page's reach it may belong to a line on a page not read (#2725).
 * @template {{id:number}} L
 * @param {L[]} lines @param {{at:string,name:string}[]} rows
 * @param {(line:L,at:number)=>number} apart how far a row at `at` (ms) is from the line, NaN for a line with no time
 * @param {(line:L)=>number} start the line's own moment, which orders lines equally near
 * @param {number} window @param {{from?:number,to?:number}} [reach]
 * @returns {Map<number,string>} */
export function joinedByMoment(lines,rows,apart,start,window,reach={}) {
 const free=rows.flatMap(row=>{ const at=Date.parse(row.at); return Number.isFinite(at)&&row.name&&at>=(reach.from??-Infinity)&&at<=(reach.to??Infinity)?[{at,name:row.name}]:[]; });
 const pairs=[];
 for(const line of lines) free.forEach((row,index)=>{ const away=apart(line,row.at); if(Number.isFinite(away)&&away<=window) pairs.push({line:line.id,row:index,apart:away,at:start(line)}); });
 pairs.sort((a,b)=>a.apart-b.apart||a.at-b.at);
 const nearest=new Map();
 for(const pair of pairs) {
  const found=nearest.get(pair.row);
  if(!found) nearest.set(pair.row,{apart:pair.apart,lines:[pair.line]});
  else if(found.apart===pair.apart) found.lines.push(pair.line);
 }
 const named=new Map(); const used=new Set(); const unsure=new Set();
 for(const [row,{lines:tied}] of nearest) if(tied.length>1) { used.add(row); tied.forEach(line=>unsure.add(line)); }
 for(const pair of pairs) {
  if(named.has(pair.line)||used.has(pair.row)||unsure.has(pair.line)) continue;
  named.set(pair.line,free[pair.row].name); used.add(pair.row);
 }
 return new Map([...named].sort((a,b)=>lines.findIndex(line=>line.id===a[0])-lines.findIndex(line=>line.id===b[0])));
}
