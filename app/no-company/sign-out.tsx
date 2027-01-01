'use client';
import { useState, useTransition } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { forgetReads } from '@/lib/kept-reads';
import { whileSaving } from '@/app/while-saving';

// Signing out of this browser alone, for a person with no Company to open Their account in.
export function SignOutHere({className='btn btn--secondary btn--sm'}:{className?:string}) {
 const {t}=useI18n();
 const [error,setError]=useState('');
 const [pending,startTransition]=useTransition();
 const go=()=>{ if(!pending) startTransition(async()=>{
  setError('');
  try {
   const answer=await fetch('/api/account/sign-out',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({all:false})});
   if(!answer.ok) { setError('accountSignOutFailed'); return; }
   await forgetReads(); window.location.assign('/sign-in');
  } catch { setError('accountSignOutFailed'); }
 }); };
 return <><button type="button" className={className} {...whileSaving(pending)} onClick={go}>{t('accountSignOutHereButton')}</button>{error&&<p className="set-err" role="alert">{t(error)}</p>}</>;
}
