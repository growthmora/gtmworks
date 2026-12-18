'use client';
import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { SearchBoxButton } from './command-search';
import { useShellFrame } from './frame';
import { useShellPlace } from './shell-place';

// The top bar (#3701; design-reference-layout/system/shell.js topbar()): the wordmark, the press that folds the side
// panel, Back and Forward, the one search box (⌘K, app/command-search), and Lead's dock (⌘J). It is the desktop's: a
// phone's page head holds search and Lead (app/frame PhoneTop). A page with no side panel (the Agents page, Numbers…) has
// no fold button. `viewer`: a Viewer's Lead button opens the dock to read (CRITIQUE Fix 8, ROUND 10). A Company with no
// Agent yet has the bar without Lead's button: there is nobody to ask.
const noPanel=new Set<string>([]);
export function ShellTop({lead,viewer,face}:{lead?:string,viewer:boolean,face?:ReactNode}) {
 const {t}=useI18n(); const router=useRouter(); const place=useShellPlace();
 const {panel,togglePanel,dock,setDock}=useShellFrame();
 return <header className="shell-top">
  <span className="shell-word">{t('shellWordmark')}</span>
  {!noPanel.has(place.section)&&<button type="button" className="top-btn" aria-pressed={panel} aria-label={t(panel?'panelHide':'panelShow')} title={t(panel?'panelHide':'panelShow')} onClick={togglePanel}><ShellIcon name="panel"/></button>}
  <button type="button" className="top-btn" aria-label={t('topBack')} title={t('topBack')} onClick={()=>router.back()}><ShellIcon name="arrow"/></button>
  <button type="button" className="top-btn" aria-label={t('topForward')} title={t('topForward')} onClick={()=>router.forward()}><ShellIcon name="arrowLtr"/></button>
  <div className="top-mid"><SearchBoxButton/></div>
  <div className="top-end">
   {lead&&<button type="button" className="top-lead" aria-pressed={dock} aria-keyshortcuts="Control+J Meta+J" aria-label={t(viewer?'dockOpenRead':'dockOpen',lead)} onClick={()=>setDock(!dock)}>{face}<span>{viewer?lead:t('askLead',lead)}</span><kbd className="kbd" aria-hidden="true">{t('askLeadKey')}</kbd></button>}
  </div>
 </header>;
}
