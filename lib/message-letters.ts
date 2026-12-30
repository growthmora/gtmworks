import { atRest, keepLetter, unclaimed, writtenIn } from './composer-focus';
import { earlyEnterBox } from './early-enter';

// A page that holds a chat can draw its message box again while the person types, and the box loses the focus for a moment:
// the letters that follow land on the page (#4983). So a letter is still the message's while a box on the page holds words,
// or had the focus less than a second ago. A key that would take the person to another page asks this first.
export const messageBox=`textarea[${earlyEnterBox}]`; const graceMs=1000;
let boxFocusedAt=-Infinity;
export const typingAMessage=()=>performance.now()-boxFocusedAt<graceMs
 ||[...document.querySelectorAll<HTMLTextAreaElement>(messageBox)].some(box=>!!box.value.trim());
// Keeps when a message box last had the focus, from when the shell is drawn. It listens on the page, not in the box, so a
// box drawn by the server and typed in before its own code has loaded counts too.
export const watchMessageBox=()=>{
 const off=new AbortController();
 const note=(at:EventTarget|null)=>{ if(at instanceof Element&&at.matches(messageBox)) boxFocusedAt=performance.now(); };
 boxFocusedAt=-Infinity; note(document.activeElement);
 for(const kind of ['focusin','focusout','keydown']) document.addEventListener(kind,event=>note(event.target),{capture:true,signal:off.signal});
 return ()=>off.abort();
};

// The box of the chat on the page, while it is drawn. One that is out of reach (behind the phone drawer) takes no key.
let home:(()=>HTMLTextAreaElement|null)|null=null;
const homeBox=()=>{ const box=home?.(); return box&&!box.closest('[inert]')?box:null; };
const isLetter=(event:KeyboardEvent)=>event.key.length===1&&event.key!==' '&&atRest(event);
/**
 * On a page with a chat, what is typed or pasted with the cursor in no field is the message's: after a press on a reply, a
 * copy, Back or the page's own load the focus is on the page or a button, where a letter does nothing (#5263). The box takes
 * the cursor as the key goes down, so the browser itself puts the letter, or a picture pasted, in it. Heard last, after the
 * page's own keys; Space scrolls. Answers what stops it.
 */
export function takeStrayKeys(field:()=>HTMLTextAreaElement|null) {
 const stray=(event:KeyboardEvent)=>{
  const letter=isLetter(event);
  const box=letter||event.code==='KeyV'&&(event.ctrlKey||event.metaKey)&&!event.altKey&&unclaimed(event)?homeBox():null;
  if(!box||document.activeElement?.matches(writtenIn)) return;
  box.focus({preventScroll:true});
  // One whose message is on its way takes the letter once it is sent.
  if(letter&&box.readOnly) keepLetter(event);
 };
 home=field; window.addEventListener('keydown',stray);
 return ()=>{ if(home===field) home=null; window.removeEventListener('keydown',stray); };
}
// A key pressed alone is let go before the next one; the letters of a word follow each other sooner.
const wordMs=300;
/**
 * A letter that is a shortcut too ("N", a new chat) may begin a word where a chat's box is on the page: "now make it shorter"
 * is no new chat. It waits for the next key: another letter follows it into the box, and any other key, or none, does `act`.
 */
export function letterOrShortcut(event:KeyboardEvent,act:()=>void) {
 const box=homeBox(); if(!box||box.readOnly) { act(); return; }
 const off=new AbortController(); const shortcut=()=>{ off.abort(); act(); }; const timer=setTimeout(shortcut,wordMs);
 document.addEventListener('keydown',next=>{ clearTimeout(timer); if(isLetter(next)&&homeBox()) { off.abort(); box.focus({preventScroll:true}); document.execCommand('insertText',false,event.key); } else shortcut(); },{capture:true,signal:off.signal});
}
