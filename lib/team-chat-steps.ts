import 'server-only';
import type { PageMessage } from './conversation-steps';
import { questionTool } from './conversation-questions';
import { stepsBetween } from './engine/handle.mjs';
import type { SessionMessage } from './engine.mjs';
import { engineNote } from './engine-notes.mjs';
import { isStopRow } from './stopped-turn';
import { silentRow } from './silent-turn';
import { standingTurn } from './standing-turn.mjs';
import { clean } from './team-chat-files';
import { textOf } from './team-chat-message.mjs';
import { turnThoughts } from './conversation-thoughts';

// The Steps an Agent's reply in a Team chat keeps once it lands (#4530): the calls its Turn made, read from the Bot Chat's own
// rows beside it with the read a private Conversation's reply uses (stepsBetween), and kept nowhere here. A Team chat draws every
// reply a Turn wrote, where a private Conversation draws the last, so each carries the calls since the one before it and no call
// is drawn twice.

type Work=Pick<PageMessage,'steps'|'thoughts'>;
/** An Agent's row that made a call: no reply, even with narration, since the Turn's reply comes after its results. */
export const madeCall=(message?:SessionMessage)=>message?.role==='assistant'&&(message.finish_reason==='tool_calls'||Array.isArray(message.tool_calls)&&message.tool_calls.length>0&&message.finish_reason!=='stop');
// Whatever wakes the Agent starts a Turn: a Member's message, a Routine's result, another Agent's message or reply, a
// delegation's result, gtmworks's wake, a goal or a loop going on (#5069), hidden when a Resume began it. What else the Engine
// hides and its own notes start none, as the Steps' own read has it.
const startsTurn=(message:SessionMessage)=>message?.role==='user'&&(message.display_kind!=='hidden'&&!engineNote(message)||!!standingTurn(message));
const isReply=(message?:SessionMessage)=>isStopRow(message)||message?.role==='assistant'&&!madeCall(message)&&!!clean(textOf(message.content));

/** Whether the Turn the person's message at `at` of `rows` started ended with the Agent having nothing to say (#4679). */
export function endsSilent(rows:SessionMessage[],at:number):boolean {
 let last:SessionMessage|undefined;
 for(const message of rows.slice(at+1)) { if(startsTurn(message)) break; if(isReply(message)) last=message; }
 return silentRow(last);
}

/** The rows on the way to the reply at `at` of `rows`, after the reply before it. */
export function rowsBefore(rows:SessionMessage[],at:number):SessionMessage[] {
 let from=at;
 while(from>0&&!startsTurn(rows[from-1])&&!isReply(rows[from-1])) from--;
 return rows.slice(from,at);
}
/** Those of them that made a call. */
export const callsBefore=(rows:SessionMessage[],at:number)=>rowsBefore(rows,at).filter(madeCall);

/** The Steps drawn above the reply, or a stopped Turn's closing row, at `at` of `rows`: none for any other row, or when no call
 * led to it; and the thinking in its places among them (#5523), as every Member saw it while the Agent worked. A question's call is its card, never a Step (#2834). What a call made (a Routine, a Task, a sign-in, an Agent) names
 * a profile: the page's read names it for its reader and leaves out what they do not see (#4651, lib/team-chat-made.ts). `seconds`
 * is null when the Turn's start is on no row read. `details`: each Step carries what it opens to, for the read of one Step alone. */
export function replySteps(rows:SessionMessage[],at:number,{details=false,profile}:{details?:boolean,profile?:string}={}):Work {
 if(!isReply(rows[at])) return {};
 let from=at-1;
 while(from>=0&&!startsTurn(rows[from])&&!isReply(rows[from])) from--;
 // The rows after `from` hold no start of a Turn, so they are read under one that stands for it, at its moment.
 const began={role:'user',content:'',timestamp:rows[Math.max(from,0)].timestamp} as SessionMessage;
 const read=stepsBetween([began,...rows.slice(from+1,at+1)],0,at-from,{details,profile});
 const list=(read?.list??[]).filter(step=>step.tool!==questionTool);
 const {took,...thoughts}=turnThoughts(rows.slice(from+1,at+1));
 return {...thoughts,...(list.length?{steps:{list,seconds:from<0?null:read!.seconds,...(took?{took}:{})}}:{})};
}
