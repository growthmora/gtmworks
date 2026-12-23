'use client';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, useId, type FocusEvent, type MouseEvent, type ReactNode } from 'react';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { writeClipboard } from '@/lib/clipboard';
import { plainOf, type Block, type Inline } from '@/lib/reply-markdown.mjs';
import { lineDirection } from '@/lib/card-description.mjs';
import { isolate, joinsRuns, otherRuns, ownDirection, scriptIn } from '@/lib/bidi';
import type { MessageFile } from '@/lib/conversations';

// A reply drawn as Markdown, and a long message folded (#1474, spec #1460 B16 and B50;
// design-reference-conversation/5-reading-a-reply.html, "Markdown" and "The fold"). One drawing for the private
// Conversation and the Team chat: both draw their messages with ConversationTurns (app/conversation-thread.tsx), and the
// live reply is drawn by LiveTurn (app/run-activity.tsx) with the same parts.
// lib/reply-markdown.mjs reads the words into parts; this file draws each part as React elements, never as HTML, so
// nothing in a reply runs as script or loads from outside the install.

type Text=(key:string,...values:unknown[])=>string;
type FileHref=(file:MessageFile)=>string;
// A file link that opens its file's preview in place under the reply (#1489), for a file the reply handed over that has one.
export type FilePreviews={has:(file:MessageFile)=>boolean,open:(file:MessageFile)=>boolean,toggle:(file:MessageFile)=>void};
// Each framed block: its name, its icon, and what its Copy says in each state (keys written out, so each is found).
const blockKinds={
 table:{name:'replyBlockTable',icon:'table',copy:{idle:'replyCopyTable',done:'replyCopiedTable',fail:'replyNotCopiedTable'}},
 code:{name:'replyBlockCode',icon:'code',copy:{idle:'replyCopyCode',done:'replyCopiedCode',fail:'replyNotCopiedCode'}},
 terminal:{name:'replyBlockTerminal',icon:'terminal',copy:{idle:'replyCopyTerminal',done:'replyCopiedTerminal',fail:'replyNotCopiedTerminal'}},
} as const;
type BlockKind=keyof typeof blockKinds;
type CopyState='idle'|'done'|'fail';
const copyLook:Record<CopyState,{icon:ShellIconName,className:string,label:string}>={
 idle:{icon:'copy',className:'copy',label:'replyCopy'},
 done:{icon:'check',className:'copy is-done',label:'replyCopied'},
 fail:{icon:'x',className:'copy is-fail',label:'replyNotCopied'},
};

// Copy, then "Copied" with a tick for two seconds, or "Not copied" in red when the browser refuses (NOTES: Steps,
// Copy; PROPOSALS 4 and 20). Its name says what it copies.
function CopyButton({text,what,c}:{text:string,what:BlockKind,c:Text}) {
 const names=blockKinds[what].copy;
 return <CopyPill text={text} names={{idle:c(names.idle),done:c(names.done),fail:c(names.fail)}} c={c}/>;
}
// The same Copy for any part (an opened Step's fields too, #1475): `names` is what it says it copies, in each state.
export function CopyPill({text,names,c}:{text:string,names:Record<CopyState,string>,c:Text}) {
 const [state,setState]=useState<CopyState>('idle');
 const timer=useRef<ReturnType<typeof setTimeout>>(undefined);
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 const copy=async()=>{
  setState(await writeClipboard(text)?'done':'fail');
  clearTimeout(timer.current); timer.current=setTimeout(()=>setState('idle'),2000);
 };
 const look=copyLook[state];
 return <button type="button" className={look.className} onClick={()=>void copy()} aria-label={names[state]}>
  <ShellIcon name={look.icon}/><span>{c(look.label)}</span></button>;
}

// Tables, code and terminal output sit in a quiet frame with a small name and Copy.
export function MdBlock({what,copy,c,children}:{what:BlockKind,copy:string,c:Text,children:ReactNode}) {
 const {name,icon}=blockKinds[what];
 return <div className="mdblock"><div className="mdblock__h"><span className="mdblock__n"><ShellIcon name={icon}/>{c(name)}</span><CopyButton text={copy} what={what} c={c}/></div>{children}</div>;
}

// A link's path names a file the reply handed over when its last part is that file's name: it opens the file's own
// route, as the file's chip under the reply does. Any other path is the link's words alone.
const fileNamed=(path:string,files:MessageFile[])=>{
 let name=path.split(/[?#]/)[0].split('/').at(-1)??'';
 try { name=decodeURIComponent(name); } catch { /* the name as written */ }
 return files.find(file=>file.name===name&&file.state!=='notNow');
};

// A reply's words in their main language, by the same rule as a Card's own words (#1042, #4165): lineDirection counts
// the words, and the other script's runs and inline code are isolated so names, quotes, brackets and full stops stay in
// place. A run crosses bold, italic and links, as a Card's does, and code stays left to right.
const inlineWords=(parts:Inline[]):string=>parts.map(part=>part.kind==='text'?part.text:part.kind==='code'?`\`${part.text}\``:part.kind==='break'?'\n':inlineWords(part.children)).join('');
const blockWords=(block:Block):string=>{
 switch(block.kind) {
  case 'heading': case 'paragraph': return inlineWords(block.inline);
  case 'list': return block.items.map(item=>[inlineWords(item.inline),...item.blocks.map(blockWords)].filter(Boolean).join('\n')).join('\n');
  case 'table': return [...block.head,...block.rows.flat()].map(inlineWords).join(' ');
  case 'code': return '';
 }
};
const blocksWords=(blocks:Block[]):string=>blocks.map(blockWords).filter(Boolean).join('\n');
// A reply's own direction: the main language of all its prose words, never code, headings or cells alone.
export const replyDirection=(blocks:Block[]):'rtl'|'ltr'|'auto'=>ownDirection(blocksWords(blocks));

function Phrasing({parts,files,href,previews,rtl}:{parts:Inline[],files:MessageFile[],href?:FileHref,previews?:FilePreviews,rtl?:boolean}):ReactNode {
 const drawn=(part:Inline,index:number|string,inside?:boolean):ReactNode=>{
  switch(part.kind) {
   case 'text': return part.text;
   case 'break': return <br key={index}/>;
   case 'code': return <code key={index} dir="ltr">{part.text}</code>;
   case 'strong': return <strong key={index}><Phrasing parts={part.children} files={files} href={href} previews={previews} rtl={inside}/></strong>;
   case 'em': return <em key={index}><Phrasing parts={part.children} files={files} href={href} previews={previews} rtl={inside}/></em>;
   case 'link': return <a key={index} className="link" href={part.href} target="_blank" rel="noreferrer"><Phrasing parts={part.children} files={files} href={href} previews={previews} rtl={inside}/></a>;
   case 'file': {
    const file=href&&fileNamed(part.path,files);
    const words=<Phrasing parts={part.children} files={files} href={href} previews={previews} rtl={inside}/>;
    if(!file||!href) return <span key={index}>{words}</span>;
    // A file with a preview opens it in place, under the reply (NOTES: Markdown, a file link); any other opens its route.
    if(previews?.has(file)) return <button key={index} type="button" className="flink" aria-expanded={previews.open(file)} onClick={()=>previews.toggle(file)} data-file={file.key}><ShellIcon name="file"/><span>{words}</span></button>;
    return <a key={index} className="flink" href={href(file)} target="_blank" rel="noreferrer" data-file={file.key}><ShellIcon name="file"/><span>{words}</span></a>;
   }
  }
 };
 if(rtl===undefined) return parts.map((part,index)=>drawn(part,index));
 // Each piece of the line: a run of the other script, a piece that may join two runs, or one that keeps the line's own.
 const pieces:{kind:'run'|'join'|'own',node:ReactNode}[]=[];
 parts.forEach((part,index)=>{
  if(part.kind==='text') { otherRuns(part.text,rtl).forEach((bit,at)=>{ if(bit) pieces.push({kind:at%2?'run':joinsRuns(bit,rtl)?'join':'own',node:<Fragment key={`${index}.${at}`}>{bit}</Fragment>}); }); return; }
  if(part.kind==='code'||part.kind==='break') { pieces.push({kind:'own',node:drawn(part,index)}); return; }
  const text=plainOf(part.children), script=scriptIn(text,rtl);
  pieces.push(script==='other'?{kind:'run',node:drawn(part,index)}:script==='none'&&joinsRuns(text,rtl)?{kind:'join',node:drawn(part,index)}:{kind:'own',node:drawn(part,index,rtl)});
 });
 const out:ReactNode[]=[];
 for(let at=0;at<pieces.length;at+=1) {
  if(pieces[at].kind!=='run') { out.push(pieces[at].node); continue; }
  let last=at;
  for(let next=at+1;next<pieces.length&&pieces[next].kind!=='own';next+=1) if(pieces[next].kind==='run') last=next;
  out.push(<bdi key={`run${at}`} dir={rtl?'ltr':'rtl'}>{pieces.slice(at,last+1).map(piece=>piece.node)}</bdi>);
  at=last;
 }
 return out;
}

function blockParts(blocks:Block[],c:Text,files:MessageFile[],bubbleDir:'rtl'|'ltr'|'auto',href?:FileHref,previews?:FilePreviews):ReactNode[] {
 const ownDir=(words:string)=>lineDirection(words)||bubbleDir;
 const words=(parts:Inline[],dir:'rtl'|'ltr'|'auto')=><Phrasing parts={parts} files={files} href={href} previews={previews} rtl={dir==='auto'?undefined:dir==='rtl'}/>;
 return blocks.map((block,index)=>{
  switch(block.kind) {
   case 'heading': {
    const dir=ownDir(blockWords(block));
    return block.level===2?<h2 key={index} dir={dir}>{words(block.inline,dir)}</h2>:<h3 key={index} dir={dir}>{words(block.inline,dir)}</h3>;
   }
   case 'paragraph': {
    const dir=ownDir(blockWords(block));
    return <p key={index} dir={dir}>{words(block.inline,dir)}</p>;
   }
   case 'list': {
    const items=block.items.map((item,at)=>{
     const dir=ownDir(blockWords({kind:'list',ordered:false,start:1,items:[item]}));
     return <li key={at} dir={dir}>{words(item.inline,dir)}{blockParts(item.blocks,c,files,bubbleDir,href,previews)}</li>;
    });
    const dir=ownDir(blockWords(block));
    return block.ordered?<ol key={index} dir={dir} start={block.start===1?undefined:block.start}>{items}</ol>:<ul key={index} dir={dir}>{items}</ul>;
   }
   case 'table': {
    const end=(at:number)=>block.align[at]==='end'?'n':undefined;
    const dir=ownDir(blockWords(block));
    const cell=(part:Inline[],key:number,Tag:'th'|'td',more:Record<string,unknown>={})=>{
     const cellDir=ownDir(inlineWords(part));
     return <Tag key={key} dir={cellDir} className={end(key)} {...more}>{words(part,cellDir)}</Tag>;
    };
    return <MdBlock key={index} what="table" copy={block.copy} c={c}><div className="table-wrap"><table dir={dir}>
     <thead><tr>{block.head.map((part,at)=>cell(part,at,'th',{scope:'col'}))}</tr></thead>
     <tbody>{block.rows.map((row,line)=><tr key={line}>{row.map((part,at)=>cell(part,at,'td'))}</tr>)}</tbody>
    </table></div></MdBlock>;
   }
   case 'code': return block.terminal
    ?<MdBlock key={index} what="terminal" copy={block.copy} c={c}><pre className="mdcode term" dir="ltr">{block.terminal.map((run,at)=>run.tone?<span key={at} className={`t-${run.tone}`}>{run.text}</span>:run.text)}</pre></MdBlock>
    :<MdBlock key={index} what="code" copy={block.copy} c={c}><pre className="mdcode" dir="ltr"><code>{block.copy}</code></pre></MdBlock>;
  }
 });
}


// A message longer than eight lines shows its first eight, fading, with "Expand message"; expanded, the whole message
// with "Collapse message". The fold is about length only: the whole message is there (NOTES: The fold). Whether a
// message is long is measured where it is drawn, at its width; `open` starts it expanded (a reply that landed while its
// person watched it being written, so it does not fold away under them). A message still being written never folds.
// `time`: drawn beside the bubble in its row, as a person's message has it; the fold's button is under the row.
export function Bubble({className,c,dir='auto',fold=true,open:opened=false,writing,time,onClick,children}:{className:string,c:Text,dir?:'rtl'|'ltr'|'auto',fold?:boolean,open?:boolean,writing?:boolean,time?:ReactNode,onClick?:(event:MouseEvent<HTMLDivElement>)=>void,children:ReactNode}) {
 const ref=useRef<HTMLDivElement>(null);
 const id=useId();
 const [long,setLong]=useState(false);
 // The person's own press wins; until then it follows `open`, so a reply that lands under its person after it was
 // first drawn opens then.
 // Once opened that way it stays open when a later reply lands and takes `open` from it.
 const [pressed,setPressed]=useState<boolean|null>(null);
 const [kept,setKept]=useState(opened);
 if(opened&&!kept) setKept(true);
 const open=pressed??kept;
 useLayoutEffect(()=>{
  const bubble=ref.current;
  if(!fold||!bubble) return;
  const measure=()=>{
   const style=getComputedStyle(bubble);
   const line=parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.7;
   const edge=parseFloat(style.paddingTop)+parseFloat(style.paddingBottom);
   // Over eight lines and a little more: a message one line past the fold is not folded to hide that line. Measured
   // again as its width changes, folded or not (the full height is its scroll height either way).
   setLong(bubble.scrollHeight>line*8+edge+line/2);
  };
  measure();
  const watch=new ResizeObserver(measure);
  watch.observe(bubble);
  return ()=>watch.disconnect();
 },[fold]);
 const folded=fold&&long&&!open;
 // A link or Copy under the fold is still reached by Tab: focus there opens the message, so it is never hidden.
 // Where it sits is read in the message's own content: focus may already have scrolled the clipped bubble to it.
 const reveal=(event:FocusEvent<HTMLDivElement>)=>{
  const box=event.currentTarget;
  // Keyboard focus only: a press of the pointer focuses what it presses, and opening then would move it from under the pointer.
 if(!folded||!event.target.matches(':focus-visible')) return;
  const bottom=event.target.getBoundingClientRect().bottom-box.getBoundingClientRect().top+box.scrollTop;
  if(bottom>box.clientHeight) { box.scrollTop=0; setPressed(true); }
 };
 const bubble=<div ref={ref} id={id} className={`${className}${folded?' is-folded':''}`} dir={dir} data-writing={writing||undefined} onFocus={reveal} onClick={onClick}>{children}</div>;
 return <>
  {time?<div className="bubble-row">{time}{bubble}</div>:bubble}
  {fold&&long&&<button type="button" className="link-btn fold-btn" aria-expanded={!folded} aria-controls={id} onClick={()=>setPressed(!open)}>
   <ShellIcon name={folded?'expand':'collapse'}/><span>{c(folded?'messageExpand':'messageCollapse')}</span></button>}
 </>;
}

// A reply's parts drawn as Markdown: inside its bubble (app/agent-reply.tsx), and in a Markdown file's preview.
export function MarkdownBlocks({blocks,c,files=[],href,previews}:{blocks:Block[],c:Text,files?:MessageFile[],href?:FileHref,previews?:FilePreviews}) {
 return <>{blockParts(blocks,c,files,replyDirection(blocks),href,previews)}</>;
}

// A person's own words in their bubble: the bubble takes the direction of all its words, and the other script's runs are
// isolated so a name, an id or a quotation mark reads in place (#4165).
export function Words({text}:{text:string}) {
 const dir=ownDirection(text);
 return <>{dir==='auto'?text:isolate(text,dir==='rtl')}</>;
}
