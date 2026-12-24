'use client';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
// The last step of a sign-in whose vendor sends the person back only to an address on their own computer (#4621, ADR 0084,
// lib/app-loopback.mjs): nothing opens there, so the person copies that page's address and pastes it here. It holds a
// one-time code, so it is sent on as it is and kept nowhere: not in an address, not in the browser's own form memory.
// The page that shows this goes on following the sign-in, and takes this away once it ends.
export type PasteResult={error?:string,connected?:boolean};
type Props={hint:ReactNode,say:(key:string)=>string,finish:(address:string)=>Promise<PasteResult>};
export function AppSignInPaste({hint,say,finish}:Props) {
 const [address,setAddress]=useState(''); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 const field=useRef<HTMLInputElement>(null); const gone=useRef(false);
 // In view and ready to paste into when the person comes back from the vendor's window.
 useEffect(()=>{ gone.current=false; field.current?.scrollIntoView?.({block:'center'}); field.current?.focus({preventScroll:true}); return ()=>{ gone.current=true; }; },[]);
 const refuse=(key:string)=>{ setError(key); field.current?.focus(); };
 const submit=async(event:FormEvent)=>{
  event.preventDefault(); if(busy) return;
  if(!address.trim()) { refuse('pasteNeeded'); return; }
  setBusy(true); setError('');
  const ended=await finish(address);
  if(gone.current) return;
  // Connected: the page following the sign-in says so at its next ask, and this stays busy until then.
  if(ended.connected) { setAddress(''); return; }
  setBusy(false); if(ended.error) refuse(ended.error);
 };
 return <form className="panel-card own-form" onSubmit={submit} noValidate>
  <p className="set-hint" id="app-paste-hint" role="status">{hint}</p>
  <label className="set-field"><span>{say('pasteLabel')}</span>
   <input ref={field} id="app-paste" type="text" inputMode="url" dir="ltr" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby="app-paste-hint app-paste-err" aria-invalid={Boolean(error)||undefined}
    value={address} onChange={event=>{ setAddress(event.target.value); setError(''); }}/></label>
  <p className="set-err" id="app-paste-err" role="alert" hidden={!error}>{error&&say(error)}</p>
  <div><button type="submit" className="btn btn--primary btn--sm" id="app-paste-go" aria-disabled={busy||undefined} aria-busy={busy||undefined}>{say(busy?'pasteDoing':'pasteDo')}</button></div>
 </form>;
}
