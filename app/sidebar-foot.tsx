'use client';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { rememberOpener } from './settings-return-focus';
import { PersonFace } from './person-face';

// The phone drawer's foot (#3418, #3701; design-reference-layout: drawer()), where the rail's You and Settings are on a
// computer: one door into Settings. The person row (their face, name and Role) opens Settings › Your
// profile, and the gear beside it opens Settings; each remembers itself as the opener, so closing Settings brings the
// keyboard back to it (app/settings-return-focus.ts). Both are links, named for the keyboard and screen readers. There is no
// menu above them any more: Your voice is its own section, Team is in Members.

export function SidebarPerson({slug,person,name,role}:{slug:string,person:string,name:string,role:string}) {
 const {t}=useI18n();
 return <Link className="me" id="drawer-me" href={`/c/${slug}/settings?section=profile`} aria-label={t('shellProfileLabel',name)} onClick={()=>rememberOpener('drawer-me')}>
  <PersonFace person={person} name={name}/>
  <span className="me__text" aria-hidden="true"><span className="me__name"><bdi>{name}</bdi></span><span className="me__role">{role}</span></span>
 </Link>;
}

export function SettingsGear({slug}:{slug:string}) {
 const {t}=useI18n();
 return <Link className="circle-btn" id="drawer-settings" href={`/c/${slug}/settings`} aria-label={t('settings')} title={t('settings')} onClick={()=>rememberOpener('drawer-settings')}><ShellIcon name="gear"/></Link>;
}
