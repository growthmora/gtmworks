import { textOf } from './team-chat-message.mjs';

// A Turn the Engine begins by itself, in a private Conversation and an Agent's Team chat (#5069, ADR 0097): the next Turn of a
// goal, a loop's next run, or (a private Conversation's, producerNotice) a result of work the Agent left running.
// The Engine writes the message that begins it as a `user` row, its instructions to the Agent round the goal's or the loop's
// words, whose first line is fixed (v1.1.0 hermes_cli/goals.py and hermes_cli/loops.py; docs/engine-probes/team-chat-viewer.md,
// question 7, fails when it changes). The row is a notice of the Engine's in a Team chat, carries no kind in a private
// Conversation, and is hidden in both when a person's Resume began the Turn. The chat draws one short line for it and none of
// its words. A Member's message never opens so in a Team chat: it goes under its writer's name.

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

/** A result the Engine brought the Agent by itself (a background process that ended or matched what it watched for, a hook's
 * wake): a `user` row that is no person's words (v1.1.0 session_rules/display_kinds.py). A process's end has a kind of its own;
 * an `internal_notification` is one only when it says so (`presentation: notice`), since the Engine stores a person's message
 * that reached it from another of its processes under that kind too. The short title Hermes Desktop's card shows, '' when the
 * Engine gave none; null for any other row. @param {any} message @returns {string|null} */
export function producerNotice(message) {
 if(message?.role!=='user'||message.display_kind!=='process_complete'&&message.display_kind!=='internal_notification') return null;
 let meta=message.display_metadata;
 if(typeof meta==='string') try { meta=JSON.parse(meta); } catch { meta=null; }
 if(message.display_kind==='internal_notification'?meta?.presentation!=='notice':meta?.presentation==='user') return null;
 return typeof meta?.display_text==='string'?meta.display_text.trim():'';
}
