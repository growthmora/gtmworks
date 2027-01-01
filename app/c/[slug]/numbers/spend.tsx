'use client';
import { readOrder } from '@/lib/read-order';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { moneyDigits, type Period } from '@/lib/numbers.mjs';
import type { AdAccounts, AdSpend } from '@/lib/engine/ad-spend.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { AgentsOlder } from '@/app/agents-older';
import { ask, type AppRead } from './app-read';
import { FigureTile, oldest } from './tile';
import { whileSaving } from '@/app/while-saving';

// What the Company spent on ads (#4198), from its Meta Ads app. Until an Administrator picks the ad accounts that are the
// Company's there is no spend. A period that was not read whole says so with a way to try again, never a zero; "Read again"
// asks the App for a fresh reading, where opening the page again is given the last one for a while.
export const metaAds='Meta Ads';
const money=({currency,value}:{currency:string,value:string})=>({currency,value:Number(value),digits:moneyDigits(Number(value),currency)});

export function SpendTile({company,period,owner,spend:{read,reading,again}}:{company:string,period:Period,owner:boolean,spend:AppRead<AdSpend>}) {
 const {t}=useI18n(); const [choosing,setChoosing]=useState(false);
 const current=read?.state==='read'?read.current:null, previous=read?.state==='read'?read.previous:null;
 const shown=current?.state==='read'?current:null, before=previous?.state==='read'?previous:null;
 const unread=read!==null&&(read.state==='unread'||current?.state==='unread');
 return <><FigureTile name="spend" label={t('numbersSpend')} period={period} reading={reading} first={read===null} values={shown&&shown.spend.map(money)}
   note={read?.state==='older'?<AgentsOlder company={company} onUpdated={()=>again(false)}/>:read?.state==='no_app'?t('numbersNoSource'):read?.state==='pick'?t(owner?'numbersNotChosen':'numbersSpendPickAsk'):unread?t('numbersUnread'):null} alert={unread}
   app={metaAds} span={current} before={before&&before.spend.map(money)} beforeSpan={previous} at={oldest(shown?.at,before?.at)}>
   {read?.state==='pick'&&owner&&<button type="button" className="btn btn--secondary btn--sm kpi__act" onClick={()=>setChoosing(true)}>{t('numbersAdAccountsChoose')}</button>}
   {(unread||shown)&&<span className="kpi__acts">
    {(unread||previous?.state==='unread')&&<button type="button" className="link-btn" disabled={reading} onClick={()=>again(false)}>{t('tryAgain')}</button>}
    {shown&&<button type="button" className="link-btn" disabled={reading} onClick={()=>again(true)}>{t('numbersReadAgain')}</button>}
    {owner&&<button type="button" className="link-btn" onClick={()=>setChoosing(true)}>{t('numbersAdAccounts')}</button>}</span>}
  </FigureTile>
  {choosing&&<AdAccountsDialog company={company} saved={()=>again(false)} closed={()=>setChoosing(false)}/>}</>;
}

// The Meta Ads app's ad accounts, each ticked or not: one sign-in often sees accounts of several businesses.
// `saved` runs once the App's accounts are kept, also when the dialog was closed while they were being saved.
function AdAccountsDialog({company,saved,closed}:{company:string,saved:()=>void,closed:()=>void}) {
 const {t}=useI18n(); const id=useId(); const box=useRef<HTMLDialogElement>(null);
 const [read,setRead]=useState<AdAccounts|null>(null); const [older,setOlder]=useState(false); const [ticked,setTicked]=useState<string[]>([]);
 const [saving,setSaving]=useState(false); const [failed,setFailed]=useState(false);
 const [reads]=useState(readOrder);
 const load=useCallback(()=>reads.ask(()=>ask<AdAccounts>(`/api/numbers/accounts?company=${encodeURIComponent(company)}`),answer=>{
  setRead(answer);
  if(answer.state==='read') setTicked(answer.picked);
 },{failed:()=>setRead({state:'unread'})}),[company,reads]);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 useEffect(()=>load(),[load]);
 // An account picked before that can no longer be read stays ticked until a person takes it off.
 const accounts=read?.state==='read'?read.accounts:null, picked=read?.state==='read'?read.picked:[];
 // Sent with what was picked when the list was read, so only what this person ticked and unticked changes.
 const save=async()=>{
  if(saving) return;
  setSaving(true); setFailed(false); setOlder(false);
  const answer=await ask<{state:string}>('/api/numbers/accounts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,accounts:ticked,was:picked})});
  setSaving(false);
  if(answer?.state==='older') { setOlder(true); return; }
  if(answer?.state!=='saved') { setFailed(true); return; }
  saved(); box.current?.close();
 };
 return <dialog ref={box} className="gw modal modal--sm cf-dlg ad-dlg" aria-labelledby={`${id}-title`} onClose={closed}>
  <form className="modal__inner" onSubmit={event=>{ event.preventDefault(); void save(); }}>
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id={`${id}-title`}>{t('numbersAdAccountsTitle')}</h2></div>
    <button type="button" className="ibtn" aria-label={t('close')} onClick={()=>box.current?.close()}><ShellIcon name="x"/></button></header>
   <div className="modal__body" aria-busy={read===null}>
    {read===null?<p className="ad-note" role="status">{t('numbersAdAccountsReading')}</p>
     :read.state==='older'?<p className="ad-note"><AgentsOlder company={company} onUpdated={()=>load()}/></p>
     :!accounts?<p className="ad-note" role="alert">{t(read.state==='no_app'?'numbersNoSource':'numbersUnread')} {read.state==='unread'&&<button type="button" className="link-btn" onClick={()=>{ setRead(null); load(); }}>{t('tryAgain')}</button>}</p>
     :!accounts.length?<p className="ad-note">{t('numbersAdAccountsNone')}</p>
     :<ul className="ad-list">{accounts.map(account=><li key={account.id}><label className="ad-row" data-closed={!account.usable&&!picked.includes(account.id)||undefined}>
       <input type="checkbox" checked={ticked.includes(account.id)} disabled={!account.usable&&!picked.includes(account.id)} {...whileSaving(saving)} onChange={event=>{ if(!saving) setTicked(event.target.checked?[...ticked,account.id]:ticked.filter(one=>one!==account.id)); }}/>
       <span className="ad-row__text"><bdi>{account.name}</bdi><span className="ad-row__sub">{account.business&&<><bdi>{account.business}</bdi> · </>}{account.id} · {account.currency}</span>
        {!account.usable&&<span className="ad-row__sub">{t('numbersAdAccountsClosed')}{account.reason&&<>: <bdi>{account.reason}</bdi></>}</span>}</span></label></li>)}</ul>}
    {read?.state==='read'&&read.partial&&<p className="ad-note" role="status">{t('numbersAdAccountsPartial')}</p>}
    {older&&<p className="ad-note"><AgentsOlder company={company} onUpdated={()=>setOlder(false)}/></p>}
    <span className="set-err" role="alert" hidden={!failed}>{t('numbersAdAccountsUnsaved')}</span>
   </div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" onClick={()=>box.current?.close()}>{t('cancel')}</button>
    <button type="submit" className="btn btn--primary" disabled={!accounts} {...whileSaving(saving)}>{t('numbersAdAccountsSave')}</button></footer>
  </form>
 </dialog>;
}
