'use client';
// The Library of an Agent (#194, #353, #395; design-reference: libraryHTML, libThumb, libDownload, fname, filesWord, the
// .lib-* rules): the folders and files the Agent made — its own folder in the Company's work folder, and the images it
// generated — read from GET /api/agent-files after the panel is drawn so no page waits on the Engine. The Owner and
// Managers have it; a Contributor or a Viewer is drawn no Library at all and is refused by that route. A folder opens in
// place with its own count and the newest file's day, a file downloads from the address beside it, and the preview dialog
// is #195. The root leads with the Agent's generated images and generated videos (#1141), each a folder of its own and
// one row whatever the work folder holds. Nothing here names the Engine, and no path on its disk reaches this page: each row is a name, a size, a
// time and a folder or a file. Inside the generated images or videos folder each row can be deleted, after the reader says
// yes to the question drawn above the list (#1260): DELETE /api/agent-files, which refuses a folder that still holds files.
// The work folder offers no delete: the pinned Engine has no route that writes it (#1263).
import { useEffect, useRef, useState } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { FileName } from '@/components/file-name';
import { useI18n } from '@/lib/i18n-client';
import { fileSize } from '@/lib/agent-details.mjs';
import { isThumbnail } from '@/lib/attachments.mjs';
import { pictureType } from '@/lib/file-preview.mjs';
import { FeedWhen } from '@/app/c/[slug]/log/log-client';
import { toast } from '@/app/toast';
import { AgentFilePreview, type PreviewFile } from '@/app/agent-file-preview';
import type { LibraryRow } from '@/lib/agent-files.mjs';

// A Library root is a name, never a path: `work` is the Agent's work folder, `images` the images it generated and
// `videos` the videos it generated. Which one is open, and the folders opened inside it, is the reader's place in the
// Library.
type Root='work'|'images'|'videos';
type GeneratedRoot='images'|'videos';
const generatedRoots:GeneratedRoot[]=['images','videos'];
type Place={root:Root,path:string[]};
// The folder last read, and the place it was read for: a folder the reader has just opened is drawn as loading until its
// own answer lands, without an effect setting the state it is already in. `generated` is each generated root's own
// listing, read beside the Library's first folder so its row carries a count; null when that row has nothing to say.
type GeneratedRead=Record<GeneratedRoot,LibraryRow[]|null>;
type Read={key:string,state:'loading'}|{key:string,state:'found',entries:LibraryRow[],generated:GeneratedRead|null}|{key:string,state:'failed'};
// One drawn row: a folder or file of the folder open, and which generated folder it is, when it is one itself.
type LibraryItem={entry:LibraryRow,generated?:GeneratedRoot};
// The row the reader asked to delete, waiting on their answer; `pending` while the delete is under way, and the reason
// it did not happen when it did not.
// It belongs to the folder it was asked in (`at`, the read's key): an answer that lands after the reader has moved on
// never brings the question back in another folder, where a yes would name a file of the same name there (Codex on #1265).
type Asking={name:string,at:string,pending:boolean,error:'notEmpty'|'failed'|null};
const newest=(entries:LibraryRow[])=>{ const times=entries.filter(entry=>!entry.isFolder&&typeof entry.time==='string').map(entry=>entry.time as string).sort(); return times.at(-1)??null; };

export function AgentLibrary({company,slug,agent,name}:{company:string,slug:string;agent:string;name:string}) {
 const {t}=useI18n();
 const [place,setPlace]=useState<Place>({root:'work',path:[]});
 const [read,setRead]=useState<Read>({key:'',state:'loading'});
 const [preview,setPreview]=useState<PreviewFile|null>(null);
 const [asking,setAsking]=useState<Asking|null>(null);
 // Read again after a delete: the folder's own read, with the place unchanged.
 const [version,setVersion]=useState(0);
 const deleteButtons=useRef(new Map<string,HTMLButtonElement>()); const keepButton=useRef<HTMLButtonElement>(null);
 const placeNow=useRef('');
 const rootCrumb=useRef<HTMLButtonElement>(null); const rows=useRef(new Map<string,HTMLButtonElement>());
 // A move the reader made takes the focus where the reference puts it: the way back to the Library (lib-open focuses
 // #lib-root), and on the way back the folder's row itself. Drawing the panel never takes the focus.
 const moving=useRef<'in'|'out'|null>(null); const backTo=useRef<string|null>(null);
 const generatedLabel:Record<GeneratedRoot,string>={images:t('agentLibraryGeneratedImages'),videos:t('agentLibraryGeneratedVideos')};

 const root=place.root; const folder=place.path.join('/');
 // The place a read belongs to: each root is keyed apart, so the images folder and a workspace folder of the same name
 // are never one read. The Library's own root is the work root with no folder open.
 const key=`${root}:${folder}`; const atRoot=root==='work'&&!folder; const inside=!atRoot;
 useEffect(()=>{
  let live=true;
  const ask=(at:Root,within:string)=>{
   const query=`&root=${at}${within?`&folder=${encodeURIComponent(within)}`:''}`;
   return fetch(`/api/agent-files?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}${query}`,{cache:'no-store'})
    .then(response=>response.ok?response.json():null)
    .then(body=>Array.isArray(body?.entries)?body.entries as LibraryRow[]:null)
    .catch(()=>null);
  };
  // The Library's own root reads every root at once: each generated folder is a row of the same list, with the count
  // and the newest day its own listing gives it.
  void Promise.all([ask(root,folder),atRoot?Promise.all(generatedRoots.map(at=>ask(at,''))):Promise.resolve(null)])
   .then(([entries,lists])=>{ if(!live) return;
    const generated=lists?Object.fromEntries(generatedRoots.map((at,n)=>[at,lists[n]])) as GeneratedRead:null;
    setRead(entries?{key,state:'found',entries,generated}:{key,state:'failed'}); });
  return ()=>{ live=false; };
 },[company,agent,root,folder,key,atRoot,version]);
 const shown:Read=read.key===key?read:{key,state:'loading'};
 useEffect(()=>{ placeNow.current=key; },[key]);

 // Once the folder is drawn, the move takes the focus; the first draw leaves it where it was.
 useEffect(()=>{
  if(read.key!==key||read.state!=='found'||!moving.current) return;
  if(moving.current==='in') rootCrumb.current?.focus();
  else { const row=backTo.current?rows.current.get(backTo.current):null; if(row) row.focus(); else rootCrumb.current?.focus(); }
  moving.current=null;
 },[read,key]);

 // The question takes the focus on its Cancel, as the memory's reset does; leaving it gives the focus back to the row's
 // Delete, and a delete done gives it to the way back to the Library, since the row is gone.
 useEffect(()=>{ if(asking&&!asking.pending&&!asking.error) keepButton.current?.focus(); },[asking]);
 const keep=()=>{ const file=asking?.name; setAsking(null); if(file) deleteButtons.current.get(file)?.focus(); };
 const remove=async(file:string)=>{
  const at=key;
  setAsking({name:file,at,pending:true,error:null});
  // An answer for a folder the reader has left changes nothing on the page but the toast of a delete done.
  const here=()=>placeNow.current===at;
  try {
   const response=await fetch('/api/agent-files',{method:'DELETE',headers:{'content-type':'application/json'},cache:'no-store',
    body:JSON.stringify({company,agent,root,...(folder?{folder}:{}),name:file})});
   const body=response.ok?null:await response.json().catch(()=>null) as {error?:string}|null;
   // A file already gone (deleted from another tab, or by the Engine) is what the reader asked for: the folder is read
   // again rather than offering a retry that would fail the same way.
   if(response.ok) toast(t('agentLibraryDeleted',file));
   if(!here()) return;
   if(response.ok||body?.error==='agentLibraryMissing') { setAsking(null); setVersion(n=>n+1); rootCrumb.current?.focus(); return; }
   setAsking({name:file,at,pending:false,error:body?.error==='agentLibraryNotEmpty'?'notEmpty':'failed'});
  } catch { if(here()) setAsking({name:file,at,pending:false,error:'failed'}); }
 };
 const deletable=root!=='work';
 const deleteButton=(entry:LibraryRow)=>deletable?<button type="button" className="circle-btn lib-dl" ref={node=>{ if(node) deleteButtons.current.set(entry.name,node); else deleteButtons.current.delete(entry.name); }}
  aria-label={t('agentLibraryDelete',entry.name)} title={t('agentLibraryDelete',entry.name)} aria-expanded={asking?.name===entry.name}
  disabled={!!asking?.pending} onClick={()=>setAsking({name:entry.name,at:key,pending:false,error:null})}><ShellIcon name="x"/></button>:null;
 const question=asking&&deletable&&asking.at===key?<div className="panel-card lib-confirm">
  <p className="panel-empty">{t('agentLibraryDeleteAsk',asking.name,name)}</p>
  {asking.error&&<p className="set-err" role="alert">{asking.error==='notEmpty'?t('agentLibraryDeleteNotEmpty',asking.name):t('agentLibraryDeleteFailed',asking.name)}</p>}
  <div className="panel-form__row panel-form__row--end">
   <button ref={keepButton} type="button" className="btn btn--secondary" disabled={asking.pending} onClick={keep}>{t('cancel')}</button>
   <button type="button" className="btn btn--primary" aria-busy={asking.pending} disabled={asking.pending} onClick={()=>void remove(asking.name)}>{t('agentLibraryDeleteConfirm')}</button>
  </div></div>:null;

 const open=(item:LibraryItem)=>{ setAsking(null); moving.current='in'; setPlace(item.generated?{root:item.generated,path:[]}:{root,path:[...place.path,item.entry.name]}); };
 const up=()=>{ setAsking(null); backTo.current=root!=='work'?generatedLabel[root]:place.path[place.path.length-1]??null; moving.current='out'; setPlace({root:'work',path:root!=='work'?[]:place.path.slice(0,-1)}); };

 const entries=shown.state==='found'?shown.entries:null;
 const generated=shown.state==='found'?shown.generated:null;
 // The Library's own root leads with the Agent's generated images (#353) and generated videos (#1141): each a folder
 // row of the same list, Empty until the Engine writes the first one, and never a folder of the work folder even when
 // that folder is called the same.
 const generatedFiles=(at:GeneratedRoot)=>generated?.[at]?.filter(entry=>!entry.isFolder)??null;
 const items:LibraryItem[]|null=entries?atRoot
  ?[...generatedRoots.map(at=>{ const files=generatedFiles(at); const listed=generated?.[at]??null;
     return {entry:{name:generatedLabel[at],isFolder:true,size:null,time:null,files:files?files.length:null,latest:listed?newest(listed):null},generated:at}; }),
    ...entries.map(entry=>({entry}))]
  :entries.map(entry=>({entry})):null;
 // The Library's root counts every file the Agent has in either root, as the reference's Library does: a folder's own
 // file count (its direct files, as the route reports it) plus the files beside it, the generated images and videos
 // included. A folder's own heading counts its files only. A file inside a folder inside a folder is not counted at either.
 // shortcut: the reference's total is the same sum of what each folder holds at its top level, so a nested folder's
 // files are counted once, when that folder is opened, and not in the root.
 const count=inside?(entries??[]).filter(entry=>!entry.isFolder).length:(entries??[]).reduce((total,entry)=>total+(entry.isFolder?entry.files??0:1),0)+generatedRoots.reduce((total,at)=>total+(generatedFiles(at)?.length??0),0);
 const filesWord=(n:number)=>n===1?t('agentLibraryFilesOne'):n===2?t('agentLibraryFilesTwo'):n<=10?t('agentLibraryFilesFew',n):t('agentLibraryFilesMany',n);
 // A download and a preview name the root only when it is a generated one: the work folder is the Library a reader opens.
 const parts=(entry:LibraryRow)=>({...(root!=='work'?{root}:{}),...(folder?{folder}:{}),name:entry.name});
 const download=(entry:LibraryRow)=>`/c/${encodeURIComponent(slug)}/agent-files/${encodeURIComponent(agent)}?${new URLSearchParams(parts(entry))}`;
 // A raster file's row is its picture, drawn through the download route as the reference's libThumb does; any other
 // file keeps the icon.
 const thumb=(entry:LibraryRow)=><span className="lib-thumb">{isThumbnail(pictureType(entry.name))?<img className="lib-thumb__img" src={download(entry)} alt=""/>:<ShellIcon name="file"/>}</span>;
 // A file's row opens the read-only preview (#195), and however the dialog closes the keyboard comes back to that row.
 const openFile=(entry:LibraryRow)=>setPreview({name:entry.name,folder,...(root!=='work'?{root}:{}),size:entry.size,time:entry.time});
 const closePreview=()=>{ const row=preview?rows.current.get(preview.name):null; setPreview(null); row?.focus(); };
 const dialog=preview&&<AgentFilePreview company={company} slug={slug} agent={agent} agentName={name} file={preview} onClosed={closePreview}/>;

 const list=items&&items.length?<ul className="panel-card">{items.map(item=>{const entry=item.entry; return entry.isFolder?
  <li key={entry.name} className="panel-row lib-file"><button type="button" className="lib-file__main lib-folder" ref={node=>{ if(node) rows.current.set(entry.name,node); else rows.current.delete(entry.name); }} onClick={()=>open(item)}>
   <span className="panel-row__icon"><ShellIcon name="folder"/></span>
   <span className="panel-row__text"><span className="panel-row__t lib-1l" title={entry.name}><FileName name={entry.name}/></span>
    <span className="panel-row__d lib-1l">{entry.files===null?null:entry.files===0?t('agentLibraryFolderEmptyRow')
     :<>{filesWord(entry.files)}{entry.latest?<> {t('agentLibraryLatest')} <FeedWhen value={entry.latest}/></>:null}</>}</span></span>
   <ShellIcon name="chevron" className="lib-chev"/>
  </button>{deleteButton(entry)}</li>
  :<li key={entry.name} className="panel-row lib-file">
   <button type="button" className="lib-file__main" aria-haspopup="dialog" ref={node=>{ if(node) rows.current.set(entry.name,node); else rows.current.delete(entry.name); }} onClick={()=>openFile(entry)}>
    {thumb(entry)}
    <span className="panel-row__text"><span className="panel-row__t lib-1l" title={entry.name}><FileName name={entry.name}/></span>
     <span className="panel-row__d lib-1l">{entry.size===null?null:<bdi dir="ltr">{fileSize(entry.size)}</bdi>}{entry.time?<>{entry.size===null?null:' · '}<FeedWhen value={entry.time}/></>:null}</span></span>
   </button>
   <a className="circle-btn lib-dl" href={download(entry)} download onClick={()=>toast(t('agentLibraryDownloading',entry.name),{icon:'download'})} aria-label={t('agentLibraryDownload',entry.name)} title={t('agentLibraryDownload',entry.name)}><ShellIcon name="download"/></a>
   {deleteButton(entry)}
  </li>;})}</ul>:null;

 // The Library says it holds nothing only when every one of its roots does; an empty folder says it is empty.
 const emptyHere=!!entries&&!entries.length&&(inside||generatedRoots.every(at=>{ const listed=generated?.[at]; return !!listed&&!listed.length; }));
 const blank=shown.state==='failed'
  ?<div className="panel-card"><div className="lib-empty"><ShellIcon name="folder"/><p>{t('agentLibraryUnreadable')}</p></div></div>
  :emptyHere?<div className="panel-card"><div className="lib-empty"><ShellIcon name="folder"/><p>{inside?t('agentLibraryFolderEmpty'):t('agentLibraryEmpty',name)}</p></div></div>
  :null;
 const drawn=emptyHere?null:list;

 if(!inside) return <><section className="dp-sec dp-library" aria-labelledby="dp-lib-h">
  <h3 className="dp-label" id="dp-lib-h"><span>{t('agentLibraryOf',name)} <span className="muted num">{count}</span></span></h3>
  {drawn??blank}
  <p className="lib-hint">{t('agentLibraryHint',name)}</p>
  {/* The work folder is the Company's, not the Agent's (#395, ADR 0018): every Agent of it can read and change these
   files, so the Library says so in the hint's own style. */}
  <p className="lib-hint">{t('agentLibraryShared')}</p>
 </section>{dialog}</>;

 const current=root!=='work'?generatedLabel[root]:place.path[place.path.length-1];
 return <><section className="dp-sec dp-library" aria-labelledby="dp-lib-cur">
  <nav className="lib-crumbs" aria-label={t('agentLibraryPlace')}>
   <button type="button" className="link-btn" ref={rootCrumb} onClick={up}>{t('agentLibraryOf',name)}</button>
   <ShellIcon name="chevron"/>
   <h3 className="lib-crumbs__cur" id="dp-lib-cur" aria-current="location">{current} <span className="muted num">{count}</span></h3>
  </nav>
  {question}
  {drawn??blank}
 </section>{dialog}</>;
}
