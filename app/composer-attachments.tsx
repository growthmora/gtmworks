'use client';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { attachedLink, linkLabel, maxFiles, pastedContent } from '@/lib/attachments.mjs';
import { attachmentKind, attachmentPreview, type AttachmentPreview } from '@/lib/attachment-preview.mjs';

// What a message carries in a box whose Turns run on the Engine's socket (#1494; design-reference-conversation:
// 1-box-draft-attachments, "Attachments in the box", "The preview of each", "Pasting", "Dragging onto the box"): any file,
// and links. Each is one tile over the words, a file outlined and a link filled; pressing a tile opens its preview in
// the strip over the box, read in this browser from the file itself, so nothing is uploaded before Send and nothing is
// kept. A file this cannot show says "Could not preview" on its tile from the start, and still goes.

type Text=(key:string,...values:unknown[])=>string;
const megabyte=1024*1024;
// "1.2 MB", "312 KB": a size as the tile and the refusal say it, in the interface's own digits.
export function sizeLabel(t:Text,locale:string,bytes:number) {
 const number=(value:number,digits:number)=>new Intl.NumberFormat(locale,{maximumFractionDigits:digits}).format(value);
 return bytes>=megabyte?t('attachSizeMb',number(bytes/megabyte,bytes>=10*megabyte?0:1)):t('attachSizeKb',number(Math.max(1,Math.round(bytes/1024)),0));
}
// An image pasted from the clipboard has no name of its own: its tile is "Pasted image", with the time it was pasted.
const pastedImages=new WeakMap<File,Date>();
export function pastedImage(blob:Blob,at:Date,t:Text,locale:string):File {
 const time=new Intl.DateTimeFormat(locale,{hour:'numeric',minute:'2-digit'}).format(at);
 const extension=blob.type.slice('image/'.length).replace('jpeg','jpg')||'png';
 const file=new File([blob],`${t('attachPastedImageName',time).replace(/[\\/:]/g,'.')}.${extension}`,{type:blob.type});
 pastedImages.set(file,at);
 return file;
}
const isPasted=(file:File)=>pastedContent.test(file.name);
const kindMarks={image:'image',pdf:'pdf',sheet:'table',document:'doc',text:'doc',file:'file'} as const;
const kindNames={image:'attachKindImage',pdf:'attachKindPdf',sheet:'attachKindSheet',document:'attachKindDocument',text:'attachKindText',file:'attachKindFile'} as const;

// A file's preview, read once for each chosen file while its tile is drawn.
type Read={preview:AttachmentPreview,text?:string};
const reads=new WeakMap<File,Promise<Read>>();
function readFile(file:File):Promise<Read> {
 let read=reads.get(file);
 if(!read) {
  read=file.arrayBuffer().then(async buffer=>{
   const bytes=new Uint8Array(buffer);
   const preview=await attachmentPreview(file.name,file.type,bytes);
   // Pasted content is shown whole, and put back as words whole.
   return isPasted(file)?{preview,text:new TextDecoder().decode(bytes)}:{preview};
  }).catch(()=>({preview:{kind:'none'} as const}));
  reads.set(file,read);
 }
 return read;
}
function useRead(file:File) {
 const [read,setRead]=useState<Read|null>(null);
 useEffect(()=>{ let live=true; void readFile(file).then(found=>{ if(live) setRead(found); }); return ()=>{ live=false; }; },[file]);
 return read;
}
// The picked image itself, through a URL of this page alone, let go when its tile or preview goes. The picture is given
// it whenever it is drawn, as a preview draws it only once the file is read.
function useImageSrc(file:File|null) {
 const url=useRef<string|null>(null); const image=useRef<HTMLImageElement|null>(null);
 useEffect(()=>{ if(!file) return; const made=URL.createObjectURL(file); url.current=made; if(image.current) image.current.src=made; return ()=>{ url.current=null; URL.revokeObjectURL(made); }; },[file]);
 return useCallback((node:HTMLImageElement|null)=>{ image.current=node; if(node&&url.current) node.src=url.current; },[]);
}
const noPreview=(read:Read|null)=>!!read&&(read.preview.kind==='none'||read.preview.kind==='locked'||(read.preview.kind==='pdf'&&!read.preview.lines.length));

// The tile's name and its quiet line.
function fileWords(t:Text,locale:string,file:File,read:Read|null) {
 const kind=attachmentKind(file.name,file.type);
 if(isPasted(file)) {
  const lines=read?.text?read.text.replace(/\n$/,'').split('\n').length:null;
  const first=read?.text?.split('\n').find(line=>line.trim())?.trim();
  return {name:first||t('attachPasted'),meta:lines===null?t('attachPasted'):t('attachPastedMeta',t(...counted('attachLines',lines))),mark:'paste' as const,kind};
 }
 const at=pastedImages.get(file);
 if(at) return {name:t('attachPastedImage'),meta:t('attachPastedAt',new Intl.DateTimeFormat(locale,{hour:'numeric',minute:'2-digit'}).format(at),sizeLabel(t,locale,file.size)),mark:kindMarks[kind],kind};
 const pages=read?.preview.kind==='pdf'?read.preview.pages:read?.preview.kind==='locked'?read.preview.pages:null;
 return {name:file.name,meta:[t(kindNames[kind]),pages?t(...counted('attachPages',pages)):null,sizeLabel(t,locale,file.size)].filter(Boolean).join(' · '),mark:kindMarks[kind],kind};
}
const hostOf=(link:string)=>{ try { return new URL(link).host; } catch { return link; } };

export function Tile({name,meta,lead,reference=false,open,nopv=false,locked=false,onOpen,onRemove}:{name:string,meta:string,lead:ReactNode,reference?:boolean,open:boolean,nopv?:boolean,locked?:boolean,onOpen:()=>void,onRemove:()=>void}) {
 const {t}=useI18n();
 const said=nopv?`${meta}, ${t('attachNoPreview')}`:meta;
 return <div className={`att${reference?' att--ref':''}${open?' is-open':''}${nopv?' is-nopv':''}`} role="listitem">
  <button type="button" className="att__open" aria-expanded={open} aria-label={t('attachPreviewTile',name,said)} onClick={onOpen}>{lead}
   <span className="att__txt"><bdi className="att__n" dir="auto">{name}</bdi>
    <span className="att__m">{nopv?<><ShellIcon name={locked?'lock':'alert'}/><span>{t('attachNoPreview')}</span></>:<span>{meta}</span>}</span></span></button>
  <button type="button" className="att__x" aria-label={t('attachRemove',name)} title={t('attachRemove',name)} onClick={onRemove}><ShellIcon name="x"/></button>
 </div>;
}
export function FileTile({file,open,onOpen,onRemove}:{file:File,open:boolean,onOpen:()=>void,onRemove:()=>void}) {
 const {t,locale}=useI18n(); const read=useRead(file);
 const words=fileWords(t,locale,file,read);
 const image=useImageSrc(words.kind==='image'?file:null);
 // eslint-disable-next-line @next/next/no-img-element -- the picked file itself, read in this browser
 const lead=words.kind==='image'?<span className="att__thumb"><img ref={image} className="pic" alt=""/></span>:<span className="att__mark"><ShellIcon name={words.mark}/></span>;
 return <Tile name={words.name} meta={words.meta} lead={lead} open={open} nopv={noPreview(read)} locked={read?.preview.kind==='locked'} onOpen={onOpen} onRemove={onRemove}/>;
}
export function LinkTile({link,open,onOpen,onRemove}:{link:string,open:boolean,onOpen:()=>void,onRemove:()=>void}) {
 const {t}=useI18n();
 return <Tile name={linkLabel(link)} meta={t('attachLinkMeta',hostOf(link))} lead={<span className="att__mark"><ShellIcon name="link"/></span>} reference open={open} onOpen={onOpen} onRemove={onRemove}/>;
}

// The preview, in place over the box: its head (the mark, the name, the line, ×), the preview itself, and its foot with
// Remove from the message, and Put it back as text for pasted content, or Open link for a link. Esc, in it or on its tile, closes it, and the
// focus goes back to its tile.
export function Strip({name,meta,mark,close,remove,extra,children}:{name:string,meta:string,mark:ReactNode,close:()=>void,remove:()=>void,extra?:ReactNode,children:ReactNode}) {
 const {t}=useI18n();
 const keys=(event:KeyboardEvent)=>{ if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); close(); } };
 return <div className="strip"><section className="apv" aria-label={t('attachPreviewOf',name)} onKeyDown={keys}>
  <div className="apv__head"><span className="tile">{mark}</span><div className="apv__txt"><bdi className="apv__n" dir="auto">{name}</bdi><span className="apv__m">{meta}</span></div>
   <button type="button" className="ibtn" aria-label={t('attachPreviewClose')} title={t('close')} onClick={close}><ShellIcon name="x"/></button></div>
  <div className="apv__body" tabIndex={0}>{children}</div>
  <div className="apv__foot">{extra}<span className="apv__fill"/><button type="button" className="sbtn sbtn--quiet" onClick={remove}>{t('attachTakeOut')}</button></div>
 </section></div>;
}
function NotShown({locked,name,agent}:{locked:boolean,name:string,agent:string}) {
 const {t}=useI18n();
 return <div className="apv-none"><span className="tile"><ShellIcon name={locked?'lock':'alert'}/></span><div className="apv-none__txt"><p className="apv-none__t">{t('attachNoPreview')}</p>
  <p className="apv__l">{locked?t('attachLocked',name,agent):t('attachNoPreviewWhy',agent)}</p></div></div>;
}
export function FilePreview({file,agent,close,remove,putBack}:{file:File,agent:string,close:()=>void,remove:()=>void,putBack:(text:string)=>void}) {
 const {t,locale}=useI18n(); const read=useRead(file);
 const words=fileWords(t,locale,file,read);
 const image=useImageSrc(words.kind==='image'?file:null);
 const [size,setSize]=useState<{width:number,height:number}|null>(null);
 const preview=read?.preview;
 const number=(value:number)=>new Intl.NumberFormat(locale).format(value);
 let body:ReactNode=null;
 if(!read||!preview) body=null;
 else if(isPasted(file)&&read.text!==undefined) body=<div className="apv-paste" dir="auto">{read.text}</div>;
 else if(noPreview(read)) body=<NotShown locked={preview.kind==='locked'} name={file.name} agent={agent}/>;
 // eslint-disable-next-line @next/next/no-img-element -- the picked file itself, read in this browser
 else if(preview.kind==='image') body=<figure className="apv-img"><span className="apv-img__f"><img ref={image} className="pic" alt={words.name} onLoad={event=>setSize({width:event.currentTarget.naturalWidth,height:event.currentTarget.naturalHeight})}/></span>
  <figcaption className="apv__more">{size?`${number(size.width)} × ${number(size.height)} · `:''}{sizeLabel(t,locale,file.size)}</figcaption></figure>;
 else if(preview.kind==='pdf') body=<div className="apv-pdf"><div className="apv-page" dir="auto">{preview.lines.map((line,at)=><p key={at}>{line}</p>)}</div>
  <div className="apv-pdf__side"><p className="apv-pdf__n">{t('attachPdfPage',number(preview.pages))}</p><p className="apv__more">{t('attachPdfFirst',agent)}</p></div></div>;
 else if(preview.kind==='sheet') {
  const [head=[],...rows]=preview.rows; const width=Math.max(head.length,...rows.map(row=>row.length));
  const cells=(row:string[])=>Array.from({length:width},(_,at)=>row[at]??'');
  const shown=Math.max(0,preview.rows.length-1);
  body=<><div className="apv-tablewrap" tabIndex={0}><table className="apv-table"><thead><tr>{cells(head).map((cell,at)=><th key={at} scope="col" dir="auto">{cell}</th>)}</tr></thead>
   <tbody>{rows.map((row,at)=><tr key={at}>{cells(row).map((cell,n)=><td key={n} dir="auto" className={/^-?[\d.,]+$/.test(cell)?'n':undefined}>{cell}</td>)}</tr>)}</tbody></table></div>
   {(preview.total>shown||preview.sheets>1)&&<p className="apv__more">{preview.total>shown?t(...counted('attachSheetRows',preview.total,number(preview.total),number(shown))):''}{preview.sheets>1?` ${t(...counted('attachSheetFrom',preview.sheets,number(preview.sheets)))}`:''}</p>}</>;
 }
 else if(preview.kind==='text'||preview.kind==='document') body=<><div className={preview.kind==='text'?'apv-paste':'apv-doc'} dir="auto">{preview.kind==='text'?preview.lines.join('\n'):preview.lines.map((line,at)=><p key={at}>{line}</p>)}</div>
  {preview.total>preview.lines.length&&<p className="apv__more">{t('agentFilePreviewMore',t(...counted('attachLines',preview.total,number(preview.total))))}</p>}</>;
 const mark=<ShellIcon name={words.mark}/>;
 const extra=isPasted(file)&&read?.text!==undefined?<button type="button" className="sbtn" onClick={()=>putBack(read.text!)}><ShellIcon name="paste"/>{t('attachPutBack')}</button>:undefined;
 return <Strip name={words.name} meta={words.meta} mark={mark} close={close} remove={remove} extra={extra}>{body}</Strip>;
}
export function LinkPreview({link,agent,close,remove}:{link:string,agent:string,close:()=>void,remove:()=>void}) {
 const {t}=useI18n(); const host=hostOf(link);
 return <Strip name={linkLabel(link)} meta={t('attachLinkMeta',host)} mark={<ShellIcon name="link"/>} close={close} remove={remove}
  extra={<a className="sbtn" href={link} target="_blank" rel="noopener noreferrer"><ShellIcon name="external"/>{t('attachLinkOpen')}</a>}>
  <div className="apv-link"><code className="code" dir="ltr">{link}</code><p className="apv__l"><ShellIcon name="globe"/><span>{t('attachLinkSafe',host,agent)}</span></p></div>
 </Strip>;
}

// The "+" menu's Add a link, turned into one field with Cancel and Add. A link typed without its scheme
// ("tidewater.example/page") is taken as https; anything else that is not a link says so under the field.
export function LinkField({agent,add,cancel}:{agent:string,add:(link:string)=>void,cancel:()=>void}) {
 const {t}=useI18n(); const [value,setValue]=useState(''); const [bad,setBad]=useState(false); const field=useRef<HTMLInputElement>(null);
 useEffect(()=>{ field.current?.focus(); },[]);
 const take=()=>{
  const typed=value.trim();
  const link=attachedLink(/^[a-z][\w+.-]*:/i.test(typed)?typed:`https://${typed}`);
  if(!link||!hostOf(link).includes('.')) { setBad(true); field.current?.focus(); return; }
  add(link);
 };
 const keys=(event:KeyboardEvent<HTMLElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); cancel(); }
  else if(event.key==='Enter'&&event.target===field.current) { event.preventDefault(); take(); }
 };
 return <div className="menu linkf" role="dialog" aria-label={t('attachLink')} onKeyDown={keys}>
  <label className="linkf__l" htmlFor="composer-link">{t('attachLink')}</label>
  <input ref={field} id="composer-link" className="linkf__in" type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder={t('attachLinkPlaceholder')} value={value}
   aria-describedby="composer-link-m" aria-invalid={bad||undefined} onChange={event=>{ setValue(event.target.value); setBad(false); }}/>
  <p className={`linkf__m${bad?' is-err':''}`} id="composer-link-m" role={bad?'alert':undefined}>{bad?t('attachLinkBad'):t('attachLinkHint',agent)}</p>
  <div className="linkf__acts"><button type="button" className="sbtn sbtn--quiet" onClick={cancel}>{t('cancel')}</button><button type="button" className="sbtn sbtn--primary" disabled={!value.trim()} onClick={take}>{t('attachLinkAdd')}</button></div>
 </div>;
}

// The dashed layer over the box while files are dragged over the Conversation.
export function DropLayer() {
 const {t}=useI18n();
 return <div className="drop" aria-hidden="true"><span className="drop__ic"><ShellIcon name="drop"/></span><span className="drop__txt"><span className="drop__t">{t('attachDrop')}</span><span className="drop__m">{t('attachLimits',maxFiles)}</span></span></div>;
}
