'use client';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { SettingsIcon } from './settings-icons';
import { forgetOpener, leaveSettings, returnFocusTo, takeReturnFocus } from './settings-return-focus';
import { holdLeave } from './settings-draft';
import { useLeave } from '@/lib/motion';

// Kept apart from the Settings page's controls (settings-page-client.tsx), which import server actions, so the frame and
// its close button alone are a client module that a component test can render.

// Closing the Settings page, as its close button and Escape do: a draft that differs keeps the page (the bar flashes and Save
// takes the focus); otherwise the Settings page leaves with the dialog's exit and only then returns to the page it was opened
// from (#130; design-reference: sovClose). The Settings page stays mounted from one section to the next, so moving between
// them plays neither its entrance nor its leave.
const CloseSettings=createContext<()=>void>(()=>{});

// How many overlays are drawn right now. Settings opened over the workspace and Settings opened at its own address are
// two places of the same Settings page (app/c/[slug]/@settings): moving from one to the other draws the new one while the old
// one is still there, and the new one then neither enters again nor takes the focus from where it was.
let drawn=0;
let lastFocus:string|undefined;

// The workspace the Settings page opens over (app/shell.tsx): out of reach while Settings are open, so the keyboard
// and a screen reader stay in the dialog, and back as it was once they close (#612).
function useWorkspaceInert() {
 // A layout effect, so the workspace is back in reach before a page drawn in the same change takes the focus.
 useLayoutEffect(()=>{
  const workspace=[...document.querySelectorAll<HTMLElement>('[data-workspace]')].filter(node=>!node.hasAttribute('inert'));
  for(const node of workspace) node.setAttribute('inert','');
  return ()=>{ for(const node of workspace) node.removeAttribute('inert'); };
 },[]);
}

// Once the Settings page is gone, the element it was opened from takes the focus back (the account menu's button, an Agent's
// gear), when the page it returned to holds it; a page drawn later takes it itself (takeReturnFocus). An opener Close did
// not use up (Settings left by Back or a link) goes with the Settings page. Checked a frame later, so moving from one place of
// the Settings page to the other, which draws the new one before the old one goes, keeps it.
function giveFocusBack() {
 requestAnimationFrame(()=>{
  if(drawn>0) return;
  forgetOpener();
  const id=takeReturnFocus(stored=>!!document.getElementById(stored)); const opener=id?document.getElementById(id):null;
  if(!opener) return;
  // On a phone the account button sits in the closed navigation drawer: the button that opens the drawer takes it.
  const shown=opener.checkVisibility({visibilityProperty:true})?opener:document.querySelector<HTMLElement>('.mobile-menu');
  shown?.focus({preventScroll:true});
 });
}

const modalOpen=()=>{ try { return document.querySelector('dialog:modal')!==null; } catch { return document.querySelector('dialog[open]')!==null; } };
// The Settings page (reference: dialog#sov): it holds the keyboard's first stop and closes on Escape.
export function SettingsFrame({slug,initialFocus,children}:{slug:string,initialFocus?:string,children:ReactNode}) {
 const router=useRouter();
 const {t}=useI18n();
 const box=useRef<HTMLDivElement>(null);
 const leaving=useLeave();
 const {close:leaveThen}=leaving;
 // The page behind keeps its scroll: closing returns to it as it was left.
 const close=useCallback(()=>{ if(!holdLeave(t('settingsSaveFirst'))) leaveThen(()=>router.push(leaveSettings(slug),{scroll:false})); },[leaveThen,router,slug,t]);
 const [continued]=useState(()=>drawn>0);
 const keepFocus=useRef(continued);
 useLayoutEffect(()=>{ const frame=box.current; drawn++; return ()=>{ drawn--; lastFocus=frame?.contains(document.activeElement)?document.activeElement?.id||undefined:undefined; giveFocusBack(); }; },[]);
 useWorkspaceInert();
 // Opening moves focus into the Settings page: to the element the page names (an Agent's page: its Settings tab, as the
 // reference's openSov and sov-agent do, also when a row of the list opens it), else the dialog itself, so Tab starts at
 // its close button and section list. Focus already inside (a list row taking it back) stays.
 // A field a lazy section draws a moment later is waited for, briefly,
 // and focused once it is there.
 useEffect(()=>{
  // The same Settings page drawn again for the next address keeps the focus on the control that had it.
  // Once only: the next page the Settings page draws focuses as it always does.
  const kept=keepFocus.current&&lastFocus?document.getElementById(lastFocus):null;
  keepFocus.current=false;
  // A fragment the address opens at (the search box opens an Agent's Tools and skills group this way) keeps the focus:
  // Next focuses it while it scrolls, and the page's own focus target is the fallback when there is no such fragment.
  const hash=window.location.hash;
  let fragment:HTMLElement|null=null;
  try { const id=hash.length>1?decodeURIComponent(hash.slice(1)):''; fragment=id&&box.current?box.current.querySelector<HTMLElement>(`#${CSS.escape(id)}`):null; } catch { /* a fragment that does not decode is no target */ }
  if(fragment) { fragment.focus({preventScroll:true}); if(document.activeElement===fragment) return; }
  if(kept&&box.current?.contains(kept)) { kept.focus({preventScroll:true}); return; }
  const named=initialFocus&&document.getElementById(initialFocus);
  if(named) { named.focus({preventScroll:true}); return; }
  if(!box.current?.contains(document.activeElement)) box.current?.focus({preventScroll:true});
  if(!initialFocus||!box.current) return;
  // A person who has moved into another field meanwhile keeps it: the wait ends, and the focus stays where they put it.
  const frame=box.current;
  const watch=new MutationObserver(()=>{
   const active=document.activeElement;
   if(active&&active!==frame&&active!==document.body&&frame.contains(active)) { watch.disconnect(); return; }
   const late=document.getElementById(initialFocus); if(late) { watch.disconnect(); late.focus(); late.scrollIntoView({block:'center'}); }
  });
  watch.observe(box.current,{childList:true,subtree:true});
  const stop=setTimeout(()=>watch.disconnect(),3000);
  return ()=>{ watch.disconnect(); clearTimeout(stop); };
 },[initialFocus]);
 useEffect(()=>{
  const keys=(event:globalThis.KeyboardEvent)=>{
   // An Escape that ends a word an input method is composing is that word's, not a close.
   if(event.key!=='Escape'||event.defaultPrevented||event.isComposing) return;
   // A modal dialog open over Settings (Add an account, a question before Remove) takes its own Escape, wherever the focus
   // fell inside it (a step drawn in the place of the button pressed leaves it on the page).
   if(modalOpen()) return;
   close();
  };
  document.addEventListener('keydown',keys);
  return ()=>document.removeEventListener('keydown',keys);
 },[close]);
 // While it leaves nothing in it can be pressed (a section link would move the page the leave is about to leave); once the
 // leave has run it is taken out, so the page behind shows while the address moves back to it.
 return <CloseSettings.Provider value={close}><div className="gw sov-root" hidden={leaving.gone}><div ref={box} className={`sov${leaving.closing?' is-closing':''}${continued?' is-continued':''}`} inert={leaving.closing||undefined} role="dialog" aria-modal="true" aria-labelledby="sov-title" tabIndex={-1}>{children}</div></div></CloseSettings.Provider>;
}

export function CloseButton() {
 const {t}=useI18n(); const close=useContext(CloseSettings);
 return <button type="button" className="circle-btn" id="sov-close" aria-label={t('settingsCloseLabel')} title={t('settingsCloseTitle')} onClick={close}><SettingsIcon name="x"/></button>;
}

// From an Agent's page back to the Agents list, where that Agent's row takes the focus (reference: sov-agent-back and
// "Back" in The job). A draft that differs keeps the page, as every way out does.
export function BackLink({slug,agent,id,className,children}:{slug:string,agent:string,id?:string,className:string,children:ReactNode}) {
 const {t}=useI18n();
 return <Link className={className} id={id} href={settingsHref(slug,'agents')} replace onClick={event=>{ if(holdLeave(t('settingsSaveFirst'))) { event.preventDefault(); return; } returnFocusTo(`sov-ag-${agent}`); }}>{children}</Link>;
}

// From a Skill's page back to Learning, where the learned Skill's own link takes the focus (reference: sov-skill-back,
// design-reference/app.js 7585). The skill page's own Back is the first stop when it opens (SettingsFrame).
export function SkillBack({slug,agent,skill}:{slug:string,agent:string,skill:string}) {
 const {t}=useI18n();
 return <Link className="link-btn sov-back" id="sov-skill-back" href={settingsHref(slug,'learning')} replace onClick={()=>returnFocusTo(`ln-see-${agent}:${skill}`)}><SettingsIcon name="back"/><span>{t('settingsLearning')}</span></Link>;
}

// Drawn in a list: gives the focus back to the row whose page was just left, when that row is on this page.
export function FocusReturn({prefix='sov-ag-'}:{prefix?:string}={}) {
 useEffect(()=>{ const id=takeReturnFocus(stored=>stored.startsWith(prefix)); return id?focusWhenDrawn(id):undefined; },[prefix]);
 return null;
}

// Focuses the element with this id now, or once it is drawn: a part the Engine backs draws its rows when its read lands
// (#898, ADR 0030). The wait ends after `within` ms, or as soon as the person moves into a field of their own.
function focusWhenDrawn(id:string,{within=15000,center=false}:{within?:number,center?:boolean}={}) {
 const focus=()=>{ const element=document.getElementById(id); if(!element) return false; element.focus(); if(center) element.scrollIntoView({block:'center'}); return true; };
 if(focus()) return ()=>{};
 // Entering a field ends the wait for good, even when the person then moves on to a button.
 const entered=(event:FocusEvent)=>{ if(event.target instanceof HTMLElement&&/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) stop(); };
 const watch=new MutationObserver(()=>{ if(focus()) stop(); });
 const timer=setTimeout(()=>stop(),within);
 const stop=()=>{ watch.disconnect(); clearTimeout(timer); document.removeEventListener('focusin',entered); };
 document.addEventListener('focusin',entered);
 watch.observe(document.body,{childList:true,subtree:true});
 return stop;
}
