// What an Agent did in one part of a Turn (#5660): the rows its card holds, its thinking and its Steps in the order they happened
// (#5523), and what the line over the card says of them once the work is done. Drawn by app/turn-work.tsx.
// Where each concern of the Conversation lives: docs/conversation-code.md.

import { counted } from './i18n.mjs';
import { questionTool, stepWords } from './step-words.mjs';

/** @typedef {import('./conversations').Thought} Thought */
/** Two pieces with no Step between them are one, as long as both. @param {Thought} one @param {Thought} next @returns {Thought} */
const joined=({ms,...one},next)=>({...one,text:`${one.text}\n\n${next.text.replace(/^\n+/,'')}`,...(ms!==undefined&&next.ms!==undefined?{ms:ms+next.ms}:{})});

/** A row: a piece of thinking, or a Step with its place among the part's Steps (`at`; a thought's is how many came before it).
 * @template S @typedef {{thought:Thought,step?:undefined,at:number}|{step:S,thought?:undefined,at:number}} WorkRow */
/** @template S @param {readonly S[]} steps @param {readonly Thought[]} [thoughts] in order, each with how many Steps came before it
 * @returns {WorkRow<S>[]} */
export function workRows(steps,thoughts=[]) {
 /** @type {WorkRow<S>[]} */ const rows=[]; let from=0;
 const upTo=(/** @type {number} */ to)=>{ for(;from<to;from++) rows.push({step:steps[from],at:from}); };
 for(const thought of thoughts) {
  if(!thought.text.trim()) continue;
  upTo(Math.min(thought.after,steps.length));
  const last=rows.at(-1);
  if(last?.thought) last.thought=joined(last.thought,thought); else rows.push({thought,at:from});
 }
 upTo(steps.length);
 return rows;
}

/** A live Turn's Steps and thinking with no question's call among them (#5523): the question is its card, as the stored reply's
 * read leaves it out too, so both show one sequence.
 * @template {{tool:string}} S @param {readonly S[]} steps @param {readonly Thought[]} [thoughts] @returns {{steps:S[],thoughts:Thought[]}} */
export const withoutQuestions=(steps,thoughts=[])=>({steps:steps.filter(step=>step.tool!==questionTool),
 thoughts:thoughts.map(thought=>({...thought,after:thought.after-steps.slice(0,thought.after).filter(step=>step.tool===questionTool).length}))});

/** Words of the catalogue: a key and its values. @typedef {[string,...unknown[]]} Said */
// An App's call (a connector's or an MCP server's) is known by its name, which opens Hermes's own label of it ("Gmail · send email").
/** @param {{tool:string,label?:string}} step */
const appOf=step=>step.label?.includes(' · ')?step.label.slice(0,step.label.indexOf(' · ')):null;
/** What kind of work a call was, and how many of it are said. @param {{tool:string,label?:string}} step
 * @returns {{kind:string,said:(count:number)=>Said}} */
function kindOf(step) {
 const words=stepWords(step.tool);
 if(words) return {kind:words.done,said:count=>count>1&&words.many?[words.many,count]:[words.done]};
 const app=appOf(step);
 return app?{kind:`app ${app}`,said:()=>['stepsApp',app]}:{kind:'',said:count=>/** @type {Said} */(counted('stepsUsed',count))};
}
// The most kinds the line names.
const kindsSaid=3;
/** What was done, by kind, in the order each kind first happened, a failed call counted in its kind: how many calls were of no kind
 * named (`more`) and how many failed.
 * @param {readonly {tool:string,label?:string,state:string}[]} steps @returns {{kinds:Said[],more:number,failed:number}} */
export function workDone(steps) {
 /** @type {Map<string,{count:number,said:(count:number)=>Said}>} */ const kinds=new Map();
 for(const step of steps) { const {kind,said}=kindOf(step); kinds.set(kind,{count:(kinds.get(kind)?.count??0)+1,said}); }
 const all=[...kinds.values()];
 return {kinds:all.slice(0,kindsSaid).map(({count,said})=>said(count)),more:all.slice(kindsSaid).reduce((sum,{count})=>sum+count,0),failed:steps.filter(step=>step.state==='failed').length};
}
