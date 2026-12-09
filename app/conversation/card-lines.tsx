'use client';
import { useState } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import type { RunStepCard, RunStepRoutine, RunStepSignIn } from '@/lib/conversations';
import { signInToApp } from '@/app/app-sign-in';
import { appByKey } from '@/lib/app-catalogue.mjs';
import { appsChanged } from '@/app/company-apps-read';
import { useAppsReader, useAppsSheet } from '@/app/apps-sheet-open';
import { showRoutines } from '@/app/details-routines';
import { formOf, scheduleLabel } from '@/lib/routine-schedule.mjs';
import { useConversationText } from '@/app/conversation/text';
import { overlayHref } from '@/lib/settings-overlay.mjs';

// Under a reply in which the Agent made a Routine (#205; design-reference: routineFromChat's note): its name and when it
// runs, and the way to it in the details beside the chat (design-reference: showRoutines).
// The schedule is in words as the Routine's row has it (lib/routine-schedule.mjs), in the interface's language.
// A Routine the main Agent put on another Agent (#1885) names that Agent, and its way is Settings › Recurring tasks, where
// it is listed under that Agent; the details beside the chat list the speaker's own Routines only.
export function RoutineLine({slug,routine,details,rise}:{slug:string,routine:RunStepRoutine,details:boolean,rise:string}) {
 const {t}=useI18n(); const {cb,c}=useConversationText();
 const schedule=scheduleLabel(t,{expr:formOf(routine.schedule)?routine.schedule:null,display:routine.schedule});
 return <li className={`note note--icon${rise}`} data-kind="routine"><ShellIcon name="repeat" className="note__icon"/>
  {routine.agent?<><span>{cb('chatRoutineMadeFor',routine.agent.name,<bdi dir="auto">{routine.name}</bdi>,schedule)}</span>
   <Link className="link-btn note__link" href={overlayHref(slug,'routines')}>{c('chatRoutineSeeSettings')}</Link></>
  :<><span><bdi>{t('chatRoutineMade',routine.name,schedule)}</bdi></span>
   {details&&<button type="button" className="link-btn note__link" onClick={showRoutines}>{t('chatRoutineSee')}</button>}</>}</li>;
}

// Under a reply in which the Agent made a Card with the Engine's own Kanban tool (spec #831, #844; design-reference:
// the chat's note with the board icon): the Card's Agent and title, and the way to the Card over the board. It is drawn
// from the step the Engine reported for the call, so gtmworks keeps nothing for it, and no Handover row is made.
export function CardLine({slug,card,rise}:{slug:string,card:RunStepCard,rise:string}) {
 const {cb,c}=useConversationText();
 return <li className={`note note--icon${rise}`} data-kind="card"><ShellIcon name="board" className="note__icon"/>
  <span><bdi>{card.agent?cb('chatCardMade',card.agent.name):c('chatCardMadeAlone')}</bdi> · <bdi dir="auto">{card.title}</bdi></span>
  <Link className="link-btn note__link" href={`/c/${slug}/work/kanban?card=${encodeURIComponent(card.id)}`}>{c('chatCardOpen')}</Link></li>;
}

// Under a reply in which the main Agent gave an Agent an App with a browser sign-in (#1135, spec #1124): the App waits
// for the Administrator's own sign-in for that Agent, started here with the same sign-in as Settings, Apps and an Agent's
// Connected tools (app/app-sign-in.ts), so the App is connected without leaving the Conversation. /api/company-apps
// checks the Owner again and logs the connect. Drawn from the step the Engine reported for the call; gtmworks keeps
// nothing for it, so a reply read again offers it again, and a second sign-in of a connected App only renews it.
export function SignInLine({company,signIn,rise}:{company:string,signIn:RunStepSignIn,rise:string}) {
 const {t}=useI18n(); const {cb,c}=useConversationText(); const openSheet=useAppsSheet(); const reader=useAppsReader(company);
 const [state,setState]=useState<'waiting'|'connecting'|'connected'>('waiting'); const [error,setError]=useState('');
 const name=appByKey(signIn.app)?.name??signIn.app;
 const signInNow=async()=>{
  if(state!=='waiting') return;
  setError(''); setState('connecting');
  const result=await signInToApp({company,agent:signIn.agent.id,app:signIn.app,openApp:key=>openSheet?.(null,key,signIn.agent.id)});
  if('state' in result&&result.state==='connected') { setState('connected'); void appsChanged(reader); return; }
  setState('waiting');
  if('error' in result) setError(result.error);
 };
 return <li className={`note note--icon${rise}`} data-kind="sign-in"><ShellIcon name={state==='connected'?'check':'plug'} className="note__icon"/>
  <span>{cb(state==='connected'?'chatAppSignedIn':'chatAppSignIn',name,signIn.agent.name)}</span>
  {state!=='connected'&&<button type="button" className="link-btn note__link" aria-disabled={state==='connecting'} onClick={()=>void signInNow()}>{state==='connecting'?t('connectConnecting'):c('chatAppSignInDo')}</button>}
  {error&&<span className="note__error" role="alert">{t(error)}</span>}</li>;
}
