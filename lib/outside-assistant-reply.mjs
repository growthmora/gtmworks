import { sameMessage } from './conversation-same-message.mjs';

// The Agent's reply to one Turn, picked from a page of a Conversation's messages (#2136). The page's newest reply may be an
// earlier Turn's: a Turn that ended with no person's message stored (a carried steer refused, a submission lost) has no reply of
// its own, so a reply is told to be a Turn's only by the person's message that Turn took, found by its Run or its Engine row.
// A steer the Turn took (#1499) is a person's row of its own on the page: the Turn's work before it is drawn as an empty steered
// message, and the reply is under the steer's page-turn. So the reply of a Turn is read from the last of its page-turns, that of
// its message and of each steer after it, up to the next message of the person's that is no steer.
// A Turn that handed work to a background sub-agent (#3400) is not answered by its interim line: the Engine stores the
// sub-agent's result as a row the page does not draw and begins a Turn of its own that answers it, drawn as the Agent's under
// the same message of the person's. So while the reply's message still carries the sub-agent's card, no later reply of the
// Agent's having come, the Turn is `awaiting` that answer: while a sub-agent works, and for ten minutes after they all ended
// (the Team chat's rule, lib/team-chat.ts delegationOpen), so an answer the Engine never began is not waited for ever. They
// ended when the Engine stored their result (`endedAt`); a card without that time is counted from the reply's time and its seconds.
const answerWait=10*60*1000;
// A Turn whose whole answer was the Agent's sign that it had nothing to say, as after a reaction (#4679), left no words: `silent`.
/** @typedef {{author:string,silent?:boolean,turn?:string,run?:string,row?:number,uid?:string,standsFor?:readonly string[],steer?:boolean,stopped?:boolean,cut?:boolean,subagents?:{state:string,seconds?:number,endedAt?:string}[],created_at?:string}} PageMessage */
/** @template {PageMessage} M @param {M[]} messages the page, oldest first
 * @param {{run:string,row?:number,uid?:string}} [of] the Turn that ended; the newest reply when absent
 * @returns {{turn:M[],stopped:boolean,cut:boolean,unbound?:true,awaiting?:true,silent?:true}} the agent messages of the reply's turn, none when it
 * has none, or `unbound` when the person's message of `of` is not in the page; `awaiting` while a sub-agent's result is unanswered */
export function replyOfTurn(messages,of) {
 const said=messages.filter(message=>message.author==='agent'||message.author==='person');
 let turns=said;
 if(of) {
  const at=said.findIndex(message=>message.author==='person'&&(message.run===of.run||of.row!==undefined&&sameMessage(message,of)));
  if(at<0||!said[at].turn) return {turn:[],stopped:false,cut:false,unbound:true};
  const after=said.findIndex((message,index)=>index>at&&message.author==='person'&&!message.steer);
  turns=said.slice(at,after<0?undefined:after);
 }
 const last=turns.at(-1);
 if(!last||last.author!=='agent') return {turn:[],stopped:false,cut:false,...(last?.silent?{silent:/** @type {const} */(true)}:{})};
 const at=Math.max(...(last.subagents??[]).map(sub=>sub.endedAt?Date.parse(sub.endedAt):Date.parse(last.created_at??'')+(Number(sub.seconds)||0)*1000));
 const awaiting=!!last.subagents?.length&&!last.stopped&&!last.cut&&(last.subagents.some(sub=>sub.state==='working')||!Number.isFinite(at)||Date.now()-at<answerWait);
 return {turn:turns.filter(message=>message.author==='agent'&&message.turn===last.turn),stopped:!!last.stopped,cut:!!last.cut,...(awaiting?{awaiting:/** @type {const} */(true)}:{})};
}
