// The Engine's compaction summary folded into a message it carries forward (#4624, pinned v0.23.0): when a session is
// compacted and no row of its own can hold the summary, the Engine writes it into a row it keeps, before a person's words
// (closed by its end marker) or after the words of a row it kept from before (agent/context_compressor.py
// _merge_summary_into_tail_row). Its display read (agent/compaction_display.py, the one our plugin's routes answer) leaves the
// stored words in `content` and puts what a person should see in `display_content`. The reads of a session's rows are taken
// through `liveRows`, so a reader meets the live words in `content` as any other message's, with the summary beside them; the
// plugin's own reads of the store have the Engine's projection (gtmworks-plugin/session_reads.py, `SUMMARY_END`, `RESTATED`).
//
// A request not finished when the compaction came is written again after the summary, under a header of the Engine's own
// (_reappend_inflight_user_task). Its first copy stays in the session, archived. The Engine's display read then answers the second
// alone, in the first's place, whenever it names the first's uid (_fold_summary_carrier, #5220): the row is the message, and
// carries the uids it stands for (`standsFor`), by which what named the first copy still finds it. A row that names none is drawn
// beside its first copy, and is then the Engine's bookkeeping.

import { createHash } from 'node:crypto';

const opening=/^\s*\[CONTEXT COMPACTION/i;
// The summary behind the words of a kept row: what stands before it, closed by the Engine's own line.
const behind=/^\s*\[PRIOR CONTEXT\b[\s\S]*?\[END OF PRIOR CONTEXT[^\]\n]*\]\s*(?=\[CONTEXT COMPACTION)/i;
const ending='--- END OF CONTEXT SUMMARY';
// The Engine's own header, whole (_INFLIGHT_TASK_REPLAY_HEADER): a heading a person or an Agent wrote in its shape is theirs.
const restating=/^\s*\[STILL IN PROGRESS — this is the active request, restated after the compaction boundary because it was not finished yet\. Continue it; do not start over\.\]\s*/;

/** @param {unknown} content */
const textOf=content=>typeof content==='string'?content:Array.isArray(content)?content.map(part=>typeof part?.text==='string'?part.text:'').join(''):'';

/** The Engine's summary held in a row's stored words, without the lines the Engine wrote for the Agent round it; null when
 * they hold none. @param {unknown} content @returns {string|null} */
export function summaryIn(content) {
 const text=textOf(content);
 const from=opening.test(text)?0:behind.exec(text)?.[0].length;
 if(from===undefined) return null;
 return text.slice(from).split(ending)[0].replace(/\[CONTEXT COMPACTION[^\]]*\]/gi,'').trim();
}
/** Whether a `user` row is the Engine's summary and nothing else: the Engine hides it, and never a person's message that opens
 * with the same words. @param {any} message */
export const summaryAlone=message=>message?.role==='user'&&message.display_kind==='hidden'&&summaryIn(message.content)!==null;

// The Engine writes the summary alone in an Agent's row when a person's message it kept stands before it: the Agent said
// none of it, so the row is read with no words. `display_content` is also sent for a steered message, whose stored words the Engine
// wraps in lines of its own for the Agent, so it is read as the person wrote it (#5168); and for a prompt the Engine withheld:
// only a row that holds the summary too is a carrier.
/** @template {any} T @param {T} message @returns {T} */
function liveRow(message) {
 const row=/** @type {any} */(message);
 if(row?.role==='assistant'&&row.display_kind==='hidden') { const alone=summaryIn(row.content); return alone===null?message:{...row,content:'',carried:alone}; }
 const summary=row?.display_content===undefined||row.display_content===null?null:summaryIn(row.content);
 if(summary===null&&!(row?.role==='user'&&row.display_kind==='steer'&&typeof row.display_content==='string')) return message;
 const {display_content:content,...rest}=row;
 if(summary===null) return {...rest,content};
 // A request written again at the end of a row of the Agent's is still the person's, drawn where they sent it.
 return {...rest,content:row.role==='assistant'&&restating.test(textOf(content))?'':content,carried:summary};
}
/** The request a row restates, or null when it restates none: only in a carrier, or a row the Engine marked as one.
 * @param {any} row a row `liveRow` read @returns {string|null} */
function restated(row) {
 // One already read keeps its words apart, so a person's own words in the header's shape are not taken off next.
 if(typeof row?.restates==='string') return row.restates;
 if(row?.role!=='user'||row.carried===undefined&&row.display_metadata?.compaction_inflight_task_restatement!==true) return null;
 const text=textOf(row.content); const head=restating.exec(text);
 return head?text.slice(head[0].length).trim():null;
}
/** The uids of the messages a row stands for beside its own (`absorbed_message_uids`, JSON text). @param {any} row @returns {unknown[]} */
const absorbed=row=>{ try { const uids=JSON.parse(row.absorbed_message_uids??'[]'); return Array.isArray(uids)?uids:[]; } catch { return []; } };

/** The uids of the message a restated request was written again from: its own when it stands in a row of its own, else those the
 * carrier absorbed; none when the Engine told none. @param {any} row */
const originals=row=>(row.carried===undefined?[row.message_uid]:absorbed(row)).filter(uid=>typeof uid==='string'&&uid);

/** A session's rows, oldest first, each carrier read as the message it carries: its live words in `content`, the summary's text
 * in `carried`. A restated request is hidden, with no words, while its original or an earlier copy is among the rows (known
 * by the uid the Engine names, and by its words only when it names none: two requests may say the same); else its words are the request's. The rows keep their number and order, and reading them
 * again changes nothing.
 * shortcut: a request that names no uid and whose original is on no row read (a Turn past the pages `readSessionMessages` goes
 * back) is drawn again; upgrade if such a Turn is seen.
 * @template {any} T @param {T[]} rows @returns {T[]} */
export function liveRows(rows) {
 const live=/** @type {any[]} */(rows.map(liveRow));
 const asks=live.map(restated);
 return live.map((row,at)=>{
  const words=asks[at];
  if(words===null) return row;
  const uids=originals(row);
  const there=live.some((other,index)=>{
   if(asks[index]===null) return other?.role==='user'&&other.display_kind!=='hidden'&&(uids.length?uids.includes(other.message_uid):textOf(other.content).trim()===words);
   if(index>=at) return false;
   const copied=originals(other);
   return uids.length&&copied.length?uids.includes(other.message_uid)||uids.some(uid=>copied.includes(uid)):asks[index]===words;
  });
  return there?{...row,content:'',display_kind:'hidden'}:{...row,content:words,restates:words};
 });
}
/** Whether a row is a request the Engine wrote again and names no message it stands for: its first copy is on a row of its own,
 * and the Turn began there. One that names it stands in its place (#5220). @param {any} message */
export const restatesUnnamed=message=>{ const row=liveRow(message); return restated(row)!==null&&!originals(row).length; };
/** Whether such a request among the rows has its original on none of them, so older rows are worth a read.
 * @param {any[]} rows */
export const wantsOriginal=rows=>rows.some(restatesUnnamed)&&liveRows(rows).some((row,at)=>restatesUnnamed(rows[at])&&row.display_kind!=='hidden');
/** The uids of the messages a restated request stands for beside its own (#5220); none for any other row.
 * @param {any} row a row `liveRows` read @returns {string[]} */
export const standsFor=row=>restated(row)===null?[]:originals(row).filter(uid=>uid!==row.message_uid);
/** The summary a person's row carried, which its chat draws as the Engine's folded line above the live words; null when it
 * carried none, and for an Agent's row, whose words are drawn alone. @param {any} row a row `liveRows` read @returns {string|null} */
export const carriedSummary=row=>row?.role==='user'&&typeof row.carried==='string'?row.carried:null;
/** The summary that stands alone in an Agent's row, whose Turn goes on through it; null for any other row.
 * @param {any} row a row `liveRows` read @returns {string|null} */
export const agentRowSummary=row=>row?.role==='assistant'&&row.display_kind==='hidden'&&typeof row.carried==='string'?row.carried:null;
/** The number that line is drawn under, made from the row's own, which the live words keep. @param {number} id */
export const carriedId=id=>Number.parseInt(createHash('sha1').update(`summary:${id}`).digest('hex').slice(0,10),16);
