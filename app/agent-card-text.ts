'use client';
// The made Agent's card's own words (lib/messages/agent-card.*.json, kept out of the bundle every route loads).
import enText from '@/lib/messages/agent-card.en.json';
import arText from '@/lib/messages/agent-card.ar.json';
import { useI18n } from '@/lib/i18n-client';

export function useCardText() {
 const {language}=useI18n(); const own:Record<string,string>=language==='ar'?arText:enText;
 const c=(key:string,...values:unknown[])=>own[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)] ?? ''));
 return {c};
}
