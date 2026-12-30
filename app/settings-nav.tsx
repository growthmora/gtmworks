'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { findGroups, leavingSections, settingsHref, type SettingsSection, type SettingsSectionEntry } from '@/lib/settings-sections.mjs';
import { keyOf } from '@/addons/plan-board/public/key-of.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { SettingsIcon } from './settings-icons';
import { GuardedSectionLink } from './settings-guard-link';
import { holdLeave } from './settings-draft';
import { FocusReturn } from './settings-page-frame';
import { clearFromList } from './settings-phone';

// A key typed here belongs to the field it is typed in: a slash in a name, a note or a search is never taken from it.
const editable = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || !!target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"], [role="searchbox"]'));

// The Settings page's section list in its groups (#612) with "Find a setting" above it (#613). The list is the Role's own
// (findGroups, built on settingsGroups; the Engine dashboard's row only for the install owner, #915), so a search shows
// a section only to someone who may open it. `/` anywhere in Settings outside a field takes the person to the search;
// Enter opens the first section found, Escape empties the search (it never leaves the page, #3812), and a section opened (from the search or any other way) starts with an empty search, whichever of the
// layer's routes (#612) draws it.
export function SettingsNav({slug,role,installOwner=false,section,list=false}:{slug:string,role:string,installOwner?:boolean,section:SettingsSection,list?:boolean}) {
 const {t}=useI18n();
 const [query,setQuery]=useState('');
 const search=useRef<HTMLInputElement>(null);
 // The phone's list is a page of its own (#3950): a marker of a section opened from it is cleared once back here.
 useEffect(()=>{ if(list) clearFromList(); },[list]);
 // A section opened starts with an empty search: the state follows the open section while it draws (React's pattern for
 // state reset by a prop), so no effect runs a second render.
 const [searchedOn,setSearchedOn]=useState(section);
 if(searchedOn!==section) { setSearchedOn(section); setQuery(''); }
 useEffect(()=>{
  const keys=(event:KeyboardEvent)=>{
   if(keyOf(event)!=='/'||event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||editable(event.target)) return;
   // Only while Settings are in front: a modal opened over them (a file's preview, the first-run question, which makes
   // the page inert) gives the key back to what is in front. A phone section's list is hidden, so its search takes no key.
   const field=search.current; if(!field||!field.getClientRects().length||field.closest('[inert], [hidden]')) return;
   const modal=document.querySelector('dialog:modal'); if(modal&&!modal.contains(field)) return;
   event.preventDefault(); field.focus(); field.select();
  };
  document.addEventListener('keydown',keys);
  return ()=>document.removeEventListener('keydown',keys);
 },[]);
 const groups=findGroups(query,role,t,installOwner);
 const found=groups.flatMap(group=>group.sections);
 const wanted=query.trim();
 const clear=()=>{ setQuery(''); search.current?.focus(); };
 // No section carries a number: Learning's left with the rule record (#929), the Agents' with the change proposals (#930).
 // A row that leaves Settings (the Company's Hermes dashboard, #869) is a plain link: the page it opens is not one of the
 // app's, so it loads in this tab as a whole page, held like every other way out while an Agent's draft differs.
 const item=([key,label,icon]:SettingsSectionEntry)=>leavingSections.has(key)
  ?<a key={key} className="sb-item sov-nav__i" id={`sov-nav-${key}`} href={settingsHref(slug,key)} onClick={event=>{ if(holdLeave(t('settingsSaveFirst'))) event.preventDefault(); }}><SettingsIcon name={icon}/><span className="od-fill">{t(label)}</span></a>
  :<GuardedSectionLink key={key} className="sb-item sov-nav__i" id={`sov-nav-${key}`} href={settingsHref(slug,key)} current={key===section} list={list}><SettingsIcon name={icon}/><span className="od-fill">{t(label)}</span></GuardedSectionLink>;
 return <div className="sov-side">
  {list&&<FocusReturn prefix="sov-nav-"/>}
  <div className="sov-find" role="search">
   <label className="tpl-search"><ShellIcon name="search"/><span className="sr-only">{t('settingsFind')}</span>
    <input ref={search} id="sov-find" type="search" autoComplete="off" spellCheck={false} aria-keyshortcuts="/" aria-controls="sov-nav" placeholder={t('settingsFind')} value={query}
     onChange={event=>setQuery(event.target.value)}
     onKeyDown={event=>{
      // A key that confirms a word an input method is composing belongs to that word.
      if(event.nativeEvent.isComposing) return;
      if(event.key==='Escape'&&query) { event.preventDefault(); event.stopPropagation(); setQuery(''); }
      else if(event.key==='Enter'&&wanted&&found[0]) { event.preventDefault(); document.getElementById(`sov-nav-${found[0][0]}`)?.click(); }
     }}/></label>
   {/* The search's own way back while it finds something; with nothing found, the empty line offers it instead. */}
   {wanted&&found.length>0&&<button type="button" className="link-btn sov-find__clear" onClick={clear}>{t('settingsFindClear')}</button>}
  </div>
  <nav className="sov-nav" id="sov-nav" aria-label={t('settingsSectionsLabel')}>
   {/* The sidebar's groups (#612): Company, Agents and Engine, each under its own name, then the pages that stand alone. */}
   {groups.map(({group:key,label,sections})=><div className={`sov-nav__g${key?'':' sov-nav__g--own'}`} key={key??'own'} role={label?'group':undefined} aria-labelledby={label?`sov-nav-l-${key}`:undefined}>
    {label&&<p className="sov-nav__l" id={`sov-nav-l-${key}`}>{t(label)}</p>}{sections.map(item)}</div>)}
   {wanted&&!found.length&&<div className="sov-find__none" role="status"><p>{t('settingsFindNone',wanted)}</p>
    <button type="button" className="link-btn" onClick={clear}>{t('settingsFindClear')}</button></div>}
  </nav>
 </div>;
}
