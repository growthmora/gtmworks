'use client';
import { useEffect, useRef, useState } from 'react';
import { unstable_isUnrecognizedActionError as isOfOlderBuild } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { reportClientError } from '@/lib/client-errors';
import { keepsPage } from '@/lib/quiet-moment';

// What the notice says (#5250). `unsent`: the request could not be sent. `answered`: an answer came, and it was an error.
// `other`: another account has signed in on this browser, so proxy.ts refused it. `updated`: this page is of an older
// build, whose actions the running one does not know. The last two stand until the page is loaded again, so they stay on
// the page, with Reload, and a lesser failure never takes their place. The page loads itself only at a quiet moment (ADR 0088).
const causes={
 unsent:{words:'somethingWentWrongCheckYourConnectionAndTryAgain',weight:0,reload:false},
 answered:{words:'failureAnswered',weight:0,reload:false},
 other:{words:'sessionOther',weight:1,reload:true},
 updated:{words:'failureUpdated',weight:2,reload:true},
} as const;
type Cause=keyof typeof causes;
// How Next marks its answer to an action the running build does not know (its action-handler.js).
const unknownAction='x-nextjs-action-not-found';
// How long after a press a request is still that press's own (ms).
const pressLasts=5000;
const presses=['pointerdown','keydown','click','drop'] as const;

async function causeOf(response:Response):Promise<Cause> {
 if(response.headers.has(unknownAction)) return 'updated';
 if(response.status!==409) return 'answered';
 const answer=await response.clone().json().catch(()=>null) as {error?:unknown}|null;
 return answer?.error==='sessionOther'?'other':'answered';
}
const reportOf=(cause:Cause,status:number)=>cause==='updated'?`A server action of an older build was refused with status ${status}`
 :cause==='other'?`A server action was refused with status ${status}: another account is signed in`
 :`A server action was answered with status ${status}`;

// A request that fails inside a button leaves nothing on the page, so the button seems to do nothing. Two cases become a
// visible message: a server action request that cannot be sent or is answered with an error (Next.js only logs that to
// the console), and a promise rejection nobody handled. A request the browser cuts off because the page is going (a
// reload, a press on a link to another site) is the person leaving, not a fault: it is neither shown nor reported (#2906).
export function FailureNotice() { const {t}=useI18n();
 const [failed,setFailed]=useState<Cause|null>(null);
 // Closed on a page of an older build, the notice comes back only for a person's own press, never for what the page asks by itself.
 const closed=useRef(false), pressedAt=useRef(-Infinity);
 useEffect(()=>{
  const show=(cause:Cause)=>setFailed(now=>now&&causes[now].weight>causes[cause].weight?now:cause);
  // Closing the notice is no press of the page's, and neither is typing: only Enter in a text box sends something, not Shift+Enter or an input method's.
  const press=(event:Event)=>{ const at=event.target instanceof Element?event.target:null;
   if(at?.closest('.failure-notice')||event instanceof KeyboardEvent&&(event.key!=='Enter'||event.shiftKey||event.isComposing||event.keyCode===229)&&at?.closest('input,textarea,[contenteditable]')) return;
   pressedAt.current=performance.now(); };
  // A request refused while the page goes is refused after beforeunload, before or after pagehide (Chromium does both), so
  // the notice decides in the page's next task: a page that is going never runs it, and one that went has said pagehide.
  // A page the back-forward cache shows again is back.
  let leaving=false;
  const leave=()=>{ leaving=true; }, back=(event:PageTransitionEvent)=>{ if(event.persisted) leaving=false; };
  // What fetch itself threw: a rejection nobody handled is the connection's only when it is one of these.
  const unsent=new WeakSet<object>();
  const original=window.fetch;
  // A message, a file or a save on its way holds the page (lib/quiet-moment.ts): every request that is no read.
  let sending=0; const free=keepsPage(()=>sending>0);
  window.fetch=async (input,init)=>{
   const action=new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).has('next-action');
   const pressed=performance.now()-pressedAt.current<pressLasts;
   const writes=!['GET','HEAD'].includes((init?.method??(input instanceof Request?input.method:'GET')).toUpperCase());
   let response:Response; if(writes) sending++;
   try { response=await original.call(window,input,init); }
   catch(error) { if(error instanceof Error) unsent.add(error); if(action) setTimeout(()=>{ if(!leaving) { reportClientError('server-action',error); show('unsent'); } }); throw error; }
   finally { if(writes) sending--; }
   // So does a file read whole on its way to the person's disk (an export).
   const file=response.blob.bind(response); response.blob=()=>{ sending++; return file().finally(()=>{ sending--; }); };
   if(action&&response.status>=400) {
    const cause=await causeOf(response);
    reportClientError('server-action',reportOf(cause,response.status));
    if(cause!=='updated'||!closed.current||pressed) show(cause);
   }
   return response;
  };
  // An action of an older build has had its notice above, or was left closed there.
  const rejected=({reason}:PromiseRejectionEvent)=>{ if(!isOfOlderBuild(reason)) show(!navigator.onLine||reason instanceof Error&&unsent.has(reason)?'unsent':'answered'); };
  window.addEventListener('unhandledrejection',rejected);
  window.addEventListener('pagehide',leave); window.addEventListener('pageshow',back);
  for(const each of presses) window.addEventListener(each,press,true);
  return ()=>{ window.fetch=original; free(); window.removeEventListener('unhandledrejection',rejected); window.removeEventListener('pagehide',leave); window.removeEventListener('pageshow',back); for(const each of presses) window.removeEventListener(each,press,true); };
 },[]);
 // Read out as it comes and gone by itself, unless only a reload ends it: it covers the page's top, and what failed is usually said beside its button too.
 useEffect(()=>{ if(!failed||causes[failed].reload) return; const gone=setTimeout(()=>setFailed(null),8000); return ()=>clearTimeout(gone); },[failed]);
 const close=()=>{ if(failed==='updated') { closed.current=true; pressedAt.current=-Infinity; } setFailed(null); };
 return failed ? <div role="alert" className="rejection-notice failure-notice"><span>{t(causes[failed].words)}</span>{' '}{causes[failed].reload&&<button type="button" onClick={()=>location.reload()}>{t('sessionReload')}</button>}<button type="button" onClick={close}>{t('close')}</button></div> : null;
}
