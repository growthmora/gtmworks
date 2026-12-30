// The questions an Agent asked in a Conversation (#1328), read back from its Engine session, which keeps each one: the
// Agent's call to the Engine's own question tool (`clarify`, its `questions`, or the older one `question` and its
// `choices`), and once its person answered, or the Engine stopped waiting, the tool's result with one response per question
// (`status` answered or not, `user_response` the words sent; docs/engine-probes/bot-mode.md, question 7). gtmworks keeps
// nothing of it: the thread draws each from the session as it draws the replies.
// A question with no result yet is `open` only where the session ends on it, on its newest page: its Run may still wait,
// and the page's live read then draws it. Anywhere else it was never answered, and is `closed`. The Engine keeps a Run's
// messages as the Run goes (#647: a Run waiting on its question already holds the call in its session), so a question
// answered earlier in the Run is read back while the Run waits on the next.
// shortcut: one call asking several questions gets its one result once all are answered, so until then the first ones
// are open, and only their live card shows; and a call on an older page whose result lies more than a page after it reads
// as closed. Upgrade if the Engine records each answer as it comes, or a turn grows past a page.
import { askedChoices, askedText } from './engine/handle.mjs';
import { askedOutcome } from './approval-asked.mjs';
import { engineNote } from './engine-notes.mjs';
import { queuedRow } from './queued-rows.mjs';
import { questionTool } from './step-words.mjs';

export { questionTool };
type SessionMessage={role?:unknown,content?:unknown,tool_calls?:unknown,tool_call_id?:unknown};
export type AskedQuestion={key:string,question:string,choices:string[],multiple:boolean}&({state:'open'|'closed'|'skipped'}|{state:'answered',answer:string|string[]});

const parsed=(raw:unknown):unknown=>{ if(typeof raw!=='string') return raw; try { return JSON.parse(raw); } catch { return null; } };
const record=(value:unknown):Record<string,unknown>|null=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
const strings=(value:unknown):string[]|null=>Array.isArray(value)&&value.every(each=>typeof each==='string')?value as string[]:null;
// The questions one call asked, in its order.
function askedOf(args:unknown) {
 const given=record(parsed(args));
 if(!given) return [];
 const list=Array.isArray(given.questions)?given.questions:[given];
 return list.map(item=>record(item));
}
// The answers its result holds, by question: the words, or several picks as their list; null for a question it no longer
// waits on unanswered.
function answersOf(content:unknown) {
 const result=record(parsed(content));
 if(!result) return [];
 const list=Array.isArray(result.responses)?result.responses:[result];
 return list.map(item=>{
  const response=record(item);
  if(!response||response.status!==undefined&&response.status!=='answered') return {response,answer:null};
  const said=response.user_response;
  const picks=strings(said);
  if(picks?.length) return {response,answer:picks};
  return {response,answer:typeof said==='string'&&said.trim()?said:null};
 });
}

/** Each answer a question tool's result holds, by question: the words, the picks, or null for none. */
export const answersGiven=(content:unknown)=>answersOf(content).map(({answer})=>answer);
/** The texts of one answer: its picks reach the Engine as one JSON list (lib/engine/turns/requests.mjs answerTurn). */
export const answerTexts=(answer:string|string[]|null):string[]=>answer===null?[]:Array.isArray(answer)?answer:answer.trim().startsWith('[')?strings(parsed(answer))??[answer]:[answer];

// The questions the session message at `index` of `all` asked, in order. `newest`: no message is newer than `all`.
export function questionsAt(all:readonly SessionMessage[],index:number,newest:boolean):AskedQuestion[] {
 const message=all[index];
 if(message?.role!=='assistant') return [];
 const calls=parsed(message.tool_calls);
 if(!Array.isArray(calls)) return [];
 // The session went on past this message: a person wrote again or the Agent said more. The Engine's own note is neither (#4477), nor is a message that waits in its queue (#5168).
 const after=all.slice(index+1);
 const movedOn=!newest||after.some(each=>each?.role==='user'&&!engineNote(each)&&!queuedRow(each)||each?.role==='assistant');
 return calls.flatMap(each=>{
  const call=record(each); const fn=record(call?.function);
  if(fn?.name!==questionTool||typeof call?.id!=='string') return [];
  const id=call.id;
  const result=after.find(one=>one?.role==='tool'&&one.tool_call_id===id);
  const answers=result?answersOf(result.content):[];
  return askedOf(fn.arguments).flatMap((asked,at):AskedQuestion[]=>{
   const response=answers[at]?.response;
   const words=typeof asked?.question==='string'&&asked.question.trim()?asked.question:typeof response?.question==='string'?response.question:'';
   const question=askedText(words);
   if(!question.trim()) return [];
   const choices=askedChoices(strings(asked?.choices)?.length?asked?.choices:response?.choices_offered);
   const multiple=asked?.multi_select===true&&choices.length>0;
   // Several picks reach the Engine as one JSON array of their texts (lib/engine/turns/requests.mjs answerTurn), read back as that list
   // for a several-pick question only: on any other, words that look like a list are the words typed.
   const given=answers[at]?.answer??null;
   const sent=multiple&&typeof given==='string'&&given.trim().startsWith('[')?strings(parsed(given)):null;
   const answer=sent?.length?sent:given;
   const base={key:`${id}:${at}`,question,choices,multiple};
   if(answer!==null) return [{...base,state:'answered' as const,answer}];
   // A part of several its person skipped (#1484, the Engine's `skipped`) says so.
   if(response?.status==='skipped') return [{...base,state:'skipped' as const}];
   return [{...base,state:result||movedOn?'closed' as const:'open' as const}];
  });
 });
}

// Whether a call of the session message at `index` of `all` asked its person's permission (#1637), read back from its
// result through the one rule for a result that came from asking a person (lib/approval-asked.mjs, #4167).
// shortcut: a plugin's gate allowed leaves no mark, its tool's own answer being the result (conversation-socket.md line
// 4.2), so the words beside it are not drawn after the Turn; upgrade if the Engine records the approval on the row.
export function permissionAsked(all:readonly SessionMessage[],index:number):boolean {
 const message=all[index];
 if(message?.role!=='assistant') return false;
 const calls=parsed(message.tool_calls);
 if(!Array.isArray(calls)) return false;
 const ids=new Set(calls.flatMap(each=>{ const id=record(each)?.id; return typeof id==='string'?[id]:[]; }));
 return all.slice(index+1).some(one=>{
  if(one?.role!=='tool'||typeof one.tool_call_id!=='string'||!ids.has(one.tool_call_id)) return false;
  return askedOutcome(record(parsed(one.content)))!==null;
 });
}
