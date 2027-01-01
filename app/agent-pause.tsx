'use client';
import './archive-confirm.css';
import './agent-pause.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from '@/lib/link';
import en from '@/lib/messages/agent-pause.en.json';
import { useI18n } from '@/lib/i18n-client';
import { named } from '@/lib/bidi';
import { ShellIcon } from '@/components/shell-icon';
import { pauseOf, type Paused } from '@/lib/agent-paused.mjs';
import { useSaidWhen } from './agent-made';
import { useCallableAgents } from './composer-place';
import { markHolder } from './holder-mark';
import { useShellPlace } from './shell-place';
import { useReads } from './settled';
import { useSidebarPauses, useSidebarRefresh } from './sidebar-live';
import { toast } from './toast';

// Pausing a Company's Agents, or one, and lifting it (#5938, ADR 0105): the line every screen shows while a Pause stands, and the press on
// the list of the Agents, on each one's page and in its Settings. What stands comes with the sidebar's poll (app/sidebar-live.tsx), so a Pause
// another Member pressed, or the main Agent, shows within 5 seconds. Who may press is the route's to say (app/api/agent-pause).
// Its code comes when it is drawn, never with a page that has no Pause (app/pause-line.tsx).

type Agent={id:string,name:string};
// Its own words, which come with its code.
const own:Record<string,string>=en;
const w=(key:string,...values:unknown[])=>own[key].replace(/\{(\d+)\}/g,(_,at)=>String(values[Number(at)]??''));
/** A press or a lift: the whole team, or the Agent named. Answers whether it was taken; the toast says it either way. */
function usePress(company:string) {
 const {t}=useI18n(); const refresh=useSidebarRefresh(); const [busy,setBusy]=useState(false);
 const press=async(act:'pause'|'lift',agent?:Agent,reason?:string)=>{
  if(busy) return false;
  setBusy(true);
  try {
   const response=await fetch('/api/agent-pause',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,act,...(agent?{agent:agent.id}:{}),...(reason?{reason}:{})}),cache:'no-store'});
   const said=await response.json().catch(()=>null) as {changed?:boolean,error?:string}|null;
   if(!response.ok) { toast(t(said?.error??'agentPauseFailed'),{icon:'x'}); return false; }
   toast(act==='pause'?agent?w('pauseDoneAgent',agent.name):w('pauseDoneTeam'):agent?w('pauseLiftedAgent',agent.name):w('pauseLiftedTeam'),{icon:act==='pause'?'pause':'play'});
   return true;
  } catch { toast(t('agentPauseFailed'),{icon:'x'}); return false; }
  finally { setBusy(false); refresh?.(); }
 };
 return {press,busy};
}

// Who pressed one, when and why. The reason is a person's or the main Agent's own words, in the direction they are written.
function PausedRow({one,lift,busy}:{one:Paused,lift?:()=>void,busy:boolean}) {
 const {when,zone}=useSaidWhen(one.at);
 const what=one.agent?named(w,'pausedAgent',one.name??''):w('pausedTeam');
 const who=one.by?named(w,'pausedBy',one.by):w(one.person?'pausedByGone':'pausedByAgent');
 return <div className="pause-row" data-paused={one.agent??'team'}>
  <ShellIcon name="pause"/>
  <p className="pause-row__t"><strong>{what}</strong> {who} · <time dateTime={one.at} data-utc={zone}>{when}</time>{one.reason&&<> · <span className="pause-row__why" title={one.reason}>“<bdi>{one.reason}</bdi>”</span></>}</p>
  {lift&&<button type="button" className="btn btn--secondary btn--sm" disabled={busy} aria-label={one.agent?w('pauseLiftOf',one.name??''):undefined} onClick={lift}>{w('pauseLift')}</button>}
 </div>;
}

/** The line of what stands: the open Agent's own first, then the team's, and the rest under "more". `may`: the reader's Role lifts it. */
export function Standing({pauses,company,may}:{pauses:Paused[],company:string,may:boolean}) {
 const {press,busy}=usePress(company); const [all,setAll]=useState(false);
 const {agent:here}=useShellPlace(); const line=useRef<HTMLElement>(null);
 // Lead's dock opens under it (agent-pause.css).
 useLayoutEffect(()=>markHolder(line.current,'.gw','data-paused-line'),[]);
 const first=(here&&pauses.find(one=>one.agent===here))||pauses[0]; const rest=pauses.filter(one=>one!==first);
 const row=(one:Paused)=><PausedRow key={one.agent??'team'} one={one} busy={busy} lift={may?()=>void press('lift',one.agent?{id:one.agent,name:one.name??''}:undefined):undefined}/>;
 return <section ref={line} className="pause-line" aria-label={w('pauseLineLabel')}>
  <div className="pause-line__first">{row(first)}{rest.length>0&&<button type="button" className="pause-line__more" aria-expanded={all} aria-controls="pause-rest" onClick={()=>setAll(was=>!was)}>{w('pausedMore',rest.length)}</button>}</div>
  {all&&rest.length>0&&<div id="pause-rest" className="pause-line__rest">{rest.map(row)}</div>}
 </section>;
}

/** The press: pauses the Agent, or the whole team without one, once its window is answered; while that Pause stands it lifts it at once.
 * `where`: a page's head, or a row of Settings. */
export function PauseButton({company,slug,agent,where='head',id}:{company:string,slug:string,agent?:Agent,where?:'head'|'row',id?:string}) {
 const pauses=useSidebarPauses(); const {press,busy}=usePress(company); const [asking,setAsking]=useState(false);
 const held=!!pauses?.some(one=>one.agent===(agent?.id??null));
 const word=w(held?'pauseLift':agent?'pauseAgent':'pauseTeam');
 const name=agent?w(held?'pauseLiftOf':'pauseAgentNamed',agent.name):undefined;
 const go=()=>held?void press('lift',agent):setAsking(true);
 return <>{where==='head'
  ?<button type="button" id={id} className="ag-head-btn" disabled={busy} aria-label={name} title={name??word} onClick={go}><ShellIcon name={held?'play':'pause'}/><span className="ag-head-btn__t">{word}</span></button>
  :<button type="button" id={id} className="btn btn--secondary btn--sm" disabled={busy} aria-label={name} onClick={go}>{word}</button>}
  {asking&&<PauseAsk company={company} slug={slug} agent={agent} answered={reason=>{ setAsking(false); if(reason!==null) void press('pause',agent,reason); }}/>}</>;
}

// The window of the press: what it stops, why (optional), and for the whole team that the ads already running go on, with the way to them where
// the Company has them: its Meta Ads app, as Numbers reads it.
function PauseAsk({company,slug,agent,answered}:{company:string,slug:string,agent?:Agent,answered:(reason:string|null)=>void}) {
 const {t}=useI18n(); const box=useRef<HTMLDialogElement>(null); const why=useRef<string|null>(null); const [reason,setReason]=useState(''); const [ads,setAds]=useState(false); const [reads]=useReads();
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const whole=!agent;
 useEffect(()=>{
  if(!whole) return;
  return reads.ask<{state?:string}>(signal=>fetch(`/api/numbers/spend?company=${company}&period=7`,{cache:'no-store',signal}).then(response=>response.ok?response.json():null),
   said=>setAds(['read','pick','unread'].includes(said.state??'')));
 },[company,whole,reads]);
 const close=(go:boolean)=>{ why.current=go?reason.trim():null; box.current?.close(); };
 return <dialog ref={box} className="gw modal modal--sm cf-dlg" aria-labelledby="pause-title" aria-describedby="pause-says" onClose={()=>answered(why.current)}
  // Escape closes this window only, not the Settings under it, as app/archive-confirm.tsx says.
  onKeyDown={event=>{ if(event.key==='Escape'&&!event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); event.nativeEvent.stopImmediatePropagation(); close(false); } }}>
  <form className="modal__inner" onSubmit={event=>{ event.preventDefault(); close(true); }}>
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="pause-title">{agent?named(w,'pauseAgentAsk',agent.name):w('pauseTeamAsk')}</h2></div></header>
   <div className="modal__body pause-ask">
    <p id="pause-says">{w(agent?'pauseAgentSays':'pauseTeamSays')}</p>
    {whole&&<p className="pause-ask__ads">{w('pauseAds')}{ads&&<> <Link className="link-btn" href={`/c/${slug}/numbers`}>{w('pauseAdsSee')}</Link></>}</p>}
    <div><label className="set-label" htmlFor="pause-why">{w('pauseWhy')}</label>
     <input id="pause-why" className="set-input" dir="auto" autoComplete="off" maxLength={300} value={reason} aria-describedby="pause-why-hint" autoFocus onChange={event=>setReason(event.target.value)}/>
     <p className="set-hint" id="pause-why-hint">{w('pauseWhyHint')}</p></div>
   </div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" onClick={()=>close(false)}>{t('cancel')}</button>
    <button type="submit" className="btn btn--primary">{w(agent?'pauseAgent':'pauseTeam')}</button></footer>
  </form>
 </dialog>;
}

/** Why a Task waits, while its Agent is one of those held. */
export function TaskWaits({pauses,agent}:{pauses:Paused[],agent:Agent}) {
 // The main Agent, which goes on under its own Pause of the team, is the first of the Agents the page gives (app/shell.tsx).
 const main=useCallableAgents()[0]?.id;
 return pauseOf(pauses,agent.id,agent.id===main)?<p className="pause-task" role="note"><ShellIcon name="pause"/><span>{named(w,'pausedTask',agent.name)}</span></p>:null;
}
