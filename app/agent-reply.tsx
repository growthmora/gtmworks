'use client';
import { Component, useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { Bubble, MarkdownBlocks, replyDirection, type FilePreviews } from '@/app/reply-markdown';
import { FilePreview, ReplyCards } from '@/app/reply-cards';
import { isRich, parseReply } from '@/lib/reply-markdown.mjs';
import { madeFileName, previewKind, splitReply } from '@/lib/reply-embeds.mjs';
import type { MessageFile } from '@/lib/conversations';

// An Agent's reply: its words drawn as Markdown in its bubble (#1474), then the cards it left (#1489): artifacts,
// diagrams, videos and links (app/reply-cards.tsx), then the previews of the files it handed over. The order is the
// design's (NOTES: "Where each part sits in a Turn"): the words, then the cards. One drawing for the private
// Conversation and the Team chat (ConversationTurns) and for the reply being written (liveReply).

// An Agent's turn, being written or stored (#5124): one root with one place for each part, so the stored reply that takes
// the live one's key keeps its elements, and a press that went down before the reply was stored still lands. `work`: its thinking
// and Steps in the order they happened (app/turn-work.tsx, #5523). `under`: what
// a stored reply has between its words and its whiteboards (`boards`); then the questions it left (`questions`, #5559). `after`: the lines under the turn, outside its item.
export function ReplyTurn({sender,work,words,under,boards,questions,after,children,...item}:Omit<ComponentProps<'li'>,'className'>&{className:string,sender:ReactNode,work:ReactNode,words:ReactNode,under?:ReactNode,boards?:ReactNode,questions?:ReactNode,after?:ReactNode}) {
 return <><li {...item} data-author="agent"><div className="sender">{sender}</div>{work}{words}{under}{boards}{questions}{children}</li>{after}</>;
}

type Text=(key:string,...values:unknown[])=>string;
type FileHref=(file:MessageFile)=>string;

// The previews of the files a reply handed over: a page is drawn small at once, as it comes from the Agent's own work
// folder (NOTES: "Preview of a page"), unless a finished page card of the reply has its name (`pageCards`), which draws
// it already (#4740); any other opens in place from its file link in the words, with ×.
function usePreviews(files:MessageFile[],pageCards:string[]) {
 const [opened,setOpened]=useState<ReadonlySet<string>>(new Set());
 const kindOf=(file:MessageFile)=>file.key&&!file.image&&file.state!=='notNow'?previewKind(file.name):null;
 const previews:FilePreviews={
  has:file=>!!kindOf(file)&&kindOf(file)!=='page',
  open:file=>!!file.key&&opened.has(file.key),
  toggle:file=>{ const key=file.key; if(!key) return; setOpened(now=>{ const next=new Set(now); if(!next.delete(key)) next.add(key); return next; }); },
 };
 const shown=files.flatMap(file=>{
  const kind=kindOf(file);
  return kind&&(kind==='page'?!pageCards.includes(file.name.toLowerCase()):opened.has(file.key!))?[{file,kind}]:[];
 });
 return {previews,shown};
}

// The words chosen in an answer stay chosen as it grows (#5328): React writes a longer text over the one that stands, and the browser
// then takes both ends of what was chosen in it to its start. They are put back in the same drawing, and so is the place a press
// went down at, before a hand has drawn over anything.
type Chosen=[Node|null,number,Node|null,number]|null;
const endOf=(node:Node)=>node instanceof Text?node.length:node.childNodes.length;
class KeepsChosen extends Component<{children:ReactNode}> {
 getSnapshotBeforeUpdate():Chosen { const now=getSelection(); return now&&[now.anchorNode,now.anchorOffset,now.focusNode,now.focusOffset]; }
 componentDidUpdate(_props:unknown,_state:unknown,chosen:Chosen) {
  const now=getSelection(); if(!now||!chosen) return;
  const [from,at,to,until]=chosen;
  if(!from||!to||now.anchorNode!==from||now.focusNode!==to||now.anchorOffset===at&&now.focusOffset===until||at>endOf(from)||until>endOf(to)) return;
  now.setBaseAndExtent(from,at,to,until);
 }
 render() { return this.props.children; }
}

// `before`: how many of each artifact came earlier in the Conversation, for its version. `agent`: whose page a preview
// shows. The bubble is drawn only when the reply has words beside its cards.
export function AgentBubble({text,c,files=[],href,writing=false,before,agent}:{text:string,c:Text,files?:MessageFile[],href?:FileHref,writing?:boolean,before?:Map<string,number>,agent?:string}) {
 const {words,cards}=useMemo(()=>splitReply(parseReply(text)),[text]);
 const pageCards=cards.flatMap(card=>card.kind==='artifact'&&card.type==='page'&&!card.open?[madeFileName(card).toLowerCase()]:[]);
 const {previews,shown}=usePreviews(href?files:[],pageCards);
 const rich=isRich(words);
 const dir=replyDirection(words);
 return <KeepsChosen>
  {!!words.length&&<Bubble className={`bubble bubble--agent md${rich?' bubble--md':''}`} dir={dir} writing={writing}>
   <MarkdownBlocks blocks={words} c={c} files={files} href={href} previews={previews}/></Bubble>}
  <ReplyCards cards={cards} before={before} writing={writing} c={c}/>
  {href&&shown.map(({file,kind})=><FilePreview key={file.key} file={file} kind={kind} href={href(file)} agent={agent} c={c}
   onClose={kind==='page'?undefined:()=>previews.toggle(file)}/>)}
 </KeepsChosen>;
}
