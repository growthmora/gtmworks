'use client';
import { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { reportClientError } from '@/lib/client-errors';

// A request that fails inside a button leaves nothing on the page, so the button seems to do nothing. Two cases become a
// visible message: a server action request that cannot be sent or is answered with an error (Next.js only logs that to
// the console), and a promise rejection nobody handled. A request the browser cuts off because the page is going (a
// reload, a press on a link to another site) is the person leaving, not a fault: it is neither shown nor reported (#2906).
export function FailureNotice() { const {t}=useI18n();
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  const show=()=>setFailed(true);
  // A request refused while the page goes is refused after beforeunload, before or after pagehide (Chromium does both), so
  // the notice decides in the page's next task: a page that is going never runs it, and one that went has said pagehide.
  // A page the back-forward cache shows again is back.
  let leaving=false;
  const leave=()=>{ leaving=true; }, back=(event:PageTransitionEvent)=>{ if(event.persisted) leaving=false; };
  const original=window.fetch;
  window.fetch=async (input,init)=>{
   const action=new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).has('next-action');
   try { const response=await original.call(window,input,init); if(action && response.status>=400) { reportClientError('server-action',`A server action was answered with status ${response.status}`); show(); } return response; }
   catch(error) { if(action) setTimeout(()=>{ if(!leaving) { reportClientError('server-action',error); show(); } }); throw error; }
  };
  window.addEventListener('unhandledrejection',show);
  window.addEventListener('pagehide',leave); window.addEventListener('pageshow',back);
  return ()=>{ window.fetch=original; window.removeEventListener('unhandledrejection',show); window.removeEventListener('pagehide',leave); window.removeEventListener('pageshow',back); };
 },[]);
 // Read out as it comes and gone by itself: it covers the page's top, and what failed is usually said beside its button too.
 useEffect(()=>{ if(!failed) return; const gone=setTimeout(()=>setFailed(false),8000); return ()=>clearTimeout(gone); },[failed]);
 return failed ? <div role="alert" className="rejection-notice failure-notice"><span>{t('somethingWentWrongCheckYourConnectionAndTryAgain')}</span>{' '}<button type="button" onClick={()=>setFailed(false)}>{t('close')}</button></div> : null;
}
