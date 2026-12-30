// A Turn's thinking and Steps in the order they happened (#5523), as rounds: a piece of thinking and the calls it led to. Calls
// with no thinking between them are one round's, and thinking with no call after it yet is a round of its own.

/** @typedef {import('./conversations').Thought} Thought */
/** A round: its thinking, and its Steps, the first of them the Turn's `from`-th.
 * @template S @typedef {{thought?:Thought,from:number,steps:S[]}} Round */
/** @template S @param {readonly S[]} steps @param {readonly Thought[]} [thoughts] in order, each with how many Steps came before it
 * @returns {Round<S>[]} */
export function turnRounds(steps,thoughts=[]) {
 /** @type {Round<S>[]} */ const rounds=[{from:0,steps:[]}];
 for(const thought of thoughts) {
  const last=rounds[rounds.length-1]; const from=Math.max(last.from,Math.min(thought.after,steps.length));
  last.steps=steps.slice(last.from,from);
  if(last.steps.length) rounds.push({thought,from,steps:[]});
  else last.thought=last.thought?{...last.thought,text:`${last.thought.text}\n\n${thought.text}`}:thought;
 }
 const last=rounds[rounds.length-1]; last.steps=steps.slice(last.from);
 return last.thought||last.steps.length?rounds:rounds.slice(0,-1);
}

// How many of the newest rounds a long Turn shows (#5523): the earlier ones stand behind one line, which opens to them. One
// round alone is never folded, since the line would take its place and save nothing.
const shownRounds=3;
/** How many of a Turn's first rounds stand behind that line. @param {number} rounds */
export const foldedRounds=rounds=>rounds>shownRounds+1?rounds-shownRounds:0;
