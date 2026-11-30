import { useCallback, useEffect, useRef } from 'react';

// What a person waited for in a Conversation, as their browser measured it (#762): sent to /api/waits, which writes one
// line in the container log (lib/diagnostics.mjs waitLine). Ids and whole milliseconds only, never a message; a report
// that cannot be sent is dropped, and nothing waits on it.
export type BrowserWait={event:'message_drawn'|'reply_drawn',company:string,conversation:string,ms:number};
export function reportWait(wait:BrowserWait) {
 try {
  const body=JSON.stringify({...wait,ms:Math.round(wait.ms)});
  if(navigator.sendBeacon?.('/api/waits',new Blob([body],{type:'application/json'}))) return;
  void fetch('/api/waits',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true}).catch(()=>{});
 } catch { /* A report must never break the page. */ }
}

// The reply's wait (#1066, vault decision 0071's target): from the moment the Conversation's live read (#876) said a Run
// the page saw working (it started it, or saw its steps or words) ended well until the reply is painted, on this
// browser's own clock. `runEnded` is told at that moment, `drawn` with the newest reply drawn each time it changes; a
// newer reply drawn after an end is that Run's, reported once. Nothing is reported when the tab was hidden at any moment
// between the end and the paint, or for a reply no end this page saw came before (one already there when it opened, one
// read when the tab came back, a reload).
export function useReplyWait({company,conversation}:{company:string,conversation:string}) {
 // `hides` counts the times the tab was hidden: an end taken at one count is measured only at the same count, so a tab
 // hidden after the reply was drawn but before its frame ran writes nothing either.
 const end=useRef<{at:number,newest:number|null,hides:number}|null>(null);
 const newest=useRef<number|null>(null); const hides=useRef(0);
 useEffect(()=>{
  const hidden=()=>{ if(document.visibilityState!=='visible') { hides.current+=1; end.current=null; } };
  document.addEventListener('visibilitychange',hidden);
  return ()=>document.removeEventListener('visibilitychange',hidden);
 },[]);
 const runEnded=useCallback(()=>{ end.current=document.visibilityState==='visible'?{at:performance.now(),newest:newest.current,hides:hides.current}:null; },[]);
 const drawn=useCallback((reply:number|null)=>{
  newest.current=reply;
  const held=end.current;
  if(!held||reply===null||reply===held.newest) return;
  end.current=null;
  requestAnimationFrame(()=>{ if(hides.current===held.hides&&document.visibilityState==='visible') reportWait({event:'reply_drawn',company,conversation,ms:performance.now()-held.at}); });
 },[company,conversation]);
 return {runEnded,drawn};
}
