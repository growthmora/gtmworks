'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { takenBeside } from '@/app/beside-store';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { dockFrameName } from '@/lib/early-frame';
import { passAppKeys } from '@/lib/frame-keys';
import { useShellFrame } from './frame';
import { PanelEdge } from './panel-edge';
import { useShellPlace } from './shell-place';

// Lead's dock (#3701; design-reference-layout/system/shell.js dock(), CRITIQUE Fix 8): the main Agent beside any page,
// opened by the top bar's Lead button or ⌘J, so a person asks without leaving their work. It holds the real chat, drawn
// by its own page in a frame named for the dock (lib/early-frame: that page shows the chat alone): Private is a new
// private chat with Lead, which becomes the person's own Conversation once they send, and Team is Lead's Team chat, which
// everyone who works with Lead reads. Nothing of either is kept here: the chats are the Engine's, as on their pages.
// A Company Viewer writes in neither (GLOSSARY: Viewer): the dock opens on Team, Private is not offered, and its foot
// says why the chat is read-only. "Open as a full chat" opens the page the dock shows, in the window. On a phone the dock
// is the shell's one overlay (app/frame Overlay, ADR 0075): it covers the screen as a modal dialog with its one head, and
// its note sits under that head, above the chat and its composer (app/shell/frame.css).
export type DockMode='private'|'team';
// What Escape belongs to before the dock: an open dialog or menu, the dock itself aside (a modal dialog on a phone).
const escapeKeepers='[aria-modal="true"]:not(.lead-dock),dialog[open],[role="menu"]:not([hidden])';
// How long the keyboard waits for the chat's message box, in milliseconds: a chat that cannot be read has none.
const boxWait=15_000;
/**
 * The keyboard between the page and the dock's chat, until the answer is called. Escape closes the dock from anywhere, the
 * chat in its frame included, once whatever the key belongs to there let it pass: an open dialog or menu keeps it.
 * `writes`: while the dock itself has the focus, as it opens, the cursor goes to the chat's message box as that is drawn, as
 * the approved design has it (#5205). A letter typed before then is the message's, never the page's key ("N" leaves it for a
 * new chat): it is kept and put in the box with the cursor. Whoever has gone elsewhere meanwhile keeps the focus there.
 */
function keepKeyboard(dock:HTMLElement,frame:HTMLIFrameElement,writes:boolean,close:()=>void) {
 const off=new AbortController(), known=new WeakSet<Document>(); let typed='', until=performance.now()+boxWait, next=0;
 const watch=(view:Window)=>view.addEventListener('keydown',event=>{ if(event.key==='Escape'&&!event.isComposing&&!event.defaultPrevented&&!view.document.querySelector(escapeKeepers)) close(); },{signal:off.signal});
 // The page the frame shows now, once each. Its own search and dock would open inside this one, so those keys are passed on.
 const inside=()=>{ try { const view=frame.contentWindow; if(view&&!known.has(view.document)) { known.add(view.document); watch(view); passAppKeys(view,['KeyJ','KeyK'],off.signal); } } catch { /* the frame left the app */ } };
 const toBox=()=>{
  cancelAnimationFrame(next);
  if(document.activeElement!==dock) { typed=''; return; }
  const page=frame.contentDocument, field=page?.querySelector<HTMLTextAreaElement>('textarea.composer__input');
  if(!page||!field||field.readOnly||!field.getClientRects().length) { if(performance.now()<until) next=requestAnimationFrame(toBox); return; }
  inside(); const words=typed; typed='';
  field.focus({preventScroll:true}); field.setSelectionRange(field.value.length,field.value.length);
  if(words) page.execCommand('insertText',false,words);
 };
 watch(window); frame.addEventListener('load',inside,{signal:off.signal}); inside();
 if(writes) {
  dock.addEventListener('keydown',event=>{
   if(event.target!==dock||event.key.length!==1||event.ctrlKey||event.metaKey||event.altKey) return;
   event.preventDefault(); typed+=event.key; until=performance.now()+boxWait; toBox();
  },{signal:off.signal});
  toBox();
 }
 return ()=>{ off.abort(); cancelAnimationFrame(next); };
}
export function LeadDock({slug,lead,name,viewer,face}:{slug:string,lead:string,name:string,viewer:boolean,face:ReactNode}) {
 const {t}=useI18n(); const router=useRouter(); const place=useShellPlace();
 const {setDock,covers}=useShellFrame();
 const [mode,setMode]=useState<DockMode>(viewer?'team':'private');
 const shown:DockMode=viewer?'team':mode;
 const frame=useRef<HTMLIFrameElement>(null); const box=useRef<HTMLElement>(null);
 const src=shown==='team'?`/c/${slug}/team/${lead}`:`/c/${slug}/chat/${lead}`;
 // Opened, the keyboard goes to the dock, and on a computer on to its chat's message box. On a phone the box waits for the
 // finger, whose keyboard would cover the chat; a Viewer has none. Closed, it goes back where it was, unless it is elsewhere by then.
 const writes=!viewer&&!covers;
 useEffect(()=>{
  const from=document.activeElement; box.current?.focus();
  return ()=>{ if(document.activeElement===document.body&&from instanceof HTMLElement) from.focus({preventScroll:true}); };
 },[]);
 useEffect(()=>box.current&&frame.current?keepKeyboard(box.current,frame.current,writes,()=>setDock(false)):undefined,[setDock,shown,writes]);
 // The other chat takes the cursor as the first one did.
 const pick=(next:DockMode)=>{ if(next===shown) return; setMode(next); if(writes) box.current?.focus({preventScroll:true}); };
 const full=()=>{
  // The page the frame shows now: a new chat that became its Conversation opens as that Conversation.
  let at=src; try { const there=frame.current?.contentWindow?.location; if(there&&there.pathname.startsWith(`/c/${slug}/`)) at=`${there.pathname}${there.search}`; } catch { /* the frame left the app: its first page */ }
  setDock(false,true); if(!takenBeside(at)) router.push(at);
 };
 return <aside ref={box} id="lead-dock" className="lead-dock" tabIndex={-1} aria-label={t('dockLabel',name)} role={covers?'dialog':undefined} aria-modal={covers||undefined} data-section={place.section}>
  <div className="dock-head">
   {face}<span className="dock-who"><span className="dock-name">{name}</span></span>
   <div className="dock-seg" role="group" aria-label={t('dockWhoReads')}>
    {!viewer&&<button type="button" aria-pressed={shown==='private'} title={t('dockPrivateTitle',name)} onClick={()=>pick('private')}>{t('dockPrivate')}</button>}
    <button type="button" aria-pressed={shown==='team'} title={t('dockTeamTitle',name)} onClick={()=>pick('team')}>{t('dockTeam')}</button>
   </div>
   <button type="button" className="top-btn" aria-label={t('dockFull')} title={t('dockFull')} onClick={full}><ShellIcon name="open"/></button>
   <button type="button" className="top-btn" aria-label={t('dockClose',name)} title={t('dockClose',name)} onClick={()=>setDock(false)}><ShellIcon name="x"/></button>
  </div>
  <iframe ref={frame} key={shown} className="dock-frame" name={dockFrameName} src={src} title={t(shown==='team'?'dockTeamFrame':'dockPrivateFrame',name)}/>
  {/* A Viewer's own chat says that they only read. */}
  {!viewer&&<p className="dock-foot" role="note">{t(shown==='team'?'dockTeamFoot':'dockPrivateFoot',name)}</p>}
  <PanelEdge part="dock" controls="lead-dock"/>
 </aside>;
}
