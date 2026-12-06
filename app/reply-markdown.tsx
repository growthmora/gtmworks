'use client';
import { useEffect, useLayoutEffect, useRef, useState, useId, type FocusEvent, type MouseEvent, type ReactNode } from 'react';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { writeClipboard } from '@/lib/clipboard';
import type { Block, Inline } from '@/lib/reply-markdown.mjs';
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

function inlineParts(parts:Inline[],files:MessageFile[],href?:FileHref,previews?:FilePreviews):ReactNode[] {
 return parts.map((part,index)=>{
  switch(part.kind) {
   case 'text': return part.text;
   case 'break': return <br key={index}/>;
   case 'code': return <code key={index}>{part.text}</code>;
   case 'strong': return <strong key={index}>{inlineParts(part.children,files,href,previews)}</strong>;
   case 'em': return <em key={index}>{inlineParts(part.children,files,href,previews)}</em>;
   case 'link': return <a key={index} className="link" href={part.href} target="_blank" rel="noreferrer">{inlineParts(part.children,files,href,previews)}</a>;
   case 'file': {
    const file=href&&fileNamed(part.path,files);
    const words=inlineParts(part.children,files,href,previews);
    if(!file||!href) return <span key={index}>{words}</span>;
    // A file with a preview opens it in place, under the reply (NOTES: Markdown, a file link); any other opens its route.
    if(previews?.has(file)) return <button key={index} type="button" className="flink" aria-expanded={previews.open(file)} onClick={()=>previews.toggle(file)} data-file={file.key}><ShellIcon name="file"/><span>{words}</span></button>;
    return <a key={index} className="flink" href={href(file)} target="_blank" rel="noreferrer" data-file={file.key}><ShellIcon name="file"/><span>{words}</span></a>;
   }
  }
 });
}

function blockParts(blocks:Block[],c:Text,files:MessageFile[],href?:FileHref,previews?:FilePreviews):ReactNode[] {
 const words=(parts:Inline[])=>inlineParts(parts,files,href,previews);
 return blocks.map((block,index)=>{
  switch(block.kind) {
   case 'heading': return block.level===2?<h2 key={index}>{words(block.inline)}</h2>:<h3 key={index}>{words(block.inline)}</h3>;
   case 'paragraph': return <p key={index}>{words(block.inline)}</p>;
   case 'list': {
    const items=block.items.map((item,at)=><li key={at}>{words(item.inline)}{blockParts(item.blocks,c,files,href,previews)}</li>);
    return block.ordered?<ol key={index} start={block.start===1?undefined:block.start}>{items}</ol>:<ul key={index}>{items}</ul>;
   }
   case 'table': {
    const end=(at:number)=>block.align[at]==='end'?'n':undefined;
    return <MdBlock key={index} what="table" copy={block.copy} c={c}><div className="table-wrap"><table>
     <thead><tr>{block.head.map((cell,at)=><th key={at} className={end(at)} scope="col">{words(cell)}</th>)}</tr></thead>
     <tbody>{block.rows.map((row,line)=><tr key={line}>{row.map((cell,at)=><td key={at} className={end(at)}>{words(cell)}</td>)}</tr>)}</tbody>
    </table></div></MdBlock>;
   }
   case 'code': return block.terminal
    ?<MdBlock key={index} what="terminal" copy={block.copy} c={c}><pre className="mdcode term">{block.terminal.map((run,at)=>run.tone?<span key={at} className={`t-${run.tone}`}>{run.text}</span>:run.text)}</pre></MdBlock>
    :<MdBlock key={index} what="code" copy={block.copy} c={c}><pre className="mdcode"><code>{block.copy}</code></pre></MdBlock>;
  }
 });
}


// A message longer than eight lines shows its first eight, fading, with "Expand message"; expanded, the whole message
// with "Collapse message". The fold is about length only: the whole message is there (NOTES: The fold). Whether a
// message is long is measured where it is drawn, at its width; `open` starts it expanded (a reply that landed while its
// person watched it being written, so it does not fold away under them). A message still being written never folds.
// `time`: drawn beside the bubble in its row, as a person's message has it; the fold's button is under the row.
export function Bubble({className,c,fold=true,open:opened=false,writing,time,onClick,children}:{className:string,c:Text,fold?:boolean,open?:boolean,writing?:boolean,time?:ReactNode,onClick?:(event:MouseEvent<HTMLDivElement>)=>void,children:ReactNode}) {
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
 const bubble=<div ref={ref} id={id} className={`${className}${folded?' is-folded':''}`} dir="auto" data-writing={writing||undefined} onFocus={reveal} onClick={onClick}>{children}</div>;
 return <>
  {time?<div className="bubble-row">{time}{bubble}</div>:bubble}
  {fold&&long&&<button type="button" className="link-btn fold-btn" aria-expanded={!folded} aria-controls={id} onClick={()=>setPressed(!open)}>
   <ShellIcon name={folded?'expand':'collapse'}/><span>{c(folded?'messageExpand':'messageCollapse')}</span></button>}
 </>;
}

// A reply's parts drawn as Markdown: inside its bubble (app/agent-reply.tsx), and in a Markdown file's preview.
export function MarkdownBlocks({blocks,c,files=[],href,previews}:{blocks:Block[],c:Text,files?:MessageFile[],href?:FileHref,previews?:FilePreviews}) {
 return <>{blockParts(blocks,c,files,href,previews)}</>;
}
