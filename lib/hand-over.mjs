import { referencesIn } from './reference-text.mjs';

// What "Hand to an Agent" sends (#5150): one of the Engine's own commands, as a person types it, with the thing's words after
// it. The words are always quoted: a card may have come by email, a Task from an app and a reply from the web, and nothing on
// the page tells which, so none of them reads as the person's own instructions. What the person asks for stands outside the
// quote, in their own words or in ours.

/** The ways to hand a thing over, each the command it runs. `/btw` asks a private Conversation about its own reply. */
export const ways=/** @type {const} */(['/btw','/bg','/goal','/learn']);
/** @typedef {typeof ways[number]} Way */
/** @typedef {'node'|'task'|'card'|'reply'} HandedKind */

const joiner='\u2060';
/** Words as a quote no line of which is read as anything else: neither as a reference ("@file:…"), which the Engine or gtmworks
 * would open, nor as a goal's own field ("verify: …"). @param {string} words */
export function quoteOf(words) {
 let text=words.trim();
 for(const reference of referencesIn(text).reverse()) text=`${text.slice(0,reference.start+1)}${joiner}${text.slice(reference.start+1)}`;
 return text.split(/\r\n?|[\n\u2028\u2029\v\f\x85]/).map(line=>`> ${line}`.trimEnd()).join('\n');
}

/** The message a way sends. `ask`: what is asked when the person wrote nothing of their own; `from`: the line that says what the
 * quote is and where it stands; `own`: the person's words, which are when a goal is reached ("done when:", the Engine's field).
 * @param {Way} way @param {{ask:string,from:string,words:string,own:string}} handed */
export function handedMessage(way,{ask,from,words,own}) {
 const said=own.trim(); const goal=way==='/goal';
 return [`${way} ${said&&!goal?said:ask}`,from,quoteOf(words),...goal&&said?[`done when: ${said.replace(/\s+/g,' ')}`]:[]].join('\n\n');
}
