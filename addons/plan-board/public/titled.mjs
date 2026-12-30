// Words copied elsewhere, as a card: read where one is made from a paste, on a Plan board (page/list-menu.js,
// page/shortcuts.js) and in the Kanban board's New task (#5164). This file imports nothing.

const item=/^(?:[-*+•]|\d{1,3}[.)])\s+/;
// Bold around the whole of a line.
const bare=(/** @type {string} */ said)=>said.replace(/^(\*\*|__)(.+)\1$/,'$2').trim();
// A name is words: no mark inside it, and a link's words without its address (#5311).
const unmarked=(/** @type {string} */ said)=>said.replace(/\[((?:\\.|[^\]\\])+)\]\([^)\s]+\)/g,'$1').replace(/\\([[\]])/g,'$1').replace(/(\*\*|~~|`)(\S(?:.*?\S)?)\1/g,'$2');
// A line longer than this is a paragraph. Its first sentence ends where the next begins, so neither "1.5" nor "e.g. this" ends one.
const paragraph=120, sentence=/^.{10,200}?[.!?؟]["”»')\]*_]*(?=\s+[^\p{Ll}\s])/u;
const opening=(/** @type {string} */ said)=>said.length>paragraph?bare(sentence.exec(said)?.[0]??'').replace(/\.+$/,''):'';

/**
 * Words of several lines are a title, their first line without the marks of a heading, a list or bold it was written
 * with, and a description, the rest as it stands. A list's first item names the card and the whole list is its
 * description, so no list loses an item; so are words whose first line holds a link, whose address the title leaves out. Words of one line are a title alone, as typed. Where `pasted` says
 * that the words are as they were pasted, not someone's own, a first line that is a paragraph gives its first sentence as
 * the title, and all the words are the description (#5197).
 * @param {string} words @param {boolean} [pasted] @returns {{name:string,description:string}}
 */
export function titled(words,pasted=false) {
 const text=words.replace(/\r\n?/g,'\n').trim(), end=text.indexOf('\n'), line=(end<0?text:text.slice(0,end)).trim();
 const own=bare(line.replace(/^#{1,6}\s+/,'').replace(item,'')), name=pasted?unmarked(own):own, first=pasted&&opening(name);
 if(first) return {name:first,description:text};
 if(end<0) return {name:text,description:''};
 return {name:name||line,description:item.test(line)||pasted&&/\]\(\S+\)/.test(own)?text:text.slice(end).trim()};
}
