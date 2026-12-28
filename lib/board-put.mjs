import { quoteOf } from './hand-over.mjs';
import { messageChars } from './message-length.mjs';
import { lineOf } from './plain-line.mjs';
import { referencesIn } from './reference-text.mjs';

// What "Put on a whiteboard" sends (#5242): a plain message, as the person, that asks the Agent of a reply to put what the reply
// settles onto a board with its own whiteboard tools. The reply's words are quoted as "Hand to an Agent" quotes them, so nothing in
// them reads as an instruction; what is asked, and the person's own line, stand outside the quote. Pure.

/** The most characters of the person's own line. */
export const ownMost = 2000;
const nameMost = 200;

/** A node's details draw a Markdown link as one, and a bare address as words. @param {string} chat */
const backTo = chat => `[Open the chat](${chat})`;

const asks = (/** @type {string} */ chat) => `Read the board first. If a node there already says it, change that node, only the part that is new, and add no second one. Otherwise give each point its level (goal, strategy, decision or work) and hang it where it belongs.

In the node’s details put everything we said here about it: why, the evidence with its source and its date, what else was considered, and how we will know it worked. Say which of these are missing, and do not invent any.

Leave what you write proposed, also if I already said yes to it: I agree to it myself, on the board. End the details of each node you add or change with this link back, its words in the language of the reply and never this chat’s name: ${backTo(chat)}

Write in the language of the reply. Before you write, ask what in the reply is settled: a choice about what we do, for whom, at what price or by when, whose reason somebody will need later. A suggested name or wording, a list of options, a pick that depends on something I have not told you, a question or thanks settles nothing. If it settles nothing, say so and change nothing.`;

/** Words as one line of a sentence: a board is named by anybody who may change it. @param {string} name */
function nameOf(name) {
 let line = [...lineOf(name)].slice(0, nameMost).join('');
 for (const { start } of referencesIn(line).reverse()) line = `${line.slice(0, start + 1)}\u2060${line.slice(start + 1)}`;
 return line;
}

/** The reply quoted in the room there is, and whether some of it was left out. @param {string} words @param {number} room */
function quotedIn(words, room) {
 let kept = words.toWellFormed(), quote = quoteOf(kept); const whole = quote.length <= room;
 while (quote.length > room) { kept = kept.trim().slice(0, Math.floor(kept.length * room / quote.length)).replace(/[\ud800-\udbff]$/, ''); quote = quoteOf(kept); }
 return { quote, whole };
}

/** `board`: where it goes, null for a new one; `chat`: the address of the chat the reply is in, a Team chat (`team`) or the private one it
 * is sent to; `words`: the reply's; `own`: what the person adds.
 * @param {{board:{href:string,name:string}|null,chat:string,team:boolean,words:string,own:string}} put */
export function putMessage({ board, chat, team, words, own }) {
 const name = board && nameOf(board.name); const said = own.trim().slice(0, ownMost);
 const head = [
  board ? `Put what your reply below settles on ${name ? `my whiteboard “${name}”` : 'this whiteboard'}: ${board.href}` : 'Put what your reply below settles on a new whiteboard, with a title of its own.',
  ...said ? [said] : [], asks(chat),
  ...team ? [`The reply is from our Team chat, ${chat}. Look there, in your past sessions, for the rest of what was said about it.`] : [],
  'Your reply, quoted:',
 ].join('\n\n');
 const cut = `(The reply is longer than one message holds, so it is cut here. You have the whole of it in ${team ? 'our Team chat' : 'this chat'}.)`;
 const { quote, whole } = quotedIn(words, messageChars - head.length - cut.length - 4);
 return [head, quote, ...whole ? [] : [cut]].join('\n\n');
}
