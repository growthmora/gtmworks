// A page asked for with no link to press: a key, a toast's button, the command search (#5918). Closing a Task's window takes a step back in
// the browser's history, and the router drops a page that is being opened as that step lands, so whoever closes the window hears of the page
// first: the leaving window (app/card-window.tsx) on the browser's window, then the step on its way (app/task-steps.ts) on the document, as
// both hear a link's press (#5885).
const pageAsked='gtmworks:page-asked';

/** Opens a page by `open`: now, or by whoever takes it, once the page can open. */
export function askPage(open:()=>void) {
 if(document.dispatchEvent(new CustomEvent(pageAsked,{cancelable:true,detail:open}))) open();
}
/** Hears each page asked for, before it opens; `heard` answers whether it takes it, to open later by the `open` it is given. Answers how to stop. */
export function onPageAsked(on:Window|Document,heard:(open:()=>void)=>boolean) {
 const hear=(event:Event)=>{ if(heard((event as CustomEvent<()=>void>).detail)) event.preventDefault(); };
 on.addEventListener(pageAsked,hear,true); return ()=>on.removeEventListener(pageAsked,hear,true);
}
