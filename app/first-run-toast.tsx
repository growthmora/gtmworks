'use client';
import { useI18n } from '@/lib/i18n-client';
import { useFlagToast } from './use-flag-toast';
import { counted } from '@/lib/i18n.mjs';

// First run's answer comes back on the page the new workspace lands on, in the address (#169, #186): the toast says the
// workspace is ready and names its main Agent, then the flag leaves the address so a reload does not say it again. A
// team whose step made Invite links says how many: one, several, or none when the step was skipped (#953).
export function FirstRunToast({mode,agent,invites=0,noModel=false}:{mode:'alone'|'team',agent:string,invites?:number,noModel?:boolean}) {
 const {t}=useI18n();
 const text=mode==='team'&&invites>0?t(...counted('firstRunInvites',invites,invites,agent)):t('firstRunReady',agent);
 // With no model nothing is set yet: the chat says what is missing, and only the flag goes.
 useFlagToast(['first','invites'],noModel?'':text,mode==='alone'?'check':'team');
 return null;
}
