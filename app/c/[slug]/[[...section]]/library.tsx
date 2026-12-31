'use client';
import { readOrder } from '@/lib/read-order';
import '@/app/library.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { messageParam } from '@/lib/team-chat-sought';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { FileName } from '@/components/file-name';
import { useChatName } from '@/app/chat-name';
import { PreviewDialog, stepsIn, type Steps } from '@/app/preview-dialog';
import { cardAddress } from '@/lib/card-address.mjs';
import { sameList, useNarrowed } from '@/app/narrowed';
import { toast } from '@/app/toast';
import { writeClipboard } from '@/lib/clipboard';
import { fileHtml } from '@/lib/reply-html.mjs';
import { csvTable, filePreviewKind } from '@/lib/file-preview.mjs';
import { directionOf } from '@/lib/bidi';
import { filterLibrary, libraryKey, libraryWhen, sources, type LibraryFile, type LibraryKind } from '@/lib/library-files.mjs';
import { TryAgain } from '@/app/try-again';

// The Library (#2786; approved design, issue comment 7654429572): every file an Agent made in the reader's own
// Conversations and in the Company's Tasks they may see, newest first, read from the Engine each time by the Library's
// route (app/c/[slug]/files/library/route.ts) and kept nowhere. A search, the source segment and the Agent chips filter
// together; a row opens its file in a dialog (full screen on a phone) that has an address of its own (?file=), shows its
// content, copies it and goes to the Conversation or the Task it came from. Waiting on you comes only from the origin
// Task's own state. Each Agent's own Library under its details (lib/agent-files.mjs) stays as it is.
type Agent={id:string,name:string};
type Read={state:'reading'}|{state:'failed'}|{state:'found',files:LibraryFile[],agents:Agent[],partial:boolean};
type Filters={q:string,source:(typeof sources)[number],agent:string};
const noFilters:Filters={q:'',source:'all',agent:'all'};
const keptFilters=({q,source,agent}:{q?:unknown,source?:unknown,agent?:unknown}):Filters=>({q:typeof q==='string'?q:'',source:sources.find(one=>one===source)??'all',agent:typeof agent==='string'?agent:'all'});

const kindIcons:Record<LibraryKind,ShellIconName>={post:'doc',report:'chart',review:'needsReview',image:'image',table:'table',document:'file',code:'code',videoScript:'video',file:'file'};
const kindWords:Record<LibraryKind,string>={post:'libraryKindPost',report:'libraryKindReport',review:'libraryKindReview',image:'libraryKindImage',table:'libraryKindTable',
 document:'libraryKindDocument',code:'libraryKindCode',videoScript:'libraryKindVideoScript',file:'libraryKindFile'};
const sourceWords={all:'librarySourceAll',mine:'librarySourceMine',tasks:'librarySourceTasks'} as const;

/** Where a file is served from: its origin's own route, with that route's check. */
function libraryFileHref(slug:string,file:LibraryFile) {
 const at=`/c/${encodeURIComponent(slug)}/files`;
 if(file.origin.type==='conversation') return `${at}/conversation/${encodeURIComponent(file.origin.id)}/${encodeURIComponent(file.key)}`;
 return `${at}/board/${encodeURIComponent(file.origin.id)}/${encodeURIComponent(file.key)}${file.origin.board?`?board=${encodeURIComponent(file.origin.board)}`:''}`;
}
/** Where a file came from: its Conversation, or its Card open over the board. */
const originHref=(slug:string,file:LibraryFile)=>file.origin.type==='conversation'?`/c/${slug}/conversations/${file.origin.id}${file.origin.message===undefined?'':`?${messageParam}=${file.origin.message}`}`:cardAddress(slug,file.origin.id,file.origin.board??'default');

export default function Library({slug}:{slug:string}) {
 const {t}=useI18n();
 const [read,setRead]=useState<Read>({state:'reading'});
 const [filters,setFilters]=useNarrowed<Filters>('library',{whole:noFilters,read:keptFilters});
 // A file's own address opens it once the list holds it: a shared link, a reload, or Back to it. The list is read after
 // the first draw, so the server's draw and the browser's agree while it is.
 const [open,setOpen]=useState<string|null>(()=>typeof window==='undefined'?null:new URLSearchParams(location.search).get('file'));
 const pushed=useRef(false); const [reads]=useState(readOrder);
 const search=useRef<HTMLInputElement>(null);

 const load=useCallback(()=>{
  const lay=(body:{files?:unknown,agents?:unknown,partial?:unknown}|null)=>setRead(Array.isArray(body?.files)?{state:'found',files:body.files,agents:Array.isArray(body.agents)?body.agents:[],partial:body.partial===true}:{state:'failed'});
  return reads.ask(()=>fetch(`/c/${encodeURIComponent(slug)}/files/library`,{cache:'no-store'}).then(response=>response.ok?response.json():null),lay,{failed:()=>lay(null)});
 },[slug,reads]);
 useEffect(()=>load(),[load]);
 useEffect(()=>{
  const fromAddress=()=>setOpen(new URLSearchParams(location.search).get('file'));
  window.addEventListener('popstate',fromAddress);
  return ()=>window.removeEventListener('popstate',fromAddress);
 },[]);

 const files=useMemo(()=>read.state==='found'?read.files:[],[read]);
 const kinds=useMemo(()=>Object.fromEntries(Object.entries(kindWords).map(([kind,key])=>[kind,t(key)])),[t]);
 const shown=useMemo(()=>filterLibrary(files,filters,kinds),[files,filters,kinds]);
 const filtered=filters.q.trim()!==''||filters.source!=='all'||filters.agent!=='all';
 const openFile=open?files.find(file=>libraryKey(file)===open)??null:null;

 const show=(file:LibraryFile)=>{
  const key=libraryKey(file);
  const address=new URL(location.href); address.searchParams.set('file',key);
  history.pushState(sameList(),'',address); pushed.current=true; setOpen(key);
 };
 // From file to file of the list as it is filtered now (#5393): the address follows, and Back still closes the window.
 const step=(file:LibraryFile)=>{
  const address=new URL(location.href); address.searchParams.set('file',libraryKey(file));
  history.replaceState(sameList(),'',address); setOpen(libraryKey(file));
 };
 const closed=()=>{
  const key=open; setOpen(null);
  if(pushed.current) { pushed.current=false; history.back(); }
  else { const address=new URL(location.href); address.searchParams.delete('file'); history.replaceState(sameList(),'',address); }
  // The keyboard goes back to the file's row.
  if(key) requestAnimationFrame(()=>document.querySelector<HTMLElement>(`[data-file="${CSS.escape(key)}"] .lib-open`)?.focus());
 };
 const clear=()=>{ setFilters(noFilters); search.current?.focus(); };

 return <div className="lib-page" role="region" aria-label={t('library')}>
  <div className="lib-tools">
   <label className="lib-search"><ShellIcon name="search"/><span className="sr-only">{t('librarySearch')}</span>
    <input ref={search} type="search" placeholder={t('librarySearch')} value={filters.q} onChange={event=>setFilters({...filters,q:event.target.value})}/></label>
   <div className="lib-seg" role="group" aria-label={t('librarySourceLabel')}>{sources.map(source=>
    <button key={source} type="button" aria-pressed={filters.source===source} onClick={()=>setFilters({...filters,source})}>{t(sourceWords[source])}</button>)}</div>
   {read.state==='found'&&read.agents.length>0&&<div className="lib-chips" role="group" aria-label={t('libraryAgentsLabel')}>
    <button type="button" className="chip chip--plain" aria-pressed={filters.agent==='all'} onClick={()=>setFilters({...filters,agent:'all'})}>{t('libraryAllAgents')}</button>
    {read.agents.map(agent=><button key={agent.id} type="button" className="chip" aria-pressed={filters.agent===agent.id} onClick={()=>setFilters({...filters,agent:agent.id})}>
     <AgentFace agent={agent.id} size={22}/><bdi>{agent.name}</bdi></button>)}
   </div>}
  </div>
  {read.state==='reading'&&<p role="status" className="lib-note">{t('libraryReading')}</p>}
  {read.state==='failed'&&<div className="lib-note" role="alert"><p>{t('libraryFailed')}</p><button type="button" className="btn" onClick={()=>{ setRead({state:'reading'}); load(); }}>{t('libraryRetry')}</button></div>}
  {read.state==='found'&&read.partial&&<p role="status" className="lib-note">{t('libraryPartial')}</p>}
  {read.state==='found'&&files.length===0&&<p className="lib-note lib-none">{t('libraryNone')}</p>}
  {read.state==='found'&&files.length>0&&shown.length===0&&<div className="lib-empty" role="status"><p>{t('libraryNoMatch')}</p>
   {filtered&&<button type="button" className="btn" onClick={clear}>{t('libraryClear')}</button>}</div>}
  {shown.length>0&&<ul className="lib-list">{shown.map(file=><LibraryRow key={libraryKey(file)} file={file} onOpen={()=>show(file)}/>)}</ul>}
  {openFile&&<LibraryFileDialog slug={slug} file={openFile} steps={stepsIn(shown,shown.indexOf(openFile),step)} onClosed={closed}/>}
 </div>;
}

function When({at}:{at:string}) {
 const {t}=useI18n();
 const when=libraryWhen(at);
 return <time dateTime={at}>{when.day==='today'?t('libraryToday',when.time):when.day==='yesterday'?t('libraryYesterday',when.time):t('libraryOnDay',when.date,when.time)}</time>;
}

function Origin({file}:{file:LibraryFile}) {
 const {t}=useI18n();
 const {type,id,name}=file.origin;
 // A Task's id is no chat's, so its name stays.
 const called=useChatName(id,file.agent.name,name);
 return <span className="lib-origin"><ShellIcon name={type==='task'?'board':'chat'}/><bdi>{t(type==='task'?'libraryFromTask':'libraryFromConversation',called)}</bdi></span>;
}

export function LibraryRow({file,onOpen}:{file:LibraryFile,onOpen:()=>void}) {
 const {t}=useI18n();
 return <li className="lib-row" data-file={libraryKey(file)}>
  <button type="button" className="lib-open" onClick={onOpen}>
   <span className="lib-kind" title={t(kindWords[file.kind])}><ShellIcon name={kindIcons[file.kind]}/><span className="sr-only">{t(kindWords[file.kind])}</span></span>
   <span className="lib-text">
    <span className="lib-t" dir="auto">{file.name}</span>
    <span className="lib-meta"><span className="lib-line"><span className="lib-who"><AgentFace agent={file.agent.id} name={file.agent.name} size={16}/><bdi>{file.agent.name}</bdi></span>
     <When at={file.at}/></span><Origin file={file}/>{file.archived&&<span className="lib-archived">{t('libraryArchived')}</span>}</span>
   </span>
   {file.waiting&&<span className="lib-wait">{t('libraryWaiting')}</span>}
  </button>
 </li>;
}

type Content={state:'reading'}|{state:'failed',gone:boolean}|{state:'text',text:string}|{state:'table',text:string}|{state:'image'}|{state:'other'};
// The most of a text file the dialog draws; Copy still takes the whole file.
const textLimit=200000;

function LibraryFileDialog({slug,file,steps,onClosed}:{slug:string,file:LibraryFile,steps?:Steps,onClosed:()=>void}) {
 const {t}=useI18n();
 const href=libraryFileHref(slug,file);
 const drawn=file.image?'image':filePreviewKind(file.name,'');
 const [reads]=useState(readOrder);
 // What was read is one file's: after a step it is not the next one's.
 const [got,setGot]=useState<{of:string,content:Content}|null>(null); const [broken,setBroken]=useState(''); const [tries,setTries]=useState(0);
 const content:Content=drawn==='image'?{state:'image'}:drawn!=='text'&&drawn!=='table'?{state:'other'}:got?.of===href?got.content:{state:'reading'};
 // The keyboard starts on Download, never on the way out: a focused link would prepare its page.
 const first=useRef<HTMLAnchorElement>(null);
 useEffect(()=>{
  if(drawn!=='text'&&drawn!=='table') return;
  const setContent=(content:Content)=>setGot({of:href,content});
  return reads.ask<Content>(()=>fetch(href,{cache:'no-store'}).then(async response=>{
   if(!response.ok) return {state:'failed',gone:response.status===404};
   const text=await response.text();
   return drawn==='table'?{state:'table',text}:{state:'text',text};
  }),setContent,{failed:()=>setContent({state:'failed',gone:false})});
 },[href,drawn,reads,tries]);
 const again=()=>{ setBroken(''); setTries(count=>count+1); };
 const rows=content.state==='table'?content.text:null; const table=useMemo(()=>rows===null?null:csvTable(rows.slice(0,textLimit)),[rows]);
 const copyable=content.state==='text'||content.state==='table'?content.text:null;
 let body=null;
 if(content.state==='reading') body=<p role="status" className="pv-note">{t('libraryReading')}</p>;
 else if(content.state==='failed') body=<p role="alert" className="pv-note"><span>{t(content.gone?'libraryGone':'libraryUnreadable')}</span>{!content.gone&&<> <TryAgain again={again}/></>}</p>;
 else if(content.state==='image') body=<figure className="pv-fig">
  {/* eslint-disable-next-line @next/next/no-img-element -- the file's own private route, never an optimised image */}
  <img key={tries} className="pv-img" src={href} alt={file.name} onError={()=>setBroken(href)}/>{broken===href&&<figcaption role="alert" className="pv-note"><span>{t('filePictureUnreadable')}</span> <TryAgain again={again}/></figcaption>}</figure>;
 else if(table) body=<div className="table-wrap" dir={directionOf((table.head??table.rows[0]??[]).join(' '),'ltr')}><table className="table">
  {table.head?<thead><tr>{table.head.map((cell,at)=><th key={at}>{cell}</th>)}</tr></thead>:null}
  <tbody>{table.rows.map((row,at)=><tr key={at}>{row.map((cell,column)=><td key={column}>{cell}</td>)}</tr>)}</tbody></table></div>;
 else if(content.state==='text') body=<pre className="pv-text" dir="auto">{content.text.slice(0,textLimit)}</pre>;
 else body=<div className="pv-none"><ShellIcon name={kindIcons[file.kind]}/><span><FileName name={file.name}/></span></div>;
 const task=file.origin.type==='task';
 return <PreviewDialog title={<bdi dir="auto">{file.name}</bdi>} focus={first} steps={steps} onClosed={onClosed}
  thumb={<span className="lib-thumb lib-thumb--lg"><ShellIcon name={kindIcons[file.kind]}/></span>}
  sub={<p className="modal__sub lib-sub"><span className="lib-who"><AgentFace agent={file.agent.id} name={file.agent.name} size={16}/><bdi>{file.agent.name}</bdi></span>
   <When at={file.at}/><Origin file={file}/>{file.waiting&&<span className="lib-wait">{t('libraryWaiting')}</span>}{file.archived&&<span className="lib-archived">{t('libraryArchived')}</span>}</p>}
  foot={<footer className="modal__foot lib-foot">
   {copyable!==null&&<button type="button" className="btn" onClick={()=>void writeClipboard(copyable,fileHtml(file.name,copyable)).then(done=>{ if(done) toast(t('libraryCopied')); })}><ShellIcon name="copy"/><span>{t('libraryCopy')}</span></button>}
   <a ref={first} className="btn" href={href} download={file.name}><ShellIcon name="download"/><span>{t('libraryDownload')}</span></a>
   <Link className="btn btn--primary" href={originHref(slug,file)}>
    <ShellIcon name={task?'board':'chat'}/><span>{t(task?'libraryGoTask':'libraryGoConversation')}</span></Link>
  </footer>}>
  {body}
 </PreviewDialog>;
}
