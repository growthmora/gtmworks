// A press on a button of a page an Agent made, and a spot a person marked on one (#4565). Pure: the page's own code, both
// chats' routes and both chats' readers share it.
//
// A press is a message from the person who pressed, whose words the Agent wrote. So it goes under one marker line,
// `[pressed on <page>]`, which gtmworks's server writes: the reader takes it off and says it under the message, the Agent
// reads it, and gtmworks's plugin refuses the team tools in the Turn it starts, whoever pressed (presses.py). The mark is in
// the message itself, so asking again, Regenerate and a retry at a rate limit's reset carry it too.

// What a page tells of itself is said in the person's name, so all of it is something they can see: a character that draws nothing
// is taken out, but the two that join letters and emoji.
const unseen=/(?![\u200c\u200d])[\p{Cf}\u{e0100}-\u{e01ef}\u115f\u1160\u3164\uffa0]/gu;
/** A page's words with only what is drawn. @param {string} words */
export const drawnWords=words=>words.replace(unseen,'');

/** The longest message a button may send, Hermes Desktop's own bound (inline-preview-directive.tsx MAX_INTENT_LENGTH). */
export const pressMost=500;
const pageMost=100;
const markPattern=/^\[pressed on ([^[\]\r\n]{1,100})\]\r?\n/u;

/** A page's name as the marker line holds it: no bracket, control character or line break can end the line early.
 * @param {unknown} name */
export function pressedPage(name) {
 const cleaned=drawnWords(String(name??'')).replace(/[[\]\p{Cc}\u2028\u2029]+/gu,' ').replace(/\s+/g,' ').trim();
 return [...cleaned].slice(0,pageMost).join('').trim()||'a page';
}
/** @param {unknown} page */
export const pressMark=page=>`[pressed on ${pressedPage(page)}]`;
/** The page a stored message was pressed on, and its words after the marker line; null for any other message.
 * @param {unknown} text @returns {{page:string,text:string}|null} */
export function pressOf(text) {
 const found=markPattern.exec(String(text));
 return found?{page:found[1],text:String(text).slice(found[0].length)}:null;
}
/** Why a button's words are not sent, in the catalogue's words, or null. @param {unknown} words */
export const pressRefusal=words=>typeof words!=='string'||!drawnWords(words).trim()?'pagePressEmpty':words.trim().length>pressMost?'pagePressTooLong':null;

// What a page tells of a spot is the page's own: each part is one line, and no longer than a person reads at a glance.
/** @param {unknown} value @param {number} most */
const oneLine=(value,most)=>{ const all=[...drawnWords(String(value??'')).replace(/[\p{Cc}\u2028\u2029\s]+/gu,' ').trim()]; return all.length>most?`${all.slice(0,most).join('').trim()}…`:all.join(''); };
/** A spot marked on a page as the message quotes it, above what its person writes about it: the page, where on it, and the
 * words there. @param {{page:string,version?:number,where:unknown,words:unknown}} spot */
export function spotQuote({page,version,where,words}) {
 const said=oneLine(words,300);
 return `> On ${pressedPage(page)}${version?`, version ${version}`:''}, at ${oneLine(where,200)||'the whole page'}:\n> ${said||'(no words here)'}\n\n`;
}
/** The lines a message quotes at its head (`> …`, one spot after another), and the words after them; null when it quotes
 * none. @param {string} text @returns {{quote:string,words:string}|null} */
export function headQuote(text) {
 const lines=text.split('\n'); let at=0;
 while(at<lines.length&&(!lines[at].trim()||lines[at].startsWith('> '))) at++;
 return lines[0].startsWith('> ')?{quote:lines.slice(0,at).filter(line=>line.trim()).map(line=>line.slice(2)).join('\n'),words:lines.slice(at).join('\n').trim()}:null;
}
