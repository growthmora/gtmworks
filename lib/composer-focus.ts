import { pageBeingOpened } from './page-opening';
import { handsOn } from './quiet-moment';

/** A field a person writes in. */
export const writtenIn='input, textarea, select, [contenteditable]:not([contenteditable="false"])';
// "N" starts a new chat (design-reference: the N key), for a person who can write. By the key's place, not its letter,
// so it also works on an Arabic keyboard (where that key types alef maksura). Shift is let through, as in the reference. It waits
// while the person types in a field or while a layer is open: the card sheet (<dialog open>), first
// run and every Paperclip dialog. The phone drawer (#sidebar) takes role=dialog while it covers the page, and the
// reference lets N work there.
// A Task's window that is leaving (app/card-window.tsx) is a layer no more: the key ends its leave (#5918).
export const startsNewChat=(event:KeyboardEvent)=>event.code==='KeyN'&&atRest(event,'dialog[open]:not([data-leaving])');
/** Whether a key pressed is nobody's yet: no field is being typed in, none pressed in an open menu, whose own the letters are
 * (lib/menu-keys, #5176), and no layer open. */
export const unclaimed=(event:KeyboardEvent,openSheet='dialog[open]')=>!event.defaultPrevented&&!event.isComposing
 &&!(event.target instanceof Element&&event.target.closest(`${writtenIn}, [role="menu"]`))
 &&!document.querySelector(`${openSheet}, [role="dialog"]:not(#sidebar), [role="alertdialog"]`);
/** Whether a single-key press is a shortcut: an unclaimed one, with no other key held but Shift. */
export const atRest=(event:KeyboardEvent,openSheet?:string)=>!event.ctrlKey&&!event.altKey&&!event.metaKey&&unclaimed(event,openSheet);

// The address (path and query) a new chat is opening, whose composer takes the focus once it is drawn and nothing covers it. Asking also
// tells the frame, which closes the phone drawer as it does for a new page. `words`, when given, are put in that box,
// unsent: the search box's "Ask Lead about …" (#1476).
// `sentOn`, when given, names the addresses that path may send the person on to: the Administrator's first visit to the
// main Agent's chat opens its opening Conversation instead (lib/lead-opening.mjs), whose box then takes the request.
// `paste`, when given, goes in that box as the same words pasted there would (a Routine's result, app/routine-ask.tsx).
let pendingComposerFocus:string|null=null; let pendingWords=''; let pendingSentOn:string|null=null; let pendingPaste='';
const listeners=new Set<()=>void>();
export const askComposerFocus=(path:string,words='',sentOn:string|null=null,paste='')=>{ pendingComposerFocus=path; pendingWords=words; pendingSentOn=sentOn; pendingPaste=paste; typed=''; askedAt=performance.now(); askedOn=location.pathname+location.search; listeners.forEach(listener=>listener()); };
// Letters typed while a chat is on its way are the message's, never the page's keys ("N" leaves it for another chat), as in
// Lead's dock (#5205): they are kept and go in its box with the cursor, after what stands there (#5236).
let typed=''; let askedAt=-Infinity; let askedOn=''; const drawnWithinMs=1000;
export const keepLetter=(event:Pick<KeyboardEvent,'key'|'ctrlKey'|'metaKey'|'altKey'|'preventDefault'>)=>{
 if(event.key.length!==1||event.ctrlKey||event.metaKey||event.altKey) return false;
 event.preventDefault(); typed+=event.key; return true;
};
export const takeLetters=()=>{ const letters=typed; typed=''; return letters; };
/** Whether a chat was asked for whose box is not drawn yet: its page is still opening, or has been asked for only now. */
export const chatOnItsWay=()=>pendingComposerFocus!==null&&(pageBeingOpened()!==null||performance.now()-askedAt<drawnWithinMs);
/** The box is drawn again at another address, with what is being typed: a new chat, at its first message. */
export const goOnWritingAt=(path:string)=>{ const letters=typed; askComposerFocus(path); typed=letters; };
/** Whether the person writes on a keyboard of their own: on a phone the cursor opens the screen's keyboard over the chat, so only a press in the box does (ADR 0074). */
export const ownKeyboard=()=>!window.matchMedia('(pointer: coarse)').matches;
/**
 * A chat is opened to write in it, so its box takes the cursor (#5236): a new chat however it is opened, and one there already
 * unless `keepsRow`, opened from its row by the keyboard, which goes on along the list. A link with a query to a chat there
 * already leads to one message or act of it, whose the focus is; `?new` is a new Agent's, whose page places its own. A link that
 * asked for its chat itself, with words or a paste for the box (app/routine-ask.tsx), keeps its own request.
 */
export function askChatFocus(href:string,keepsRow=false) {
 if(!ownKeyboard()) return;
 const {pathname,search,hash}=new URL(href,location.href); if(pendingComposerFocus===pathname+search) return; const [,company,kind,id]=/^\/c\/([^/]+)\/(chat|conversations|team)(?:\/([^/]+))?$/.exec(pathname)??[];
 if(kind==='chat') { if(!new URLSearchParams(search).has('new')) askComposerFocus(pathname+search,'',`/c/${company}/conversations/`); return; }
 if(kind&&id&&!keepsRow&&!search&&!hash) askComposerFocus(pathname);
}
// Offers a waiting request again: a composer that was out of reach when it came (behind the phone drawer) takes it now.
export const offerComposerFocusAgain=()=>{ if(pendingComposerFocus!==null) listeners.forEach(listener=>listener()); };
export const onComposerFocus=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
// The words asked for (an empty string when none), or null when the focus was not asked for this address or one it
// sends the person on to; the page it was asked on, still there meanwhile, is not where it leads (#5236).
export const takeComposerFocus=(path:string):string|null=>{
 if(pendingComposerFocus===null||(pendingComposerFocus!==path&&!(pendingSentOn&&path!==askedOn&&path.startsWith(pendingSentOn)))) return null;
 pendingComposerFocus=null; pendingSentOn=null; const words=pendingWords; pendingWords=''; return words;
};
// What waits to be pasted in the box that has just taken the focus.
export const takeComposerPaste=():string=>{ const paste=pendingPaste; pendingPaste=''; return paste; };
// Whether words wait for a composer: the frame then offers them again to the composer, which takes the focus with them.
export const composerWordsWaiting=()=>!!pendingWords||!!pendingPaste;
/** What waits for a composer, taken to be asked for in another window: the page beside this one, or the one it stands beside (#5172). */
export type ComposerAsked=Parameters<typeof askComposerFocus>;
export function takeComposerAsked():ComposerAsked|null {
 if(pendingComposerFocus===null) return null;
 const asked:ComposerAsked=[pendingComposerFocus,pendingWords,pendingSentOn,pendingPaste];
 pendingComposerFocus=null; pendingSentOn=null; pendingWords=''; pendingPaste='';
 return asked;
}
export const composerAsked=()=>pendingComposerFocus!==null;
// The chat may come in a document of its own: what waits for its box goes on with the person, the letters typed meanwhile too.
const handed=handsOn('composer',()=>pendingComposerFocus===null?null:{asked:[pendingComposerFocus,pendingWords,pendingSentOn,pendingPaste] satisfies ComposerAsked,typed,askedOn});
if(handed) { askComposerFocus(...handed.asked); typed=handed.typed; askedOn=handed.askedOn; }
