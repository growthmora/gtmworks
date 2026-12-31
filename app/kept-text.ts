'use client';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { keepDraft, readDraft } from '@/lib/unsent-draft';
import { wordsKept } from '@/lib/quiet-moment';

// A box's unsent words, kept in this person's own browser for its own place (#1746), as a Conversation's unsent message
// is (#1478, lib/unsent-draft): written as the person types and read back when the box is drawn again, after a reload,
// Back or Forward. `from` is the text the box opened on, for a box that saves over what it read (#1743, #1359): a draft
// that says the same as it started from is nothing to keep, one whose page changed meanwhile is refused when saved, and
// an emptied page is a change too. `restored` says a draft waited and the person has not touched it, so a box that opens
// on a press opens by itself. `clear` is for a send, a save or a cancel, and lets a newer draft of another tab be. A box
// with no person keeps nothing, and with storage blocked every read and write is let go (lib/unsent-draft).
// The browser's storage is the store the box reads: it is read where the page draws, with an empty box on the server and
// during hydration, so a kept draft is never a mismatch and never written over by the first draw.
type Kept={text:string,from?:string,waiting?:boolean};
const empty:Kept={text:'',from:undefined,waiting:false};
export function useKeptText(person:string, place:string) {
 const store=useMemo(()=>boxStore(person,place),[person,place]);
 const kept=useSyncExternalStore(store.subscribe,store.read,()=>empty);
 const [touched,setTouched]=useState(false);
 function write(next:string,startedFrom?:string) {
  // Cleared, not written as '': an empty text over a page that said something is kept as an emptied page (#5209).
  if(next===startedFrom) { clear(); return; }
  setTouched(true);
  store.write(next,startedFrom);
 }
 function clear() { setTouched(true); store.clear(); }
 /** Saved as `sent`: the words go, and any typed since are kept over it. */
 function saved(sent:string) { const now=store.read(); if(now.from===undefined||now.text===sent) clear(); else write(now.text,sent); }
 return {text:kept.text,from:kept.from,restored:!touched&&!!kept.waiting,write,clear,saved};
}
/** A field that always shows a saved text: words typed over it come back while it is still the text they were started from. */
export function useKeptField(person:string, place:string, held:string) {
 const kept=useKeptText(person,place);
 const typed=kept.from!==undefined&&(!kept.restored||kept.from===held);
 return {value:typed?kept.text:held,restored:typed&&kept.restored,type:(next:string)=>kept.write(next,held),saved:kept.saved};
}
type Store={subscribe:(listener:()=>void)=>()=>void,read:()=>Kept,write:(text:string,from?:string)=>void,clear:()=>void};
function boxStore(person:string, place:string):Store {
 let kept:Kept|undefined;
 const listeners=new Set<()=>void>();
 const announce=()=>{ for(const listener of listeners) listener(); };
 return {
  subscribe(listener) { listeners.add(listener); return ()=>listeners.delete(listener); },
  // Read once for this box, from this browser; every change here writes the box back to it.
  read() {
   if(!kept) {
    const draft=person?readDraft(person,place):null;
    kept=draft?{text:draft.text,...(typeof draft.from==='string'?{from:draft.from}:{}),waiting:true}:empty;
   }
   return kept;
  },
  write(text,from) {
   kept={text,...(typeof from==='string'?{from}:{})};
   // Written as its field is typed in, which has the focus.
   if(person&&keepDraft(person,place,text,[],undefined,undefined,[],[],from)) wordsKept(document.activeElement);
   announce();
  },
  // Sent, saved or cancelled: this box's words go, unless another tab has kept newer ones there since (#1746).
  clear() {
   if(person&&(readDraft(person,place)?.text??'')===(kept?.text??'')) keepDraft(person,place,'',[]);
   kept=empty; announce();
  },
 };
}
