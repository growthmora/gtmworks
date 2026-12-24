'use client';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import { useSiteConsent } from '@/lib/embed-consent';
import { artifactKey, pageDocument, svgAddress, videoDocument, type Card } from '@/lib/reply-embeds.mjs';
import { MdBlock, MarkdownBlocks } from '@/app/reply-markdown';
import { parseReply } from '@/lib/reply-markdown.mjs';
import { useOpenMade } from '@/app/artifact-area';
import type { MessageFile } from '@/lib/conversations';

// The cards a reply leaves under its words (#1489, spec #1460 B15, B17 and G19; design-reference-conversation/
// 5-reading-a-reply.html, "The cards a Turn leaves" and "Embeds and consent"): an artifact the Agent wrote, a Mermaid
// diagram, a video or a link, and a preview of a file it handed over. One frame for all of them (`.tcard`).
// - Anything an Agent made that could run (a page) runs in an isolated frame (AgentPage) where it cannot read gtmworks's
//   session or reach its routes. An SVG and a diagram are drawn as pictures, where no script runs.
// - Nothing loads from another site before its person agrees (EmbedCard); their answer is kept in their browser, for
//   that site (lib/embed-consent.ts).

type Text=(key:string,...values:unknown[])=>string;

// A sentence with one value set apart (a site's name in bold): the catalogue's words around it, the value as written.
function around(c:Text,key:string,value:ReactNode,...rest:unknown[]) {
 const [before,after='']=c(key,'\u0000',...rest).split('\u0000');
 return <>{before}{value}{after}</>;
}

function Frame({icon,title,meta,end,label,kind,className='',children}:{icon:ShellIconName,title:ReactNode,meta:ReactNode,end?:ReactNode,label:string,kind:string,className?:string,children?:ReactNode}) {
 return <section className={`tcard ${className}`} aria-label={label} data-card={kind}>
  <div className="tcard__head"><span className="tcard__ic"><ShellIcon name={icon}/></span>
   <span className="tcard__titles"><span className="tcard__t" dir="auto">{title}</span><span className="tcard__m" role="status">{meta}</span></span>
   {end&&<span className="tcard__end">{end}</span>}</div>
  {children}
 </section>;
}
// An SVG drawn as a picture, where no script runs; code as code with Copy; the count of lines written so far.
// eslint-disable-next-line @next/next/no-img-element -- an SVG drawn as a picture, never an optimised image
export const SvgPicture=({svg,alt}:{svg:string,alt:string})=><img className="tcard__pic" src={svgAddress(svg)} alt={alt}/>;
export const CodeView=({text,c}:{text:string,c:Text})=><MdBlock what="code" copy={text} c={c}><pre className="mdcode"><code>{text}</code></pre></MdBlock>;
const Generating=({lines,c}:{lines:number,c:Text})=><span className="gen">{c(...counted('artifactGenerating',lines))}</span>;
const Placeholder=()=><div className="tcard__body"><span className="art__sk" aria-hidden="true"><i className="sk"/><i className="sk"/><i className="sk"/></span></div>;

// A page an Agent made, running in frames of its own (lib/reply-embeds.mjs pageDocument): sandboxed with scripts alone, it
// cannot read gtmworks's cookies, session or storage, nor touch the page around it, request any address, or move its own
// frame elsewhere. It draws and runs what it holds, and nothing else.
export function AgentPage({html,title,c,small=false}:{html:string,title:string,c:Text,small?:boolean}) {
 const document=useMemo(()=>pageDocument(html,title),[html,title]);
 return <iframe className={`apage${small?' apage--small':''}`} sandbox="allow-scripts" srcDoc={document} title={c('artifactPageFrame',title)} referrerPolicy="no-referrer" allow=""/>;
}

const artifactIcons={page:'page',svg:'image',code:'code'} as const;
const artifactKinds={page:'artifactPage',svg:'artifactSvg',code:'replyBlockCode'} as const;
// An artifact: "Generating… N lines" while its block is written, never a guessed share; "Not finished" when its run
// stopped first; finished, its name and lines, its version in the Conversation, and Open, which draws it large beside the
// chat, or over it on a phone (app/artifact-pane.tsx, #4562).
function ArtifactCard({card,version,writing,c}:{card:Extract<Card,{kind:'artifact'}>,version:number,writing:boolean,c:Text}) {
 const openMade=useOpenMade();
 const generating=card.open&&writing;
 // A run stopped or cut off before the block closed left part of an artifact: it says so, and is never opened as finished.
 const unfinished=card.open&&!writing;
 const title=card.title||card.name||c(artifactKinds[card.type]);
 const lines=c(...counted('artifactLines',card.lines));
 const meta=generating?<Generating lines={card.lines} c={c}/>:unfinished?<bdi>{c('artifactUnfinished',lines)}</bdi>
  :card.name?<bdi>{c('artifactMeta',card.name,lines)}</bdi>:lines;
 const end=card.open?null:<>
  {version>0&&<span className="tcard__badge" aria-label={c('artifactVersion',version)}>{c('artifactVersionShort',version)}</span>}
  <button type="button" className="tcard__btn" onClick={event=>openMade({card,version},event.currentTarget)}>{c('artifactOpen')}</button></>;
 return <Frame icon={artifactIcons[card.type]} title={title} meta={meta} end={end} label={c('artifactLabel',title)} kind={`artifact-${card.type}`}>
  {generating&&<Placeholder/>}
 </Frame>;
}

// Mermaid is loaded only when a reply holds a diagram, and draws one at a time: it measures in the page as it draws.
let mermaid:Promise<typeof import('mermaid').default>|null=null;
let queue:Promise<unknown>=Promise.resolve();
let drawn=0;
const darkText=(colour:string)=>{
 const [r=0,g=0,b=0]=(colour.match(/\d+(\.\d+)?/g)??[]).map(Number);
 return (0.2126*r+0.7152*g+0.0722*b)/255>0.5;
};
function drawDiagram(text:string,dark:boolean):Promise<string> {
 mermaid??=import('mermaid').then(module=>module.default);
 const draw=queue.then(async()=>{
  const library=await mermaid!;
  // Strict: the diagram's words are words, and a link or a script in it is taken out. Labels are drawn as SVG text, so
  // the picture needs nothing beside itself.
  library.initialize({startOnLoad:false,securityLevel:'strict',theme:dark?'dark':'neutral',htmlLabels:false,flowchart:{htmlLabels:false},suppressErrorRendering:true});
  const {svg}=await library.render(`reply-diagram-${++drawn}`,text);
  return svg;
 });
 queue=draw.catch(()=>{});
 return draw;
}
/** A diagram's drawing once it is asked for: null while it is drawn, its `svg` null when it could not be. `ref`: where it is
 * shown, whose words' colour says whether it is drawn for the dark. */
export function useDrawing(text:string,asked:boolean,ref:RefObject<HTMLElement|null>) {
 const [svg,setSvg]=useState<{text:string,svg:string|null}|null>(null);
 useEffect(()=>{
  if(!asked) return;
  let live=true;
  const dark=darkText(getComputedStyle(ref.current??document.body).color);
  drawDiagram(text,dark).then(drawing=>{ if(live) setSvg({text,svg:drawing}); },()=>{ if(live) setSvg({text,svg:null}); });
  return ()=>{ live=false; };
 },[text,asked,ref]);
 return svg?.text===text?svg:null;
}
// A Mermaid block drawn as its diagram: the reply's own words, drawn in the page, shown as a picture. One it cannot draw
// shows its words, with a line that says so.
// It is drawn when its person asks (design-reference-layout, #3706: "The preview draws when you ask."), as a video or a
// link loads; Mermaid is a format, not a site, so the line says the preview is drawn, not that something loads.
function DiagramCard({card,writing,c}:{card:Extract<Card,{kind:'diagram'}>,writing:boolean,c:Text}) {
 const ref=useRef<HTMLElement>(null);
 const [asked,setAsked]=useState(false);
 const openMade=useOpenMade();
 const generating=card.open&&writing;
 const done=useDrawing(card.text,asked&&!generating,ref);
 const meta=generating?<Generating lines={card.text.split('\n').length} c={c}/>
  :!asked?c('diagramMeta'):!done?<span className="gen">{c('diagramDrawing')}</span>:done.svg?c('diagramMeta'):c('diagramFailed');
 return <section ref={ref} className="tcard" aria-label={c('diagramTitle')} data-card="diagram">
  <div className="tcard__head"><span className="tcard__ic"><ShellIcon name="diagram"/></span>
   <span className="tcard__titles"><span className="tcard__t">{c('diagramTitle')}</span><span className="tcard__m" role="status">{meta}</span></span>
   {!card.open&&<span className="tcard__end"><button type="button" className="tcard__btn" onClick={event=>openMade({card,version:0},event.currentTarget)}>{c('artifactOpen')}</button></span>}</div>
  {!asked&&!generating?<div className="gate gate--diagram">
   <span className="gate__ic"><ShellIcon name="diagram"/></span>
   <p className="gate__t">{c('diagramGate')}</p>
   <div className="gate__acts"><button type="button" className="tcard__btn" onClick={()=>setAsked(true)}><ShellIcon name="play"/><span>{c('embedLoadLink')}</span></button></div>
  </div>
  :!done?<Placeholder/>:<div className="tcard__body">{done.svg
   ?<div className="tcard__frame"><SvgPicture svg={done.svg} alt={c('diagramAlt')}/></div>
   :<CodeView text={card.text} c={c}/>}</div>}
 </section>;
}

type LinkCard={title:string,description:string,site:string,image:string|null};
// A link's card once its person agreed: its title, one line and its site, read by the server from the page's own head
// (app/api/link-card). A page that cannot be read keeps its address.
function LinkCardBody({url,host}:{url:string,host:string}) {
 const [card,setCard]=useState<{url:string,card:LinkCard|null}|null>(null);
 useEffect(()=>{
  let live=true;
  fetch(`/api/link-card?url=${encodeURIComponent(url)}`,{credentials:'same-origin'})
   .then(response=>response.ok?response.json() as Promise<LinkCard>:null).catch(()=>null)
   .then(read=>{ if(live) setCard({url,card:read}); });
  return ()=>{ live=false; };
 },[url]);
 const read=card?.url===url?card:null;
 if(!read) return <div className="lcard is-loading" aria-hidden="true"><span className="lcard__img"/><span className="lcard__txt"><i className="sk"/><i className="sk"/></span></div>;
 const said=read.card;
 return <a className="lcard" href={url} target="_blank" rel="noreferrer noopener" referrerPolicy="no-referrer">
  {/* eslint-disable-next-line @next/next/no-img-element -- the page's own picture, read by the server: the browser asks no site for it */}
  {said?.image?.startsWith('data:image/')?<img className="lcard__img" src={said.image} alt="" referrerPolicy="no-referrer"/>:<span className="lcard__img" aria-hidden="true">{host.slice(0,2).toUpperCase()}</span>}
  <span className="lcard__txt"><span className="lcard__t" dir="auto">{said?.title||address(url)}</span>
   {!!said?.description&&<span className="lcard__d" dir="auto">{said.description}</span>}
   <span className="lcard__h"><ShellIcon name="globe"/><bdi>{said?.site||host}</bdi></span></span></a>;
}
const address=(url:string)=>url.replace(/^https?:\/\//i,'').replace(/\/$/,'');

// A link nobody loaded yet: one quiet row, its address, "Load preview" and "Open link" (#4398 changed it: the approved
// design's box, still in design-reference-conversation/, took a third of a phone for one title and one line). What a yes
// means is the button's tooltip and description. Nothing is asked of the site, by the browser or the server, before it.
function LinkRow({url,host,onLoad,c}:{url:string,host:string,onLoad:()=>void,c:Text}) {
 return <section className="tcard" aria-label={address(url)} data-card="embed-link">
  <div className="linkrow"><ShellIcon name="link"/><bdi className="linkrow__at" dir="ltr" title={url}>{address(url)}</bdi>
   <button type="button" className="tcard__btn" aria-label={c('embedLoadLinkFrom',host)} title={c('embedLoadLinkNote',host)} onClick={onLoad}>{c('embedLoadLink')}</button>
   <a className="tcard__link" href={url} target="_blank" rel="noreferrer noopener" referrerPolicy="no-referrer" aria-label={c('embedOpenLinkAt',host)}><ShellIcon name="external"/><span>{c('embedOpenLink')}</span></a></div>
 </section>;
}

// A video or a link from another site. Before its person agrees, nothing loads from there: a video's card says where it
// comes from, keeps the content's shape, and has Load, with "Open link" as the other way; a link is one row (LinkRow).
// Agreeing is kept for that site in their browser, so its other embeds load at once, now and when they come back.
function EmbedCard({card,c}:{card:Extract<Card,{kind:'embed'}>,c:Text}) {
 const [agreed,agree]=useSiteConsent(card.host);
 const opens=useRef<HTMLAnchorElement>(null); const asked=useRef(false);
 // The button a keyboard pressed is gone once the preview takes the row's place: the focus goes on to the same link.
 useEffect(()=>{ if(agreed&&asked.current) { asked.current=false; opens.current?.focus({preventScroll:true}); } },[agreed]);
 const video=card.type==='video';
 if(!video&&!agreed) return <LinkRow url={card.url} host={card.host} onLoad={()=>{ asked.current=true; agree(); }} c={c}/>;
 const host=<b><bdi>{card.host}</bdi></b>;
 const title=video?(agreed?c('embedVideoTitle'):c('embedVideoFrom',card.host)):c('embedLinkTitle');
 const open=<a ref={opens} className="tcard__link" href={card.url} target="_blank" rel="noreferrer noopener" referrerPolicy="no-referrer"><ShellIcon name="external"/><span>{c('embedOpenLink')}</span></a>;
 return <Frame icon={video?'video':'link'} title={<bdi>{title}</bdi>} meta={agreed?<bdi>{c('embedLoadedFrom',card.host)}</bdi>:c('embedNotLoaded')} end={open} label={title} kind={`embed-${card.type}`}>
  {!agreed?<div className="gate gate--video">
   <span className="gate__ic"><ShellIcon name="lock"/></span>
   <p className="gate__t">{around(c,'embedVideoGate',host)}</p>
   <div className="gate__acts"><button type="button" className="tcard__btn" onClick={agree}><ShellIcon name="play"/><span>{c('embedLoadVideo')}</span></button></div>
   <p className="gate__kept">{around(c,'embedKept',host)}</p>
  </div>
  :video&&card.play?<div className="vid">{card.play.via==='file'
   ?<iframe className="vid__el" sandbox="" srcDoc={videoDocument(card.play.src,card.host,c('embedVideoTitle'))} title={c('embedVideoFrom',card.host)}
     referrerPolicy="no-referrer" allow="fullscreen; picture-in-picture" allowFullScreen/>
   :<iframe className="vid__el" src={card.play.src} title={c('embedVideoFrom',card.host)} referrerPolicy="strict-origin-when-cross-origin"
     sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen/>}</div>
  :<LinkCardBody url={card.url} host={card.host}/>}
 </Frame>;
}

/** The cards of one reply, in the order it said them. `before`: how many of each artifact came earlier in the
 * Conversation, for its version (lib/reply-embeds.mjs artifactsBefore). */
export function ReplyCards({cards,before,writing,c}:{cards:Card[],before?:Map<string,number>,writing:boolean,c:Text}) {
 if(!cards.length) return null;
 const seen=new Map<string,number>();
 return <div className="tcards">{cards.map((card,index)=>{
  if(card.kind==='artifact') {
   const key=artifactKey(card);
   const version=key?(before?.get(key)??0)+(seen.get(key)??0)+1:0;
   if(key) seen.set(key,(seen.get(key)??0)+1);
   return <ArtifactCard key={index} card={card} version={version} writing={writing} c={c}/>;
  }
  if(card.kind==='diagram') return <DiagramCard key={index} card={card} writing={writing} c={c}/>;
  return <EmbedCard key={`${index}:${card.url}`} card={card} c={c}/>;
 })}</div>;
}

// A file's words, read from its own route when its preview is drawn: the first part only, as a preview shows. `cut`: more of
// it follows. `again`: read once more when it changes, what was read before staying until then.
const previewBytes=512*1024;
export function useFileText(url:string,most=previewBytes,again=0) {
 const [read,setRead]=useState<{url:string,text:string|null,cut:boolean}|null>(null);
 useEffect(()=>{
  if(!url) return;
  let live=true;
  const controller=new AbortController();
  (async()=>{
   const response=await fetch(url,{credentials:'same-origin',signal:controller.signal,...(again?{cache:'no-store' as const}:{})});
   if(!response.ok||!response.body) return null;
   const reader=response.body.getReader();
   const chunks:Uint8Array[]=[]; let size=0;
   while(size<=most) {
    const {done,value}=await reader.read();
    if(done) break;
    chunks.push(value); size+=value.length;
   }
   void reader.cancel().catch(()=>{});
   const all=new Uint8Array(Math.min(size,most)); let at=0;
   for(const chunk of chunks) { const part=chunk.subarray(0,all.length-at); all.set(part,at); at+=part.length; if(at>=all.length) break; }
   return {text:new TextDecoder().decode(all),cut:size>most};
  })().catch(()=>null).then(found=>{ if(live) setRead({url,text:found?.text??null,cut:found?.cut??false}); });
  return ()=>{ live=false; controller.abort(); };
 },[url,most,again]);
 return read?.url===url?read:null;
}

export type PreviewKind='page'|'svg'|'markdown'|'text';
const previewIcons={page:'globe',svg:'image',markdown:'file',text:'file'} as const;
/** A file the Agent handed over, previewed under its reply: a page drawn small and running isolated, an SVG as a picture,
 * Markdown drawn, plain text as it is. The first part shows, fading, with Show all; `onClose` adds ×. */
export function FilePreview({file,kind,href,agent,c,onClose}:{file:MessageFile,kind:PreviewKind,href:string,agent?:string,c:Text,onClose?:()=>void}) {
 const read=useFileText(href);
 const [all,setAll]=useState(false);
 const id=useId();
 const text=read?.text??null;
 const parts=useMemo(()=>kind==='markdown'&&text?parseReply(text):null,[kind,text]);
 const lines=read?.text?read.text.replace(/\n$/,'').split('\n').length:0;
 const meta=!read?<span className="gen">{c('previewReading')}</span>:read.text===null?c('previewFailed')
  :kind==='page'?(agent?c('previewPageBy',agent):c('previewPage')):c('previewMeta',c(...counted('artifactLines',lines)));
 const folds=kind==='markdown'||kind==='text';
 const openMade=useOpenMade();
 const end=<>{!!read?.text&&<button type="button" className="tcard__btn" onClick={event=>openMade({file,kind,href},event.currentTarget)}>{c('artifactOpen')}</button>}
  {folds&&read?.text&&<button type="button" className="link-btn" aria-expanded={all} aria-controls={id} onClick={()=>setAll(!all)}>{c(all?'previewShowLess':'previewShowAll')}</button>}
  {onClose&&<button type="button" className="tcard__x" aria-label={c('previewClose')} title={c('previewClose')} onClick={onClose}><ShellIcon name="x"/></button>}</>;
 return <Frame icon={previewIcons[kind]} title={<bdi>{file.name}</bdi>} meta={meta} end={end} label={c('previewLabel',file.name)} kind={`preview-${kind}`} className={folds?`pvc${all?' is-open':''}`:''}>
  {!read?<Placeholder/>:read.text===null?null
   :kind==='page'?<div className="tcard__body"><AgentPage html={read.text} title={file.name} c={c} small/></div>
   :kind==='svg'?<div className="tcard__body"><SvgPicture svg={read.text} alt={file.name}/></div>
   :parts?<div className="pvc__body md md--sm" id={id}><MarkdownBlocks blocks={parts} c={c}/></div>
   :<div className="pvc__body" id={id}><pre className="mdcode">{read.text}</pre></div>}
 </Frame>;
}
