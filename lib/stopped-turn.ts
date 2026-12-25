import { isSilence } from './silent-reply.mjs';
import type { SessionMessage } from './engine.mjs';
import { rateLimits } from './engine/turns/retry.mjs';

// A turn its person stopped (#1330), as the Engine keeps it in the Conversation's session and gtmworks reads it back on
// every read: nothing of it is stored here. The pinned release closes a stopped turn with one assistant row of its own
// (docs/engine-probes/stopped-turn.md):
// - stopped while the model wrote, or waited on the model after a step: `display_metadata.interrupted`, with the words
//   written so far, or the Engine's own "Operation interrupted: …" line when none were;
// - stopped while a step ran: the same mark on an empty row the Engine hides (`display_kind: hidden`);
// - stopped before any step: the Engine's failed-turn boundary ("Your request was not processed. …"), which names no
//   error and no stop. The Engine writes the same bare row when it closes a turn it could not finish (a restart, a
//   session closed under it), so gtmworks's plugin marks it with `interrupted` once a stop gtmworks sent has ended the
//   turn (#3194, lib/engine/gtmworks-plugin/stops.py): only a marked boundary is a stop.
// The gateway closes a Turn of its own that failed (a Kanban wake, gateway/run_turn_persistence.py `_hmwa_close_failed_turn`)
// with the same bare boundary, and nobody stopped it either: it too reads as a Turn that did not finish.
// The Engine's own lines are never the Agent's words.
type Meta={interrupted?:unknown,error?:unknown,error_surface?:unknown};
const metaOf=(message:SessionMessage):Meta=>{
 const meta=message.display_metadata;
 if(meta&&typeof meta==='object') return meta as Meta;
 if(typeof meta!=='string') return {};
 try { const read=JSON.parse(meta) as unknown; return read&&typeof read==='object'?read as Meta:{}; } catch { return {}; }
};
/** Whether a session message is a row the Engine closes a turn with that names no error: a stop's, or a bare failed-turn
 * boundary, which is a turn that did not finish (`isCutRow`) unless its stop was marked. */
export function isStopRow(message?:SessionMessage):boolean {
 if(message?.role!=='assistant') return false;
 const meta=metaOf(message);
 if(meta.interrupted===true) return true;
 return message.display_kind==='failed_turn'&&!meta.error&&!meta.error_surface;
}
// A turn that failed (#1493, #1511): the Engine closes it with its failed-turn boundary marked with the error it surfaced,
// a provider's rate limit (docs/engine-probes/conversation-socket.md 15.3) or any other. The boundary is the Engine's line,
// not the Agent's reply: the person's message is left with none, to send again (Try again, #980).
/** Whether a session message is the row the Engine closes a failed turn with. */
export function isFailedRow(message?:SessionMessage):boolean {
 if(message?.role!=='assistant'||message.display_kind!=='failed_turn') return false;
 const meta=metaOf(message);
 return !!meta.error||!!meta.error_surface;
}
/** The error a failed-turn boundary carries, as the Engine surfaced it (`display_metadata.error_surface`): its `code` (a
 * provider's `rate_limit` among them) and, for a rate limit, `resets_at` in epoch seconds; empty when it names none. */
export function failedSurface(message?:SessionMessage):{code?:unknown,resets_at?:unknown} {
 const surface=message?metaOf(message).error_surface:undefined;
 return surface&&typeof surface==='object'?surface as {code?:unknown,resets_at?:unknown}:{};
}
// A turn a provider's rate limit ended (#1493, #2520): its failed-turn boundary names one of the limit's codes, the codes
// the live end reads too (lib/engine/turns/retry.mjs), and the moment it resets when the provider named one (`resets_at`,
// epoch seconds). Read from the session, so a page opened later still says why the person's message has no reply (#3028).
// A stop's boundary is no failure (isFailedRow), so a Turn the person stopped is never read as limited.
/** The rate limit a failed turn's boundary names, with its reset when known; null for any other row. */
export function limitOf(message?:SessionMessage):{resets?:string}|null {
 if(!message||!isFailedRow(message)) return null;
 const surface=failedSurface(message);
 if(typeof surface.code!=='string'||!rateLimits.has(surface.code)) return null;
 // A reset no date can hold (the Engine passes the provider's number on as it came) is no reset: the limit still draws.
 const resets=new Date(Math.round(Number(surface.resets_at)*1000));
 return Number(surface.resets_at)>0&&Number.isFinite(resets.getTime())?{resets:resets.toISOString()}:{};
}
// A failed-turn boundary that names no error and carries no stop's mark closes a turn the Engine could not finish, which
// nobody stopped (#3194): one an Engine restart or shutdown cut, before a step ("Your request was not processed. …") or
// after its calls ("This turn did not complete. Some actions may already have run…", agent/turn_failure_copy.py
// PARTIAL_FAILED_TURN_NOTICE: a turn lost in a restart and discarded, #1407, docs/engine-probes/lost-turn.md, or one that
// failed after a call). The Conversation says it did not finish, with Try again, not that it was stopped.
/** Whether a row closes a turn cut short that nobody stopped: a bare failed-turn boundary with no stop's mark. */
export function isCutRow(message?:SessionMessage):boolean {
 return isStopRow(message)&&message?.display_kind==='failed_turn'&&metaOf(message).interrupted!==true;
}
// The Engine's words when a turn is interrupted (agent/conversation_loop.py INTERRUPT_WAITING_FOR_MODEL_PREFIX and the
// other "Operation interrupted: …" lines, agent_runtime_helpers_placeholders.py, repetition_guard.py), and its
// failed-turn boundary, are its own.
const engineLine=/^(?:Operation interrupted\b|\[(?:interrupt: no assistant output for this turn|response interrupted|the reply degenerated into a repetition loop and was interrupted)\]$)/;
const textOf=(content:unknown)=>typeof content==='string'?content:Array.isArray(content)?content.flatMap(part=>part&&typeof part==='object'&&typeof (part as {text?:unknown}).text==='string'?[(part as {text:string}).text]:[]).join(''):'';
// Words the Agent wrote in a turn, beside a step or as its reply; also every part of a reply's "Copy full response" (#1477).
export const agentWords=(message:SessionMessage)=>message.role==='assistant'&&message.display_kind!=='failed_turn'&&message.display_kind!=='hidden'&&!!textOf(message.content).trim()&&!engineLine.test(textOf(message.content).trim())&&!isSilence(textOf(message.content));
const parsed=(raw:unknown):unknown=>{ if(typeof raw!=='string') return raw; try { return JSON.parse(raw); } catch { return raw; } };

export type StoppedQuestion={key:string,question:string,choices:string[],multiple:boolean};
/** What a stopped turn left, read from its messages (its person's message first, its stop row last): the message whose
 * words the Agent had written by then (its partial reply, else the last words it wrote beside a step), and each question
 * it asked with the Engine's question tool that nobody answered, which the Conversation draws closed. */
export function stoppedTurn(turn:SessionMessage[]):{words:SessionMessage|null,questions:StoppedQuestion[]} {
 const words=turn.findLast(agentWords)??null;
 const answers=new Map<string,unknown>();
 for(const message of turn) if(message.role==='tool'&&typeof message.tool_call_id==='string') answers.set(message.tool_call_id,parsed(message.content));
 const questions:StoppedQuestion[]=[];
 for(const message of turn) {
  if(message.role!=='assistant') continue;
  const calls=parsed(message.tool_calls);
  for(const call of Array.isArray(calls)?calls as {id?:unknown,function?:{name?:unknown,arguments?:unknown}}[]:[]) {
   if(call?.function?.name!=='clarify') continue;
   const asked=parsed(call.function.arguments) as {questions?:unknown,question?:unknown,choices?:unknown}|null;
   const list=Array.isArray(asked?.questions)?asked.questions as unknown[]:asked&&typeof asked==='object'?[asked]:[];
   const answer=typeof call.id==='string'?answers.get(call.id) as {responses?:unknown}|undefined:undefined;
   const responses=Array.isArray(answer?.responses)?answer.responses as {status?:unknown}[]:[];
   list.forEach((each,at)=>{
    const one=each as {question?:unknown,choices?:unknown,multi_select?:unknown}|null;
    const question=typeof one?.question==='string'?one.question.trim():'';
    if(!question||responses[at]?.status==='answered') return;
    const choices=Array.isArray(one?.choices)?one.choices.flatMap(choice=>typeof choice==='string'&&choice.trim()?[choice.trim()]:[]):[];
    questions.push({key:`${typeof call.id==='string'?call.id:''}:${at}`,question,choices,multiple:one?.multi_select===true&&choices.length>0});
   });
  }
 }
 return {words,questions};
}
