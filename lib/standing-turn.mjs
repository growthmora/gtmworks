import { textOf } from './team-chat-message.mjs';

// A Turn the Engine begins by itself in an Agent's Team chat (#5069, ADR 0097): the next Turn of a goal, or a loop's next run.
// The Engine writes the message that begins it as a `user` row, its instructions to the Agent round the goal's or the loop's
// words, whose first line is fixed (v1.1.0 hermes_cli/goals.py and hermes_cli/loops.py; docs/engine-probes/team-chat-viewer.md,
// question 7, fails when it changes). The row is a notice of the Engine's, or hidden when a person's Resume began the Turn. The
// chat draws one short line for it and none of its words. A Member's message never opens so: it goes under its writer's name.

const goal=/^\[(?:Continuing toward your standing goal|Checking the blocker on your paused goal)\b[^\]\n]*\]/;
const loop=/^\[\/loop wakeup #(\d{1,9})\b[^\]\n]*\]/;

/** What the Engine began this Turn for: a goal, or a loop with the number of its run; null for any other row.
 * @param {any} message @returns {{kind:'goal'}|{kind:'loop',run:number}|null} */
export function standingTurn(message) {
 if(message?.role!=='user') return null;
 const words=textOf(message.content).trimStart();
 if(goal.test(words)) return {kind:'goal'};
 const run=loop.exec(words);
 return run?{kind:'loop',run:Number(run[1])}:null;
}
