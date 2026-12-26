'use client';
import { readOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';
import { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { useAppsReader } from '@/app/apps-sheet-open';
import { ShellIcon } from '@/components/shell-icon';
import { named } from '@/lib/bidi';
import { writeClipboard } from '@/lib/clipboard';
import type { RunStepWebhook } from '@/lib/conversations';
import { RequestBox, usePressers } from '@/app/conversation/request-box';
import en from '@/lib/messages/webhook-box.en.json';

// The box under a reply in which the main Agent made a webhook (#5330, ADR 0078): an Administrator copies its secret from it,
// once and within the hour, and pastes it into the sending system. The secret is in no message: the Engine gives it to the one
// press (/api/webhook-secret), and this box puts it on the clipboard and shows it only where the browser refused that.
// Everyone else who reads the chat sees that there is one and who can copy it.

const say=(key:string,...values:unknown[])=>(en as Record<string,string>)[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));

export function WebhookBox({company,webhook}:{company:string,webhook:RunStepWebhook}) {
 const {t}=useI18n(); const {person}=useAppsReader(company);
 const [reads]=useState(readOrder);
 const [at,setAt]=useState<'reading'|'waits'|'copying'|'copied'|'gone'>('reading');
 const [error,setError]=useState(''); const [byHand,setByHand]=useState('');
 useEffect(()=>reads.ask(asked=>withinLimit(asked,signal=>fetch(`/api/webhook-secret?${new URLSearchParams({company,copy:webhook.copy})}`,{cache:'no-store',signal})
  .then(answer=>answer.ok?answer.json() as Promise<{waits:boolean}>:null)),
  answer=>setAt(now=>now==='reading'?answer.waits?'waits':'gone':now),{failed:()=>setAt(now=>now==='reading'?'waits':now)}),[company,webhook.copy,reads]);
 const pressers=usePressers(company,person);
 const copy=async()=>{
  if(at!=='waits') return;
  setError(''); setAt('copying');
  try {
   const answer=await fetch('/api/webhook-secret',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,copy:webhook.copy})});
   const body=await answer.json() as {secret?:string,error?:string};
   if(answer.ok&&body.secret) { if(!await writeClipboard(body.secret)) setByHand(body.secret); setAt('copied'); return; }
   if(body.error==='gone') { setAt('gone'); return; }
   setError(body.error??'failed');
  } catch { setError('failed'); }
  setAt('waits');
 };
 const copying=at==='copying';
 return <RequestBox named="webhook" done={at==='copied'&&!byHand} closed={at==='gone'?say('gone'):undefined} words={{done:say('copied'),who:names=>named(say,'who',names)}}
   tile={<span className="tool-tile tool-tile--lg" aria-hidden><ShellIcon name="link"/></span>} title={<bdi dir="ltr">{webhook.name}</bdi>} use={named(say,'use',webhook.agent.name)}
   pressers={at==='reading'?null:pressers} error={error?error==='agentsOlder'?t('agentsOlder'):say(error==='notAllowed'?error:'failed'):undefined}
   facts={<div className="app-box__facts"><p>{say('facts')}</p></div>}>
   {byHand?<label className="app-box__field"><span role="alert">{say('byHand')}</span><input className="set-input" dir="ltr" readOnly value={byHand} aria-label={say('secret')} onFocus={event=>event.currentTarget.select()}/></label>
    :<div className="card__actions"><button type="button" className="btn btn--primary" aria-label={copying?undefined:say('copyLabel',webhook.name)} aria-disabled={copying} onClick={()=>void copy()}>{say(copying?'copying':'copy')}</button></div>}
 </RequestBox>;
}
