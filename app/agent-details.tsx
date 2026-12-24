'use client';
import '@/app/log.css';
import { Suspense, memo, use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as KeyEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { MadeLine } from '@/app/agent-made';
import type { Made } from '@/lib/agent-made';
import { onComposerFocus } from '@/lib/composer-focus';
import { useAgentAbout } from '@/app/agent-abouts';
import { pickTab, type DetailsTab } from '@/lib/agent-details.mjs';
import { faceStateWords, type AgentFaceState } from '@/lib/agent-face-states';
import { useChatKnows } from '@/lib/live-runs';
import { useAgentState } from '@/app/sidebar-live';
import { agentPageHref } from '@/lib/agent-page.mjs';
import type { AgentDetailsView } from '@/app/agent-details-server';
import { panelCookies } from '@/lib/panel-cookies';
import { DetailsChat, onShowRoutines } from '@/app/details-routines';
import { DetailsFace } from '@/app/agent-look-window';
import { useMadeBeside } from '@/app/artifact-area';
import { AfterChat, useGateAfterChat, type ChatRead, type Gate } from '@/app/details-after';

export type DetailsAgent={id:string,connection_id:string,name:string,main:boolean,made?:Made|null};
// The reference keeps the details beside the chat from 1024px up; below that they slide over it (design-reference:
// overlayDetails, @media (max-width: 1023px) .details).
const overlayQuery='(max-width: 1023px)';
const subscribe=(notify:()=>void)=>{const media=window.matchMedia(overlayQuery);media.addEventListener('change',notify);return ()=>media.removeEventListener('change',notify);};
export type DetailsPanel={overlay:boolean,expanded:boolean,toggle:(opener?:HTMLElement|null)=>void,open:(opener?:HTMLElement|null)=>void,close:()=>void,returnFocus:()=>void};

// The kept choice as a chat opens. One reached without a reload may be drawn from a page the browser held from before the
// last press (next.config: staleTimes), so in the browser the cookie answers before the server's reading of it.
const keptHere=(fromServer:boolean)=>{
 const kept=typeof document==='undefined'?undefined:document.cookie.split('; ').find(item=>item.startsWith(`${panelCookies.details}=`));
 return kept?!kept.endsWith('=0'):fromServer;
};

// Beside the chat the panel starts as the person left it (`keptOpen`, from the server's cookie) and the title pill or
// its own button hides or shows it; over the chat it starts closed and they open it (design-reference: state.detailsOpen,
// toggle-details). Opening it over the chat leaves the kept choice alone.
export function useDetailsPanel(keptOpen=true):DetailsPanel {
 const overlay=useSyncExternalStore(subscribe,()=>window.matchMedia(overlayQuery).matches,()=>false);
 const [beside,setBeside]=useState(()=>keptHere(keptOpen)); const [over,setOver]=useState(false);
 // What an Agent made, open beside the chat, takes the details' place (#4562): they are hidden until it closes, and asking
 // for them closes it.
 const closeMade=useMadeBeside();
 const opener=useRef<HTMLElement|null>(null);
 const set=useCallback((next:boolean,from?:HTMLElement|null)=>{
  if(next) opener.current=from??null;
  if(overlay) setOver(next);
  else {
   if(next) closeMade?.();
   setBeside(next);
   document.cookie=`${panelCookies.details}=${next?1:0}; path=/; max-age=31536000; samesite=lax`;
  }
 },[overlay,closeMade]);
 const expanded=overlay?over:beside&&!closeMade;
 const toggle=useCallback((from?:HTMLElement|null)=>set(!expanded,from),[set,expanded]);
 const open=useCallback((from?:HTMLElement|null)=>set(true,from),[set]);
 const close=useCallback(()=>set(false),[set]);
 const returnFocus=useCallback(()=>{
  const target=opener.current;
  if(target?.isConnected) target.focus(); else document.getElementById('btn-details')?.focus();
 },[]);
 return {overlay,expanded,toggle,open,close,returnFocus};
}

// The chat's head (design-reference-layout, #3706): one row of the page's head height, the way back first (`back`), then
// the title. With an Agent, or a `details` label, the title is the button that shows the details. `sub` is the muted line
// after it ("Private · with Lead"); `corner` sits at the row's end, one slot for what a Conversation's head ends with: a
// Project's folder and idea, the wake word's ear and the chat's own menu.
// `before`: what stands before the title, the project of a Conversation in one (#1497). `beside`: what stands next to the
// pill, outside it: the Team chat's pen (#2080).
export function HeadPill({panel,agent,details,face,title,titleDir,corner,before,beside,back,sub}:{panel?:DetailsPanel,agent?:string,details?:string,face:ReactNode,title:string,titleDir?:'auto',corner?:ReactNode,before?:ReactNode,beside?:ReactNode,back?:ReactNode,sub?:ReactNode}) {
 const {t}=useI18n();
 const inside=<>{face}{before}<span className="head-pill__title" dir={titleDir}>{title}</span></>;
 const label=details??(agent?t('chatDetailsOf',agent):undefined);
 const toggle=panel&&label?<button type="button" className="circle-btn dp-toggle" id="btn-details" aria-controls="details" aria-expanded={panel.expanded} aria-label={t(panel.expanded?'chatDetailsHide':'chatDetailsShow')} title={t(panel.expanded?'chatDetailsHide':'chatDetailsShow')} onClick={event=>panel.toggle(event.currentTarget)}><ShellIcon name="panel" className="dp-toggle__icon"/></button>:null;
 return <div className="chat__top">{back}<h1 className="chat__h">{panel&&label?<button type="button" className="head-pill" aria-controls="details" aria-expanded={panel.expanded} aria-label={`${title} · ${label}`} onClick={event=>panel.toggle(event.currentTarget)}>{inside}</button>:<span className="head-pill">{inside}</span>}</h1>{sub&&<span className="chat__sub">{sub}</span>}{beside}{(corner||toggle)&&<div className="chat__end">{corner}{toggle}</div>}</div>;
}

// The head's way back (design-reference-layout: the chevron before the title): a link to the page this one sits under.
export function HeadBack({href,label}:{href:string,label:string}) {
 return <Link className="chat__back circle-btn" href={href} aria-label={label} title={label}><ShellIcon name="forward"/></Link>;
}

const tabs=[{key:'activity',label:'chatTabActivity'},{key:'tasks',label:'chatTabTasks'},{key:'files',label:'chatTabFiles'},{key:'memory',label:'chatTabMemory'},{key:'log',label:'chatTabLog'}] as const;
type Tab=(typeof tabs)[number]['key'];
const open=tabs;

// An Agent's details panel's frame: over the chat it takes the focus, and Escape gives
// it back to the title pill.
function DetailsShell({panel,label,start,children}:{panel:DetailsPanel,label:string,start:ReactNode,children:ReactNode}) {
 const {t}=useI18n(); const close=useRef<HTMLButtonElement>(null);
 const covering=panel.overlay&&panel.expanded;
 const {close:hide,returnFocus}=panel;
 const done=useCallback(()=>{hide();returnFocus();},[hide,returnFocus]);
 // "N" (app/new-chat-key) closes the details over the chat, as the reference's setView does, so the composer it focuses is
 // not left behind them.
 useEffect(()=>covering?onComposerFocus(hide):undefined,[covering,hide]);
 useEffect(()=>{
  if(!covering) return;
  close.current?.focus();
  // Settings opened from this panel's gear cover it, inert, and their Escape is theirs alone (#612); so is the Escape of
  // any open dialog, such as a file's preview opened from the panel (#1607). A dialog's own stopPropagation cannot keep
  // it from this listener: React's listener sits on the same document.
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!close.current?.closest('[inert]')&&!(event.target as Element|null)?.closest?.('dialog[open]')) done();};
  document.addEventListener('keydown',escape);
  return ()=>document.removeEventListener('keydown',escape);
 },[covering,done]);
 return <>
  {covering&&<div className="dp-scrim" onClick={done}/>}
  <aside id="details" className={`details${covering?' is-open':''}`} aria-label={label} hidden={!panel.overlay&&!panel.expanded}>
   <div className="dp-top">
    {start}
    <button ref={close} type="button" className="circle-btn" aria-label={t('chatCloseDetails')} onClick={done}><ShellIcon name="x"/></button>
   </div>
   <div className="dp-scroll">{children}</div>
  </aside>
 </>;
}

// `details` may still be on its way (the chat page streams it, decision 0042): the panel is drawn at once with the Agent,
// and what its reads give (the state, the tab's lists) takes its place when they arrive. `tab` is then the open tab.
type Details=AgentDetailsView|Promise<AgentDetailsView>;
// `suggest` puts a sentence in this Agent's chat message field (the Routines section's "Try writing", #205); it is
// missing for a reader who may not write. `chat` is the chat's own first read of its messages, which goes before the panel's
// reads (app/details-after.ts, #4510).
export function AgentDetails({panel,agent,details,tab:first,slug,chat:chatRead,suggest}:{panel:DetailsPanel,agent:DetailsAgent,details:Details,tab?:DetailsTab,slug:string,chat?:ChatRead,suggest?:(sentence:string)=>void}) {
 const {t}=useI18n(); const about=useAgentAbout(agent.id);
 const [tab,setTab]=useState<Tab>(()=>pickTab(first??(details as AgentDetailsView).tab) as Tab);
 const {overlay,open:show,close:hide}=panel; const tabBox=useRef<HTMLDivElement>(null); const {gate,drawn}=useGateAfterChat(panel.expanded,tabBox,chatRead);
 // "See it in details" under a reply in which the Agent made a Routine (#205): the panel opens on Activity, where the
 // Routines section takes the ask.
 useEffect(()=>onShowRoutines(()=>{ show(); setTab('activity'); }),[show]);
 // "Try writing" leaves the panel where it sits beside the chat, and closes it where it covers the chat. What the tabs are
 // handed stays one value while the chat draws itself again: a context that changes while a tab still streams in makes React
 // draw that tab a second time beside its streamed copy (#172, #4182).
 const now=useRef({suggest,overlay,hide});
 useEffect(()=>{ now.current={suggest,overlay,hide}; });
 const writes=!!suggest;
 const chat=useMemo(()=>({suggest:writes?(sentence:string)=>{ const {suggest:put,overlay:covers,hide:shut}=now.current; if(covers) shut(); put?.(sentence); }:undefined}),[writes]);
 // The tab that has the focus decides where an arrow goes, not the tab the last draw holds: a press that lands as the
 // tabs change still moves on from the one it was pressed on (#219).
 const move=(event:KeyEvent<HTMLDivElement>)=>{
  if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight') return;
  const from=open.findIndex(item=>`dp-tab-${item.key}`===(event.target as HTMLElement).closest('[role="tab"]')?.id);
  if(from<0) return;
  event.preventDefault();
  const step=event.key==='ArrowLeft'?-1:1;
  const next=open[(from+step+open.length)%open.length].key;
  gate.open(); setTab(next); document.getElementById(`dp-tab-${next}`)?.focus();
 };
 return <DetailsShell panel={panel} label={t('chatDetailsOf',agent.name)} start={<Link className="circle-btn" id="dp-settings" href={agentPageHref(slug,agent.id,'settings')} aria-label={t('chatAgentSettings',agent.name)} title={t('settings')}><ShellIcon name="gear"/></Link>}>
  <div className="dp-id">
   <DetailsFace agent={agent}><Later details={details} part="face" agent={agent.id}/></DetailsFace>
   <div>
    <div className="dp-id__name"><bdi>{agent.name}</bdi>{agent.main&&<span className="badge dp-id__badge">{t('mainAgent')}</span>}</div>
    <div className="dp-id__role">{about&&<><bdi>{about}</bdi>{'\u00a0'}</>}<span className="dp-id__state">{about&&'·\u00a0'}<Later details={details} part="state" agent={agent.id}/></span></div>
    {agent.made&&<MadeLine made={agent.made} where="panel"/>}
   </div>
  </div>
  <div className="segmented dp-tabs" role="tablist" aria-label={t('chatDetailsOf',agent.name)} onKeyDown={move}>{tabs.map(item=>
   <button key={item.key} type="button" role="tab" id={`dp-tab-${item.key}`} aria-selected={tab===item.key} aria-controls="dp-panel" tabIndex={tab===item.key?0:-1} onClick={()=>{ gate.open(); setTab(item.key); }}>{t(item.label)}</button>)}</div>
  <div id="dp-panel" role="tabpanel" aria-labelledby={`dp-tab-${tab}`} className="dp-sections" ref={tabBox}><DetailsChat value={chat}>{drawn&&<Later details={details} part={tab} gate={gate}/>}</DetailsChat></div>
 </DetailsShell>;
}

// One part of the details once they are read; until then an idle state and an empty tab. Kept apart (memo), so the panel
// drawn again while a part still streams in does not draw that part a second time beside its streamed copy (#172). A tab
// (`gate`) comes after the chat's own messages.
const Later=memo(function Later({details,part,agent,gate}:{details:Details,part:'face'|'state'|Tab,agent?:string,gate?:Gate}) {
 const drawn='then' in details?<Read details={details} part={part} agent={agent}/>:<Part view={details} part={part} agent={agent}/>;
 if(gate) return <Suspense fallback={null}><AfterChat gate={gate}/>{drawn}</Suspense>;
 return 'then' in details?<Suspense fallback={<Part view={{status:'idle'}} part={part} agent={agent}/>}>{drawn}</Suspense>:drawn;
});
// The head's state in words: a Run the open chat sees waiting out a provider's usage limit says so (#3194), as its face does.
function StateWords({agent,status}:{agent?:string,status:AgentFaceState}) {
 const {t}=useI18n();
 return <>{t(faceStateWords[useChatKnows(agent).run==='limited'?'limited':status])}</>;
}
const Read=({details,part,agent}:{details:Promise<AgentDetailsView>,part:'face'|'state'|Tab,agent?:string})=><Part view={use(details)} part={part} agent={agent}/>;
function Part({view,part,agent}:{view:Pick<AgentDetailsView,'status'>&Partial<AgentDetailsView>,part:'face'|'state'|Tab,agent?:string}) {
 // The details head's face (72px) and its state in words: the state the server read, then as the sidebar's poll follows
 // it (app/sidebar-live); the face thinks while a Run is open in this Conversation.
 const status=useAgentState(agent??'',view.status);
 if(part==='face') return <AgentFace agent={agent} size={72} state={status} dot live/>;
 if(part==='state') return <StateWords agent={agent} status={status}/>;
 return <>{view.tabs?.[part]}</>;
}
