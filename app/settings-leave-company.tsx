'use client';
import { useState, useTransition } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { useFocusNext, whileSaving } from './while-saving';
import { leaveCompany } from './member-actions';

// Leave Company (#3704, Settings › Members): the signed-in Member ends their own membership after a confirmation. The last
// Administrator cannot: said before they press and refused again by the database (leave_company, guard_member). After leaving,
// the person goes to their start page, which opens another Company of theirs or says they have none.
export function LeaveCompany({company,companyName,lastAdministrator}:{company:string,companyName:string,lastAdministrator:boolean}) {
 const {t}=useI18n();
 const [asking,setAsking]=useState(false); const [error,setError]=useState('');
 const [pending,startTransition]=useTransition();
 // The question takes the place of the button that asked it, and back: the keyboard goes with it, onto Cancel first.
 const focusNext=useFocusNext();
 const ask=(open:boolean)=>{ focusNext(()=>document.getElementById(open?'leave-cancel':'leave-company')); setAsking(open); };
 const go=()=>{ if(!pending) startTransition(async()=>{
  setError('');
  const failure=await leaveCompany(company).catch(()=>'leaveCompanyFailed');
  if(failure) { setError(failure); ask(false); return; }
  window.location.assign('/');
 }); };
 return <section className="dp-sec" aria-labelledby="co-h-leave"><h4 className="dp-label" id="co-h-leave">{t('leaveCompanyTitle')}</h4>
  <div className="panel-card">
   {lastAdministrator?<p className="panel-empty" id="leave-last">{t('leaveCompanyLast')}</p>
   :asking?<div className="danger-confirm" role="group" aria-labelledby="leave-ask">
    <p id="leave-ask">{t('leaveCompanyAsk',companyName)}</p>
    <div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--secondary btn--sm" id="leave-cancel" {...whileSaving(pending)} onClick={()=>{ if(!pending) ask(false); }}>{t('cancel')}</button>
     <button type="button" className="btn btn--primary btn--sm" {...whileSaving(pending)} onClick={go}>{t('leaveCompanyGo')}</button></div></div>
   :<div className="panel-row"><span className="panel-row__text"><span className="panel-row__d">{t('leaveCompanyHint',companyName)}</span></span>
    <button type="button" className="btn btn--secondary btn--sm" id="leave-company" onClick={()=>{ ask(true); setError(''); }}>{t('leaveCompanyButton',companyName)}</button></div>}
  </div>
  {error&&<p className="set-err" role="alert">{t(error)}</p>}
 </section>;
}
