'use client';
import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { SearchBoxButton, useMac } from './command-search';
import { useNarrow, useShellFrame } from './frame';
import { useShellDetails } from './details-panel';
import { ShellBell } from './shell-bell';
import { ScreenNotesButton } from './screen-notes';

// The top bar (#3701; design-reference-layout/system/shell.js topbar()): the wordmark, the press that folds the side
// panel, Back and Forward, the one search box (⌘K, app/command-search), and Lead's dock (⌘J). It is the desktop's: a
// phone's page head holds search and Lead (app/frame PhoneTop). `viewer`: a Viewer's Lead button opens the dock to read (CRITIQUE Fix 8, ROUND 10). A Company with no
// Agent yet has the bar without Lead's button: there is nobody to ask. `bell`: the Company's Plan board path while it has the
// Plan board on, whose notifications the bell holds (app/shell-bell, #3706); `alertsOf`: the Company's id for an Administrator,
// who is told there of what stopped its Agents (#4438); `mentionsOf`: the Company's id for every Member, whose mentions in its
// Team chats it holds (#5084). Beside a chat the bar ends with the button that shows and hides the
// Agent's details (#4548), the mirror of the side panel's: always the last one, so it stands in one place whether the panel is
// open or not. Drawn on every chat's page; the stylesheet shows it where the chat has details (app/shell/frame.css).
export function ShellTop({slug,lead,viewer,face,bell,alertsOf,mentionsOf}:{slug:string,lead?:string,viewer:boolean,face?:ReactNode,bell?:string,alertsOf?:string,mentionsOf?:string}) {
 const {t}=useI18n(); const router=useRouter(); const mac=useMac(); const narrow=useNarrow();
 const {panel,foldable,togglePanel,dock,setDock}=useShellFrame(); const {panel:details,onChat,detailsOf}=useShellDetails();
 return <header className="shell-top">
  <span className="shell-word">{t('shellWordmark')}</span>
  {foldable&&<button type="button" className="top-btn" aria-pressed={panel} aria-label={t(panel?'panelHide':'panelShow')} title={t(panel?'panelHide':'panelShow')} onClick={togglePanel}><ShellIcon name="panel"/></button>}
  <button type="button" className="top-btn" aria-label={t('topBack')} title={t('topBack')} onClick={()=>router.back()}><ShellIcon name="arrow"/></button>
  <button type="button" className="top-btn" aria-label={t('topForward')} title={t('topForward')} onClick={()=>router.forward()}><ShellIcon name="arrowLtr"/></button>
  <div className="top-mid"><SearchBoxButton/></div>
  <div className="top-end">
   {lead&&<button type="button" className="top-lead" aria-pressed={dock} aria-keyshortcuts="Control+J Meta+J" aria-label={t(viewer?'dockOpenRead':'dockOpen',lead)} onClick={()=>setDock(!dock)}>{face}<span className="top-lead__t" title={lead}>{viewer?lead:t('askLead',lead)}</span><kbd className="kbd" aria-hidden="true">{t(mac?'askLeadKeyMac':'askLeadKey')}</kbd></button>}
   <div className="top-notes"><ScreenNotesButton/></div>
   {(bell||alertsOf||mentionsOf)&&!narrow&&<div className="top-bell"><ShellBell slug={slug} plan={bell} alertsOf={alertsOf} mentionsOf={mentionsOf}/></div>}
   {onChat&&<button type="button" className="top-btn top-details" id="btn-details" aria-pressed={details.expanded} data-no-details={!detailsOf||undefined} data-covering={(details.overlay&&details.expanded)||undefined} aria-controls="details" aria-label={t(details.expanded?'chatDetailsHide':'chatDetailsShow')} title={t(details.expanded?'chatDetailsHide':'chatDetailsShow')} onClick={event=>details.toggle(event.currentTarget)}><ShellIcon name="panel"/></button>}
  </div>
 </header>;
}
