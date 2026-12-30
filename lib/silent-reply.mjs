// An Agent's reply that says it has nothing to say (#4679): a reaction alone is the whole answer, and the model ends its Turn
// with `NO_REPLY`. This is the Engine's own rule for a live chat (v1.1.0 gateway/response_filters.py
// `is_intentional_silence_response`, `strip_trailing_silence_marker` and `SilenceMarkerStreamHold`): the whole reply is one of the
// markers, or a marker closes a real answer on a line of its own. The Engine applies it as it delivers a reply and stores the row
// as written, so whatever reads the row applies it again. A Routine's looser rule is `isSilentReply` (lib/engine/sessions.mjs).
// `LOOP_COMPLETE` is the line the Engine tells an Agent to close a loop's last reply with (hermes_cli/loops.py, #5069): its sign to
// the Engine too, and no word of the reply.
const markers=['LOOP_COMPLETE','[SILENT]','SILENT','NO_REPLY','NO REPLY','[静默]','静默','[沉默]','沉默','[审核]','审核'];
const longest=64;
const canonical=(/** @type {string} */ text)=>text.replace(/\p{Cf}/gu,'').trim().toUpperCase().replace(/\s+/g,' ').replace(/\[ /g,'[').replace(/ \]/g,']');
// The punctuation around the words (`**NO_REPLY**`, `NO_REPLY.`), but not the brackets a marker carries.
const bare=(/** @type {string} */ text)=>text.replace(/^(?:(?![[\]])\p{P})+|(?:(?![[\]])\p{P})+$/gu,'');
/** The forms a marker is looked for in: none for a text too long to be one. @param {string} text @returns {string[]} */
const forms=text=>{ const whole=text.trim(); return !whole||whole.length>longest?[]:[canonical(whole),canonical(bare(whole))]; };
/** Where a text's last line starts, and the text without the blank end after it. @param {string} text */
const lastLine=text=>{ const whole=text.trimEnd(); return {whole,at:whole.lastIndexOf('\n')}; };

/** Whether a whole reply is a marker and nothing else. @param {string} text */
export const isSilence=text=>forms(text).some(form=>markers.includes(form));

/** How much of a text is said once a marker on its own last line is dropped. `said`: words came before the text.
 * @param {string} text @param {boolean} [said] */
const spokenLength=(text,said=false)=>{
 const {whole,at}=lastLine(text); const head=whole.slice(0,Math.max(at,0));
 return (said||head.trim())&&isSilence(whole.slice(at+1))?head.trimEnd().length:text.length;
};
/** What a reply says: nothing for a marker alone, and a real answer without the marker line that closes it. @param {string} text @returns {string} */
export const spokenReply=text=>isSilence(text)?'':text.slice(0,spokenLength(text));

// Whether a text could still grow into a marker. One of punctuation alone (`**`) could too: it is held until a letter tells.
const couldBe=(/** @type {string} */ text)=>forms(text).some(form=>markers.some(marker=>marker.startsWith(form)));

/** What is held back of a reply as it streams: plain data, since an open Turn's goes with it to another web process
 * (lib/engine/turns/handover.mjs). `text`: the reply so far, or its last line once words were told before it (`said`); `told`:
 * how much of `text` was. @typedef {{text:string,told:number,said:boolean}} Hold */
/** @returns {Hold} */
export const newHold=()=>({text:'',told:0,said:false});
const release=(/** @type {Hold} */ hold,/** @type {number} */ upTo)=>{ const out=hold.text.slice(hold.told,upTo); hold.told=Math.max(hold.told,upTo); return out; };
/** The part of the reply that may be told now that `delta` came: nothing while its last line could still become a marker.
 * @param {Hold} hold @param {string} delta */
export function holdFeed(hold,delta) {
 hold.text+=delta;
 if(!hold.said&&couldBe(hold.text)) return '';
 const {whole,at}=lastLine(hold.text);
 if((hold.said||whole.slice(0,Math.max(at,0)).trim())&&couldBe(whole.slice(at+1))) return release(hold,Math.max(at,0));
 const out=release(hold,hold.text.length);
 // Only the line being written can still end in a marker: a long reply's earlier ones are let go.
 const from=hold.text.lastIndexOf('\n')+1;
 hold.said||=!!hold.text.slice(0,from).trim(); if(hold.said) { hold.text=hold.text.slice(from); hold.told=hold.text.length; }
 return out;
}
/** What is left to tell once the reply is whole: a held line that never became a marker, in full. @param {Hold} hold */
export const holdEnd=hold=>!hold.said&&isSilence(hold.text)?'':release(hold,spokenLength(hold.text,hold.said));
