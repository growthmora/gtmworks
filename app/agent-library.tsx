'use client';
// The Library of an Agent (#194, #353, #395; design-reference: libraryHTML, libThumb, libDownload, fname, filesWord, the
// .lib-* rules): the folders and files the Agent made — its own folder in the Company's work folder, and the images it
// generated — read from GET /api/agent-files after the panel is drawn so no page waits on the Engine. The Owner and
// Managers have it; a Contributor or a Viewer is drawn no Library at all and is refused by that route. Every list is
// newest first (#1609, lib/library-order.mjs): a file by its time, a folder by the newest file it holds, folders and
// files together, and an entry with no time last A to Z. A folder opens in place with its own count and the newest
// file's day, a file downloads from the address beside it, and the preview dialog is #195. The root lists the Agent's
// generated images and generated videos (#1141), each a folder of its own and one row whatever the work folder holds,
// in that same order. Nothing here names the Engine, and no path on its disk reaches this page: each row is a name, a
// size, a time and a folder or a file. Each row of a folder can be deleted, after the reader says yes to the question
// drawn above the list (#1260, #1263): DELETE /api/agent-files, which refuses a folder that still holds files; the
// generated folders' own rows at the root are the Library's roots and are never deleted. The work folder also takes an
// upload of one or several files (PUT /api/agent-files, one request a file, each checked against the upload limit before
// a byte is sent) and a new folder (POST /api/agent-files), in the folder open (#1263), as the reference's `add-file`
// link offers.
import { readOrder } from '@/lib/read-order';
import { sendAct, withinLimit } from '@/lib/within-limit';
import { useEffect, useRef, useState } from 'react';
import { AgentsOlder, agentsOlder } from './agents-older';
import { ShellIcon } from '@/components/shell-icon';
import { FileName } from '@/components/file-name';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { fileSize } from '@/lib/agent-details.mjs';
import { isThumbnail } from '@/lib/attachments.mjs';
import { pictureType } from '@/lib/file-preview.mjs';
import { libraryName, libraryUploadLimit } from '@/lib/library-rules.mjs';
import { libraryOrder } from '@/lib/library-order.mjs';
import { FeedWhen } from '@/app/c/[slug]/log/log-client';
import { toast } from '@/app/toast';
import { AgentFilePreview, type PreviewFile } from '@/app/agent-file-preview';
import { downloadPressed, tooLargeToDownload } from '@/app/file-preview';
import { stepsIn } from '@/app/preview-dialog';
import type { LibraryRow } from '@/lib/agent-files.mjs';
import { whileSaving } from '@/app/while-saving';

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
type Asking={name:string,at:string,pending:boolean,error:'notEmpty'|'stopped'|'older'|'failed'|null};
// The new folder's name being written, in the folder it was opened in, and why the last try did not make it.
type Making={at:string,name:string,pending:boolean,error:'invalid'|'exists'|'stopped'|'older'|'failed'|'lost'|null};
// What the last upload in this folder could not do, one line a file: the file's name and why; or a delete never answered.
type Refused={at:string,lines:string[],older:boolean};
// The server gives a write in the work sandbox two minutes (`libraryTime`, lib/engine/files.mjs), so an act has a little longer. A
// file's bytes take their own time on top: a weak phone line's 32 KB a second, 32 bytes a millisecond.
const actWithin=150_000; const uploadWithin=(bytes:number)=>actWithin+bytes/32;
const newest=(entries:LibraryRow[])=>{ const times=entries.filter(entry=>!entry.isFolder&&typeof entry.time==='string').map(entry=>entry.time as string).sort(); return times.at(-1)??null; };

export function AgentLibrary({company,slug,agent,name}:{company:string,slug:string;agent:string;name:string}) {
 const {t}=useI18n();
 const [place,setPlace]=useState<Place>({root:'work',path:[]});
 const [read,setRead]=useState<Read>({key:'',state:'loading'});
 const [preview,setPreview]=useState<PreviewFile|null>(null);
 const [asking,setAsking]=useState<Asking|null>(null);
 const [making,setMaking]=useState<Making|null>(null);
 const [uploading,setUploading]=useState(false);
 const [refused,setRefused]=useState<Refused|null>(null);
 const picker=useRef<HTMLInputElement>(null); const uploadButton=useRef<HTMLButtonElement>(null); const newFolderButton=useRef<HTMLButtonElement>(null);
 const folderName=useRef<HTMLInputElement>(null);
 // Read again after a delete: the folder's own read, with the place unchanged.
 const [version,setVersion]=useState(0);
 const deleteButtons=useRef(new Map<string,HTMLButtonElement>()); const keepButton=useRef<HTMLButtonElement>(null);
 const placeNow=useRef('');
 // Whether this Library is still drawn: another tab of the Agent's page takes it away while a request runs (#4222).
 const gone=useRef(false); useEffect(()=>{ gone.current=false; return ()=>{ gone.current=true; }; },[]);
 // A failure whose place the reader has left is said where they are, as a success is.
 const sayAway=(line:string)=>toast(line,{icon:'alert',time:8000});
 const rootCrumb=useRef<HTMLButtonElement>(null); const rows=useRef(new Map<string,HTMLButtonElement>());
 // A move the reader made takes the focus where the reference puts it: the way back to the Library (lib-open focuses
 // #lib-root), and on the way back the folder's row itself. Drawing the panel never takes the focus.
 const moving=useRef<'in'|'out'|null>(null); const backTo=useRef<string|null>(null);
 const generatedLabel:Record<GeneratedRoot,string>={images:t('agentLibraryGeneratedImages'),videos:t('agentLibraryGeneratedVideos')};

 const [reads]=useState(readOrder);
 const root=place.root; const folder=place.path.join('/');
 // The place a read belongs to: each root is keyed apart, so the images folder and a workspace folder of the same name
 // are never one read. The Library's own root is the work root with no folder open.
 const key=`${root}:${folder}`; const atRoot=root==='work'&&!folder; const inside=!atRoot;
 useEffect(()=>{
  // Each list has a limit of its own, so a generated folder never answered does not take the work folder's files with it (#5054).
  const ask=(at:Root,within:string,asked:AbortSignal)=>{
   const query=`&root=${at}${within?`&folder=${encodeURIComponent(within)}`:''}`;
   return withinLimit(asked,signal=>fetch(`/api/agent-files?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}${query}`,{cache:'no-store',signal})
    .then(response=>response.ok?response.json():null))
    .then(body=>Array.isArray(body?.entries)?body.entries as LibraryRow[]:null)
    .catch(()=>null);
  };
  // The Library's own root reads every root at once: each generated folder is a row of the same list, with the count
  // and the newest day its own listing gives it.
  return reads.ask(signal=>Promise.all([ask(root,folder,signal),atRoot?Promise.all(generatedRoots.map(at=>ask(at,'',signal))):Promise.resolve(null)]),([entries,lists])=>{
    const generated=lists?Object.fromEntries(generatedRoots.map((at,n)=>[at,lists[n]])) as GeneratedRead:null;
    setRead(entries?{key,state:'found',entries,generated}:{key,state:'failed'}); });
 },[company,agent,root,folder,key,atRoot,version,reads]);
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
  const here=()=>!gone.current&&placeNow.current===at;
  try {
   const {ok,body:{error}}=await sendAct<{error:string}>('/api/agent-files',{method:'DELETE',headers:{'content-type':'application/json'},
    body:JSON.stringify({company,agent,root,...(folder?{folder}:{}),name:file})},actWithin);
   // A file already gone (deleted from another tab, or by the Engine) is what the reader asked for: the folder is read
   // again rather than offering a retry that would fail the same way.
   if(ok) toast(t('agentLibraryDeleted',file));
   if(!here()) { if(!ok&&error!=='agentLibraryMissing') sayAway(t('agentLibraryDeleteFailed',file)); return; }
   if(ok||error==='agentLibraryMissing') { setAsking(null); setVersion(n=>n+1); (rootCrumb.current??uploadButton.current)?.focus(); return; }
   setAsking({name:file,at,pending:false,error:error==='agentLibraryNotEmpty'?'notEmpty':error==='agentLibrarySandboxStopped'?'stopped':error===agentsOlder?'older':'failed'});
  } catch {
   // No answer came: it may be deleted, so the question closes and the folder is read again and says.
   const lost=t('agentLibraryDeleteLost',file);
   if(!here()) { sayAway(lost); return; }
   setAsking(null); setRefused({at,lines:[lost],older:false}); setVersion(n=>n+1); (rootCrumb.current??uploadButton.current)?.focus();
  }
 };
 const deleteButton=(item:LibraryItem)=>{ const entry=item.entry; return item.generated?null:<button type="button" className="circle-btn lib-dl" ref={node=>{ if(node) deleteButtons.current.set(entry.name,node); else deleteButtons.current.delete(entry.name); }}
  aria-label={t('agentLibraryDelete',entry.name)} title={t('agentLibraryDelete',entry.name)} aria-expanded={asking?.name===entry.name}
  disabled={!!asking?.pending} onClick={()=>{ setMaking(null); setRefused(null); setAsking({name:entry.name,at:key,pending:false,error:null}); }}><ShellIcon name="x"/></button>; };
 const question=asking&&asking.at===key?<div className="panel-card lib-confirm">
  <p className="panel-empty">{t('agentLibraryDeleteAsk',asking.name,name)}</p>
  {asking.error==='older'?<p className="panel-empty"><AgentsOlder company={company} onUpdated={()=>setAsking(now=>now&&{...now,error:null})}/></p>:asking.error&&<p className="set-err" role="alert">{asking.error==='notEmpty'?t('agentLibraryDeleteNotEmpty',asking.name):asking.error==='stopped'?t('agentLibrarySandboxStopped'):t('agentLibraryDeleteFailed',asking.name)}</p>}
  <div className="panel-form__row panel-form__row--end">
   <button ref={keepButton} type="button" className="btn btn--secondary" {...whileSaving(asking.pending)} onClick={()=>{ if(!asking.pending) keep(); }}>{t('cancel')}</button>
   <button type="button" className="btn btn--primary" aria-busy={asking.pending} {...whileSaving(asking.pending)} onClick={()=>{ if(!asking.pending) void remove(asking.name); }}>{t('agentLibraryDeleteConfirm')}</button>
  </div></div>:null;

 // The work folder's own writes (#1263): an upload of one or several files, one after another, and a new folder. Each
 // answer for a folder the reader has left changes nothing there but its toast.
 const limit=fileSize(libraryUploadLimit);
 const upload=async(files:File[])=>{
  const at=key; const here=()=>!gone.current&&placeNow.current===at; const lines:string[]=[]; let older=false;
  setUploading(true); setRefused(null);
  for(const file of files) {
   // A file over the limit is refused here, with the limit named, before a byte of it is sent.
   if(file.size>libraryUploadLimit) { lines.push(t('agentLibraryUploadTooLarge',file.name,limit)); continue; }
   if(!libraryName(file.name)) { lines.push(`${file.name}: ${t('agentLibraryNameInvalid')}`); continue; }
   toast(t('agentLibraryUploading',file.name));
   try {
    const query=new URLSearchParams({company,agent,...(folder?{folder}:{}),name:file.name});
    const {ok,body:{error}}=await sendAct<{error:string}>(`/api/agent-files?${query}`,{method:'PUT',headers:{'content-type':'application/octet-stream'},body:file},uploadWithin(file.size));
    if(ok) { toast(t('agentLibraryUploaded',file.name)); continue; }
    // None of the rest can be taken either: said once.
    if(error===agentsOlder) { older=true; break; }
    lines.push(error==='agentLibraryExists'?t('agentLibraryUploadExists',file.name):error==='agentLibraryTooLarge'?t('agentLibraryUploadTooLarge',file.name,limit)
     :error==='agentLibrarySandboxStopped'?t('agentLibrarySandboxStopped'):t('agentLibraryUploadFailed',file.name));
   } catch { lines.push(t('agentLibraryUploadLost',file.name)); }
  }
  setUploading(false);
  if(!here()) { const said=[...lines,...older?[t(agentsOlder)]:[]]; if(said.length) sayAway(said.join(' ')); return; }
  setRefused(lines.length||older?{at,lines,older}:null);
  setVersion(n=>n+1); uploadButton.current?.focus();
 };
 const picked=(event:React.ChangeEvent<HTMLInputElement>)=>{ const files=[...(event.target.files??[])]; event.target.value=''; if(files.length) void upload(files); };
 const makeFolder=async(event:React.FormEvent)=>{
  event.preventDefault();
  if(!making||making.pending) return;
  const wanted=making.name.trim(); const at=making.at; const here=()=>!gone.current&&placeNow.current===at;
  if(!libraryName(wanted)) { setMaking({...making,error:'invalid'}); folderName.current?.focus(); return; }
  setMaking({...making,name:wanted,pending:true,error:null});
  try {
   const {ok,body:{error}}=await sendAct<{error:string}>('/api/agent-files',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({company,agent,root:'work',...(folder?{folder}:{}),name:wanted})},actWithin);
   if(ok) toast(t('agentLibraryFolderMade',wanted));
   if(!here()) { if(!ok) sayAway(t('agentLibraryFolderFailedAway',wanted)); return; }
   if(ok) { setMaking(null); setVersion(n=>n+1); newFolderButton.current?.focus(); return; }
   setMaking({at,name:wanted,pending:false,error:error==='agentLibraryExists'?'exists':error==='agentLibraryInvalid'?'invalid'
    :error==='agentLibrarySandboxStopped'?'stopped':error===agentsOlder?'older':'failed'});
  } catch {
   // No answer came: it may be made, so the folder is read again and says.
   if(here()) { setMaking({at,name:wanted,pending:false,error:'lost'}); setVersion(n=>n+1); } else sayAway(t('agentLibraryFolderLost',wanted));
  }
 };
 // The form takes the focus on its name as it opens, and again on a refusal.
 const makingOpen=!!making&&!making.pending;
 useEffect(()=>{ if(makingOpen) folderName.current?.focus(); },[makingOpen]);
 const closeMaking=()=>{ setMaking(null); newFolderButton.current?.focus(); };
 const writable=root==='work';
 const tools=writable?<div className="lib-tools">
  <input ref={picker} type="file" multiple hidden onChange={picked}/>
  <button ref={uploadButton} type="button" className="link-btn tap44" aria-busy={uploading} {...whileSaving(uploading)} onClick={()=>{ if(!uploading) picker.current?.click(); }}>{t('agentLibraryUpload')}</button>
  <button ref={newFolderButton} type="button" className="link-btn" aria-expanded={making?.at===key} {...whileSaving(!!making?.pending)}
   onClick={()=>{ if(making?.pending) return; setAsking(null); setRefused(null); setMaking({at:key,name:'',pending:false,error:null}); }}>{t('agentLibraryNewFolder')}</button>
  <span className="lib-tools__hint">{t('agentLibraryUploadHint',limit)}</span>
 </div>:null;
 const refusedNow=refused&&refused.at===key?<div className="panel-card lib-confirm">{refused.lines.length>0&&<div role="alert">{refused.lines.map((line,n)=><p key={n} className="set-err">{line}</p>)}</div>}
  {refused.older&&<p className="panel-empty"><AgentsOlder company={company} onUpdated={()=>setRefused(null)}/></p>}</div>:null;
 const newFolder=writable&&making&&making.at===key?<form className="panel-card lib-confirm" onSubmit={event=>void makeFolder(event)}>
  <label className="lib-confirm__field"><span className="panel-empty">{t('agentLibraryNewFolderName')}</span>
   <input ref={folderName} className="set-input" type="text" maxLength={128} value={making.name} readOnly={making.pending} aria-invalid={!!making.error&&making.error!=='older'}
    onChange={event=>setMaking({...making,name:event.target.value,error:null})} onKeyDown={event=>{ if(event.key==='Escape') closeMaking(); }}/></label>
  {making.error==='older'?<p className="panel-empty"><AgentsOlder company={company} onUpdated={()=>setMaking(now=>now&&{...now,error:null})}/></p>:making.error&&<p className="set-err" role="alert">{making.error==='invalid'?t('agentLibraryNameInvalid'):making.error==='exists'?t('agentLibraryFolderExists',making.name)
   :making.error==='stopped'?t('agentLibrarySandboxStopped'):making.error==='lost'?t('agentLibraryFolderLost',making.name):t('agentLibraryFolderFailed')}</p>}
  <div className="panel-form__row panel-form__row--end">
   <button type="button" className="btn btn--secondary" disabled={making.pending} onClick={closeMaking}>{t('cancel')}</button>
   <button type="submit" className="btn btn--primary" aria-busy={making.pending} disabled={!making.name.trim()} {...whileSaving(making.pending)}>{t('agentLibraryNewFolderMake')}</button>
  </div></form>:null;

 const open=(item:LibraryItem)=>{ setAsking(null); setMaking(null); moving.current='in'; setPlace(item.generated?{root:item.generated,path:[]}:{root,path:[...place.path,item.entry.name]}); };
 const up=()=>{ setAsking(null); setMaking(null); backTo.current=root!=='work'?generatedLabel[root]:place.path[place.path.length-1]??null; moving.current='out'; setPlace({root:'work',path:root!=='work'?[]:place.path.slice(0,-1)}); };

 const entries=shown.state==='found'?shown.entries:null;
 const generated=shown.state==='found'?shown.generated:null;
 // The Library's own root lists the Agent's generated images (#353) and generated videos (#1141): each a folder row of
 // the same list, Empty until the Engine writes the first one, never a folder of the work folder even when that folder
 // is called the same, and — with every other row — in its place by the newest file it holds (#1609).
 const generatedFiles=(at:GeneratedRoot)=>generated?.[at]?.filter(entry=>!entry.isFolder)??null;
 const generatedItems:LibraryItem[]=atRoot?generatedRoots.map(at=>{ const files=generatedFiles(at); const listed=generated?.[at]??null;
  return {entry:{name:generatedLabel[at],isFolder:true,size:null,time:null,files:files?files.length:null,latest:listed?newest(listed):null},generated:at}; }):[];
 const generatedByRow=new Map(generatedItems.map(item=>[item.entry,item] as const));
 const rowsToOrder:LibraryRow[]|null=entries?(atRoot?[...generatedItems.map(item=>item.entry),...entries]:entries):null;
 const items:LibraryItem[]|null=rowsToOrder?libraryOrder(rowsToOrder).map(entry=>atRoot?generatedByRow.get(entry)??{entry}:{entry}):null;
 // The Library's root counts every file the Agent has in either root, as the reference's Library does: a folder's own
 // file count (its direct files, as the route reports it) plus the files beside it, the generated images and videos
 // included. A folder's own heading counts its files only. A file inside a folder inside a folder is not counted at either.
 // shortcut: the reference's total is the same sum of what each folder holds at its top level, so a nested folder's
 // files are counted once, when that folder is opened, and not in the root.
 const count=inside?(entries??[]).filter(entry=>!entry.isFolder).length:(entries??[]).reduce((total,entry)=>total+(entry.isFolder?entry.files??0:1),0)+generatedRoots.reduce((total,at)=>total+(generatedFiles(at)?.length??0),0);
 const filesWord=(n:number)=>t(...counted('agentLibraryFiles',n));
 // A download and a preview name the root only when it is a generated one: the work folder is the Library a reader opens.
 const parts=(entry:LibraryRow)=>({...(root!=='work'?{root}:{}),...(folder?{folder}:{}),name:entry.name});
 const download=(entry:LibraryRow)=>`/c/${encodeURIComponent(slug)}/agent-files/${encodeURIComponent(agent)}?${new URLSearchParams(parts(entry))}`;
 // A raster file's row is its picture, drawn through the download route as the reference's libThumb does; any other
 // file keeps the icon.
 const thumb=(entry:LibraryRow)=><span className="lib-thumb">{isThumbnail(pictureType(entry.name))&&!tooLargeToDownload(entry.size)?<img className="lib-thumb__img" src={download(entry)} alt=""/>:<ShellIcon name="file"/>}</span>;
 // A file's row opens the read-only preview (#195), and however the dialog closes the keyboard comes back to that row.
 const openFile=(entry:LibraryRow)=>setPreview({name:entry.name,folder,...(root!=='work'?{root}:{}),size:entry.size,time:entry.time});
 const closePreview=()=>{ const row=preview?rows.current.get(preview.name):null; setPreview(null); row?.focus(); };
 // The files of the folder that is open, one after another (#5393).
 const beside=(items??[]).flatMap(({entry})=>entry.isFolder?[]:[entry]);
 const dialog=preview&&<AgentFilePreview company={company} slug={slug} agent={agent} agentName={name} file={preview} steps={stepsIn(beside,beside.findIndex(entry=>entry.name===preview.name),openFile)} onClosed={closePreview}/>;

 const list=items&&items.length?<ul className="panel-card">{items.map(item=>{const entry=item.entry; return entry.isFolder?
  <li key={entry.name} className="panel-row lib-file"><button type="button" className="lib-file__main lib-folder" ref={node=>{ if(node) rows.current.set(entry.name,node); else rows.current.delete(entry.name); }} onClick={()=>open(item)}>
   <span className="panel-row__icon"><ShellIcon name="folder"/></span>
   <span className="panel-row__text"><span className="panel-row__t lib-1l" title={entry.name}><FileName name={entry.name}/></span>
    <span className="panel-row__d lib-1l">{entry.files===null?null:entry.files===0?t('agentLibraryFolderEmptyRow')
     :<>{filesWord(entry.files)}{entry.latest?<>{' · '}<FeedWhen value={entry.latest}/></>:null}</>}</span></span>
   <ShellIcon name="chevron" className="lib-chev"/>
  </button>{deleteButton(item)}</li>
  :<li key={entry.name} className="panel-row lib-file">
   <button type="button" className="lib-file__main" aria-haspopup="dialog" ref={node=>{ if(node) rows.current.set(entry.name,node); else rows.current.delete(entry.name); }} onClick={()=>openFile(entry)}>
    {thumb(entry)}
    <span className="panel-row__text"><span className="panel-row__t lib-1l" title={entry.name}><FileName name={entry.name}/></span>
     <span className="panel-row__d lib-1l">{entry.size===null?null:<bdi dir="ltr">{fileSize(entry.size)}</bdi>}{entry.time?<>{entry.size===null?null:' · '}<FeedWhen value={entry.time}/></>:null}</span></span>
   </button>
   <a className="circle-btn lib-dl" href={download(entry)} download onClick={event=>downloadPressed(event,entry,t)} aria-label={t('agentLibraryDownload',entry.name)} title={t('agentLibraryDownload',entry.name)}><ShellIcon name="download"/></a>
   {deleteButton(item)}
  </li>;})}</ul>:null;

 // The Library says it holds nothing only when every one of its roots does; an empty folder says it is empty.
 const emptyHere=!!entries&&!entries.length&&(inside||generatedRoots.every(at=>{ const listed=generated?.[at]; return !!listed&&!listed.length; }));
 const blank=shown.state==='failed'
  ?<div className="panel-card"><div className="lib-empty"><ShellIcon name="folder"/><p role="alert">{t('agentLibraryUnreadable')} <button type="button" className="link-btn" onClick={()=>setVersion(n=>n+1)}>{t('tryAgain')}</button></p></div></div>
  :emptyHere?<div className="panel-card"><div className="lib-empty"><ShellIcon name="folder"/><p>{inside?t('agentLibraryFolderEmpty'):t('agentLibraryEmpty',name)}</p></div></div>
  :null;
 const drawn=emptyHere?null:list;

 if(!inside) return <><section className="dp-sec dp-library" aria-labelledby="dp-lib-h">
  <h3 className="dp-label" id="dp-lib-h"><span>{t('agentLibraryOf',name)} <span className="muted num">{count}</span></span></h3>
  {tools}{newFolder}{refusedNow}{question}
  {drawn??blank}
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
  {tools}{newFolder}{refusedNow}{question}
  {drawn??blank}
 </section>{dialog}</>;
}
