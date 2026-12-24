import { earlyEnterBox } from './early-enter';

// A page that holds a chat can draw its message box again while the person types, and the box loses the focus for a moment:
// the letters that follow land on the page (#4983). So a letter is still the message's while a box on the page holds words,
// or had the focus less than a second ago. A key that would take the person to another page asks this first.
const messageBox=`textarea[${earlyEnterBox}]`; const graceMs=1000;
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
