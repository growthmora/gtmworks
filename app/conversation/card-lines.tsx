'use client';
import { readOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';
import { useEffect, useState } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import type { RunStepCard, RunStepRoutine, RunStepSignIn } from '@/lib/conversations';
import { signInToApp } from '@/app/app-sign-in';
import { appByKey } from '@/lib/app-catalogue.mjs';
import { appsChanged, onForAnother, useAppsChanges, useCompanyApps } from '@/app/company-apps-read';
import { useAppsReader, useAppsSheet } from '@/app/apps-sheet-open';
import { showRoutines } from '@/app/details-routines';
import { formOf, scheduleLabel } from '@/lib/routine-schedule.mjs';
import { useConversationText } from '@/app/conversation/text';
import { settingsHref } from '@/lib/settings-sections.mjs';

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
   <Link className="link-btn note__link" href={settingsHref(slug,'routines')}>{c('chatRoutineSeeSettings')}</Link></>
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
// for the Administrator to sign that Agent in, started here with the same sign-in as Settings, Apps and an Agent's
// Connected tools (app/app-sign-in.ts), so the App is connected without leaving the Conversation. /api/company-apps
// checks the Owner again and logs the connect. Drawn from the step the Engine reported for the call; gtmworks keeps
// nothing for it, so a reply read again offers it again, and a second sign-in of a connected App only renews it.
// The line reads the Agent's Apps as its profile holds them now (#2737): an App taken from it since (an Administrator's Undo on
// the made Agent's card, a removal in Settings) is no longer offered a sign-in here, which would give it again; the line
// says so, and that giving it again is a new connection of the person's own, made on the App's page.
export function SignInLine({company,signIn,rise}:{company:string,signIn:RunStepSignIn,rise:string}) {
 const {t}=useI18n(); const {cb,c}=useConversationText(); const openSheet=useAppsSheet(); const reader=useAppsReader(company); const changed=useAppsChanges();
 // Whether another Agent has the App on decides if a press opens a window first (app/app-sign-in.ts); no App is tested for it.
 const apps=useCompanyApps(reader,{tests:false});
 const [reads]=useState(readOrder); const [state,setState]=useState<'waiting'|'connecting'|'connected'|'taken'>('waiting'); const [error,setError]=useState('');
 const name=appByKey(signIn.app)?.name??signIn.app;
 useEffect(()=>{
  return reads.ask(asked=>withinLimit(asked,signal=>fetch(`/api/company-apps?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(signIn.agent.id)}`,{cache:'no-store',signal})
   .then(response=>response.ok?response.json():null)),body=>{
    if(!Array.isArray(body.tools)) return;
    const tool=(body.tools as {key:string,state:string}[]).find(one=>one.key===signIn.app);
    // A read that finds the App with the Agent again (given again from its page, or a read before it that answered from a
    // list kept from before the give) offers the sign-in again; a sign-in on its way is left as it is.
    const gone=!tool||tool.state==='missing'||tool.state==='turnedOff';
    setState(now=>gone?(now==='waiting'?'taken':now):(now==='taken'?'waiting':now));
   });
  // Read again on every App change this tab makes or hears of: an Undo pressed in this open Conversation takes the
  // sign-in away at once (#2737).
 },[company,signIn.agent.id,signIn.app,changed,reads]);
 if(state==='taken') return <li className={`note note--icon${rise}`} data-kind="sign-in" data-state="taken"><ShellIcon name="plug" className="note__icon"/>
  <span>{cb('chatAppTaken',name,signIn.agent.name)}</span>
  {openSheet&&<button type="button" className="link-btn note__link" onClick={event=>openSheet(event.currentTarget,signIn.app,signIn.agent.id)}>{c('chatAppTakenOpen',name)}</button>}</li>;
 const signInNow=async()=>{
  if(state!=='waiting') return;
  setError(''); setState('connecting');
  const result=await signInToApp({company,agent:signIn.agent.id,app:signIn.app,shared:onForAnother(apps,signIn.app,signIn.agent.id),openApp:key=>openSheet?.(null,key,signIn.agent.id)});
  if('state' in result&&result.state==='connected') { setState('connected'); void appsChanged(reader); return; }
  setState('waiting');
  if('error' in result) setError(result.error);
 };
 return <li className={`note note--icon${rise}`} data-kind="sign-in"><ShellIcon name={state==='connected'?'check':'plug'} className="note__icon"/>
  <span>{cb(state==='connected'?'chatAppSignedIn':'chatAppSignIn',name,signIn.agent.name)}</span>
  {state!=='connected'&&<button type="button" className="link-btn note__link" aria-disabled={state==='connecting'} onClick={()=>void signInNow()}>{state==='connecting'?t('connectConnecting'):c('chatAppSignInDo')}</button>}
  {error&&<span className="note__error" role="alert">{t(error,name)}</span>}</li>;
}
