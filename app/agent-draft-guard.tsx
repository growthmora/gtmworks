'use client';
import { useEffect, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { opensHere } from '@/lib/opens-here';
import { holdLeave } from './settings-draft';

// Every way out of an Agent's page asks its unsaved draft first (#4130, #161): a link elsewhere keeps the page, flashes
// the bar and puts the focus on Save. The draft is empty on every tab except Settings, so its tabs and the rest of the
// page move freely while the draft differs nowhere.
export function AgentDraftGuard({children}:{children:ReactNode}) {
 const {t}=useI18n();
 useEffect(()=>{
  const hold=(event:MouseEvent)=>{
   const link=(event.target as Element|null)?.closest?.('a[href]');
   if(!(link instanceof HTMLAnchorElement)||!opensHere(event,link)) return;
   if(!holdLeave(t('settingsSaveFirst'))) return;
   event.preventDefault(); event.stopPropagation();
  };
  document.addEventListener('click',hold,true);
  return ()=>document.removeEventListener('click',hold,true);
 },[t]);
 return children;
}
