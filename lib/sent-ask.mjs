import { withoutPreviewedBlock } from './team-chat-words.mjs';

// What a person sent, from the Engine's row of it (#5400). When an Agent's Screen starts or stops, the Engine tells the Agent with
// the person's next message: with words alone it goes to the model and never to the row; with an image it is written at the end of
// the row, after the lines the Engine writes for the images, and what the person sent is kept beside it in
// `display_metadata.typed_ask` (docs/engine-probes/conversation-socket.md, part 25). Everything that shows a person's message, or
// sends it again, reads it here, so the Engine's line is never drawn, nor sent, as the person's words.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** What the Engine says the person sent, or null for a row it kept no such text of. @param {any} row @returns {string|null} */
export function typedAsk(row) {
 if(row?.role!=='user') return null;
 let kept=row.display_metadata;
 if(typeof kept==='string') { try { kept=JSON.parse(kept); } catch { return null; } }
 return typeof kept?.typed_ask==='string'?kept.typed_ask.toWellFormed():null;
}

// The Engine's two notes, whole (agent/prompt_builder.py bot_screen_note).
const running=(/** @type {string} */ held)=>`Bot Screen: this profile's own headless desktop is RUNNING on display :20 (${held}). 'screen N' / ':N' / 'the bot screen' / 'your screen' means THIS screen: GUI apps you launch from the terminal already open there (their DISPLAY is routed to it), and display introspection (xrandr/xdotool/wmctrl) targets it. It is NOT the user's own display.`;
const notes=[running('you hold it'),running('a human holds it — do not drive the screen; ask them or wait'),
 "Bot Screen: this profile's own headless desktop is no longer running. Do not refer to 'the bot screen' or route GUI launches at it; GUI apps from the terminal open on the user's own display again."];
const anyDisplay=(/** @type {string} */ line)=>line.replace(/ on display :\d{1,5} \(/,' on display :20 (');
/** The text of a row without a note at its end: only one of the notes, whole, right under the line the Engine writes for an image.
 * A row that lost what was typed as two were made one still holds it. @param {string} text */
function withoutScreenNote(text) {
 const at=text.lastIndexOf('\n'); if(at<0) return text;
 return notes.includes(anyDisplay(text.slice(at+1)))&&/(?:^|\n)\[screenshot(?: detail=(?:low|high|auto))?\]$/.test(text.slice(0,at))?text.slice(0,at):text;
}
/** What a person sent: what the Engine kept of it, else the row's own text. @param {any} row @param {string} text the row's text */
export const sentText=(row,text)=>typedAsk(row)??(row?.role==='user'?withoutScreenNote(text):text);

const imageHint='[Image attached at: /';
// The line a Turn's row names a staged image by (#5653); a person's own `@image:` names one of their files.
const imageRef='@image:/opt/data/';
/** The Engine's one-line preview of a message's opening words, without the lines it writes for the images. @param {string} preview */
export const withoutPreviewedImages=preview=>withoutPreviewedBlock(withoutPreviewedBlock(preview,imageHint),imageRef);

/** The Engine's search excerpt of a person's message, cut anywhere, without what the Engine wrote after the words: from the line of
 * the first image on, or all of it when it begins inside those lines. A match there is nobody's words.
 * @param {string} snippet the match between `>>>` and `<<<` */
export function withoutSnippedImages(snippet) {
 const cut=snippet.startsWith('...'), whole=snippet.replace(/^\.\.\./,'').replace(/\.\.\.$/,'');
 const lines=whole.split('\n'), plain=lines.map(line=>anyDisplay(line.replace(/>>>|<<</g,'').trim()));
 const last=plain.length-1; const ends=snippet.endsWith('...');
 // A part of a note is long enough to be no person's words, or stands under an image's line.
 const noted=(/** @type {string} */ line,/** @type {number} */ at)=>notes.some(note=>note===line||line.length>11&&(cut&&!at&&(note.endsWith(line)||ends&&at===last&&note.includes(line)))||at>0&&ends&&at===last&&!!line&&/^\[screenshot/.test(plain[at-1])&&note.startsWith(line));
 const first=plain.findIndex((line,at)=>line.startsWith(imageHint)||line.startsWith(imageRef)||noted(line,at)||cut&&!at&&/\/images\/[\w.-]+\]$/.test(line));
 if(first<0) return snippet;
 let from=first; while(from>0&&/^\[screenshot(?: detail=\w+)?\]$/.test(plain[from-1])) from-=1;
 const said=lines.slice(0,from).join('\n').trimEnd();
 return !said.trim()||snippet.includes('>>>')&&!said.includes('>>>')?'':`${cut?'...':''}${said}`;
}
