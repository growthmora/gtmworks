'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useId, useState, useSyncExternalStore, useTransition } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { noChange } from '@/lib/hydrated';
import { pushDevice, pushState, setPush } from '@/addons/plan-board/public/page/push-client.js';
import { addon } from './plan-notes';
import { whileSaving } from './while-saving';
import { TryAgain } from './try-again';

// How a person hears of the Plan board's notifications: this browser's own, and by email. Settings › Your account draws
// both (app/settings-account-parts.tsx). A Guest has no Settings, so the bell over their board draws them itself
// (app/shell-bell.tsx, NoteChoices).

export type EmailChoices={sending:boolean,frequency:string,events:string[]};
const frequencies=['never','periodically','instantly'] as const;
const emailEvents=['mentions','comments','dueDates','removedFromCard','attachments','cardsCreated','cardsMoved','cardsArchived'] as const;
const eventWords:Record<string,string>={mentions:'accountEmailMentions',comments:'accountEmailComments',dueDates:'accountEmailDueDates',removedFromCard:'accountEmailRemovedFromCard',
 attachments:'accountEmailAttachments',cardsCreated:'accountEmailCardsCreated',cardsMoved:'accountEmailCardsMoved',cardsArchived:'accountEmailCardsArchived'};

const deviceKey=()=>{ const one=pushDevice(); return `${one.phone?'p':'d'}${one.installed?'i':'b'}${one.apple?'a':'o'}`; };

type PushStatus='reading'|'on'|'off'|'blocked'|'unavailable';
/** This browser's notifications (#4131, #4439): on, off, blocked or unavailable here, saved in this browser's own push
 * subscription and gtmworks's push route (lib/push-devices.mjs), the same ones the Plan board's old bell used. */
export function BrowserPush({slug}:{slug:string}) {
 const {t}=useI18n(); const id=useId();
 const root=`/c/${slug}/plan/addon/`;
 const [state,setState]=useState<PushStatus>('reading');
 const key=useSyncExternalStore(noChange,deviceKey,()=>'dio');
 const device={phone:key[0]==='p',installed:key[1]==='i',apple:key[2]==='a'};
 const [saying,setSaying]=useState('');
 const [error,setError]=useState('');
 const [pending,startTransition]=useTransition();
 useEffect(()=>{
  let live=true;
  void pushState(root).then(state=>{ if(live) setState(state); },()=>{ if(live) setState('unavailable'); });
  return ()=>{ live=false; };
 },[root]);
 const flip=()=>{ if(pending||state==='reading'||state==='blocked'||state==='unavailable') return; startTransition(async()=>{
  const before=state; const on=state!=='on';
  setError(''); setSaying('');
  try {
   const next=await setPush(root,on);
   setState(next);
   setSaying(t(next==='on'?(device.phone?'accountPushPhoneOn':'accountPushDesktopOn'):next==='blocked'?'accountPushDesktopBlocked':device.phone?'accountPushPhoneOff':'accountPushDesktopOff'));
  } catch { setState(before); setError(t(device.phone?'accountPushPhoneFailed':'accountPushDesktopFailed')); }
 }); };
 const title=t(device.phone?'accountPushPhone':'accountPushDesktop');
 const deviceSaid=state==='blocked'?t('accountPushDesktopBlocked')
  :state==='unavailable'?(device.phone&&!device.installed&&device.apple?t('accountPushPhoneInstallFirst'):t(device.phone?'accountPushPhoneUnavailable':'accountPushDesktopUnavailable'))
  :state==='reading'?t('accountPushReading')
  :state==='on'?t(device.phone?'accountPushPhoneOn':'accountPushDesktopOn')
  :saying||t(device.phone?'accountPushPhoneOff':'accountPushDesktopOff');
 const cannot=state==='reading'||state==='blocked'||state==='unavailable';
 return <div className="panel-row">
  <span className="panel-row__text"><span className="panel-row__t" id={`${id}-push`}>{title}</span><span className="panel-row__d" id={`${id}-push-d`} role="status">{deviceSaid}</span></span>
  <button type="button" role="switch" className="switch" aria-checked={state==='on'} aria-labelledby={`${id}-push`} aria-describedby={`${id}-push-d`} disabled={cannot} {...whileSaving(pending)} onClick={flip}/>
  {error&&<span className="set-err" role="alert">{error}</span>}
 </div>;
}

/** Email notifications: how often, and about what. */
export function EmailChoiceRows({email,pending,change}:{email:EmailChoices,pending:boolean,change:(change:Partial<EmailChoices>)=>void}) {
 const {t}=useI18n(); const id=useId();
 return email.sending?<>
  <div className="panel-row"><span className="panel-row__text"><label className="panel-row__t" htmlFor={`${id}-frequency`}>{t('accountEmailFrequency')}</label></span>
   <select className="set-input pb-select" id={`${id}-frequency`} value={email.frequency} {...whileSaving(pending)} onChange={event=>change({frequency:event.target.value})}>
    {frequencies.map(frequency=><option key={frequency} value={frequency}>{t(`accountEmail.${frequency}`)}</option>)}
   </select></div>
  <fieldset className="panel-row pb-events" disabled={email.frequency==='never'}>
   <legend className="panel-row__t">{t('accountEmailEvents')}</legend>
   {emailEvents.map(event=><label key={event} className="pb-event"><input type="checkbox" checked={email.events.includes(event)} {...whileSaving(pending)} onChange={changed=>change({events:changed.target.checked?[...email.events,event]:email.events.filter(kept=>kept!==event)})}/>{t(eventWords[event])}</label>)}
  </fieldset></>
  :<div className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('accountEmailFrequency')}</span><span className="panel-row__d">{t('accountEmailNotSending')}</span></span></div>;
}

/** Both, read and saved here: the Preferences of a Guest's bell. */
export function NoteChoices({slug}:{slug:string}) {
 const {t}=useI18n();
 const [email,setEmail]=useState<EmailChoices|null>(null);
 const [unread,setUnread]=useState(false); const [failed,setFailed]=useState(false); const [tries,setTries]=useState(0);
 const [pending,startTransition]=useTransition();
 const [reads]=useState(readOrder);
 useEffect(()=>reads.ask(()=>addon<EmailChoices>(slug,'GET','email'),setEmail,{failed:()=>setUnread(true)}),[slug,reads,tries]);
 const change=(change:Partial<EmailChoices>)=>{ if(!pending) startTransition(async()=>{
  const before=email; setEmail(now=>now&&{...now,...change}); setFailed(false);
  try { setEmail(await addon<EmailChoices>(slug,'PUT','email',change)); }
  catch { setEmail(before); setFailed(true); }
 }); };
 return <div className="note-choices">
  <div className="panel-card"><BrowserPush slug={slug}/></div>
  <div className="panel-card">{email?<EmailChoiceRows email={email} pending={pending} change={change}/>
   :<p className="panel-empty" role={unread?'alert':undefined} aria-busy={!unread}><span>{t(unread?'accountPlanBoardUnread':'accountPlanBoardReading')}</span>{unread&&<> <TryAgain again={()=>setTries(n=>n+1)}/></>}</p>}</div>
  {failed&&<p className="set-err" role="alert">{t('accountPlanBoardNotSaved')}</p>}
 </div>;
}
