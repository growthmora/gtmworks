'use client';
import { readOrder } from '@/lib/read-order';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { Properties } from '@/lib/engine/visits.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { AgentsOlder } from '@/app/agents-older';
import { ask } from './app-read';
import { whileSaving } from '@/app/while-saving';

// The Google Analytics app's properties, one of them the Company's (#5160), chosen as the ad accounts are (spend.tsx). `saved`
// runs once the App's property is kept, also when the dialog was closed while it was being saved.
export function PropertyDialog({company,saved,closed}:{company:string,saved:()=>void,closed:()=>void}) {
 const {t}=useI18n(); const id=useId(); const box=useRef<HTMLDialogElement>(null);
 const [read,setRead]=useState<Properties|null>(null); const [older,setOlder]=useState(false); const [chosen,setChosen]=useState<string|null>(null);
 const [saving,setSaving]=useState(false); const [failed,setFailed]=useState(false);
 const [reads]=useState(readOrder);
 const load=useCallback(()=>reads.ask(()=>ask<Properties>(`/api/numbers/property?company=${encodeURIComponent(company)}`),answer=>{
  setRead(answer);
  if(answer.state==='read') setChosen(answer.picked);
 },{failed:()=>setRead({state:'unread'})}),[company,reads]);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 useEffect(()=>load(),[load]);
 const properties=read?.state==='read'?read.properties:null;
 const save=async()=>{
  if(saving) return;
  setSaving(true); setFailed(false); setOlder(false);
  const answer=await ask<{state:string}>('/api/numbers/property',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,property:chosen})});
  setSaving(false);
  if(answer?.state==='older') { setOlder(true); return; }
  if(answer?.state!=='saved') { setFailed(true); return; }
  saved(); box.current?.close();
 };
 return <dialog ref={box} className="gw modal modal--sm cf-dlg ad-dlg" aria-labelledby={`${id}-title`} onClose={closed}>
  <form className="modal__inner" onSubmit={event=>{ event.preventDefault(); void save(); }}>
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id={`${id}-title`}>{t('numbersPropertyTitle')}</h2></div>
    <button type="button" className="ibtn" aria-label={t('close')} onClick={()=>box.current?.close()}><ShellIcon name="x"/></button></header>
   <div className="modal__body" aria-busy={read===null}>
    {read===null?<p className="ad-note" role="status">{t('numbersPropertyReading')}</p>
     :read.state==='older'?<p className="ad-note"><AgentsOlder company={company} onUpdated={()=>load()}/></p>
     :!properties?<p className="ad-note" role="alert">{t(read.state==='no_app'?'numbersNoSource':'numbersUnread')} {read.state==='unread'&&<button type="button" className="link-btn" onClick={()=>{ setRead(null); load(); }}>{t('tryAgain')}</button>}</p>
     :!properties.length?<p className="ad-note">{t('numbersPropertyEmpty')}</p>
     :<ul className="ad-list" role="radiogroup" aria-labelledby={`${id}-title`}>{properties.map(one=><li key={one.id} role="presentation"><label className="ad-row">
       <input type="radio" name={`${id}-property`} checked={chosen===one.id} {...whileSaving(saving)} onChange={()=>{ if(!saving) setChosen(one.id); }}/>
       <span className="ad-row__text"><bdi>{one.name}</bdi><span className="ad-row__sub">{one.account&&<><bdi>{one.account}</bdi> · </>}{one.id}</span></span></label></li>)}</ul>}
    {read?.state==='read'&&read.partial&&<p className="ad-note" role="status">{t('numbersPropertyPartial')}</p>}
    {older&&<p className="ad-note"><AgentsOlder company={company} onUpdated={()=>setOlder(false)}/></p>}
    <span className="set-err" role="alert" hidden={!failed}>{t('numbersPropertyUnsaved')}</span>
   </div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" onClick={()=>box.current?.close()}>{t('cancel')}</button>
    <button type="submit" className="btn btn--primary" disabled={!properties||!chosen} {...whileSaving(saving)}>{t('save')}</button></footer>
  </form>
 </dialog>;
}
