import { useEffect, useRef } from 'react';
import { lookEvery } from '@/lib/looking.mjs';

// A chat with an Agent, private or a Team chat, as the notifications of its answers know it (#5081).

/** While the page shows `chat` (a Conversation, or for a Team chat its Agent), the server is told so, again and again, and once
 * when it no longer does: its answer is then told to none of the person's browsers (api/looking). A word that does not arrive is
 * said again by the next; a last one that does not is forgotten on the server (lib/looking.mjs). */
export function useLooking(chat:string) {
 useEffect(()=>{
  const tab=crypto.randomUUID(); let at=0; let said=false;
  const say=(looking:boolean)=>{
   said=looking;
   void fetch('/api/looking',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat,tab,at:++at,looking}),keepalive:true}).catch(()=>{});
  };
  const look=()=>{ const now=document.visibilityState==='visible'; if(now||said) say(now); };
  const leave=()=>{ if(said) say(false); };
  look();
  const again=setInterval(()=>{ if(document.visibilityState==='visible') say(true); },lookEvery);
  document.addEventListener('visibilitychange',look);
  // A page the browser keeps to come back to is shown again with no change of its visibility.
  window.addEventListener('pageshow',look); window.addEventListener('pagehide',leave);
  return ()=>{
   clearInterval(again); document.removeEventListener('visibilitychange',look); window.removeEventListener('pageshow',look); window.removeEventListener('pagehide',leave);
   leave();
  };
 },[chat]);
}

/** Pressing a notification of a chat brings a page that has it open to the front (addons/plan-board/public/sw.js), which tells it
 * here: `newest` takes the reader to the newest message, as the chat opens. */
export function useBroughtToNewest(newest:()=>void) {
 const go=useRef(newest);
 useEffect(()=>{ go.current=newest; });
 useEffect(()=>{
  const worker=navigator.serviceWorker; if(!worker) return;
  const heard=(event:MessageEvent)=>{ if(event.data?.gtmworks==='newest') go.current(); };
  worker.addEventListener('message',heard);
  return ()=>worker.removeEventListener('message',heard);
 },[]);
}
