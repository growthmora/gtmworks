'use client';
import { useI18n } from '@/lib/i18n-client';
import { staleRowAnswers } from '@/lib/member-refusal.mjs';
import { useSettingsRedraw } from './settings-redraw';
import { toast } from './toast';

// A refusal that means a Member's row is stale (#3465, lib/member-refusal.mjs): the Member is no longer in the team, the
// reader's Role no longer allows the change, or the row changed meanwhile. It is told in a toast that names the Member,
// as a link already used is (#3401), because the table is drawn again from the server at once: a removed Member's row
// goes, and a lowered Manager's controls with it. Any other answer is the row's own to show; this says whether it took it.
export function useStaleRow() {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 return (answer:string,name:string)=>{
  if(!(staleRowAnswers as readonly string[]).includes(answer)) return false;
  toast(t(answer,name),{icon:'alert'});
  redraw.inPlace();
  return true;
 };
}
