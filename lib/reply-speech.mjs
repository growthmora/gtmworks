import { speakLimit } from './engine/handle.mjs';

// A reply read aloud (#1482) is spoken by the Engine's own speech route (v0.23.0 hermes_cli/web_routers/audio.py
// 298-352), one part at a time, as Hermes Desktop speaks a reply sentence by sentence: the first part plays while the
// next is made, and no part is longer than one speak request takes (speakLimit). The Engine cleans each part itself
// (tools/tts_text_normalize.py prepare_spoken_text: Markdown, emoji, units); only what a cut could break is taken out
// here first: a code block, which may hold a full stop or a blank line, and an address, which holds full stops. A link
// keeps its words. Nothing is stored.
// A fenced block (CommonMark): its fence closes only on a fence of the same mark at least as long, or at the reply's
// very end (`(?![\s\S])`, never a line's end, which `m` gives `$`), and may close on the line right after it (an empty
// block); a fence written inside a line is code too.
const fence=/^ {0,3}((`|~)\2{2,})[^\n]*(?:\n(?:(?:[\s\S]*?\n)?? {0,3}\1\2*[ \t]*(?=\n|(?![\s\S]))|[\s\S]*)|(?![\s\S]))|```[^`\n]*```/gm;
const link=/\[([^\]]{1,200})\]\((?:https?:\/\/|mailto:)[^\s)]+\)/g;
// An address ends where its sentence does: its trailing full stop is the sentence's.
const address=/\bhttps?:\/\/[^\s<>"')\]]*[^\s<>"')\].,;:!?]/g;
// Where a sentence ends, in English and Arabic, and a paragraph break.
const sentenceEnd=/(?<=[.!?؟…。])\s+|\n\s*\n/;

/** A piece longer than the limit, cut between words (and a word longer than the limit, inside it). @param {string} piece @param {number} limit */
function byWords(piece,limit) {
 const parts=[]; let part='';
 for(const word of piece.split(' ')) {
  for(let rest=word;rest;) {
   const room=part?limit-part.length-1:limit;
   if(rest.length<=room) { part=part?`${part} ${rest}`:rest; rest=''; }
   else if(part) { parts.push(part); part=''; }
   else { parts.push(rest.slice(0,limit)); rest=rest.slice(limit); }
  }
 }
 if(part) parts.push(part);
 return parts;
}

/** The parts of a reply the Engine speaks in turn, oldest first; none when there is nothing to say.
 * @param {string} text @param {number} [limit] @returns {string[]} */
export function speechParts(text,limit=speakLimit) {
 if(typeof text!=='string') return [];
 // A reply's line ends are made \n first (#1482): a fence's closing line ends in \n, never in \r\n or \r.
 const said=text.replace(/\r\n?/g,'\n').replace(fence,'\n\n').replace(link,'$1').replace(address,'');
 const pieces=said.split(sentenceEnd).map(piece=>piece.replace(/\s+/g,' ').trim()).filter(Boolean).flatMap(piece=>piece.length>limit?byWords(piece,limit):[piece]);
 const parts=[]; let part='';
 for(const piece of pieces) {
  if(part&&part.length+1+piece.length<=limit) part=`${part} ${piece}`;
  else { if(part) parts.push(part); part=piece; }
 }
 if(part) parts.push(part);
 return parts;
}
