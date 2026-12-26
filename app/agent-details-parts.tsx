'use client';
import { readOrder } from '@/lib/read-order';
import { useCallback, useEffect, useState } from 'react';
import { read as readRoute } from '@/lib/together.mjs';
import { useI18n } from '@/lib/i18n-client';
import { useReadOpen } from '@/app/settled';
import { settingsReads } from '@/lib/settings-part-queue.mjs';
import { withinLimit } from '@/lib/within-limit';
import { whileSaving } from '@/app/while-saving';
import { AgentMemory, type AgentMemoryProps } from '@/app/agent-memory';
import { StandingPermissions } from '@/app/standing-permissions';
import type { MemoryNote } from '@/lib/engine.mjs';
import type { StandingPermission } from '@/lib/standing-permissions.mjs';
import type { ConversationFile } from '@/lib/conversation-messages';
import { fileSize } from '@/lib/agent-details.mjs';
import { named } from '@/lib/bidi';
import { ShellIcon } from '@/components/shell-icon';
import { FeedDay } from '@/app/c/[slug]/log/log-client';

// The parts of an Agent's details its Engine keeps (ADR 0030, #769): each is read from the browser when it is shown,
// so the details draw at once from what gtmworks stores and no part waits on another. The Memory tab shows the
// reference's skeleton while its notes are read (design-reference: .sk, .sk-line), its own line when they cannot be,
// and the rest of the details stay as they are.

type Read<T>={state:'loading'}|{state:'failed'}|{state:'found',value:T};
// A read that fails keeps what the part last read and is asked again after a pause, longer each time, while it is shown
// (#898, ADR 0030); with nothing read yet it shows its own unread line meanwhile.
const againAfter=[3000,10000,30000];
// An answer can come with a part of it unread, the Engine not having answered for that part (#5356): `unreadOf` names those
// keys of the value. The rest is drawn, what an earlier read brought of them stays, and the read is asked again as a failed
// one is. A value with nothing to draw without its unread part is refused by `parse` instead, which makes the read a failed one.
// The third answer says a request is out. What was read belongs to its address: another Agent's part starts from its own read.
// `shared`: a read another part of the same tab makes too, asked once for both (app/agent-routines-read.ts); null is a failed one.
export function usePart<T>(url:string,parse:(body:unknown)=>T|null,{shared,unreadOf}:{shared?:()=>Promise<unknown>,unreadOf?:(value:T)=>(keyof T)[]}={}):[Read<T>,()=>void,boolean] {
 const [held,setHeld]=useState<{url:string,read:Read<T>}>({url,read:{state:'loading'}}); const [asked,setAsked]=useState(0);
 const read:Read<T>=held.url===url?held.read:{state:'loading'};
 // A request is out: the part's region is busy through it, and settled in the pause before a failed one is asked again (#2752).
 const [out,setOut]=useState(false);
 useEffect(()=>{
  const reads=readOrder(); let leave=()=>{}; let timer:ReturnType<typeof setTimeout>|undefined; let tries=0;
  // Its limit is counted from when the queue sends it, and frees its place there (#5031).
  const fetched=(until:AbortSignal)=>settingsReads(()=>withinLimit(until,async signal=>{ const response=await readRoute(url,{signal});
   if(response.ok) return await response.json() as unknown;
   await response.arrayBuffer().catch(()=>{}); return null; }),until);
  const ask=()=>{ setOut(true); leave=reads.ask(async signal=>{ const body=await (shared?shared():fetched(signal)); return body===null?null:parse(body); },
   value=>{ const unread=unreadOf?.(value)??[]; setOut(false);
    setHeld(was=>{ const next={...value}; if(was.url===url&&was.read.state==='found') for(const key of unread) next[key]=was.read.value[key];
     return {url,read:{state:'found',value:unread.length?next:value}}; });
    if(unread.length) later(); },{failed:()=>{ setOut(false); setHeld(was=>was.url===url&&was.read.state==='found'?was:{url,read:{state:'failed'}}); later(); }}); };
  const later=()=>{ timer=setTimeout(ask,againAfter[Math.min(tries++,againAfter.length-1)]); };
  ask();
  return ()=>{ leave(); clearTimeout(timer); };
 },[url,asked]); // eslint-disable-line react-hooks/exhaustive-deps
 useReadOpen(out||read.state==='loading');
 return [read,useCallback(()=>setAsked(value=>value+1),[]),out];
}
// What a part says while the Engine has not answered for it (#5356): that it is being asked again, with Try again to ask at
// once. While a request is out the button waits for it, so a press never makes a second one.
export function PartUnread({words,again,asking}:{words:string,again:()=>void,asking:boolean}) {
 const {t}=useI18n();
 return <div className="panel-card"><p className="panel-empty" role="alert">{words} {t('partTryingAgain')} <button type="button" className="link-btn" onClick={()=>{ if(!asking) again(); }} {...whileSaving(asking)}>{t('tryAgain')}</button></p></div>;
}

const notesOf=(body:unknown)=>{ const read=body as {notes?:unknown,main?:unknown}; return Array.isArray(read?.notes)?{notes:read.notes as MemoryNote[],main:read.main===true}:null; };
// Settings draws the same part on an Agent's Memory tab (#898), with its introduction as optional help.
export function AgentMemoryPart(props:Omit<AgentMemoryProps,'notes'|'main'|'reread'>&{introAsHelp?:boolean}) {
 const {t}=useI18n();
 const [read,reread]=usePart(`/api/agent-memory?company=${props.company}&agent=${props.agent.id}`,notesOf);
 if(read.state==='loading') {
  const line=(width:number)=><div className="sk sk-line" style={{width:`${width}%`}}/>;
  return <section className="dp-sec sk-hold" aria-busy="true"><span className="sr-only">{t('agentMemoryLoading')}</span>
   <div className="panel-card" aria-hidden="true">{[92,78,85].map((width,at)=><div key={at} className="panel-row"><div className="sk-msg" style={{width:'100%'}}>{line(width)}{line(width-30)}</div></div>)}</div></section>;
 }
 if(read.state==='failed') return <section className="dp-sec"><div className="panel-card"><p className="panel-empty">{t('agentMemoryUnread')}</p></div></section>;
 return <AgentMemory {...props} notes={read.value.notes} main={read.value.main} reread={reread}/>;
}

const permissionsOf=(body:unknown)=>{ const read=body as {permissions?:unknown}; return Array.isArray(read?.permissions)?read.permissions as StandingPermission[]:null; };
// The Agent's standing permissions (#166) close the Activity tab; while they are read, and when they cannot be, nothing
// is drawn there, as a profile with none draws nothing.
export function AgentPermissionsPart({company,agent,canRevoke}:{company:string,agent:string,canRevoke:boolean}) {
 const [read]=usePart(`/api/agent-permissions?company=${company}&agent=${agent}`,permissionsOf);
 if(read.state!=='found'||!read.value.length) return null;
 return <StandingPermissions company={company} agent={agent} permissions={read.value} canRevoke={canRevoke} returnTo="dp-settings"/>;
}

const filesOf=(body:unknown)=>{ const read=body as {files?:unknown}; return Array.isArray(read?.files)?read.files as ConversationFile[]:null; };
// A file's kind as its row names it: a person's image is an image, an Agent's file its name's own extension.
const kindOf=(file:ConversationFile,t:(key:string)=>string)=>file.author==='person'?t('conversationFileImage'):/\.([A-Za-z0-9]{1,8})$/.exec(file.name)?.[1].toUpperCase()??t('conversationFileKind');
// The Files tab of a Conversation (#1331; design-reference: filesTabHTML's rows): every file attached to one of its
// messages, the person's and the Agent's, newest first, read from the Engine's session when the tab is shown
// (GET /c/<slug>/files/conversation/<id>, ADR 0030). Each opens or downloads by the thread's own route, as its chip does
// (app/reply-files.tsx); one that cannot be read now, or that its folder no longer holds, says so by its name.
export function ConversationFilesPart({slug,conversation,agentName}:{slug:string,conversation:string,agentName:string}) {
 const {t}=useI18n();
 const [read]=usePart(`/c/${slug}/files/conversation/${conversation}`,filesOf);
 const files=read.state==='found'?read.value:null;
 const href=(file:ConversationFile)=>`/c/${slug}/files/conversation/${conversation}/${file.key}`;
 return <section className="dp-sec" aria-labelledby="dp-files-h" aria-busy={read.state==='loading'||undefined}>
  <h3 className="dp-label" id="dp-files-h"><span>{t('agentFiles')}{files&&<> <span className="muted num">{files.length}</span></>}</span></h3>
  {read.state==='loading'?<><span className="sr-only">{t('conversationFilesLoading')}</span>
   <div className="panel-card sk-hold" aria-hidden="true">{[70,55].map((width,at)=><div key={at} className="panel-row"><div className="sk-msg" style={{width:'100%'}}><div className="sk sk-line" style={{width:`${width}%`}}/></div></div>)}</div></>
  :!files?<div className="panel-card"><p className="panel-empty">{t('conversationFilesUnread')}</p></div>
  :!files.length?<div className="panel-card"><p className="panel-empty">{t('agentFilesEmpty',agentName)}</p></div>
  :<ul className="panel-card">{files.map(file=><li key={file.key} className="panel-row" data-file={file.key}>
   <span className="panel-row__icon"><ShellIcon name="file"/></span>
   <span className="panel-row__text">
    <span className="panel-row__t od-truncate" title={file.name}>{file.state==='found'
     ?<a className="dp-file" href={href(file)} target="_blank" rel="noreferrer" download={file.image?undefined:file.name} aria-label={t('attachOpen',file.name)}><bdi dir="auto">{file.name}</bdi></a>
     :<bdi dir="auto">{file.name}</bdi>}</span>
    <span className="panel-row__d">{file.state==='found'
     ?<>{kindOf(file,t)}{file.size!==null&&<> · <span className="num">{fileSize(file.size)}</span></>} · <FeedDay value={file.at}/></>
     :named(t,file.state==='gone'?'conversationFileGone':'replyFileNotNow',file.name)}</span>
   </span></li>)}</ul>}
 </section>;
}
