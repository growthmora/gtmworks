'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ShellIcon } from '@/components/shell-icon';
import { directionOf } from '@/lib/bidi';
import { writeClipboard } from '@/lib/clipboard';
import { fileHtml, replyHtml } from '@/lib/reply-html.mjs';
import type { MessageFile } from '@/lib/conversations';
import { csvTable } from '@/lib/file-preview.mjs';
import { spotQuote } from '@/lib/page-press.mjs';
import { artifactKey, artifactVersions, madeFileName, previewKind } from '@/lib/reply-embeds.mjs';
import { parseReply } from '@/lib/reply-markdown.mjs';
import { roomForBoth, type Made } from '@/app/artifact-area';
import { useDetailsPlace } from '@/app/details-panel';
import { markHolder } from '@/app/holder-mark';
import { PanelEdge } from '@/app/panel-edge';
import { AgentPage, usePageTalk } from '@/app/agent-made-page';
import { SvgPicture, useDrawing, useFileText } from '@/app/reply-cards';
import { MarkdownBlocks, replyDirection } from '@/app/reply-markdown';

// What an Agent made, large (#4562), as Hermes Desktop's artifact pane shows it: its name and version, a step to the version
// before or after, what it is written in, Copy, Download and Close over the thing itself. Open on the newest version, it moves
// to a newer one as the Agent writes it; open on an older one, it stays. A page runs in the same closed frame as everywhere
// (AgentPage): nothing here opens it further.
// On a page a person marks a spot (#4565), by pointing or with the keyboard: its words and where it is go into the message box
// as a quote, and they write under it what to change, in the message they send.

type Text=(key:string,...values:unknown[])=>string;
// A page or a drawing is read whole, as large as a file handed over may be; words and rows as far as a person reads them here.
const whole=25*1024*1024; const readable=1024*1024; const rowsShown=500;

/** The chat the pane opens beside, and whether there is room for both. A chat in another place has none: it is covered. */
export function useRoom(from:RefObject<HTMLElement|null>) {
 const [room,setRoom]=useState<{at:HTMLElement,over:boolean}|null>(null);
 useLayoutEffect(()=>{
  const opener=from.current; const chat=opener?.closest<HTMLElement>('.convo')??null;
  const measure=()=>{ const over=!chat||chat.clientWidth<roomForBoth; setRoom({at:over?opener?.closest<HTMLElement>('.gw')??document.body:chat!,over}); };
  measure();
  if(!chat) return;
  const watch=new ResizeObserver(measure); watch.observe(chat);
  return ()=>watch.disconnect();
 },[from]);
 return room;
}

function Table({text,c}:{text:string,c:Text}) {
 const table=useMemo(()=>csvTable(text,rowsShown),[text]);
 return <><div className="table-wrap" dir={directionOf((table.head??table.rows[0]??[]).join(' '),'ltr')}><table className="table">
  {table.head&&<thead><tr>{table.head.map((cell,at)=><th key={at} scope="col">{cell}</th>)}</tr></thead>}
  <tbody>{table.rows.map((row,at)=><tr key={at}>{row.map((cell,column)=><td key={column}>{cell}</td>)}</tr>)}</tbody></table></div>
  {table.total>table.rows.length&&<p className="made__note">{c('artifactCut')}</p>}</>;
}
const Source=({text}:{text:string})=><pre className="mdcode" dir="ltr"><code>{text}</code></pre>;

function Diagram({text,drawn,c}:{text:string,drawn:(svg:string|null)=>void,c:Text}) {
 const ref=useRef<HTMLDivElement>(null);
 const done=useDrawing(text,true,ref);
 const svg=done?.svg??null;
 // Mermaid writes how wide its drawing is; without a bound a picture of three boxes would fill the pane.
 const wide=Number(/max-width:\s*([\d.]+)px/.exec(svg??'')?.[1])||0;
 useEffect(()=>{ drawn(svg); },[svg,drawn]);
 return <div className="made__pic" ref={ref}>{!done?<span className="gen">{c('diagramDrawing')}</span>:svg?<div style={wide?{width:`min(100%, ${Math.round(wide*1.4)}px)`}:undefined}><SvgPicture svg={svg} alt={c('diagramAlt')}/></div>
  :<div><p className="made__note">{c('diagramFailed')}</p><Source text={text}/></div>}</div>;
}

type Marking={on:boolean,over:(words:string)=>void,spot:(at:{where:string,words:string}|null)=>void,sent?:()=>void};
type Shown={title:string,text:string,name:string,kind:'page'|'svg'|'code'|'diagram'|'markdown'|'text',href?:string};
function Body({shown,cut,drawn,mark,c}:{shown:Shown,cut:boolean,drawn:(svg:string|null)=>void,mark:Marking,c:Text}) {
 const parts=useMemo(()=>shown.kind==='markdown'?parseReply(shown.text):null,[shown.kind,shown.text]);
 if(shown.kind==='page') return <AgentPage html={shown.text} title={shown.title} name={shown.name} c={c} fills sent={mark.sent} marking={mark.on} over={mark.over} spot={mark.spot}/>;
 if(shown.kind==='diagram') return <Diagram text={shown.text} drawn={drawn} c={c}/>;
 if(shown.kind==='svg') return <div className="made__pic"><SvgPicture svg={shown.text} alt={shown.title}/></div>;
 const note=cut&&<p className="made__note">{c('artifactCut')}</p>;
 if(parts) return <div className="made__doc md" dir={replyDirection(parts)}><MarkdownBlocks blocks={parts} c={c}/>{note}</div>;
 if(/\.csv$/i.test(shown.name)) return <div className="made__doc"><Table text={shown.text} c={c}/>{note}</div>;
 return <div className="made__doc">{shown.kind==='text'&&/\.(?:txt|log)$/i.test(shown.name)?<pre className="made__words" dir="auto">{shown.text}</pre>:<Source text={shown.text}/>}{note}</div>;
}

const types:Record<Shown['kind'],string>={page:'text/html',svg:'image/svg+xml',diagram:'image/svg+xml',code:'text/plain',markdown:'text/markdown',text:'text/plain'};
/** Saves words the page holds as a file. The address is the browser's own and is let go at once: nothing is ever opened at it. */
function save(text:string,name:string,type:string) {
 const url=URL.createObjectURL(new Blob([text],{type:`${type};charset=utf-8`}));
 const link=document.createElement('a'); link.href=url; link.download=name; link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function MadePane({what,from,texts,files,close,c}:{what:Made,from:RefObject<HTMLElement|null>,texts:string[],files:MessageFile[],close:()=>void,c:Text}) {
 const room=useRoom(from);
 const card='card' in what?what.card:null; const file='file' in what?what:null;
 // The versions the chat holds, and the card itself when the reply it is in is still being written.
 const versions=useMemo(()=>{
  if(!card||card.kind!=='artifact') return [];
  const kept=artifactVersions(texts,artifactKey(card));
  return 'version' in what&&what.version>kept.length||!kept.length?[...kept,card]:kept;
 },[card,texts,what]);
 // Which version is asked for; none follows the newest.
 const [asked,setAsked]=useState<number|null>(()=>card&&'version' in what&&what.version&&what.version<versions.length?what.version:null);
 const now=asked??versions.length;
 const [source,setSource]=useState(false);
 // A file is read again each time the Agent hands it over or changes it.
 const handed=file?files.filter(one=>one.name===file.file.name).length:0;
 const read=useFileText(file?.href??'',file&&(file.kind==='page'||file.kind==='svg')?whole:readable,file?handed+1:-1);
 const [drawing,setDrawing]=useState<string|null>(null);
 const shown:Shown|null=(()=>{
  if(file) return read?.text==null?null:{title:file.file.name,name:file.file.name,text:read.text,kind:file.kind,href:file.href};
  if(card?.kind==='diagram') return {title:c('diagramTitle'),name:madeFileName(card),text:card.text,kind:'diagram'};
  const one=versions[now-1]; if(!one) return null;
  // A named block is what its name says, as a file of that name is: a `.md` is a text, not its raw signs (#5451).
  return {title:one.title||one.name||c(one.type==='page'?'artifactPage':one.type==='svg'?'artifactSvg':'replyBlockCode'),name:madeFileName(one),text:one.text,kind:one.type==='code'?previewKind(one.name)??'code':one.type};
 })();
 const title=shown?.title??file?.file.name??'';
 const [copied,setCopied]=useState<boolean|null>(null);
 useEffect(()=>{ if(copied===null) return; const soon=setTimeout(()=>setCopied(null),1600); return ()=>clearTimeout(soon); },[copied]);

 // A spot being marked, and the words it is over now. Another version, or what the page is written in, ends it.
 const talk=usePageTalk(); const markButton=useRef<HTMLButtonElement>(null);
 const [marking,setMarking]=useState<{of:string,words:string}|null>(null);
 const drawnPage=shown?.kind==='page'&&!source?shown:null;
 const markOn=!!marking&&marking.of===drawnPage?.text;
 const closeButton=useRef<HTMLButtonElement>(null); const dialog=useRef<HTMLDialogElement>(null);
 const over=room?.over; const takePlace=useDetailsPlace();
 // The chat makes room beside itself (app/conversation/turn-cards.css), said before the effect below scrolls to the card.
 const beside=room&&!room.over?room.at:null;
 useLayoutEffect(()=>markHolder(beside,'.convo','data-made'),[beside]);
 useLayoutEffect(()=>{
  if(over===undefined) return;
  if(over) { if(dialog.current&&!dialog.current.open) dialog.current.showModal(); }
  closeButton.current?.focus({preventScroll:true});
  // The chat is narrower beside the pane: the card that was pressed stays in sight.
  if(!over) from.current?.scrollIntoView({block:'nearest'});
  return over?undefined:takePlace(close);
 },[over,close,from,takePlace]);
 if(!room) return null;
 const mark:Marking={on:markOn,over:words=>setMarking(on=>on&&{...on,words}),...(over?{sent:close}:{}),spot:at=>{
  setMarking(null);
  if(!at) { markButton.current?.focus(); return; }
  // The box is under a pane that covers the chat: it makes room for the words the person writes next.
  if(over) close();
  talk?.quote?.(spotQuote({page:drawnPage?.name??title,...(versions.length>1?{version:now}:{}),...at}));
 }};

 const drawnKind=shown&&(shown.kind==='page'||shown.kind==='svg'||shown.kind==='diagram'||shown.kind==='markdown');
 const downloadable=shown&&(shown.kind!=='diagram'||drawing);
 const inside:ReactNode=<>
  <header className="made__head">
   <div className="made__titles"><h2 className="made__t" dir="auto">{title}</h2>
    {versions.length>1&&<span className="made__steps" role="group" aria-label={c('artifactVersionOf',now,versions.length)}>
     <button type="button" className="circle-btn" aria-label={c('artifactOlder')} title={c('artifactOlder')} disabled={now<=1} onClick={()=>setAsked(now-1)}><ShellIcon name="forward"/></button>
     <span className="num" role="status">{c('artifactVersionOf',now,versions.length)}</span>
     <button type="button" className="circle-btn" aria-label={c('artifactNewer')} title={c('artifactNewer')} disabled={now>=versions.length} onClick={()=>setAsked(now+1>=versions.length?null:now+1)}><ShellIcon name="back"/></button>
    </span>}</div>
   <div className="made__acts">
    {drawnPage&&talk?.quote&&<button ref={markButton} type="button" className="circle-btn" aria-pressed={markOn} aria-label={c('pageMark')} title={c('pageMark')} onClick={()=>setMarking(markOn?null:{of:drawnPage.text,words:''})}><ShellIcon name="chat"/></button>}
    {drawnKind&&<button type="button" className="circle-btn" aria-pressed={source} aria-label={c('artifactSource')} title={c('artifactSource')} onClick={()=>setSource(!source)}><ShellIcon name="code"/></button>}
    {shown&&<button type="button" className="circle-btn" aria-label={c(copied?'messageCopied':copied===false?'messageNotCopied':'messageCopy')} title={c('messageCopy')} onClick={()=>void writeClipboard(shown.text,source?'':shown.kind==='markdown'?replyHtml(shown.text):fileHtml(shown.name,shown.text)).then(setCopied)}><ShellIcon name={copied?'check':'copy'}/></button>}
    {shown?.href?<a className="circle-btn" href={shown.href} download={shown.name} aria-label={c('artifactDownload')} title={c('artifactDownload')}><ShellIcon name="download"/></a>
     :downloadable&&<button type="button" className="circle-btn" aria-label={c('artifactDownload')} title={c('artifactDownload')} onClick={()=>save(shown.kind==='diagram'?drawing!:shown.text,shown.name,types[shown.kind])}><ShellIcon name="download"/></button>}
    <button ref={closeButton} type="button" className="circle-btn" aria-label={c('artifactClose')} title={c('artifactClose')} onClick={close}><ShellIcon name="x"/></button>
   </div>
  </header>
  <div className="made__body" data-kind={source?'source':shown?.kind}>
   {markOn&&<p className="made__mark" role="status">{marking.words?<span dir="auto">{marking.words}</span>:<span>{c('pageMarkHow')}<span className="made__keys"> {c('pageMarkKeys')}</span></span>}</p>}
   {!shown?<p className="made__note" role="status">{c(read?'previewFailed':'previewReading')}</p>:source?<div className="made__doc"><Source text={shown.text}/></div>
    :<Body shown={shown} cut={!!file&&!!read?.cut} drawn={setDrawing} mark={mark} c={c}/>}
  </div></>;
 return createPortal(over
  ?<dialog ref={dialog} className="made made--over" aria-label={title} onKeyDown={event=>{ if(event.key==='Escape') event.stopPropagation(); }}
    onCancel={event=>{ event.preventDefault(); close(); }}>{inside}</dialog>
  :<aside id="made" className="made" aria-label={title} tabIndex={-1} onKeyDown={event=>{ if(event.key==='Escape') { event.stopPropagation(); close(); } }}>{inside}<PanelEdge part="beside" controls="made"/></aside>,room.at);
}
