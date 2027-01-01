'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useId, useState, useSyncExternalStore, useTransition } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { deviceCookie, movedScreens } from '@/lib/device-screens.mjs';
import { forgetDeviceApp, forgetReads } from '@/lib/kept-reads';
import { whileSaving } from './while-saving';
import { useSettingsRedraw } from './settings-redraw';
import { applyReduceMotion } from './reduce-motion-mark';
import { BrowserPush, EmailChoiceRows, type EmailChoices } from './plan-note-choices';
import { TryAgain } from './try-again';

// Settings › Your account's own parts (#3418): the person's density (#3701), their Plan board choices, and leaving their
// account (every device signed out, or the account deleted). Each acts on the signed-in person alone.

type BoardChoices={colourBlind:boolean,shortcuts:boolean,aiActs:boolean,aiAgent:string|null};
type PickedAgent={id:string,name:string};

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
  <div className="panel-card" role="radiogroup" aria-labelledby={`${id}-head`}>
   {densityChoices.map(choice=><label key={choice} className="panel-row">
    <input type="radio" name={`${id}-density`} value={choice} checked={density===choice} onChange={()=>keepDensity(choice)}/>
    <span className="panel-row__text"><span className="panel-row__t">{t(choice==='compact'?'accountDensityCompact':'accountDensityComfortable')}</span></span>
   </label>)}
  </div>
 </section>;
}

// The Device app on this browser (#5783, ADR 0115), off until it is pressed: a cookie proxy.ts reads, so an address of a screen
// that moved (lib/device-screens.mjs) is answered with the app. Turned on, it opens at the first of those screens; turned off, this
// page, the server's, stays, and so is the next one. A browser that never pressed it keeps no cookie.
const deviceAppChanged=new Set<()=>void>();
const deviceAppOn=()=>document.cookie.split('; ').includes(`${deviceCookie}=on`);
export function DeviceAppSwitch({slug}:{slug:string}) {
 const {t}=useI18n(); const id=useId();
 const on=useSyncExternalStore(changed=>{ deviceAppChanged.add(changed); return ()=>{ deviceAppChanged.delete(changed); }; },deviceAppOn,()=>false);
 const change=()=>{
  document.cookie=`${deviceCookie}=${on?'':'on'}; path=/; max-age=${on?0:31536000}; samesite=lax`;
  deviceAppChanged.forEach(changed=>changed());
  if(on) void forgetDeviceApp(); else location.assign(`/c/${slug}/${movedScreens.conversations.path}`);
 };
 return <section className="dp-sec" aria-labelledby={`${id}-head`}><h4 className="dp-label" id={`${id}-head`}>{t('accountDevice')}</h4>
  <div className="panel-card"><div className="panel-row">
   <span className="panel-row__text"><span className="panel-row__t" id={`${id}-t`}>{t('accountDeviceApp')}</span><span className="panel-row__d" id={`${id}-d`}>{t('accountDeviceAppHint')}</span></span>
   <button type="button" role="switch" className="switch" aria-checked={on} aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`} onClick={change}/>
  </div></div>
 </section>;
}

/** Saves what the person changed of their own choices, and answers what is kept now. Throws the message key that says why not. */
async function saveChoices<Kept>(person:string,change:Partial<OwnChoices>,whole:(body:Partial<Kept>)=>body is Kept):Promise<Kept> {
 const answer=await fetch('/api/my-choices',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({person,...change})}).catch(()=>null);
 const body=await answer?.json().catch(()=>null) as Partial<Kept>&{error?:string}|null|undefined;
 if(!answer?.ok||!body||!whole(body)) throw new Error(body?.error==='profileOtherPerson'?'accountPlanBoardOtherPerson':'accountChoicesNotSaved');
 return body;
}

// The person's two choices of how gtmworks behaves for them (#3704): Reduce motion, which drops the animations of gtmworks's own
// interface at once (`<html data-reduce-motion>`, app/reduce-motion.css) and of the Plan board open beside Settings, and Show
// suggested actions, which the Plan board reads (`<html data-suggestions="off">`). Both are kept on the person's own row
// (app/api/my-choices, public.set_my_choices), so they follow them to every device, and are passed to the open Plan board
// as `reduceMotion` and `suggestions` on `planboard:settings` (plan-frame.tsx). A change is shown at once and put back,
// with the reason, if it could not be saved.
export type OwnChoices={reduceMotion:boolean,showSuggestions:boolean,answersTold?:boolean};
export function BehaviourChoices({person,initial}:{person:string,initial:OwnChoices|null}) {
 const {t}=useI18n(); const id=useId(); const redraw=useSettingsRedraw();
 const [choices,setChoices]=useState(initial);
 const [error,setError]=useState('');
 const [pending,startTransition]=useTransition();
 if(!choices) return <section className="dp-sec" aria-labelledby={`${id}-h`}><h4 className="dp-label" id={`${id}-h`}>{t('accountBehaviour')}</h4>
  <div className="panel-card"><p className="panel-empty" role="alert">{t('accountChoicesNotSaved')}</p></div></section>;
 const change=(change:Partial<OwnChoices>)=>{ if(!pending) startTransition(async()=>{
  const before=choices; const next={...choices,...change}; setChoices(next); setError('');
  if(change.reduceMotion!==undefined) applyReduceMotion(next.reduceMotion);
  try {
   const body=await saveChoices<{reduceMotion:boolean,showSuggestions:boolean}>(person,change,(body):body is {reduceMotion:boolean,showSuggestions:boolean}=>typeof body.reduceMotion==='boolean'&&typeof body.showSuggestions==='boolean');
   setChoices({reduceMotion:body.reduceMotion,showSuggestions:body.showSuggestions});
   window.dispatchEvent(new CustomEvent('planboard:settings',{detail:{reduceMotion:body.reduceMotion,suggestions:body.showSuggestions}}));
   // The page the browser keeps shows the choice as it was before.
   redraw.inPlace();
  } catch(failure) {
   setChoices(before); applyReduceMotion(before.reduceMotion);
   setError((failure as Error).message);
  }
 }); };
 const row=(name:'reduceMotion'|'showSuggestions',label:string)=><div className="panel-row">
  <span className="panel-row__text"><span className="panel-row__t" id={`${id}-${name}`}>{t(label)}</span></span>
  <button type="button" role="switch" className="switch" aria-checked={choices[name]} aria-labelledby={`${id}-${name}`} {...whileSaving(pending)} onClick={()=>change({[name]:!choices[name]})}/>
 </div>;
 return <section className="dp-sec" aria-labelledby={`${id}-h`}><h4 className="dp-label" id={`${id}-h`}>{t('accountBehaviour')}</h4>
  <div className="panel-card">{row('reduceMotion','accountMotion')}{row('showSuggestions','accountSuggestions')}</div>
  {error&&<p className="set-err" role="alert">{t(error)}</p>}
 </section>;
}

/** One call of the Plan board Add-on's own API, through the gate of this Company's address: the Add-on decides as for its own page. */
async function addon<T>(slug:string,method:'GET'|'PUT',path:string,body?:object):Promise<T> {
 const answer=await fetch(`/c/${slug}/plan/addon/api/${path}`,{method,credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
 if(!answer.ok) throw new Error(answer.status===409?'otherPerson':String(answer.status));
 return await answer.json() as T;
}

// When an Agent answers (#5081): the person's own, whichever browsers they turned on; the Plan board's notifications and the
// alerts are not its. `initial` is null when it could not be read.
function AnswersSwitch({person,initial}:{person:string,initial:boolean|null}) {
 const {t}=useI18n(); const id=useId(); const redraw=useSettingsRedraw();
 const [on,setOn]=useState(initial);
 const [error,setError]=useState(initial===null?'accountChoicesNotSaved':'');
 const [pending,startTransition]=useTransition();
 const change=()=>{ if(!pending) startTransition(async()=>{
  const next=!on; setOn(next); setError('');
  try {
   setOn((await saveChoices<{answersTold:boolean}>(person,{answersTold:next},(body):body is {answersTold:boolean}=>typeof body.answersTold==='boolean')).answersTold);
   // The page the browser keeps shows the choice as it was before.
   redraw.inPlace();
  } catch(failure) {
   setOn(!next); setError((failure as Error).message);
  }
 }); };
 return <div className="panel-row">
  <span className="panel-row__text"><span className="panel-row__t" id={`${id}-t`}>{t('accountAnswers')}</span><span className="panel-row__d" id={`${id}-d`}>{t('accountAnswersHint')}</span></span>
  {on!==null&&<button type="button" role="switch" className="switch" aria-checked={on} aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`} {...whileSaving(pending)} onClick={change}/>}
  {error&&<span className="set-err" role="alert">{t(error)}</span>}
 </div>;
}
// The one switch of this browser's notifications: the Plan board's, where this Company has it on, and, for an Administrator,
// the alerts that the Agents stopped (#4439), so it is drawn for them with the Plan board off too.
/** `answers`: whether the person is told when an Agent answers; absent on an install that sends none. */
export function DeviceNotifications({slug,alerts,person,answers}:{slug:string,alerts:boolean,person:string,answers?:boolean|null}) {
 const {t}=useI18n(); const id=useId();
 return <section className="dp-sec" id="account-notifications" tabIndex={-1} aria-labelledby={`${id}-h`}>
  <h4 className="dp-label" id={`${id}-h`}>{t('accountNotifications')}</h4>
  <div className="panel-card">
   <BrowserPush slug={slug}/>
   {alerts&&<div className="panel-row"><span className="panel-row__text"><span className="panel-row__d">{t('accountNotificationsAlerts')}</span></span></div>}
   {answers!==undefined&&<AnswersSwitch person={person} initial={answers}/>}
  </div>
 </section>;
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
 const [agents,setAgents]=useState<PickedAgent[]>([]); const [reads]=useState(readOrder);
 const [state,setState]=useState<'reading'|'read'|'unread'>('reading'); const [tries,setTries]=useState(0);
 const [error,setError]=useState('');
 const [pending,startTransition]=useTransition();
 useEffect(()=>reads.ask(()=>Promise.all([addon<BoardChoices>(slug,'GET','me/settings'),addon<EmailChoices>(slug,'GET','email'),addon<PickedAgent[]>(slug,'GET','me/agents').catch(()=>[])]),
  ([read,mail,picked])=>{ setBoard(read); setEmail(mail); setAgents(picked); setState('read'); },{failed:()=>setState('unread')}),[slug,reads,tries]);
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
 const toggle=(name:'colourBlind'|'shortcuts'|'aiActs',label:string)=><div className="panel-row">
  <span className="panel-row__text"><span className="panel-row__t" id={`${id}-${name}`}>{t(label)}</span></span>
  <button type="button" role="switch" className="switch" aria-checked={!!board?.[name]} aria-labelledby={`${id}-${name}`} {...whileSaving(pending)} onClick={()=>changeBoard({[name]:!board?.[name]})}/>
 </div>;
 return <section className="dp-sec pb-choices" id="account-planboard" tabIndex={-1} aria-labelledby={`${id}-h`}>
  <h4 className="dp-label" id={`${id}-h`}>{t('accountPlanBoard')}</h4>
  {state==='reading'?<div className="panel-card"><p className="panel-empty" aria-busy="true">{t('accountPlanBoardReading')}</p></div>
   :state==='unread'||!board||!email?<div className="panel-card"><p className="panel-empty" role="alert"><span>{t('accountPlanBoardUnread')}</span> <TryAgain again={()=>setTries(n=>n+1)}/></p></div>
   :<>
    <div className="panel-card">
     <EmailChoiceRows email={email} pending={pending} change={changeEmail}/>
    </div>
    <div className="panel-card">
     {toggle('colourBlind','accountColourBlind')}
     {toggle('shortcuts','accountShortcuts')}
     {toggle('aiActs','accountAiActs')}
     {agents.length>0&&<div className="panel-row"><span className="panel-row__text"><label className="panel-row__t" htmlFor={`${id}-agent`}>{t('accountAiAgent')}</label></span>
      <select className="set-input pb-select" id={`${id}-agent`} value={agents.some(agent=>agent.id===board.aiAgent)?board.aiAgent!:''} {...whileSaving(pending)} onChange={event=>changeBoard({aiAgent:event.target.value||null})}>
       <option value="">{t('accountAiAgentAny')}</option>{agents.map(agent=><option key={agent.id} value={agent.id}>{agent.name}</option>)}
      </select></div>}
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
   await forgetReads(); window.location.assign('/sign-in');
  } catch { setError(t('accountSignOutFailed')); }
 });
 const signOutHere=()=>{ if(!pending) void signOut(false); };
 const signOutAll=()=>{ if(!pending) void signOut(true); };
 const remove=()=>{ if(!pending) startTransition(async()=>{
  setError('');
  try {
   const answer=await fetch('/api/account',{method:'DELETE'});
   const body=await answer.json().catch(()=>({})) as {error?:string,companies?:string[]};
   if(answer.ok) { await forgetReads(); window.location.assign('/sign-in'); return; }
   setError(body.error==='lastOwner'?t('accountDeleteLastOwner',new Intl.ListFormat('en',{type:'conjunction'}).format(body.companies??[])):body.error==='installOwner'?t('accountDeleteInstallOwner'):t('accountDeleteFailed'));
  } catch { setError(t('accountDeleteFailed')); }
 }); };
 return <section className="dp-sec" aria-labelledby={`${id}-h`}>
  <h4 className="dp-label" id={`${id}-h`}>{t('accountLeave')}</h4>
  <ul className="panel-card">
   <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('accountSignOutHere')}</span></span>
    <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(pending)} onClick={signOutHere}>{t('accountSignOutHereButton')}</button></li>
   <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('accountSignOutAll')}</span></span>
    <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(pending)} onClick={signOutAll}>{t('accountSignOutAllButton')}</button></li>
   <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('accountDelete')}</span><span className="panel-row__d">{t('accountDeleteHint')}</span></span>
    <button type="button" className="btn btn--secondary btn--sm" id={`${id}-delete`} aria-expanded={asking} {...whileSaving(pending)} onClick={()=>{ if(pending) return; setAsking(open=>!open); setError(''); }}>{t('accountDelete')}</button></li>
   {asking&&<li className="danger-confirm" role="group" aria-labelledby={`${id}-ask`}>
    <p id={`${id}-ask`}><strong>{t('accountDeleteAsk')}</strong> {t('accountDeleteSure')}</p>
    <div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--secondary btn--sm" {...whileSaving(pending)} onClick={()=>{ if(pending) return; document.getElementById(`${id}-delete`)?.focus(); setAsking(false); }}>{t('cancel')}</button>
     <button type="button" className="btn btn--primary btn--sm" {...whileSaving(pending)} onClick={remove}>{t('accountDeleteConfirm')}</button></div>
   </li>}
  </ul>
  {error&&<p className="set-err" role="alert">{error}</p>}
 </section>;
}
