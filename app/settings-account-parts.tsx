'use client';
import { useEffect, useId, useState, useSyncExternalStore, useTransition } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { whileSaving } from './while-saving';
import { applyReduceMotion } from './reduce-motion-mark';
import { noChange } from '@/lib/hydrated';
import { pushDevice, pushState, setPush } from '@/addons/plan-board/public/page/push-client.js';

// Settings › Your account's own parts (#3418): the person's density (#3701), their Plan board choices, and leaving their
// account (every device signed out, or the account deleted). Each acts on the signed-in person alone.

type BoardChoices={colourBlind:boolean,shortcuts:boolean,aiActs:boolean,aiAgent:string|null};
type EmailChoices={sending:boolean,frequency:string,events:string[]};
type PickedAgent={id:string,name:string};
const frequencies=['never','periodically','instantly'] as const;
const emailEvents=['mentions','comments','dueDates','removedFromCard','attachments','cardsCreated','cardsMoved','cardsArchived'] as const;
const eventWords:Record<string,string>={mentions:'accountEmailMentions',comments:'accountEmailComments',dueDates:'accountEmailDueDates',removedFromCard:'accountEmailRemovedFromCard',
 attachments:'accountEmailAttachments',cardsCreated:'accountEmailCardsCreated',cardsMoved:'accountEmailCardsMoved',cardsArchived:'accountEmailCardsArchived'};

// The density on this browser (#3701; design-reference-layout NOTES §4, Settings › Appearance): compact keeps a computer's
// rows at 28px and their text at 13px, comfortable at 32px and 14px; a phone is always comfortable. It is kept in the
// `gw-density` cookie, which the root layout reads into `<html data-density>` (app/layout.tsx), and set there at once.
const densityChoices=['compact','comfortable'] as const;
type Density=typeof densityChoices[number];
const densityChanged=new Set<()=>void>();
const densityNow=():Density=>document.documentElement.dataset.density==='comfortable'?'comfortable':'compact';
function keepDensity(density:Density) {
 document.cookie=`gw-density=${density}; path=/; max-age=31536000; samesite=lax`;
 document.documentElement.dataset.density=density;
 densityChanged.forEach(changed=>changed());
}
export function DensityChoice() {
 const {t}=useI18n(); const id=useId();
 const density=useSyncExternalStore(changed=>{ densityChanged.add(changed); return ()=>{ densityChanged.delete(changed); }; },densityNow,()=>'compact' as Density);
 return <section className="dp-sec" aria-labelledby={`${id}-head`}><h4 className="dp-label" id={`${id}-head`}>{t('accountDensity')}</h4>
  <div className="panel-card" role="radiogroup" aria-labelledby={`${id}-head`} aria-describedby={`${id}-note`}>
   {densityChoices.map(choice=><label key={choice} className="panel-row">
    <input type="radio" name={`${id}-density`} value={choice} checked={density===choice} onChange={()=>keepDensity(choice)}/>
    <span className="panel-row__text"><span className="panel-row__t">{t(choice==='compact'?'accountDensityCompact':'accountDensityComfortable')}</span>
     <span className="panel-row__d">{t(choice==='compact'?'accountDensityCompactNote':'accountDensityComfortableNote')}</span></span>
   </label>)}
  </div>
  <p className="set-hint" id={`${id}-note`}>{t('accountDensityNote')}</p>
 </section>;
}

// The person's two choices of how gtmworks behaves for them (#3704): Reduce motion, which drops the animations of gtmworks's own
// interface at once (`<html data-reduce-motion>`, app/reduce-motion.css) and of the Plan board open beside Settings, and Show
// suggested actions, which the Plan board reads (`<html data-suggestions="off">`). Both are kept on the person's own row
// (app/api/my-choices, public.set_my_choices), so they follow them to every device, and are passed to the open Plan board
// as `reduceMotion` and `suggestions` on `planboard:settings` (plan-frame.tsx). A change is shown at once and put back,
// with the reason, if it could not be saved.
export type OwnChoices={reduceMotion:boolean,showSuggestions:boolean};
export function BehaviourChoices({person,initial}:{person:string,initial:OwnChoices|null}) {
 const {t}=useI18n(); const id=useId();
 const [choices,setChoices]=useState(initial);
 const [error,setError]=useState('');
 const [pending,startTransition]=useTransition();
 if(!choices) return <section className="dp-sec" aria-labelledby={`${id}-h`}><h4 className="dp-label" id={`${id}-h`}>{t('accountBehaviour')}</h4>
  <div className="panel-card"><p className="panel-empty" role="alert">{t('accountChoicesNotSaved')}</p></div></section>;
 const change=(change:Partial<OwnChoices>)=>{ if(!pending) startTransition(async()=>{
  const before=choices; const next={...choices,...change}; setChoices(next); setError('');
  if(change.reduceMotion!==undefined) applyReduceMotion(next.reduceMotion);
  try {
   const answer=await fetch('/api/my-choices',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({person,...change})});
   const body=await answer.json().catch(()=>({})) as {reduceMotion?:boolean,showSuggestions?:boolean,error?:string};
   if(!answer.ok||typeof body.reduceMotion!=='boolean'||typeof body.showSuggestions!=='boolean') throw new Error(body.error??'accountChoicesNotSaved');
   setChoices({reduceMotion:body.reduceMotion,showSuggestions:body.showSuggestions});
   window.dispatchEvent(new CustomEvent('planboard:settings',{detail:{reduceMotion:body.reduceMotion,suggestions:body.showSuggestions}}));
  } catch(failure) {
   setChoices(before); applyReduceMotion(before.reduceMotion);
   setError(failure instanceof Error&&failure.message==='profileOtherPerson'?'accountPlanBoardOtherPerson':'accountChoicesNotSaved');
  }
 }); };
 const row=(name:'reduceMotion'|'showSuggestions',label:string,hint:string)=><div className="panel-row">
  <span className="panel-row__text"><span className="panel-row__t" id={`${id}-${name}`}>{t(label)}</span><span className="panel-row__d" id={`${id}-${name}-d`}>{t(hint)}</span></span>
  <button type="button" role="switch" className="switch" aria-checked={choices[name]} aria-labelledby={`${id}-${name}`} aria-describedby={`${id}-${name}-d`} {...whileSaving(pending)} onClick={()=>change({[name]:!choices[name]})}/>
 </div>;
 return <section className="dp-sec" aria-labelledby={`${id}-h`}><h4 className="dp-label" id={`${id}-h`}>{t('accountBehaviour')}</h4>
  <div className="panel-card">{row('reduceMotion','accountMotion','accountMotionHint')}{row('showSuggestions','accountSuggestions','accountSuggestionsHint')}</div>
  {error&&<p className="set-err" role="alert">{t(error)}</p>}
 </section>;
}

/** One call of the Plan board Add-on's own API, through the gate of this Company's address: the Add-on decides as for its own page. */
async function addon<T>(slug:string,method:'GET'|'PUT',path:string,body?:object):Promise<T> {
 const answer=await fetch(`/c/${slug}/plan/addon/api/${path}`,{method,credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
 if(!answer.ok) throw new Error(answer.status===409?'otherPerson':String(answer.status));
 return await answer.json() as T;
}


const deviceKey=()=>{ const one=pushDevice(); return `${one.phone?'p':'d'}${one.installed?'i':'b'}${one.apple?'a':'o'}`; };

type PushStatus='reading'|'on'|'off'|'blocked'|'unavailable';
/** This browser's notifications for the Plan board's notifications (#4131): on, off, blocked or unavailable here, saved in
 * this browser's own push subscription and the Add-on's push routes, the same ones the Plan board's old bell used. */
function BrowserPush({slug}:{slug:string}) {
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

// The person's own Plan board choices, read and written through the Add-on's routes behind the gate (#3418): email
// notifications (app's addons/plan-board/routes/email.mjs), colour-blind mode, keyboard shortcuts and AI
// (routes/boards.mjs, routes/agent.mjs). Drawn only where this Company has the Plan board on. Each change is saved as it
// is made and drawn from the Add-on's answer; a change refused puts the choice back and says so. A board change names the
// person this Settings was drawn for (#3462), so one sent after someone else signed in on the browser is refused (409)
// and says so, as Your profile does; one saved is passed to the Plan board open beside Settings (`planboard:settings`,
// forwarded into its frame by plan-frame.tsx), which takes it at once instead of at its next reload.
export function PlanBoardChoices({slug,person}:{slug:string,person:string}) {
 const {t}=useI18n(); const id=useId();
 const [board,setBoard]=useState<BoardChoices|null>(null);
 const [email,setEmail]=useState<EmailChoices|null>(null);
 const [agents,setAgents]=useState<PickedAgent[]>([]);
 const [state,setState]=useState<'reading'|'read'|'unread'>('reading');
 const [error,setError]=useState('');
 const [pending,startTransition]=useTransition();
 useEffect(()=>{
  let live=true;
  Promise.all([addon<BoardChoices>(slug,'GET','me/settings'),addon<EmailChoices>(slug,'GET','email'),addon<PickedAgent[]>(slug,'GET','me/agents').catch(()=>[])])
   .then(([read,mail,picked])=>{ if(!live) return; setBoard(read); setEmail(mail); setAgents(picked); setState('read'); },()=>{ if(live) setState('unread'); });
  return ()=>{ live=false; };
 },[slug]);
 // The choice pressed keeps the keyboard focus while it is saved (whileSaving, #3518): a change made meanwhile is not sent.
 const changeBoard=(change:Partial<BoardChoices>)=>{ if(!pending) startTransition(async()=>{
  const before=board; setBoard(now=>now&&{...now,...change}); setError('');
  try {
   const saved=await addon<BoardChoices>(slug,'PUT','me/settings',{...change,person});
   setBoard({colourBlind:saved.colourBlind,shortcuts:saved.shortcuts,aiActs:saved.aiActs,aiAgent:saved.aiAgent});
   window.dispatchEvent(new CustomEvent('planboard:settings',{detail:{colourBlind:saved.colourBlind,shortcuts:saved.shortcuts}}));
  }
  catch(error) { setBoard(before); setError(error instanceof Error&&error.message==='otherPerson'?'accountPlanBoardOtherPerson':'accountPlanBoardNotSaved'); }
 }); };
 const changeEmail=(change:Partial<EmailChoices>)=>{ if(!pending) startTransition(async()=>{
  const before=email; setEmail(now=>now&&{...now,...change}); setError('');
  try { setEmail(await addon<EmailChoices>(slug,'PUT','email',change)); }
  catch { setEmail(before); setError('accountPlanBoardNotSaved'); }
 }); };
 const toggle=(name:'colourBlind'|'shortcuts'|'aiActs',label:string,hint:string)=><div className="panel-row">
  <span className="panel-row__text"><span className="panel-row__t" id={`${id}-${name}`}>{t(label)}</span><span className="panel-row__d" id={`${id}-${name}-d`}>{t(hint)}</span></span>
  <button type="button" role="switch" className="switch" aria-checked={!!board?.[name]} aria-labelledby={`${id}-${name}`} aria-describedby={`${id}-${name}-d`} {...whileSaving(pending)} onClick={()=>changeBoard({[name]:!board?.[name]})}/>
 </div>;
 return <section className="dp-sec pb-choices" id="account-planboard" tabIndex={-1} aria-labelledby={`${id}-h`}>
  <h4 className="dp-label" id={`${id}-h`}>{t('accountPlanBoard')}</h4>
  <p className="set-hint">{t('accountPlanBoardSub')}</p>
  {state==='reading'?<div className="panel-card"><p className="panel-empty" aria-busy="true">{t('accountPlanBoardReading')}</p></div>
   :state==='unread'||!board||!email?<div className="panel-card"><p className="panel-empty" role="alert">{t('accountPlanBoardUnread')}</p></div>
   :<>
    <div className="panel-card">
     {email.sending?<>
      <div className="panel-row"><span className="panel-row__text"><label className="panel-row__t" htmlFor={`${id}-frequency`}>{t('accountEmailFrequency')}</label><span className="panel-row__d" id={`${id}-frequency-d`}>{t('accountEmailFrequencyHint')}</span></span>
       <select className="set-input pb-select" id={`${id}-frequency`} aria-describedby={`${id}-frequency-d`} value={email.frequency} {...whileSaving(pending)} onChange={event=>changeEmail({frequency:event.target.value})}>
        {frequencies.map(frequency=><option key={frequency} value={frequency}>{t(`accountEmail.${frequency}`)}</option>)}
       </select></div>
      <fieldset className="panel-row pb-events" disabled={email.frequency==='never'}>
       <legend className="panel-row__t">{t('accountEmailEvents')}</legend>
       {emailEvents.map(event=><label key={event} className="pb-event"><input type="checkbox" checked={email.events.includes(event)} {...whileSaving(pending)} onChange={changed=>changeEmail({events:changed.target.checked?[...email.events,event]:email.events.filter(kept=>kept!==event)})}/>{t(eventWords[event])}</label>)}
      </fieldset></>
      :<div className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('accountEmailFrequency')}</span><span className="panel-row__d">{t('accountEmailNotSending')}</span></span></div>}
     <BrowserPush slug={slug}/>
    </div>
    <div className="panel-card">
     {toggle('colourBlind','accountColourBlind','accountColourBlindHint')}
     {toggle('shortcuts','accountShortcuts','accountShortcutsHint')}
     {toggle('aiActs','accountAiActs','accountAiActsHint')}
     <div className="panel-row"><span className="panel-row__text"><label className="panel-row__t" htmlFor={`${id}-agent`}>{t('accountAiAgent')}</label><span className="panel-row__d" id={`${id}-agent-d`}>{t(agents.length?'accountAiAgentHint':'accountAiAgentNone')}</span></span>
      {agents.length>0&&<select className="set-input pb-select" id={`${id}-agent`} aria-describedby={`${id}-agent-d`} value={agents.some(agent=>agent.id===board.aiAgent)?board.aiAgent!:''} {...whileSaving(pending)} onChange={event=>changeBoard({aiAgent:event.target.value||null})}>
       <option value="">{t('accountAiAgentAny')}</option>{agents.map(agent=><option key={agent.id} value={agent.id}>{agent.name}</option>)}
      </select>}</div>
    </div>
   </>}
  {error&&<p className="set-err" role="alert">{t(error)}</p>}
 </section>;
}

// Leaving the account (#3418, #3486): this browser's session ends alone or every session of the person ends on every
// device (app/api/account/sign-out), or the account is deleted after a confirmation (app/api/account,
// public.delete_my_account, GLOSSARY: Account removal). Either way this browser is signed out and goes to the sign-in
// page. A deletion the database refuses says why, naming the Companies the person alone administers.
export function LeaveAccount() {
 const {t}=useI18n(); const id=useId();
 const [asking,setAsking]=useState(false);
 const [error,setError]=useState('');
 const [pending,startTransition]=useTransition();
 const signOut=(all:boolean)=>startTransition(async()=>{
  setError('');
  try {
   const answer=await fetch('/api/account/sign-out',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({all})});
   if(!answer.ok) { setError(t('accountSignOutFailed')); return; }
   window.location.assign('/sign-in');
  } catch { setError(t('accountSignOutFailed')); }
 });
 const signOutHere=()=>{ if(!pending) void signOut(false); };
 const signOutAll=()=>{ if(!pending) void signOut(true); };
 const remove=()=>{ if(!pending) startTransition(async()=>{
  setError('');
  try {
   const answer=await fetch('/api/account',{method:'DELETE'});
   const body=await answer.json().catch(()=>({})) as {error?:string,companies?:string[]};
   if(answer.ok) { window.location.assign('/sign-in'); return; }
   setError(body.error==='lastOwner'?t('accountDeleteLastOwner',new Intl.ListFormat('en',{type:'conjunction'}).format(body.companies??[])):body.error==='installOwner'?t('accountDeleteInstallOwner'):t('accountDeleteFailed'));
  } catch { setError(t('accountDeleteFailed')); }
 }); };
 return <section className="dp-sec" aria-labelledby={`${id}-h`}>
  <h4 className="dp-label" id={`${id}-h`}>{t('accountLeave')}</h4>
  <ul className="panel-card">
   <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('accountSignOutHere')}</span><span className="panel-row__d">{t('accountSignOutHereHint')}</span></span>
    <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(pending)} onClick={signOutHere}>{t('accountSignOutHereButton')}</button></li>
   <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('accountSignOutAll')}</span><span className="panel-row__d">{t('accountSignOutAllHint')}</span></span>
    <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(pending)} onClick={signOutAll}>{t('accountSignOutAllButton')}</button></li>
   <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('accountDelete')}</span><span className="panel-row__d">{t('accountDeleteHint')}</span></span>
    <button type="button" className="btn btn--secondary btn--sm" aria-expanded={asking} {...whileSaving(pending)} onClick={()=>{ if(pending) return; setAsking(open=>!open); setError(''); }}>{t('accountDelete')}</button></li>
   {asking&&<li className="danger-confirm" role="group" aria-labelledby={`${id}-ask`}>
    <p id={`${id}-ask`}><strong>{t('accountDeleteAsk')}</strong> {t('accountDeleteSure')}</p>
    <div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--secondary btn--sm" {...whileSaving(pending)} onClick={()=>{ if(!pending) setAsking(false); }}>{t('cancel')}</button>
     <button type="button" className="btn btn--primary btn--sm" {...whileSaving(pending)} onClick={remove}>{t('accountDeleteConfirm')}</button></div>
   </li>}
  </ul>
  {error&&<p className="set-err" role="alert">{error}</p>}
 </section>;
}
