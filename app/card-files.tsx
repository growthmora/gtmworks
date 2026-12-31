'use client';
import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { later } from '@/lib/later';
import type { CardFile } from '@/lib/company-card.mjs';
import { boardChoice, boardQuery } from '@/app/board-read';
import { useLong } from './card-chip';
import './card-files.css';
import { counted } from '@/lib/i18n.mjs';
import { filePreviewKind } from '@/lib/file-preview.mjs';
import { pressedHere, stepsIn } from '@/app/preview-dialog';

// A Card's files (spec #831, #843; design-reference-card: cwSideHTML's files row, cwFiles, fileChip, cwResultHTML's
// .cw-files). The details list every file of the Card, a person's and those its Agent named, each a chip that downloads
// it through gtmworks (/c/<slug>/files/board/<card>/<key>), under who added it; an image is a thumbnail of itself above
// its chip, and an image or a file the Library previews opens in that read-only preview first (#2984, #5393), where the
// others of the list that open there are a press away. An Agent's file whose work
// sandbox is stopped is listed and says it cannot be read now. A Member who may write adds files with the row's button; a file past the Engine's cap is refused here, by name and with the cap named,
// before any byte is sent, and the route refuses it again.

// The Library's read-only preview, loaded only when a file is opened in it.
const FilePreview=later(()=>import('./file-preview'),file=>file.FilePreview);
// The kinds that preview draws from a file's name (lib/file-preview.mjs): text, Markdown, a CSV and a workbook.
const previews=(name:string)=>['text','table','sheet'].includes(filePreviewKind(name,''));

// The Engine's own cap for a Card's file (lib/engine/board.mjs cardFileLimit, hermes_cli/kanban_db.py).
const limitMb=25;
const limit=limitMb*1024*1024;
type Say=(key:string,...values:unknown[])=>string;

// A file that opens here, with Download in the preview's foot; any other downloads from its chip.
const opens=(file:CardFile)=>file.state==='ready'&&(!!file.image||previews(file.name));

function FileChip({file,href,c,who,onOpen}:{file:CardFile,href:string,c:Say,who?:string,onOpen:()=>void}) {
 const [measured,long]=useLong();
 const look={className:'file-chip cw-file','data-long':long,title:who}; const named=<><ShellIcon name="file"/><bdi ref={measured} dir="auto">{file.name}</bdi></>;
 if(file.state!=='ready') return <span {...look} className="file-chip cw-file is-off" aria-disabled="true">{named}</span>;
 if(file.image) return <a {...look} href={href} target="_blank" rel="noopener" aria-label={c('cwFilePreview',file.name)} onClick={event=>openHere(event,onOpen)}>{named}</a>;
 if(opens(file)) return <button {...look} type="button" aria-label={c('cwFilePreview',file.name)} onClick={onOpen}>{named}</button>;
 return <a {...look} href={href} download={file.name} aria-label={c('cwFileOpen',file.name)}>{named}</a>;
}
const openHere=(event:MouseEvent,open:()=>void)=>{ if(!pressedHere(event)) return; event.preventDefault(); open(); };

// One file as the details list it: an image's thumbnail above its chip, and a line when it cannot be read now.
function FileRow({file,href,c,who,onOpen,onRemove}:{file:CardFile,href:string,c:Say,who:string,onOpen:()=>void,onRemove?:()=>void}) {
 return <li className="cw-fl" data-file={file.key}>
  {file.image&&file.state==='ready'&&<a className="file-thumb cw-thumb" href={href} target="_blank" rel="noopener" tabIndex={-1} aria-hidden="true" onClick={event=>openHere(event,onOpen)}><img src={href} alt="" loading="lazy"/></a>}
  <FileChip file={file} href={href} c={c} who={who} onOpen={onOpen}/>
  {onRemove&&<button type="button" className="cw-chip__x" aria-label={c('cwFileRemove',file.name)} title={c('cwRemove')} onClick={onRemove}><ShellIcon name="x"/></button>}
  {file.state==='notNow'&&<span className="cw-fl__note">{c('cwFileNotNow')}</span>}
  {file.state==='unservable'&&<span className="cw-fl__note">{c('cwFileUnservable')}</span>}
 </li>;
}

// A list of files, and the preview the ones that open here open in, one after another.
function FileList({className,files,href,c,whoOf,removes}:{className:string,files:CardFile[],href:(file:CardFile)=>string,c:Say,whoOf?:(file:CardFile)=>string,removes?:(file:CardFile)=>(()=>void)|undefined}) {
 const [open,setOpen]=useState<string|null>(null); const list=useRef<HTMLUListElement>(null);
 const beside=files.filter(opens); const show=(file:CardFile)=>setOpen(file.key); const shown=beside.find(file=>file.key===open);
 const [path,query]=shown?href(shown).split('?'):[]; const who=shown?whoOf?.(shown):'';
 // The keyboard goes back to the chip of the file last shown.
 const closed=()=>{ setOpen(null); requestAnimationFrame(()=>list.current?.querySelector<HTMLElement>(`[data-file="${CSS.escape(open??'')}"] .cw-file`)?.focus()); };
 return <><ul ref={list} className={className}>{files.map(file=><FileRow key={file.key} file={file} href={href(file)} c={c} who={whoOf?.(file)??''} onOpen={()=>show(file)} onRemove={removes?.(file)}/>)}</ul>
  {shown&&<FilePreview name={shown.name} {...shown.image?{picture:href(shown)}:{read:`${path}/preview${query?`?${query}`:''}`}} download={href(shown)} saveAs={shown.name} readOnly={c('cwFileReadOnly')}
   sub={who?<p className="modal__sub"><bdi>{who}</bdi></p>:null} steps={stepsIn(beside,beside.indexOf(shown),show)} onClosed={closed}/>}</>;
}

/** The files under an Agent's summary or comment: their chips, an image's thumbnail above its own. */
export function CardFileChips({files,href,c}:{files:CardFile[],href:(file:CardFile)=>string,c:Say}) {
 return files.length?<FileList className="cw-files" files={files} href={href} c={c}/>:null;
}

/** The details' files row, with the button that adds files for a Member who may write. */
export function CardFilesRow({company,card,files,href,writer,c,whoOf,onAdded,onRemoved,board=boardChoice(company)}:{company:string,card:string,files:CardFile[],href:(file:CardFile)=>string,writer:boolean,c:Say,
 whoOf:(file:CardFile)=>string,onAdded:()=>void,onRemoved?:()=>void,board?:string}) {
 const input=useRef<HTMLInputElement>(null);
 const [said,setSaid]=useState<{text:string,bad:boolean}|null>(null);
 const [adding,setAdding]=useState(false);
 async function add(chosen:File[]) {
  if(!chosen.length) return;
  // A file past the cap is never sent: it is named with the cap, and the rest go on.
  const over=chosen.filter(file=>file.size>limit); const going=chosen.filter(file=>file.size<=limit&&file.size>0);
  const lines:string[]=over.map(file=>c('cwFileTooLarge',file.name,limitMb));
  setAdding(true); setSaid(going.length?{text:c(...counted('cwFilesAdding',going.length,going.length,going[0].name)),bad:false}:null);
  let added=0;
  for(const file of going) {
   const form=new FormData(); form.append('file',file,file.name);
   let answer:Response|null=null;
   try { answer=await fetch(`/api/board/card/files?company=${encodeURIComponent(company)}&card=${encodeURIComponent(card)}&board=${encodeURIComponent(board)}`,{method:'POST',body:form}); } catch { answer=null; }
   const body=await answer?.json().catch(()=>null) as {error?:string}|null;
   if(answer?.ok) { added++; continue; }
   lines.push(body?.error==='cardFileTooLarge'?c('cwFileTooLarge',file.name,limitMb):body?.error==='cardNotAllowed'?c('cwFileNotAllowed'):c('cwFileFailed',file.name));
  }
  setAdding(false);
  if(added) onAdded();
  setSaid(lines.length?{text:lines.join(' '),bad:true}:added?{text:c(...counted('cwFilesAdded',added)),bad:false}:null);
 }
 async function remove(file:CardFile) {
  setSaid(null);
  let answer:Response|null=null;
  try { answer=await fetch(`/api/board/card/files?${boardQuery(company,board)}`,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,card,file:file.key})}); } catch { answer=null; }
  const body=await answer?.json().catch(()=>null) as {error?:string}|null;
  if(answer?.ok) { onRemoved?.(); return; }
  setSaid({text:body?.error==='cardNotAllowed'?c('cwFileNotAllowed'):c('cwFileRemoveFailed',file.name),bad:true});
 }
 const picker=<input ref={input} type="file" multiple hidden onChange={event=>{ const chosen=[...event.currentTarget.files??[]]; event.currentTarget.value=''; void add(chosen); }}/>;
 const addLabel=c('cwAddFiles');
 // A file a comment names again is in the list once, and under that comment too (#5772).
 const listed=files.filter(file=>!file.again); let row:ReactNode=null;
 if(files.length) row=<div className="cwp cwp--chips cw-files-row" data-label={c('cwFiles')}><span className="cwp__ic" title={c('cwFiles')} aria-hidden="true"><ShellIcon name="clip"/></span><span className="sr-only">{c('cwFiles')}:</span>
  {writer&&<button type="button" className="ib ib--sm" aria-label={addLabel} title={addLabel} disabled={adding} onClick={()=>input.current?.click()}><ShellIcon name="plus"/></button>}
  <FileList className="cw-fls" files={listed} href={href} c={c} whoOf={whoOf} removes={file=>writer&&file.from==='person'?()=>void remove(file):undefined}/></div>;
 else if(writer) row=<div className="cwp cw-files-row" data-label={c('cwFiles')}><button type="button" className="cwp__b is-empty" aria-label={addLabel} title={c('cwFiles')} disabled={adding} onClick={()=>input.current?.click()}>
  <span className="cwp__ic"><ShellIcon name="clip"/></span><span className="cwp__add">{c('cwAdd')}</span></button></div>;
 return <>{row}{writer&&picker}{said&&<p className={`cw-said${said.bad?' is-bad':''}`} role={said.bad?'alert':'status'}>{said.text}</p>}</>;
}
