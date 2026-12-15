'use client';
import { useRef, useState, useTransition } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { toast } from './toast';
import { useSettingsRedraw } from './settings-redraw';
import { focusBack, whileSaving } from './while-saving';

// In a file of its own, with no server action, so its component test renders it (#3518).
// The company name (reference: settings Company, name field) for the Owner. The server checks the Owner again
// (/api/company-name, rename_company), so the field is only a convenience.
export function CompanyName({company,name}:{company:string,name:string}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 const saveButton=useRef<HTMLButtonElement>(null);
 const [value,setValue]=useState(name); const [pending,startTransition]=useTransition(); const [error,setError]=useState('');
 // Save keeps the keyboard focus while the name is sent (whileSaving, #3518); the name saved leaves it with nothing to
 // save, so the focus goes back to the field.
 const save=()=>{ if(!pending) startTransition(async()=>{
  try {
   const response=await fetch('/api/company-name',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,name:value})});
   const body=await response.json() as {name?:string,error?:string};
   if(!response.ok) { setError(body.error||'companyNameInvalid'); return; }
   const renamed=body.name||value;
   setValue(renamed); setError(''); focusBack(document.getElementById('co-name'),saveButton.current); toast(t('settingsCompanyRenamed',renamed)); redraw.inPlace();
  } catch { setError('companyNameInvalid'); }
 }); };
 const trimmed=value.trim();
 return <form className="co-name-form" onSubmit={event=>{event.preventDefault(); save();}}>
  <div className="co-name"><input className="set-input" id="co-name" name="name" type="text" dir="auto" maxLength={80} required autoComplete="organization" aria-describedby={error?'co-name-status':undefined} value={value} onChange={event=>{setValue(event.target.value); setError('');}}/>
   <button type="submit" className="btn btn--primary btn--sm" ref={saveButton} disabled={!pending&&(!trimmed||trimmed===name.trim())} {...whileSaving(pending)}>{t('save')}</button></div>
  {error&&<p id="co-name-status" className="set-err" role="alert">{t(error)}</p>}
 </form>;
}
