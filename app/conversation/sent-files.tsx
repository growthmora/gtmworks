'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { LinkedChatChip } from '@/app/conversation/linked-chat';
import { useConversationText } from '@/app/conversation/text';
import { linkLabel, pastedContent } from '@/lib/attachments.mjs';
import { sentImage } from '@/lib/sent-images';
import type { ConversationMessage, MessageFile } from '@/lib/conversations';

// The files under a person's message, on its way or stored. An image is a thumbnail of itself, of one size, so nothing moves as it
// comes in: from the browser's own copy as it is sent (#4534, lib/sent-images.ts), else from its route, read from the session that
// carried it to the Agent (#880; a Team chat's, lib/team-chat.ts). It is one element from the press of Send on.
export function SentFiles({message,slug,href}:{message:ConversationMessage,slug:string,href:(file:MessageFile)=>string}) {
 const {t}=useI18n(); const {c}=useConversationText();
 const files=message.files??[];
 if(!files.length) return null;
 const drawn=files.map(file=>{ const own=sentImage(file); const stored=file.key?href(file):undefined; return {file,stored,image:own||file.image&&stored?[own,stored].filter(src=>src!==undefined):null}; });
 const images=drawn.filter(each=>each.image);
 return <div className="msg-files">{drawn.map(each=>{
  const {file,stored,image}=each;
  // A person's image in a private Conversation has no name of its own on the Engine.
  if(image) return <SentImage key={`image:${images.indexOf(each)}`} from={image} name={file.name||c('conversationImage',file.id+1)} href={stored} file={file.key}/>;
  const name=<bdi dir="auto">{file.pasted||pastedContent.test(file.name)?t('attachPasted'):file.name}</bdi>;
  // A Conversation it linked (#1505) is a filled chip that opens it, when it is one of the reader's own.
  if(file.linked) return <LinkedChatChip key={file.id} chat={file.chat} team={file.team} slug={slug}/>;
  // A link (#1494) is a filled chip that opens the person's own address, once the message is stored.
  if(file.link) return <a key={file.id} className="file-chip file-chip--ref" href={file.link} target="_blank" rel="noopener noreferrer"><ShellIcon name="link"/><bdi dir="ltr">{linkLabel(file.link)}</bdi></a>;
  if(message.kind==='sending'&&/^https?:\/\//i.test(file.name)) return <span key={file.id} className="file-chip file-chip--ref"><ShellIcon name="link"/><bdi dir="ltr">{linkLabel(file.name)}</bdi></span>;
  if(stored) return <a key={file.id} className="file-chip" href={stored} download={file.name} target="_blank" rel="noreferrer" aria-label={t('attachOpen',file.name)} data-file={file.key}><ShellIcon name="clip"/>{name}</a>;
  // A file on its way, and one a private Conversation's Turn carried, which stays the Engine's, are named only.
  return <span key={file.id} className="file-chip" data-ref={file.ref?'file':undefined}><ShellIcon name="clip"/>{name}</span>;
 })}</div>;
}

// Drawn from the first address that gives the image; with none, its name stands for it, as any other file's does.
function SentImage({from,name,href,file}:{from:string[],name:string,href?:string,file?:string}) {
 const {t}=useI18n();
 const [failed,setFailed]=useState<string[]>([]);
 const image=useRef<HTMLImageElement>(null);
 const src=from.find(each=>!failed.includes(each)); const own=!!src&&src!==href;
 // One that failed before the page was the browser's told nobody.
 useEffect(()=>{ const drawn=image.current; if(src&&drawn?.complete&&drawn.currentSrc&&!drawn.naturalWidth) setFailed(before=>[...before,src]); },[src]);
 const label=t('attachOpen',name);
 if(!src) {
  const chip=<><ShellIcon name="clip"/><bdi dir="auto">{name}</bdi></>;
  return href?<a className="file-chip" href={href} target="_blank" rel="noreferrer" aria-label={label} data-file={file}>{chip}</a>:<span className="file-chip">{chip}</span>;
 }
 return <a className="file-thumb" href={href??src} target="_blank" rel="noreferrer" aria-label={label} data-file={file}>
  {/* eslint-disable-next-line @next/next/no-img-element -- the picked file itself or its own private route, never an optimised image */}
  <img ref={image} src={src} alt={name} loading={own?undefined:'lazy'} decoding={own?'sync':undefined} onError={()=>setFailed(before=>[...before,src])}/></a>;
}
