'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { dockFrameName } from '@/lib/early-frame';
import { useShellFrame } from './frame';
import { useShellPlace } from './shell-place';

// Lead's dock (#3701; design-reference-layout/system/shell.js dock(), CRITIQUE Fix 8): the main Agent beside any page,
// opened by the top bar's Lead button or ⌘J, so a person asks without leaving their work. It holds the real chat, drawn
// by its own page in a frame named for the dock (lib/early-frame: that page shows the chat alone): Private is a new
// private chat with Lead, which becomes the person's own Conversation once they send, and Team is Lead's Team chat, which
// everyone who works with Lead reads. Nothing of either is kept here: the chats are the Engine's, as on their pages.
// A Company Viewer writes in neither (GLOSSARY: Viewer): the dock opens on Team, Private is not offered, and its foot
// says why the chat is read-only. "Open as a full chat" opens the page the dock shows, in the window.
export type DockMode='private'|'team';
export function LeadDock({slug,lead,name,viewer,face}:{slug:string,lead:string,name:string,viewer:boolean,face:ReactNode}) {
 const {t}=useI18n(); const router=useRouter(); const place=useShellPlace();
 const {setDock}=useShellFrame();
 const [mode,setMode]=useState<DockMode>(viewer?'team':'private');
 const shown:DockMode=viewer?'team':mode;
 const frame=useRef<HTMLIFrameElement>(null); const box=useRef<HTMLElement>(null);
 const src=shown==='team'?`/c/${slug}/team/${lead}`:`/c/${slug}/chat/${lead}`;
 // Opened, the keyboard goes to the dock; Escape inside it closes it.
 useEffect(()=>{ box.current?.focus(); },[]);
 const full=()=>{
  // The page the frame shows now: a new chat that became its Conversation opens as that Conversation.
  let at=src; try { const there=frame.current?.contentWindow?.location; if(there&&there.pathname.startsWith(`/c/${slug}/`)) at=`${there.pathname}${there.search}`; } catch { /* the frame left the app: its first page */ }
  setDock(false); router.push(at);
 };
 return <aside ref={box} className="lead-dock" tabIndex={-1} aria-label={t('dockLabel',name)} data-section={place.section} onKeyDown={event=>{ if(event.key==='Escape') { event.stopPropagation(); setDock(false); } }}>
  <div className="dock-head">
   {face}<span className="dock-who"><span className="dock-name">{name}</span></span>
   <div className="dock-seg" role="group" aria-label={t('dockWhoReads')}>
    {!viewer&&<button type="button" aria-pressed={shown==='private'} title={t('dockPrivateTitle',name)} onClick={()=>setMode('private')}>{t('dockPrivate')}</button>}
    <button type="button" aria-pressed={shown==='team'} title={t('dockTeamTitle',name)} onClick={()=>setMode('team')}>{t('dockTeam')}</button>
   </div>
   <button type="button" className="top-btn" aria-label={t('dockFull')} title={t('dockFull')} onClick={full}><ShellIcon name="open"/></button>
   <button type="button" className="top-btn" aria-label={t('dockClose',name)} title={t('dockClose',name)} onClick={()=>setDock(false)}><ShellIcon name="x"/></button>
  </div>
  <iframe ref={frame} key={shown} className="dock-frame" name={dockFrameName} src={src} title={t(shown==='team'?'dockTeamFrame':'dockPrivateFrame',name)}/>
  <p className="dock-foot" role="note">{viewer?t('dockViewer'):shown==='team'?t('dockTeamFoot',name):t('dockPrivateFoot',name)}</p>
 </aside>;
}
