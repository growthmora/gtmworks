'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { opensHere } from '@/lib/opens-here';
import { settingsHref, type SettingsSection } from '@/lib/settings-sections.mjs';
import { SettingsIcon } from './settings-icons';
import { returnFocusTo, takeReturnFocus } from './settings-return-focus';
import { holdLeave } from './settings-draft';
import { useSettingsRedraw } from './settings-redraw';
import { clearFromList, tookFromList } from './settings-phone';

// Kept apart from the Settings page's controls (settings-page-client.tsx), which import server actions, so the frame
// alone is a client module that a component test can render.

// Settings, a page of the Company's frame (#3812; design-reference-layout: app/r5-pages.js, Settings as a page): the rail,
// the top bar and every other part of the frame stay in reach while it shows, and it is named "Settings" as the page's
// main landmark. Escape never leaves it (the reference's page steps back inside, never out): the search empties its own
// field (settings-nav.tsx), and a dialog opened over it takes its own.
// A link out of it (the rail, the top bar, the account menu) asks the Agent's draft first, as every way out of Settings
// does: while a change is unsaved the page stays and Save takes the focus (app/settings-draft.ts).
export function SettingsFrame({label,initialFocus,view='page',children}:{label:string,initialFocus?:string,view?:'nav'|'page',children:ReactNode}) {
 const {t}=useI18n();
 const box=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const hold=(event:MouseEvent)=>{
   const link=(event.target as Element|null)?.closest?.('a[href]');
   if(!(link instanceof HTMLAnchorElement)||box.current?.contains(link)||!opensHere(event,link)) return;
   if(!holdLeave(t('settingsSaveFirst'))) return;
   event.preventDefault(); event.stopPropagation();
  };
  // In the capture, so the press is held before the link's own handler moves the page.
  document.addEventListener('click',hold,true);
  return ()=>document.removeEventListener('click',hold,true);
 },[t]);
 // A fragment the address opens at (the search box opens an Agent's Tools and skills group this way) takes the focus,
 // else the element the page names (an Agent's page: its Settings tab, as the reference's sov-agent does, also when a row
 // of the list opens it). A field a lazy section draws a moment later is waited for, briefly, and focused once it is
 // there, unless the person has moved into another field meanwhile.
 useEffect(()=>{
  const hash=window.location.hash;
  let fragment:HTMLElement|null=null;
  try { const id=hash.length>1?decodeURIComponent(hash.slice(1)):''; fragment=id&&box.current?box.current.querySelector<HTMLElement>(`#${CSS.escape(id)}`):null; } catch { /* a fragment that does not decode is no target */ }
  if(fragment) { fragment.focus({preventScroll:true}); fragment.scrollIntoView?.({block:'center'}); if(document.activeElement===fragment) return; }
  if(!initialFocus||!box.current) return;
  const named=document.getElementById(initialFocus);
  if(named) { named.focus({preventScroll:true}); return; }
  const frame=box.current;
  const watch=new MutationObserver(()=>{
   const active=document.activeElement;
   if(active&&active!==document.body&&frame.contains(active)) { watch.disconnect(); return; }
   const late=document.getElementById(initialFocus); if(late) { watch.disconnect(); late.focus(); late.scrollIntoView({block:'center'}); }
  });
  watch.observe(frame,{childList:true,subtree:true});
  const stop=setTimeout(()=>watch.disconnect(),3000);
  return ()=>{ watch.disconnect(); clearTimeout(stop); };
 },[initialFocus]);
 return <main className="gw content sov-root" aria-label={label}><div ref={box} className="sov" data-view={view}>{children}</div></main>;
}

// On a phone Settings has one head row with Back, as the reference's page head (#3950): from a section it goes to the
// list, with the focus on that section's link; from the list it leaves Settings. An unsaved draft holds it first.
export function SettingsBack({slug,section,list}:{slug:string;section:SettingsSection;list:boolean}) {
 const {t}=useI18n(); const router=useRouter(); const redraw=useSettingsRedraw();
 const listHref=`/c/${slug}/settings`;
 if(list) return <button type="button" id="sov-phone-back" className="circle-btn frame-back" aria-label={t('topBack')}
  onClick={()=>{ if(holdLeave(t('settingsSaveFirst'))) return; clearFromList(); router.back(); }}><SettingsIcon name="back"/></button>;
 return <Link id="sov-phone-back" className="circle-btn frame-back" href={listHref} aria-label={t('settingsAllSections')}
  onClick={event=>{
   if(holdLeave(t('settingsSaveFirst'))) { event.preventDefault(); return; }
   if(!opensHere(event,event.currentTarget)) return;
   event.preventDefault();
   returnFocusTo(`sov-nav-${section}`);
   if(tookFromList(`${location.pathname}${location.search}`)) router.back();
   else redraw.to(listHref);
  }}><SettingsIcon name="back"/></Link>;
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
