import 'server-only';
import type { RunSteps } from './conversations';
import { questionTool } from './conversation-questions';
import { stepsBetween } from './engine/handle.mjs';
import type { SessionMessage } from './engine.mjs';
import { engineNote } from './engine-notes.mjs';
import type { StepDetail } from './step-detail.mjs';
import { isStopRow } from './stopped-turn';
import { clean, textOf } from './team-chat-files';

// The Steps an Agent's reply in a Team chat keeps once it lands (#4530): the calls its Turn made, read from the Bot Chat's own
// rows beside it with the read a private Conversation's reply uses (stepsBetween), and kept nowhere here. A Team chat draws every
// reply a Turn wrote, where a private Conversation draws the last, so each carries the calls since the one before it and no call
// is drawn twice.

type Step=RunSteps['list'][number]&{detail?:StepDetail};
/** An Agent's row that made a call: no reply, even with narration, since the Turn's reply comes after its results. */
export const madeCall=(message?:SessionMessage)=>message?.role==='assistant'&&(message.finish_reason==='tool_calls'||Array.isArray(message.tool_calls)&&message.tool_calls.length>0&&message.finish_reason!=='stop');
// Whatever wakes the Agent starts a Turn: a Member's message, a Routine's result, another Agent's message or reply, a
// delegation's result, gtmworks's wake. What the Engine hides and its own notes start none, as the Steps' own read has it.
const startsTurn=(message:SessionMessage)=>message?.role==='user'&&message.display_kind!=='hidden'&&!engineNote(message);
const isReply=(message?:SessionMessage)=>isStopRow(message)||message?.role==='assistant'&&!madeCall(message)&&!!clean(textOf(message.content));

/** The Agent's rows that made a call on the way to the reply at `at` of `rows`, after the reply before it. */
export function callsBefore(rows:SessionMessage[],at:number):SessionMessage[] {
 const calls:SessionMessage[]=[];
 for(let from=at-1;from>=0&&!startsTurn(rows[from])&&!isReply(rows[from]);from--) if(madeCall(rows[from])) calls.unshift(rows[from]);
 return calls;
}

/** The Steps drawn above the reply, or a stopped Turn's closing row, at `at` of `rows`: none for any other row, or when no call
 * led to it. A question's call is its card, never a Step (#2834). What a call made (a Routine, a Task, a sign-in, an Agent) and
 * the profile it names are left out, but for the Apps a box asked to connect (#4561) and the Skills one offered (#4563), which name no profile: the Team chat does not read them as its reader may see them. `seconds` is null when the
 * Turn's start is on no row read. `details`: each Step carries what it opens to, for the read of one Step alone. */
export function replySteps(rows:SessionMessage[],at:number,{details=false}:{details?:boolean}={}):{steps?:{list:Step[],seconds:number|null}} {
 if(!isReply(rows[at])) return {};
 let from=at-1;
 while(from>=0&&!startsTurn(rows[from])&&!isReply(rows[from])) from--;
 // The rows after `from` hold no start of a Turn, so they are read under one that stands for it, at its moment.
 const began={role:'user',content:'',timestamp:rows[Math.max(from,0)].timestamp} as SessionMessage;
 const read=stepsBetween([began,...rows.slice(from+1,at+1)],0,at-from,{details});
 const list=(read?.list??[]).filter(step=>step.tool!==questionTool).map(({tool,preview,state,label,error,detail,apps,skills}):Step=>
  ({tool,preview,state,...(label?{label}:{}),...(error?{error}:{}),...(detail?{detail}:{}),...(apps?{apps}:{}),...(skills?{skills}:{})}));
 return list.length?{steps:{list,seconds:from<0?null:read!.seconds}}:{};
}
