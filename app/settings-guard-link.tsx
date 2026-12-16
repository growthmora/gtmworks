'use client';
import type { ReactNode } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { opensHere } from '@/lib/opens-here';
import { holdLeave } from './settings-draft';
import { useSettingsRedraw } from './settings-redraw';

// A section of the settings overlay, opened from its list (#161). Pressed while an Agent's draft differs it keeps the
// page, as every way out does (design-reference: sovGo and sovDirty), and gives the save bar its nudge. Pressed after a
// change was read afresh at Settings' address, the move is that read's own (app/settings-redraw.ts, #3529); a press that
// opens another tab or window is the browser's.
export function GuardedSectionLink({id,href,current,className,children}:{id:string,href:string,current:boolean,className:string,children:ReactNode}) {
 const {t}=useI18n();
 const {move}=useSettingsRedraw();
 return <Link replace className={className} id={id} href={href} aria-current={current?'page':undefined}
  onClick={event=>{
   if(holdLeave(t('settingsSaveFirst'))) event.preventDefault();
   else if(opensHere(event,event.currentTarget)&&move(href)) event.preventDefault();
  }}>{children}</Link>;
}
