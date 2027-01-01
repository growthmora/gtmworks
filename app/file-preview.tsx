'use client';
import { readOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { FileName } from '@/components/file-name';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { fileSize } from '@/lib/agent-details.mjs';
import { libraryUploadLimit } from '@/lib/library-rules.mjs';
import { csvTable } from '@/lib/file-preview.mjs';
import { directionOf } from '@/lib/bidi';
import { PreviewDialog, type Steps } from '@/app/preview-dialog';
import { toast } from '@/app/toast';
import './shell.css';
import { TryAgain } from './try-again';

// One file read-only, wherever it stands (#5393): in an Agent's Library (#195, app/agent-file-preview.tsx), in a Task (#2984,
// app/card-files.tsx), and a picture in an Agent's reply (app/reply-media.tsx) or in a message a person sent (app/conversation/sent-files.tsx).
// Design-reference: openPreview, previewBodyHTML, the #preview close handler, closeDlg, toast. Its name over `sub`, and a body that is a raster
// picture, text or Markdown as plain text in its own direction, a CSV's first rows as a table in its own direction
// (#1605), an Excel workbook's first sheet the same way (#1641), or its icon and a Download. The Engine reads the text
// and says whether more follows; the picture is drawn through the download route, which serves inline only the raster
// types. A vector image or a page is never drawn. The foot says it is read-only and carries Download, which is where the
// keyboard starts. A CSV read whole but longer than its first rows says how many of how many rows it shows (#1604); a
// workbook says the same of its first sheet, and of how many sheets when it holds more than one. One the Engine cut by
// size says how big the whole file is instead, its count unknown. It opens in the one preview dialog
// (app/preview-dialog), and closing it hands the keyboard back to the file's row. A generated image or video is read by
// its own Library root (#353, #1141), and the work folder by none.
type Sheet={head:string[]|null,rows:string[][],total:number,sheets:number};
type Body={kind:'image'|'text'|'table'|'sheet'|'none',type:string,byteSize:number,truncated:boolean,text:string|null,sheet?:Sheet};
type Read={state:'loading'}|{state:'failed',stopped?:boolean}|{state:'found',body:Body};

// The server lists the file's folder and then gives a workbook's bytes up to a minute (`downloadTime`, lib/engine/files.mjs),
// so this waits longer than that for its answer (#5054).
const answerWithin=90_000;

/** A file over the size gtmworks serves (an Agent makes one, no person uploads it) is never asked for: its route refuses it. */
export const tooLargeToDownload=(size:number|null)=>size!==null&&size>libraryUploadLimit;
/** What pressing a file's Download says: that it is on its way, or that it is too large, and then nothing is asked for. */
export function downloadPressed(event:MouseEvent,file:{name:string,size:number|null},t:ReturnType<typeof useI18n>['t']) {
 if(!tooLargeToDownload(file.size)) { toast(t('agentLibraryDownloading',file.name),{icon:'download'}); return; }
 event.preventDefault();
 toast(t('agentLibraryDownloadTooLarge',file.name,fileSize(libraryUploadLimit)));
}

/**
 * The read-only preview of one file. `read` answers what to draw (the Library's preview body), or `picture` is the address of
 * what is known to be a picture; `download` serves the file, under `saveAs` where its address does not name it. `sub` is the
 * line under its name, `readOnly` the foot's words and `steps` the way to the files beside it.
 */
export function FilePreview({name,read:address,picture,download,saveAs,sub,readOnly,steps,onClosed}:{name:string,read?:string,picture?:string,download:string,saveAs?:string,sub?:ReactNode,readOnly?:string,steps?:Steps,onClosed:()=>void}) {
 const {t,locale}=useI18n();
 // What was read is one file's: after a step it is not the next one's.
 const [answer,setAnswer]=useState<{of?:string,read:Read}>({read:{state:'loading'}});
 const [broken,setBroken]=useState(''); const [tries,setTries]=useState(0);
 // The read and the picture are asked for again; the line that says they could not be read stands until the answer.
 const again=()=>{ setBroken(''); setTries(count=>count+1); };
 const [reads]=useState(readOrder);
 const downloadButton=useRef<HTMLAnchorElement>(null);
 const file={name};

 useEffect(()=>{
  if(!address) return;
  const setRead=(read:Read)=>setAnswer({of:address,read});
  return reads.ask(asked=>withinLimit(asked,signal=>fetch(address,{cache:'no-store',signal}).then(response=>response.json()),answerWithin),
   body=>setRead(typeof body.kind==='string'?{state:'found',body:body as Body}:{state:'failed',stopped:body.error==='workSandboxNotRunning'}),{failed:()=>setRead({state:'failed'})});
 },[address,reads,tries]);

 const read:Read=answer.of===address&&address?answer.read:{state:'loading'}; const drawn=picture??download;
 const found=read.state==='found'?read.body:null; const body:Body|null=picture===undefined?found:{kind:'image',type:'',byteSize:0,truncated:false,text:null};
 const table=found?.kind==='table'&&found.text!==null?csvTable(found.text):found?.kind==='sheet'?found.sheet??null:null;
 let content=null; let more:string|null=null;
 if(read.state==='failed') content=<p className="pv-note"><span>{t(read.stopped?'workSandboxNotRunning':'agentFilePreviewUnreadable')}</span> <TryAgain again={again}/></p>;
 else if(body?.kind==='image') content=<figure className="pv-fig"><img key={tries} className="pv-img" src={drawn} alt={file.name} onError={()=>setBroken(drawn)}/>{broken===drawn&&<figcaption role="alert" className="pv-note"><span>{t('filePictureUnreadable')}</span> <TryAgain again={again}/></figcaption>}</figure>;
 else if(table) {
  // Read whole, a table longer than its first rows counts them; cut by size, its count is unknown and the size is said below.
  const number=(value:number)=>new Intl.NumberFormat(locale).format(value);
  const sheets=body?.kind==='sheet'?body.sheet?.sheets??1:1;
  const notes=[];
  if(!body?.truncated&&table.total>table.rows.length) notes.push(t(...counted('attachSheetRows',table.total,number(table.total),number(table.rows.length))));
  if(!body?.truncated&&sheets>1) notes.push(t(...counted('attachSheetFrom',sheets,number(sheets))));
  more=notes.length?notes.join(' '):null;
  // The table runs in its content's own direction, whatever the interface's (#1605): the first strong letter of its
  // header row, or of its first row where there is no header, so the first column sits at the start side and the
  // sideways scroll starts there. A table with no letter at all keeps the interface's direction.
  const tableDirection=directionOf((table.head??table.rows[0]??[]).join(' '),'ltr');
  content=<div className="table-wrap" dir={tableDirection}><table className="table">
   {table.head?<thead><tr>{table.head.map((cell,at)=><th key={at}>{cell}</th>)}</tr></thead>:null}
   <tbody>{table.rows.map((row,at)=><tr key={at}>{row.map((cell,column)=><td key={column}>{cell}</td>)}</tr>)}</tbody>
  </table></div>;
 } else if(body?.kind==='text'&&body.text!==null) content=<pre className="pv-text" dir="auto">{body.text}</pre>;
 else if(body?.kind==='none') content=<div className="pv-none"><ShellIcon name="file"/><span><FileName name={file.name}/></span></div>;

 // The keyboard starts on Download, as the reference puts it; however it closed, the Library takes it back to the file's row.
 return <PreviewDialog title={<FileName name={file.name}/>} focus={downloadButton} steps={steps} onClosed={onClosed}
  thumb={<span className="lib-thumb lib-thumb--lg">{body?.kind==='image'?<img className="lib-thumb__img" src={drawn} alt=""/>:<ShellIcon name="file"/>}</span>}
  sub={sub}
  foot={<footer className="modal__foot">
   <span className="modal__foot-t">{readOnly}</span>
   <a ref={downloadButton} className="btn btn--primary" href={download} download={saveAs??true} onClick={event=>downloadPressed(event,{name,size:body?.byteSize??null},t)}><ShellIcon name="download"/><span>{t('agentFilePreviewDownload')}</span></a>
  </footer>}>
  {content}{body?.truncated?<p className="pv-more">{t('agentFilePreviewMore',fileSize(body.byteSize))}</p>:more?<p className="pv-more">{more}</p>:null}
 </PreviewDialog>;
}
