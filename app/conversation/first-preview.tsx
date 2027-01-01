'use client';
import { use, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { useHydrated } from '@/lib/hydrated';
import { OpenedWithPage, type EngineRead } from '@/app/conversation/engine-page';
import { PersonFace } from '@/app/person-face';
import { TurnWork } from '@/app/turn-work';
import { useConversationText } from '@/app/conversation/text';
import { lineDirection } from '@/lib/card-description.mjs';
import { isolate, ownDirection } from '@/lib/bidi';
import { citesOf } from '@/lib/cites.mjs';
import { CiteCards } from '@/app/conversation/cites';

// A private Conversation's first messages and their steps, read on the server as its page is drawn (#3028, #4152), are in the page's first HTML:
// a person opening it reads them before the page's code has loaded. Until the page has hydrated, they are drawn here as a
// plain list, the same on the server and in the browser's first draw, since the transcript also draws what this browser
// keeps (a send on its way, a Try again, the place it was read to) and the server knows none of it. Once hydrated, the
// transcript (`children`) takes their place, opened with the same page, so the browser reads nothing more to draw it; told
// it opens with the page (`OpenedWithPage`), it draws the server's newer page rather than the read this browser kept.
export function FirstPreview({first,children}:{first?:Promise<EngineRead>,children:ReactNode}) {
 const hydrated=useHydrated();
 // Drawn first from the server's HTML (not reached inside the page, where it is hydrated already).
 const [withPage]=useState(!hydrated&&!!first);
 if(first&&!hydrated) return <FirstMessages read={use(first)}/>;
 // In one place with or without them: a page read again has no first messages, and its transcript goes on as it is.
 return <OpenedWithPage value={withPage}>{children}</OpenedWithPage>;
}

function FirstMessages({read}:{read:EngineRead}) {
 const {t}=useI18n(); const {c,cb}=useConversationText();
 const messages=read.state==='found'?read.messages.filter(message=>(message.author==='person'||message.author==='agent')&&!message.kind&&(message.body.trim()||!!message.steps?.list.length)):[];
 // Nothing read (none, or a read that failed): the transcript's own placeholder and read follow once hydrated.
 if(read.state!=='found'&&read.state!=='none') return null;
 // A Conversation more than one person wrote in names each writer over their message, even in the server's first HTML
 // (#3903), as the transcript does after hydration.
 const showNames=new Set(messages.filter(message=>message.author==='person'&&(message.author_id||message.author_name)).map(message=>message.author_id??`name:${message.author_name}`)).size>1;
 // `transcript--first` keeps this server preview at its last message from its first frame (#3891).
 return <div className="transcript transcript--first" aria-busy="true"><div className="transcript__col">
  <ol className="turns" aria-label={t('conversationMessages')}>{messages.map(message=>{
   // A message's cites (#5034) are quoted over its words, as their cards are once hydrated.
   const {words,cites}=message.author==='person'?citesOf(message.body):{words:message.body,cites:[]};
   const dir=ownDirection(words);
   return message.author==='person'
   ?<li key={message.id} className="turn turn--user msg" data-author="person">{showNames&&<div className="sender"><PersonFace person={message.author_id} name={message.author_name||t('teamChatMember')} photo={message.author_photo} size={28}/><bdi className="sender--user">{message.author_name||t('teamChatMember')}</bdi></div>}<CiteCards cites={cites}/>{!!words.trim()&&<div className="bubble-row"><div className="bubble bubble--user" dir={dir}>{dir==='auto'?words:isolate(words,dir==='rtl')}</div></div>}</li>
   :<li key={message.id} className="turn turn--agent msg" data-author="agent"><div className="sender"><bdi>{message.author_name}</bdi></div>
    {(!!message.thoughts?.length||!!message.steps?.list.length)&&<TurnWork thoughts={message.thoughts} steps={message.steps?.list??[]} c={c} cb={cb}/>}
    {!!message.body.trim()&&<div className="bubble bubble--agent md" dir={dir}>{message.body.split(/\n{2,}/).map((part,at)=>{ const own=lineDirection(part)||dir; return <p key={at} dir={own}>{own==='auto'?part:isolate(part,own==='rtl')}</p>; })}</div>}</li>;
  })}</ol>
 </div></div>;
}
