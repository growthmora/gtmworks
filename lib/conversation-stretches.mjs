// A Turn's thinking and Steps in the order they happened (#5523), as stretches: a piece of thinking and the calls it led to. Calls
// with no thinking between them are one stretch's, and thinking with no call after it yet is a stretch of its own.

import { questionTool } from './step-words.mjs';

/** @typedef {import('./conversations').Thought} Thought */
/** Two pieces with no Step between them are one, as long as both. @param {Thought} one @param {Thought} next @returns {Thought} */
const joined=({ms,...one},next)=>({...one,text:`${one.text}\n\n${next.text.replace(/^\n+/,'')}`,...(ms!==undefined&&next.ms!==undefined?{ms:ms+next.ms}:{})});

/** A stretch: its thinking, and its Steps, the first of them the Turn's `from`-th.
 * @template S @typedef {{thought?:Thought,from:number,steps:S[]}} Stretch */
/** @template S @param {readonly S[]} steps @param {readonly Thought[]} [thoughts] in order, each with how many Steps came before it
 * @returns {Stretch<S>[]} */
export function turnStretches(steps,thoughts=[]) {
 /** @type {Stretch<S>[]} */ const stretches=[{from:0,steps:[]}];
 for(const thought of thoughts) {
  const last=stretches[stretches.length-1]; const from=Math.max(last.from,Math.min(thought.after,steps.length));
  last.steps=steps.slice(last.from,from);
  if(last.steps.length) stretches.push({thought,from,steps:[]});
  else last.thought=last.thought?joined(last.thought,thought):thought;
 }
 const last=stretches[stretches.length-1]; last.steps=steps.slice(last.from);
 return last.thought||last.steps.length?stretches:stretches.slice(0,-1);
}

// How many of the newest stretches a long Turn shows (#5523): the earlier ones stand behind one line, which opens to them. One
// stretch alone is never folded, since the line would take its place and save nothing.
const shownStretches=3;
/** How many of a Turn's first stretches stand behind that line. @param {number} stretches */
export const foldedStretches=stretches=>stretches>shownStretches+1?stretches-shownStretches:0;

/** A live Turn's Steps and thinking with no question's call among them (#5523): the question is its card, as the stored reply's
 * read leaves it out too, so both show one sequence.
 * @template {{tool:string}} S @param {readonly S[]} steps @param {readonly Thought[]} [thoughts] @returns {{steps:S[],thoughts:Thought[]}} */
export const withoutQuestions=(steps,thoughts=[])=>({steps:steps.filter(step=>step.tool!==questionTool),
 thoughts:thoughts.map(thought=>({...thought,after:thought.after-steps.slice(0,thought.after).filter(step=>step.tool===questionTool).length}))});
