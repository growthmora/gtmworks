'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { useConversationText } from '@/app/conversation/text';
import { ShellIcon } from '@/components/shell-icon';
import { named } from '@/lib/bidi';
import { fileSize } from '@/lib/agent-details.mjs';
import { previewKind } from '@/lib/reply-embeds.mjs';
import { useOpenMade } from '@/app/artifact-area';
import type { MessageFile } from '@/lib/conversations';

// The chip of one file an Agent handed over: its name and size, and why when it cannot be opened (Omar, 2026-12-23). Its
// route is asked for the size alone (HEAD, no bytes), and only once the chip is on the screen, so a page reads nothing more
// as it opens. A file that is gone or too large is then a quiet chip that opens nothing, with its reason under it.
type Facts={state:'asking'}|{state:'found',size:number|null}|{state:'missing'|'tooLarge'|'notNow'};
const reasons={missing:'replyFileGone',tooLarge:'replyFileTooLarge',notNow:'replyFileNotNow'} as const;

function useFacts(src:string,asked:boolean) {
 const at=useRef<HTMLSpanElement>(null); const [facts,setFacts]=useState<Facts>({state:'asking'});
 useEffect(()=>{
  const chip=at.current; if(!asked||!chip) return;
  const gone=new AbortController();
  const seen=new IntersectionObserver(entries=>{
   if(!entries.some(entry=>entry.isIntersecting)) return;
   seen.disconnect();
   void fetch(src,{method:'HEAD',signal:gone.signal}).then(answer=>{
    const size=Number(answer.headers.get('x-file-size')??NaN);
    // An answer that says nothing of the file (signed out, a server restarting) leaves the chip as it was.
    if(answer.ok) setFacts({state:'found',size:Number.isSafeInteger(size)?size:null});
    else if(answer.status===404||answer.status===413) setFacts({state:answer.status===404?'missing':'tooLarge'});
   }).catch(()=>{});
  });
  seen.observe(chip);
  return ()=>{ seen.disconnect(); gone.abort(); };
 },[src,asked]);
 return {at,facts};
}

export function ReplyFileChip({file,src}:{file:MessageFile,src:string}) {
 const {t}=useI18n(); const {c}=useConversationText(); const openMade=useOpenMade();
 // Words, a table or a drawing are read here too (app/artifact-pane.tsx); a page has its own card with Open (FilePreview).
 const kind=previewKind(file.name); const viewed=kind&&kind!=='page'?kind:null;
 const {at,facts}=useFacts(src,!!file.key&&file.state!=='notNow');
 const state=file.state==='notNow'?'notNow' as const:facts.state;
 const body:ReactNode=<><ShellIcon name="clip"/><bdi dir="auto">{file.name}</bdi>{facts.state==='found'&&facts.size!==null&&<span className="file-chip__size num" dir="ltr">{fileSize(facts.size)}</span>}</>;
 if(state==='asking'||state==='found') return <span ref={at} className="file-chip__at"><span className="file-chip__row"><a className="file-chip" href={src} download={file.key?file.name:undefined} target="_blank" rel="noreferrer" aria-label={t('attachOpen',file.name)} data-file={file.key}>{body}</a>
  {file.key&&viewed&&<button type="button" className="circle-btn file-chip__view" aria-label={c('artifactViewFile',file.name)} title={c('artifactViewFile',file.name)} onClick={event=>openMade({file,kind:viewed,href:src},event.currentTarget)}><ShellIcon name="eye"/></button>}</span></span>;
 return <span ref={at} className="file-chip__at"><span className="file-chip is-off" aria-disabled="true" data-file={file.key}>{body}</span>
  <span className="note" role="note" data-outcome={state==='notNow'?'file-not-now':state==='missing'?'file-gone':'file-too-large'}>{named(t,reasons[state],file.name)}</span></span>;
}
