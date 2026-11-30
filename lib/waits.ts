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
// the page saw working (it started it, or saw its steps or words) ended well until that Run's reply is painted, on this
// browser's own clock. `runEnded` is told at that moment with the Run, when the read named it, else the Run of the
// person's newest message, as soon as that message carries one (a send names its Run once it is answered); `drawn` with
// the messages drawn each time they change. The Run's reply is the
// Agent's message in the turn of the person's message that Run carried, so no other Run's reply (a later one that failed
// with words of its own) is ever timed against this end. Nothing is reported when the tab was hidden at any moment
// between the end and the paint, when the reply was already drawn as the end was read, or for a reply no end this page
// saw came before (one already there when it opened, one read when the tab came back, a reload).
export type DrawnMessage={id:number,author:string,turn?:string,run?:string};
const newestRun=(messages:readonly DrawnMessage[])=>messages.findLast(message=>message.author==='person')?.run??null;
const replyOf=(messages:readonly DrawnMessage[],run:string)=>{
 const turn=messages.find(message=>message.author==='person'&&message.run===run)?.turn;
 return turn?messages.findLast(message=>message.author==='agent'&&message.turn===turn)??null:null;
};
export function useReplyWait({company,conversation}:{company:string,conversation:string}) {
 // `hides` counts the times the tab was hidden: an end taken at one count is measured only at the same count, so a tab
 // hidden after the reply was drawn but before its frame ran writes nothing either.
 const end=useRef<{at:number,run:string|null,hides:number}|null>(null);
 const drawnNow=useRef<readonly DrawnMessage[]>([]); const hides=useRef(0);
 useEffect(()=>{
  const hidden=()=>{ if(document.visibilityState!=='visible') { hides.current+=1; end.current=null; } };
  document.addEventListener('visibilitychange',hidden);
  return ()=>document.removeEventListener('visibilitychange',hidden);
 },[]);
 const runEnded=useCallback((named:string|null)=>{
  const run=named??newestRun(drawnNow.current);
  end.current=document.visibilityState==='visible'&&!(run&&replyOf(drawnNow.current,run))?{at:performance.now(),run,hides:hides.current}:null;
 },[]);
 const drawn=useCallback((messages:readonly DrawnMessage[])=>{
  drawnNow.current=messages;
  const held=end.current;
  if(!held) return;
  held.run??=newestRun(messages);
  if(!held.run||!replyOf(messages,held.run)) return;
  end.current=null;
  requestAnimationFrame(()=>{ if(hides.current===held.hides&&document.visibilityState==='visible') reportWait({event:'reply_drawn',company,conversation,ms:performance.now()-held.at}); });
 },[company,conversation]);
 return {runEnded,drawn};
}
