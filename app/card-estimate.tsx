'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { boardQuery } from './board-read';

// A rough guess of a Task's work (#4908; Hermes Desktop's estimate): asked only by its button, since it costs a model's
// answer, of the title and description typed in New task or of a Task by its id. The guess, or that none came, is said
// where it was asked. A guess is of the words it was asked with: `about` changed, it is gone.
type Guess={tokens:number|null,size:'S'|'M'|'L'|null,why:string|null};
const sizes={S:'estimateSmall',M:'estimateMedium',L:'estimateLarge'} as const;
export function useEstimate(company:string,about:{card:string}|{title:string,description:string}) {
 const {t,locale}=useI18n(); const key=JSON.stringify(about);
 const [answer,setAnswer]=useState<{key:string,guess?:Guess,failed?:true}|null>(null); const [asking,setAsking]=useState(false);
 async function ask() {
  if(asking) return;
  setAsking(true); setAnswer(null);
  let guess:Guess|null=null;
  try {
   const response=await fetch(`/api/board/card/estimate?${boardQuery(company)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,...about})});
   const sent=await response.json().catch(()=>null) as Guess&{declined?:true}|null;
   if(response.ok&&sent&&!sent.declined) guess=sent;
  } catch { /* said below */ }
  setAsking(false); setAnswer(guess?{key,guess}:{key,failed:true});
 }
 const now=answer?.key===key?answer:null; const guess=now?.guess;
 const parts=guess?[guess.size?t(sizes[guess.size]):'',guess.tokens?t('estimateTokens',new Intl.NumberFormat(locale,{notation:'compact',maximumSignificantDigits:2}).format(guess.tokens)):''].filter(Boolean).join(', '):'';
 return {ask,asking,failed:!!now?.failed,said:guess?t('estimateSaid',parts):now?.failed?t('estimateFailed'):'',why:guess?.why??''};
}
/** What an estimate said, in place: its one line of why sits in the tooltip. */
export const EstimateSaid=({estimate}:{estimate:ReturnType<typeof useEstimate>})=><p className={`est-said${estimate.failed?' is-bad':''}`} role="status" title={estimate.why||undefined}>{estimate.asking?null:estimate.said}</p>;
