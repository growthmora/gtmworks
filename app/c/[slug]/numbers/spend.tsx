'use client';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { formatNumber, spendDigits, type Period } from '@/lib/numbers.mjs';
import type { AdAccounts, AdSpend } from '@/lib/engine/ad-spend.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { FeedWhen } from '../log/log-client';
import { FigureCount, figureStart } from './numbers-client';

// What the Company spent on ads (#4198), read by the browser from its Meta Ads app through the Company's Engine once the
// page is drawn (ADR 0030; app/api/numbers/spend, Administrators and Managers alone). Until an Administrator picks the ad
// accounts that are the Company's there is no spend. A period that was not read whole says so with a way to try again,
// never a zero; "Read again" asks the App for a fresh reading, where opening the page again is given the last one for a
// while. An account in another currency is an amount of its own.

const ask=async<T,>(url:string,init?:RequestInit):Promise<T|null>=>{
 try { const answer=await fetch(url,{cache:'no-store',...init}); const body=await answer.json(); return answer.ok&&typeof body?.state==='string'?body as T:null; } catch { return null; }
};
// The whole days read, in the App's own days: "16 Dec – 22 Dec".
const dateRange=(since:string,until:string,locale:string)=>{
 const name=new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',timeZone:'UTC'});
 return `${name.format(new Date(`${since}T00:00:00Z`))} – ${name.format(new Date(`${until}T00:00:00Z`))}`;
};

export function SpendTile({company,period,owner}:{company:string,period:Period,owner:boolean}) {
 const {t,locale}=useI18n();
 const [read,setRead]=useState<AdSpend|null>(null); const [reading,setReading]=useState(true); const [choosing,setChoosing]=useState(false); const [from]=useState(()=>figureStart('spend',period));
 const latest=useRef(0);
 const load=useCallback((fresh:boolean)=>{
  const own=++latest.current;
  return ask<AdSpend>(`/api/numbers/spend?company=${encodeURIComponent(company)}&period=${period}${fresh?'&fresh=1':''}`)
   .then(answer=>{ if(own===latest.current) { setRead(answer??{state:'unread'}); setReading(false); } });
 },[company,period]);
 useEffect(()=>{ void load(false); const kept=latest; return ()=>{ kept.current++; }; },[load]);
 const again=(fresh:boolean)=>{ setReading(true); void load(fresh); };
 const money=({currency,value}:{currency:string,value:string})=>`${currency} ${formatNumber(Number(value),spendDigits(Number(value)),locale)}`;
 const current=read?.state==='read'?read.current:null, previous=read?.state==='read'?read.previous:null;
 const shown=current?.state==='read'?current:null;
 const before=previous?.state==='read'?previous:null;
 // When the figures shown were read: the older of the two, so neither is older than it says.
 const readAt=shown||before?Math.min(shown?.at??Infinity,before?.at??Infinity):null;
 const unread=read!==null&&(read.state==='unread'||current?.state==='unread');
 const choose=owner&&<button type="button" className="link-btn" onClick={()=>setChoosing(true)}>{t('numbersAdAccounts')}</button>;
 return <><div className="kpi" data-figure="spend" aria-busy={reading}>
  <span className="kpi__label">{t('numbersSpend')}</span>
  {shown?shown.spend.map((sum,_,all)=>{ const value=Number(sum.value); return <span className="kpi__val num" key={sum.currency}><span className="kpi__unit kpi__unit--pre">{sum.currency}</span>{
    all.length===1?<FigureCount name="spend" value={value} digits={spendDigits(value)} locale={locale} period={period} from={from}/>:formatNumber(value,spendDigits(value),locale)}</span>; })
   :read===null?<span className="kpi__val kpi__val--none" role="status"><span className="sr-only">{t('numbersSpendReading')}</span></span>
   :<span className="kpi__val kpi__val--none" aria-label={t('unavailable')}>—</span>}
  {read?.state==='no_app'&&<span className="kpi__delta">{t('numbersNoSource')}</span>}
  {read?.state==='pick'&&<><span className="kpi__delta">{t(owner?'numbersSpendPick':'numbersSpendPickAsk')}</span>
   {owner&&<button type="button" className="btn btn--secondary btn--sm kpi__act" onClick={()=>setChoosing(true)}>{t('numbersAdAccountsChoose')}</button>}</>}
  {unread&&<span className="kpi__delta" role="alert">{t('numbersSpendUnread')}</span>}
  {current&&<span className="kpi__delta">{t('numbersSpendFrom',dateRange(current.since,current.until,locale))}</span>}
  {previous&&<span className="kpi__delta">{before?t('numbersSpendBefore',before.spend.map(money).join(', '),dateRange(previous.since,previous.until,locale)):t('numbersSpendBeforeUnread',dateRange(previous.since,previous.until,locale))}</span>}
  {readAt!==null&&<span className="kpi__delta">{t('numbersSpendRead')} <FeedWhen value={new Date(readAt*1000).toISOString()} className="kpi__when"/></span>}
  {(unread||shown)&&<span className="kpi__acts">
   {(unread||previous?.state==='unread')&&<button type="button" className="link-btn" disabled={reading} onClick={()=>again(false)}>{t('tryAgain')}</button>}
   {shown&&<button type="button" className="link-btn" disabled={reading} onClick={()=>again(true)}>{t('numbersSpendAgain')}</button>}{choose}</span>}
 </div>
  {choosing&&<AdAccountsDialog company={company} saved={()=>again(false)} closed={()=>setChoosing(false)}/>}</>;
}

// The Meta Ads app's ad accounts, each ticked or not: one sign-in often sees accounts of several businesses.
// `saved` runs once the App's accounts are kept, also when the dialog was closed while they were being saved.
function AdAccountsDialog({company,saved,closed}:{company:string,saved:()=>void,closed:()=>void}) {
 const {t}=useI18n(); const id=useId(); const box=useRef<HTMLDialogElement>(null);
 const [read,setRead]=useState<AdAccounts|null>(null); const [ticked,setTicked]=useState<string[]>([]);
 const [saving,setSaving]=useState(false); const [failed,setFailed]=useState(false);
 const load=useCallback(()=>ask<AdAccounts>(`/api/numbers/accounts?company=${encodeURIComponent(company)}`).then(answer=>{
  setRead(answer??{state:'unread'});
  if(answer?.state==='read') setTicked(answer.picked);
 }),[company]);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 useEffect(()=>{ void load(); },[load]);
 const save=async()=>{
  setSaving(true); setFailed(false);
  const answer=await ask<{state:string}>('/api/numbers/accounts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,accounts:ticked})});
  setSaving(false);
  if(answer?.state!=='saved') { setFailed(true); return; }
  saved(); box.current?.close();
 };
 // An account picked before that can no longer be read stays ticked until a person takes it off.
 const accounts=read?.state==='read'?read.accounts:null, picked=read?.state==='read'?read.picked:[];
 return <dialog ref={box} className="gw modal modal--sm cf-dlg ad-dlg" aria-labelledby={`${id}-title`} onClose={closed}>
  <form className="modal__inner" onSubmit={event=>{ event.preventDefault(); void save(); }}>
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id={`${id}-title`}>{t('numbersAdAccounts')}</h2><p className="modal__sub">{t('numbersAdAccountsSub')}</p></div>
    <button type="button" className="ibtn" aria-label={t('close')} onClick={()=>box.current?.close()}><ShellIcon name="x"/></button></header>
   <div className="modal__body" aria-busy={read===null}>
    {read===null?<p className="ad-note" role="status">{t('numbersAdAccountsReading')}</p>
     :!accounts?<p className="ad-note" role="alert">{t(read.state==='no_app'?'numbersNoSource':'numbersSpendUnread')} {read.state==='unread'&&<button type="button" className="link-btn" onClick={()=>{ setRead(null); void load(); }}>{t('tryAgain')}</button>}</p>
     :!accounts.length?<p className="ad-note">{t('numbersAdAccountsNone')}</p>
     :<ul className="ad-list">{accounts.map(account=><li key={account.id}><label className="ad-row" data-closed={!account.usable&&!picked.includes(account.id)||undefined}>
       <input type="checkbox" checked={ticked.includes(account.id)} disabled={saving||!account.usable&&!picked.includes(account.id)} onChange={event=>setTicked(event.target.checked?[...ticked,account.id]:ticked.filter(one=>one!==account.id))}/>
       <span className="ad-row__text"><bdi>{account.name}</bdi><span className="ad-row__sub">{account.business&&<><bdi>{account.business}</bdi> · </>}{account.id} · {account.currency}</span>
        {!account.usable&&<span className="ad-row__sub">{t('numbersAdAccountsClosed')}{account.reason&&<>: <bdi>{account.reason}</bdi></>}</span>}</span></label></li>)}</ul>}
    {read?.state==='read'&&read.partial&&<p className="ad-note" role="status">{t('numbersAdAccountsPartial')}</p>}
    <span className="set-err" role="alert" hidden={!failed}>{t('numbersAdAccountsUnsaved')}</span>
   </div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" onClick={()=>box.current?.close()}>{t('cancel')}</button>
    <button type="submit" className="btn btn--primary" disabled={!accounts||saving}>{t('numbersAdAccountsSave')}</button></footer>
  </form>
 </dialog>;
}
