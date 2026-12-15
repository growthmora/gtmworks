'use client';
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { moreSections } from '@/lib/sidebar.mjs';
import { rememberOpener } from './settings-opener';
import { opensHere } from '@/lib/opens-here';
import { PersonFace } from './person-face';
import { useSidebarView } from './sidebar-view';

// The sidebar's foot (#3418): one door into Settings. The person row (their face, name and Role) opens Settings › Your
// profile, and the gear beside it opens Settings; each remembers itself as the opener, so closing Settings brings the
// keyboard back to it (app/settings-opener.ts). Both are links, named for the keyboard and screen readers. There is no
// menu above them any more: language and theme are on Your account, Your voice is its own section, Team is in Members.

export function SidebarPerson({slug,person,name,role}:{slug:string,person:string,name:string,role:string}) {
 const {t}=useI18n();
 return <Link className="me" id="btn-me" href={`/c/${slug}/settings?section=profile`} aria-label={t('shellProfileLabel',name)} onClick={()=>rememberOpener('btn-me')}>
  <PersonFace person={person} name={name}/>
  <span className="me__text" aria-hidden="true"><span className="me__name"><bdi>{name}</bdi></span><span className="me__role">{role}</span></span>
 </Link>;
}

export function SettingsGear({slug}:{slug:string}) {
 const {t}=useI18n();
 return <Link className="circle-btn" id="btn-settings" href={`/c/${slug}/settings`} aria-label={t('settings')} title={t('settings')} onClick={()=>rememberOpener('btn-settings')}><ShellIcon name="gear"/></Link>;
}

// "More" (#3418): the Company's pages the sidebar has no entry for (lib/sidebar.mjs moreSections), shown under the row
// while it is open. Opening a page closes it, as does moving to another page any other way. A Settings section (Usage)
// remembers the page it was opened from, so closing Settings returns there with More focused (app/settings-opener.ts),
// as a sidebar entry that opens Settings does (app/sidebar-entry.tsx). Its last row opens Customize
// the sidebar (#3426), where a hidden section is shown again.
export function SidebarMore({slug}:{slug:string}) {
 const {t}=useI18n(); const pathname=usePathname();
 // Open for the page it was opened on alone: another page draws it closed.
 const [openOn,setOpenOn]=useState<string|null>(null);
 const open=openOn===pathname;
 const {customize}=useSidebarView();
 return <>
  <button type="button" className="sb-item sb-more" id="btn-more" aria-label={t('shellMoreButton')} aria-expanded={open} aria-controls="sb-more" onClick={()=>setOpenOn(open?null:pathname)}>
   <ShellIcon name="dots"/><span className="od-fill">{t('shellMore')}</span><ShellIcon name={open?'collapse':'expand'}/>
  </button>
  {open&&<ul className="sb-more__list" id="sb-more" aria-label={t('shellMoreSections')}>{moreSections.map(([path,label,icon])=><li key={path}>
   <Link className="sb-item" href={`/c/${slug}/${path}`} aria-current={pathname===`/c/${slug}/${path}`?'page':undefined} onClick={event=>{ setOpenOn(null); if(path.startsWith('settings?')&&opensHere(event,event.currentTarget)) rememberOpener('btn-more'); }}><ShellIcon name={icon}/><span className="od-fill">{t(label)}</span></Link>
  </li>)}
   <li><button type="button" className="sb-item" onClick={()=>{ setOpenOn(null); customize(document.getElementById('btn-more')); }}><ShellIcon name="sort"/><span className="od-fill">{t('sbViewCustomize')}</span></button></li>
  </ul>}
 </>;
}
