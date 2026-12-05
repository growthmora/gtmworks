'use client';
import { useLayoutEffect, useMemo, useRef, useState, useId, type ReactNode } from 'react';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { writeClipboard } from '@/lib/clipboard';
import { isRich, parseReply, type Block, type Inline } from '@/lib/reply-markdown.mjs';
import type { MessageFile } from '@/lib/conversations';

// A reply drawn as Markdown, and a long message folded (#1474, spec #1460 B16 and B50;
// design-reference-conversation/5-reading-a-reply.html, "Markdown" and "The fold"). One drawing for the private
// Conversation and the Team chat: both draw their messages with ConversationTurns (app/conversation-thread.tsx), and the
// live reply is drawn by LiveTurn (app/run-activity.tsx) with the same parts.
// lib/reply-markdown.mjs reads the words into parts; this file draws each part as React elements, never as HTML, so
// nothing in a reply runs as script or loads from outside the install.

type Text=(key:string,...values:unknown[])=>string;
type FileHref=(file:MessageFile)=>string;
const blockNames={table:['replyBlockTable','table','Table'],code:['replyBlockCode','code','Code'],terminal:['replyBlockTerminal','terminal','Terminal']} as const;
type BlockKind=keyof typeof blockNames;

// Copy, then "Copied" with a tick for two seconds, or "Not copied" in red when the browser refuses (NOTES: Steps,
// Copy; PROPOSALS 4 and 20). Its name says what it copies.
function CopyButton({text,what,c}:{text:string,what:BlockKind,c:Text}) {
 const [state,setState]=useState<'idle'|'done'|'fail'>('idle');
 const timer=useRef<ReturnType<typeof setTimeout>>(undefined);
 const kind=blockNames[what][2];
 const copy=async()=>{
  const ok=await writeClipboard(text);
  setState(ok?'done':'fail');
  clearTimeout(timer.current); timer.current=setTimeout(()=>setState('idle'),2000);
 };
 const icon:ShellIconName=state==='done'?'check':state==='fail'?'x':'copy';
 return <button type="button" className={`copy${state==='done'?' is-done':state==='fail'?' is-fail':''}`} onClick={()=>void copy()}
  aria-label={c(state==='done'?`replyCopied${kind}`:state==='fail'?`replyNotCopied${kind}`:`replyCopy${kind}`)}>
  <ShellIcon name={icon}/><span>{c(state==='done'?'replyCopied':state==='fail'?'replyNotCopied':'replyCopy')}</span></button>;
}

// Tables, code and terminal output sit in a quiet frame with a small name and Copy.
function MdBlock({what,copy,c,children}:{what:BlockKind,copy:string,c:Text,children:ReactNode}) {
 const [key,icon]=blockNames[what];
 return <div className="mdblock"><div className="mdblock__h"><span className="mdblock__n"><ShellIcon name={icon}/>{c(key)}</span><CopyButton text={copy} what={what} c={c}/></div>{children}</div>;
}

// A link's path names a file the reply handed over when its last part is that file's name: it opens the file's own
// route, as the file's chip under the reply does. Any other path is the link's words alone.
const fileNamed=(path:string,files:MessageFile[])=>{
 let name=path.split(/[?#]/)[0].split('/').at(-1)??'';
 try { name=decodeURIComponent(name); } catch { /* the name as written */ }
 return files.find(file=>file.name===name&&file.state!=='notNow');
};

function inlineParts(parts:Inline[],files:MessageFile[],href?:FileHref):ReactNode[] {
 return parts.map((part,index)=>{
  switch(part.kind) {
   case 'text': return part.text;
   case 'break': return <br key={index}/>;
   case 'code': return <code key={index}>{part.text}</code>;
   case 'strong': return <strong key={index}>{inlineParts(part.children,files,href)}</strong>;
   case 'em': return <em key={index}>{inlineParts(part.children,files,href)}</em>;
   case 'link': return <a key={index} className="link" href={part.href} target="_blank" rel="noreferrer">{inlineParts(part.children,files,href)}</a>;
   case 'file': {
    const file=href&&fileNamed(part.path,files);
    if(!file||!href) return <span key={index}>{inlineParts(part.children,files,href)}</span>;
    return <a key={index} className="flink" href={href(file)} target="_blank" rel="noreferrer" data-file={file.key}><ShellIcon name="file"/><span>{inlineParts(part.children,files,href)}</span></a>;
   }
  }
 });
}

function blockParts(blocks:Block[],c:Text,files:MessageFile[],href?:FileHref):ReactNode[] {
 const words=(parts:Inline[])=>inlineParts(parts,files,href);
 return blocks.map((block,index)=>{
  switch(block.kind) {
   case 'heading': return block.level===2?<h2 key={index}>{words(block.inline)}</h2>:<h3 key={index}>{words(block.inline)}</h3>;
   case 'paragraph': return <p key={index}>{words(block.inline)}</p>;
   case 'list': {
    const items=block.items.map((item,at)=><li key={at}>{words(item.inline)}{blockParts(item.blocks,c,files,href)}</li>);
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

// The words of an Agent's message, drawn as Markdown inside its bubble. A reply of words alone keeps today's bubble; one
// with a heading, a list, a table or a block is the wider Markdown bubble (NOTES: "A Markdown bubble is 560px wide").
function useReplyMarkdown(text:string,c:Text,files:MessageFile[]=[],href?:FileHref) {
 const parts=useMemo(()=>parseReply(text),[text]);
 return {rich:isRich(parts),body:blockParts(parts,c,files,href)};
}

// A message longer than eight lines shows its first eight, fading, with "Expand message"; expanded, the whole message
// with "Collapse message". The fold is about length only: the whole message is there (NOTES: The fold). Whether a
// message is long is measured where it is drawn, at its width; `open` starts it expanded (a reply that landed while its
// person watched it being written, so it does not fold away under them). A message still being written never folds.
// `time`: drawn beside the bubble in its row, as a person's message has it; the fold's button is under the row.
export function Bubble({className,c,fold=true,open:opened=false,writing,time,children}:{className:string,c:Text,fold?:boolean,open?:boolean,writing?:boolean,time?:ReactNode,children:ReactNode}) {
 const ref=useRef<HTMLDivElement>(null);
 const id=useId();
 const [long,setLong]=useState(false);
 const [open,setOpen]=useState(opened);
 useLayoutEffect(()=>{
  const bubble=ref.current;
  if(!fold||!bubble) return;
  const measure=()=>{
   const style=getComputedStyle(bubble);
   const line=parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.7;
   const edge=parseFloat(style.paddingTop)+parseFloat(style.paddingBottom);
   // Over eight lines and a little more: a message one line past the fold is not folded to hide that line.
   const tall=bubble.scrollHeight>line*8+edge+line/2;
   setLong(was=>was||tall);
  };
  measure();
  const watch=new ResizeObserver(measure);
  watch.observe(bubble);
  return ()=>watch.disconnect();
 },[fold]);
 const folded=fold&&long&&!open;
 const bubble=<div ref={ref} id={id} className={`${className}${folded?' is-folded':''}`} dir="auto" data-writing={writing||undefined}>{children}</div>;
 return <>
  {time?<div className="bubble-row">{time}{bubble}</div>:bubble}
  {fold&&long&&<button type="button" className="link-btn fold-btn" aria-expanded={!folded} aria-controls={id} onClick={()=>setOpen(!open)}>
   <ShellIcon name={folded?'expand':'collapse'}/><span>{c(folded?'messageExpand':'messageCollapse')}</span></button>}
 </>;
}

// An Agent's message: its words as Markdown, in a bubble that folds when long.
export function AgentBubble({text,c,files,href,fold=true,open,writing=false}:{text:string,c:Text,files?:MessageFile[],href?:FileHref,fold?:boolean,open?:boolean,writing?:boolean}) {
 const {rich,body}=useReplyMarkdown(text,c,files,href);
 return <Bubble className={`bubble bubble--agent md${rich?' bubble--md':''}`} c={c} fold={fold&&!writing} open={open} writing={writing}>{body}</Bubble>;
}
