'use client';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { useCompanyApps } from './company-apps-read';
import { useAppsReader, useAppsSheet } from './apps-sheet-open';
import { appsTally } from '@/lib/app-catalogue.mjs';
import type { ComposerPlace } from './conversation-composer';

// design-reference: plusMenuHTML's open-apps item and the open-apps case (#202): the menu closes first and the apps
// sheet (app/apps-sheet.tsx) opens over the page with this composer's "+" as its opener, so the address and the
// message being written stay. "N connected" is the count the sidebar's Connect apps shows, once the apps are read; the
// Owner, who alone may connect, is first told what it is for. Apps waiting for a sign-in or needing attention are told
// after it, never counted in it (#1362); while an app is still being checked it names no number (#2513). `agent`: the
// Agent whose chat the composer writes to, so the sheet opens for it and a connection begun there is ticked for it (#2704).
export default function ConnectApps({place,agent,close,opener}:{place:ComposerPlace,agent?:string,close:()=>void,opener:()=>HTMLElement|null}) {
 const {t}=useI18n(); const apps=useCompanyApps(useAppsReader(place.company),{tests:false}); const open=useAppsSheet();
 const tally=apps&&appsTally(apps);
 const sub=[place.owner&&t('plusConnectTool'),tally&&tally.checking===0&&t('plusConnected',tally.connected),tally&&tally.waiting>0&&t('plusWaiting',tally.waiting),tally&&tally.attention>0&&t('plusAttention',tally.attention)].filter(Boolean).join(' · ');
 return <button type="button" className="menu__item" role="menuitem" aria-haspopup="dialog" onClick={()=>{ close(); open?.(opener(),undefined,agent); }}>
  <ShellIcon name="plug"/><span className="menu__t">{t('shellConnectApps')}{sub&&<span className="menu__d">{sub}</span>}</span></button>;
}
