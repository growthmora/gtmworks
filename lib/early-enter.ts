// An Enter pressed in a Message box before its code has loaded (#1417). The box is drawn by the server, and its own
// Enter handler arrives with the page's scripts; pressed before then, Enter would only add a line and nothing would
// be sent. This script is written inline at the top of every page, so it runs before any box can take a key.
// A box that asks for it (`data-early-enter`) and is not yet taken over by its code (`data-early-enter-taken`, set by
// app/conversation-composer.tsx as it takes the box) keeps a plain Enter (no Shift, not while an input method is
// composing): the line end is not added, and the words typed until then are kept on the box, once, for the code to
// send when it arrives. An Enter on an empty box keeps nothing, as it sends nothing once the code is there. Shift+Enter
// stays a new line.
export const earlyEnterBox='data-early-enter';
export const earlyEnterKept='data-early-send';
export const earlyEnterTaken='data-early-enter-taken';
export const earlyEnterScript=`document.addEventListener('keydown',function(event){
var box=event.target;
if(!(box instanceof HTMLTextAreaElement)||!box.hasAttribute('${earlyEnterBox}')||box.hasAttribute('${earlyEnterTaken}')) return;
if(event.key!=='Enter'||event.shiftKey||event.isComposing||event.keyCode===229) return;
event.preventDefault(); event.stopPropagation();
if(box.value.trim()&&!box.hasAttribute('${earlyEnterKept}')) box.setAttribute('${earlyEnterKept}',box.value);
},true);`;
