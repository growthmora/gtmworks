import { engineNote } from './engine-notes.mjs';

// The row the Engine writes at once for a message it queues (#5168, docs/engine-probes/conversation-socket.md 24.7 to
// 24.10): marked `_queued_prompt`, in front of the running Turn's later rows. When its own Turn begins the Engine writes it
// again at the session's end without the mark and drops this one; a Stop clears the queue and leaves the mark. So a marked
// row is a message that waits, or one that was let go: it stands after the Turn it was sent in, and starts none.

/** Whether a row is one the Engine queued and has not begun. @param {any} row */
export const queuedRow=row=>{
 if(row?.role!=='user') return false;
 const kept=row.display_metadata;
 if(typeof kept!=='string') return kept?._queued_prompt===true;
 try { return JSON.parse(kept)?._queued_prompt===true; } catch { return false; }
};
/** Whether a row begins a Turn after the one before it. A steer goes on with the Turn it landed in.
 * @param {any} row a row `liveRows` read */
export const beginsTurn=row=>row?.role==='user'&&row.display_kind!=='hidden'&&row.display_kind!=='steer'&&!engineNote(row)&&!queuedRow(row);

/** A session's rows, oldest first and in one or more parts, with each queued row moved after the last row of the Turn it was
 * written in, into the part that row is in. So a page that draws one part draws it once, whichever pages the session is read
 * by, and the Turn's own rows stand together. Rows already in that order are left as they are.
 * @template T @param {T[][]} parts @returns {T[][]} */
export function queuedLast(parts) {
 if(!parts.some(part=>part.some(queuedRow))) return parts;
 const moved=parts.map(()=>/** @type {T[]} */([]));
 /** @type {T[]} */ let held=[]; let end=0;
 parts.forEach((part,at)=>{ for(const row of part) {
  if(queuedRow(row)) { held.push(row); continue; }
  if(held.length&&beginsTurn(row)) { moved[end].push(...held); held=[]; }
  moved[at].push(row); end=at;
 } });
 moved[end].push(...held);
 return moved;
}

/** Whether the queued row at `at` still waits, among rows `queuedLast` gave: nothing of a later Turn is written after it, and the
 * Turn before it was not stopped, which let it go (24.10). @param {any[]} rows @param {number} at */
export const stillQueued=(rows,at)=>queuedRow(rows[at])&&!rows.slice(at+1).some(beginsTurn)
 &&rows.slice(0,at).findLast(row=>!queuedRow(row))?.display_kind!=='failed_turn';
