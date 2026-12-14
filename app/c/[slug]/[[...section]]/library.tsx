'use client';
import '@/app/library.css';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { FileName } from '@/components/file-name';
import { PreviewDialog } from '@/app/preview-dialog';
import { chooseBoard } from '@/app/board-read';
import { toast } from '@/app/toast';
import { writeClipboard } from '@/lib/clipboard';
import { csvTable, filePreviewKind } from '@/lib/file-preview.mjs';
import { directionOf } from '@/lib/bidi';
import { filterLibrary, libraryKey, libraryWhen, sources, type LibraryFile, type LibraryKind } from '@/lib/library-files.mjs';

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
const originHref=(slug:string,file:LibraryFile)=>file.origin.type==='conversation'?`/c/${slug}/conversations/${file.origin.id}`:`/c/${slug}/work/kanban?card=${encodeURIComponent(file.origin.id)}`;

export default function Library({slug,company}:{slug:string,company:string}) {
 const {t,language}=useI18n();
 const [read,setRead]=useState<Read>({state:'reading'});
 const [filters,setFilters]=useState<Filters>(noFilters);
 // A file's own address opens it once the list holds it: a shared link, a reload, or Back to it. The list is read after
 // the first draw, so the server's draw and the browser's agree while it is.
 const [open,setOpen]=useState<string|null>(()=>typeof window==='undefined'?null:new URLSearchParams(location.search).get('file'));
 const pushed=useRef(false);
 const search=useRef<HTMLInputElement>(null);

 const load=useCallback(()=>{
  let live=true;
  void fetch(`/c/${encodeURIComponent(slug)}/files/library`,{cache:'no-store'})
   .then(response=>response.ok?response.json():null).catch(()=>null)
   .then(body=>{ if(!live) return; setRead(Array.isArray(body?.files)?{state:'found',files:body.files,agents:Array.isArray(body.agents)?body.agents:[],partial:body.partial===true}:{state:'failed'}); });
  return ()=>{ live=false; };
 },[slug]);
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
  history.pushState(null,'',address); pushed.current=true; setOpen(key);
 };
 const closed=()=>{
  const key=open; setOpen(null);
  if(pushed.current) { pushed.current=false; history.back(); }
  else { const address=new URL(location.href); address.searchParams.delete('file'); history.replaceState(null,'',address); }
  // The keyboard goes back to the file's row.
  if(key) requestAnimationFrame(()=>document.querySelector<HTMLElement>(`[data-file="${CSS.escape(key)}"] .lib-open`)?.focus());
 };
 const clear=()=>{ setFilters(noFilters); search.current?.focus(); };

 return <div className="lib-page" role="region" aria-label={t('library')}>
  <h1 className="lib-h1">{t('library')}</h1>
  <div className="lib-tools">
   <label className="lib-search"><ShellIcon name="search"/><span className="sr-only">{t('librarySearch')}</span>
    <input ref={search} type="search" placeholder={t('librarySearch')} value={filters.q} onChange={event=>setFilters(was=>({...was,q:event.target.value}))}/></label>
   <div className="lib-seg" role="group" aria-label={t('librarySourceLabel')}>{sources.map(source=>
    <button key={source} type="button" aria-pressed={filters.source===source} onClick={()=>setFilters(was=>({...was,source}))}>{t(sourceWords[source])}</button>)}</div>
   {read.state==='found'&&read.agents.length>0&&<div className="lib-chips" role="group" aria-label={t('libraryAgentsLabel')}>
    <button type="button" className="chip chip--plain" aria-pressed={filters.agent==='all'} onClick={()=>setFilters(was=>({...was,agent:'all'}))}>{t('libraryAllAgents')}</button>
    {read.agents.map(agent=><button key={agent.id} type="button" className="chip" aria-pressed={filters.agent===agent.id} onClick={()=>setFilters(was=>({...was,agent:agent.id}))}>
     <AgentFace agent={agent.id} size={22}/><bdi>{agent.name}</bdi></button>)}
   </div>}
  </div>
  {read.state==='reading'&&<p role="status" className="lib-note">{t('libraryReading')}</p>}
  {read.state==='failed'&&<div className="lib-note" role="alert"><p>{t('libraryFailed')}</p><button type="button" className="btn" onClick={()=>{ setRead({state:'reading'}); load(); }}>{t('libraryRetry')}</button></div>}
  {read.state==='found'&&read.partial&&<p role="status" className="lib-note">{t('libraryPartial')}</p>}
  {read.state==='found'&&files.length===0&&<p className="lib-note lib-none">{t('libraryNone')}</p>}
  {read.state==='found'&&files.length>0&&shown.length===0&&<div className="lib-empty" role="status"><p>{t('libraryNoMatch')}</p>
   {filtered&&<button type="button" className="btn" onClick={clear}>{t('libraryClear')}</button>}</div>}
  {shown.length>0&&<ul className="lib-list">{shown.map(file=><LibraryRow key={libraryKey(file)} file={file} language={language} onOpen={()=>show(file)}/>)}</ul>}
  {openFile&&<LibraryFileDialog key={libraryKey(openFile)} slug={slug} company={company} file={openFile} onClosed={closed}/>}
 </div>;
}

function When({at,language}:{at:string,language:string}) {
 const {t}=useI18n();
 const when=libraryWhen(at,language);
 return <time dateTime={at}>{when.day==='today'?t('libraryToday',when.time):when.day==='yesterday'?t('libraryYesterday',when.time):t('libraryOnDay',when.date,when.time)}</time>;
}

function Origin({file}:{file:LibraryFile}) {
 const {t}=useI18n();
 return <span className="lib-origin"><ShellIcon name={file.origin.type==='task'?'board':'chat'}/><bdi>{t(file.origin.type==='task'?'libraryFromTask':'libraryFromConversation',file.origin.name)}</bdi></span>;
}

export function LibraryRow({file,language,onOpen}:{file:LibraryFile,language:string,onOpen:()=>void}) {
 const {t}=useI18n();
 return <li className="lib-row" data-file={libraryKey(file)}>
  <button type="button" className="lib-open" onClick={onOpen}>
   <span className="lib-kind" title={t(kindWords[file.kind])}><ShellIcon name={kindIcons[file.kind]}/><span className="sr-only">{t(kindWords[file.kind])}</span></span>
   <span className="lib-text">
    <span className="lib-t" dir="auto">{file.name}</span>
    <span className="lib-meta"><span className="lib-line"><span className="lib-who"><AgentFace agent={file.agent.id} name={file.agent.name} size={16}/><bdi>{file.agent.name}</bdi></span>
     <When at={file.at} language={language}/></span><Origin file={file}/>{file.archived&&<span className="lib-archived">{t('libraryArchived')}</span>}</span>
   </span>
   {file.waiting&&<span className="lib-wait">{t('libraryWaiting')}</span>}
  </button>
 </li>;
}

type Content={state:'reading'}|{state:'failed',gone:boolean}|{state:'text',text:string}|{state:'table',text:string}|{state:'image'}|{state:'other'};
// The most of a text file the dialog draws; Copy still takes the whole file, and a longer one keeps Download beside it.
const textLimit=200000;

function LibraryFileDialog({slug,company,file,onClosed}:{slug:string,company:string,file:LibraryFile,onClosed:()=>void}) {
 const {t,language}=useI18n();
 const href=libraryFileHref(slug,file);
 const drawn=file.image?'image':filePreviewKind(file.name,'');
 const [content,setContent]=useState<Content>(drawn==='image'?{state:'image'}:drawn==='text'||drawn==='table'?{state:'reading'}:{state:'other'});
 // The keyboard starts on Copy, or Download, never on the way out: a focused link would prepare its page.
 const first=useRef<HTMLElement>(null);
 useEffect(()=>{
  if(drawn!=='text'&&drawn!=='table') return;
  let live=true;
  void fetch(href,{cache:'no-store'}).then(async response=>{
   if(!live) return;
   if(!response.ok) { setContent({state:'failed',gone:response.status===404}); return; }
   const text=await response.text();
   if(live) setContent(drawn==='table'?{state:'table',text}:{state:'text',text});
  }).catch(()=>{ if(live) setContent({state:'failed',gone:false}); });
  return ()=>{ live=false; };
 },[href,drawn]);
 const table=useMemo(()=>content.state==='table'?csvTable(content.text.slice(0,textLimit)):null,[content]);
 const cut=(content.state==='text'||content.state==='table')&&content.text.length>textLimit;
 const copyable=content.state==='text'||content.state==='table'?content.text:null;
 let body=null;
 if(content.state==='reading') body=<p role="status" className="pv-note">{t('libraryReading')}</p>;
 else if(content.state==='failed') body=<p role="alert" className="pv-note">{t(content.gone?'libraryGone':'libraryUnreadable')}</p>;
 else if(content.state==='image') body=<figure className="pv-fig">
  {/* eslint-disable-next-line @next/next/no-img-element -- the file's own private route, never an optimised image */}
  <img className="pv-img" src={href} alt={file.name}/></figure>;
 else if(table) body=<div className="table-wrap" dir={directionOf((table.head??table.rows[0]??[]).join(' '),language==='ar'?'rtl':'ltr')}><table className="table">
  {table.head?<thead><tr>{table.head.map((cell,at)=><th key={at}>{cell}</th>)}</tr></thead>:null}
  <tbody>{table.rows.map((row,at)=><tr key={at}>{row.map((cell,column)=><td key={column}>{cell}</td>)}</tr>)}</tbody></table></div>;
 else if(content.state==='text') body=<pre className="pv-text" dir="auto">{content.text.slice(0,textLimit)}</pre>;
 else body=<div className="pv-none"><ShellIcon name={kindIcons[file.kind]}/><span><FileName name={file.name}/></span></div>;
 const task=file.origin.type==='task';
 return <PreviewDialog title={<bdi dir="auto">{file.name}</bdi>} focus={first} onClosed={onClosed}
  thumb={<span className="lib-thumb lib-thumb--lg"><ShellIcon name={kindIcons[file.kind]}/></span>}
  sub={<p className="modal__sub lib-sub"><span className="lib-who"><AgentFace agent={file.agent.id} name={file.agent.name} size={16}/><bdi>{file.agent.name}</bdi></span>
   <When at={file.at} language={language}/><Origin file={file}/>{file.waiting&&<span className="lib-wait">{t('libraryWaiting')}</span>}{file.archived&&<span className="lib-archived">{t('libraryArchived')}</span>}</p>}
  foot={<footer className="modal__foot lib-foot">
   {copyable!==null&&<button ref={first as RefObject<HTMLButtonElement>} type="button" className="btn" onClick={()=>void writeClipboard(copyable).then(done=>{ if(done) toast(t('libraryCopied')); })}><ShellIcon name="copy"/><span>{t('libraryCopy')}</span></button>}
   {(copyable===null||cut)&&<a ref={copyable===null?first as RefObject<HTMLAnchorElement>:undefined} className="btn" href={href} download><ShellIcon name="download"/><span>{t('libraryDownload')}</span></a>}
   <Link className="btn btn--primary" href={originHref(slug,file)} onClick={()=>{ if(task) chooseBoard(company,file.origin.board??'default'); }}>
    <ShellIcon name={task?'board':'chat'}/><span>{t(task?'libraryGoTask':'libraryGoConversation')}</span></Link>
  </footer>}>
  {body}
 </PreviewDialog>;
}
