'use client';
import { useId, useState } from 'react';
import { useReads } from '@/app/settled';
import { ShellIcon } from '@/components/shell-icon';
import type { ChangedFile } from '@/lib/conversations';
import type { ChangeLine, FileChange } from '@/lib/file-changes.mjs';

// A row of the "files changed" card (#1488, #5485; app/turn-cards.tsx): the file's name, which opens a file of the Agent's
// own folder as one its reply names, whether it is new, edited, written whole or deleted, and at the row's end a button
// that opens, in place, to what changed in it. The lines are read when it is pressed (app/api/conversation-change) and are
// never in the page's messages.

type Text=(key:string,...values:unknown[])=>string;
/** What a read of a file's changes gave: its changes, `gone` where the Engine holds them no longer, or null when it failed. */
type ReadChange=FileChange[]|'gone'|null;

/** The reply whose card it is. */
export type ChangedIn={company:string,conversation:string,reply:number};

async function readChange({company,conversation,reply}:ChangedIn,file:string,signal:AbortSignal):Promise<ReadChange> {
 const response=await fetch(`/api/conversation-change?company=${encodeURIComponent(company)}&conversation=${encodeURIComponent(conversation)}&reply=${reply}&file=${file}`,{cache:'no-store',signal});
 if(!response.ok) return response.status===404?'gone':null;
 const read=await response.json() as {changes?:FileChange[]};
 return read.changes??null;
}

export const fileKinds={new:{tag:'fileNew',count:'filesNew'},edited:{tag:'fileEdited',count:'filesEdited'},written:{tag:'fileWritten',count:'filesWritten'},deleted:{tag:'fileDeleted',count:'filesDeleted'}} as const;

export const Counts=({added,removed,c}:{added:number,removed:number,c:Text})=><span className="diffn" aria-label={c(added===1?'fileLinesOne':'fileLines',added,removed)}>
 <span aria-hidden="true">+{added}</span><span className="del" aria-hidden="true">−{removed}</span></span>;

const signs={'+':{look:' fchg__l--add',drawn:'+',name:'fileLineAdded'},'-':{look:' fchg__l--del',drawn:'−',name:'fileLineRemoved'},' ':{look:'',drawn:'',name:null}} as const;
function Line({line,c}:{line:ChangeLine,c:Text}) {
 const {look,drawn,name}=signs[line.sign];
 return <div className={`fchg__l${look}`}>{name?<span className="fchg__s" role="img" aria-label={c(name)}>{drawn}</span>:<span className="fchg__s"/>}
  {line.text===null?<span className="fchg__x fchg__x--out">{c('fileLineLeftOut')}</span>:<span className="fchg__x" dir="auto">{line.text}</span>}</div>;
}

function Change({change,label,c}:{change:FileChange,label:string,c:Text}) {
 if(change.kind==='gone') return <p className="fchg__n">{c('fileChangeGone')}</p>;
 return <>
  {change.kind==='written'&&<p className="fchg__n">{c('fileChangeWritten')}</p>}
  {/* A long one scrolls inside its block, by the keyboard too. */}
  {change.parts.some(part=>part.length)?<div className="fchg__code" role="group" aria-label={label} tabIndex={0}>{change.parts.map((part,at)=><div className="fchg__part" key={at}>{part.map((line,n)=><Line key={n} line={line} c={c}/>)}</div>)}</div>
   :!change.cut&&<p className="fchg__n">{c('fileChangeEmpty')}</p>}
  {change.cut&&<p className="fchg__n">{c('fileChangeCut')}</p>}
 </>;
}

export function FileRow({file,href,from,c,t}:{file:ChangedFile,href:string,from:ChangedIn,c:Text,t:Text}) {
 const id=useId(); const [open,setOpen]=useState(false);
 // What the read gave: none before one, null while one is on its way. One that failed is read again by the next press.
 const [got,setGot]=useState<FileChange[]|'gone'|'failed'|null|undefined>(undefined); const [reads]=useReads();
 const ask=()=>{ setGot(null); reads.ask(signal=>readChange(from,file.at,signal),setGot,{failed:()=>setGot('failed')}); };
 const press=()=>{ setOpen(!open); if(!open&&(got===undefined||got==='failed')) ask(); };
 const counts=file.added!==undefined&&file.removed!==undefined?{added:file.added,removed:file.removed}:null;
 const show=c('fileShowChange',file.name);
 return <li data-file={file.key}>
  <ShellIcon name="file"/>
  {file.key&&file.state!=='notNow'?<a className="flist__p" dir="ltr" href={href} download={file.name.split('/').pop()} target="_blank" rel="noreferrer" aria-label={t('attachOpen',file.name)}>{file.name}</a>:<span className="flist__p" dir="ltr">{file.name}</span>}
  <span className="tag">{c(fileKinds[file.kind].tag)}</span>
  <button type="button" className="flist__open" aria-expanded={open} aria-controls={id} aria-label={counts?`${show}, ${c(counts.added===1?'fileLinesOne':'fileLines',counts.added,counts.removed)}`:file.cut?`${show}, ${c('fileChangePart')}`:show} onClick={press}>
   {counts?<Counts {...counts} c={c}/>:file.cut&&<span className="diffn">{c('fileChangePart')}</span>}<ShellIcon name="chevronDown" className="chev"/></button>
  {open&&<div className="fchg" id={id}>
   {!got?<p className="fchg__n" role="status">{c('fileChangeLoading')}</p>
    :got==='gone'?<p className="fchg__n" role="status">{c('fileChangeGone')}</p>
    :got==='failed'?<p className="fchg__n" role="alert">{c('fileChangeFailed')} <button type="button" className="link-btn" onClick={ask}>{c('conversationTryAgain')}</button></p>
    :got.map((change,at)=><div className="fchg__one" key={at}>
      {got.length>1&&<p className="fchg__n">{c('fileChangeOf',at+1,got.length)}</p>}
      <Change change={change} label={file.name} c={c}/></div>)}</div>}
 </li>;
}
