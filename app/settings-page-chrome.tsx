import type { ReactNode } from 'react';
import type { I18n } from '@/lib/i18n.mjs';
import type { SettingsSection } from '@/lib/settings-sections.mjs';
import { SettingsFrame } from './settings-page-frame';
import { SettingsNav } from './settings-nav';

// The Settings page's body (#3812; design-reference-layout: app/settings.js and app/r5-pages.js, Settings as a page): its
// section list with its search (settings-nav.tsx) and the place of the open section, around the section the server drew.
// The page's head (its title, and Read only where the reader may only look) is the frame's (app/settings-page.tsx).
// It imports no server code, so a component test renders it as the server does (#218).
export function SettingsChrome({t,slug,role,installOwner=false,section,list=false,initialFocus,children}:{t:I18n['t'],slug:string,role:string,installOwner?:boolean,section:SettingsSection,list?:boolean,initialFocus?:string,children:ReactNode}) {
 return <SettingsFrame label={t('settings')} initialFocus={initialFocus} view={list?'nav':'page'}>
  <div className="sov__body">
   <SettingsNav slug={slug} role={role} installOwner={installOwner} section={section} list={list}/>
   <div className="sov-main" id="sov-main"><div className={`sov-page sov-page--${section}`}>{children}</div></div>
  </div>
 </SettingsFrame>;
}
