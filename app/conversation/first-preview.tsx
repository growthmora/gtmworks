'use client';
import { use, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { useHydrated } from '@/lib/hydrated';
import { OpenedWithPage, type EngineRead } from '@/app/conversation/engine-page';

// A private Conversation's first messages, read on the server as its page is drawn (#3028), are in the page's first HTML:
// a person opening it reads them before the page's code has loaded. Until the page has hydrated, they are drawn here as a
// plain list, the same on the server and in the browser's first draw, since the transcript also draws what this browser
// keeps (a send on its way, a Try again, the place it was read to) and the server knows none of it. Once hydrated, the
// transcript (`children`) takes their place, opened with the same page, so the browser reads nothing more to draw it; told
// it opens with the page (`OpenedWithPage`), it draws the server's newer page rather than the read this browser kept.
export function FirstPreview({first,children}:{first?:Promise<EngineRead>,children:ReactNode}) {
 const hydrated=useHydrated();
 // Drawn first from the server's HTML (not reached inside the page, where it is hydrated already).
 const [withPage]=useState(!hydrated);
 if(!first) return children;
 if(hydrated) return <OpenedWithPage value={withPage}>{children}</OpenedWithPage>;
 return <FirstMessages read={use(first)}/>;
}

// Runs as the parser reaches it, before the first frame that shows these messages (#3891): the preview opens at its last
// message, as the transcript does once it takes the preview's place.
const scrollToEnd=`(function(){var s=document.currentScript,v=s&&s.parentElement;if(!v||!v.classList.contains('transcript'))return;var end=function(){v.scrollTop=v.scrollHeight;};end();if(typeof ResizeObserver==='function'){var r=new ResizeObserver(function(){if(!v.isConnected){r.disconnect();return;}end();});r.observe(v);if(v.firstElementChild)r.observe(v.firstElementChild);}})();`;

function FirstMessages({read}:{read:EngineRead}) {
 const {t}=useI18n();
 const messages=read.state==='found'?read.messages.filter(message=>(message.author==='person'||message.author==='agent')&&!message.kind&&message.body.trim()):[];
 // Nothing read (none, or a read that failed): the transcript's own placeholder and read follow once hydrated.
 if(read.state!=='found'&&read.state!=='none') return null;
 return <div className="transcript" aria-busy="true"><div className="transcript__col">
  <ol className="turns" aria-label={t('conversationMessages')}>{messages.map(message=>message.author==='person'
   ?<li key={message.id} className="turn turn--user msg" data-author="person"><div className="bubble-row"><div className="bubble bubble--user" dir="auto">{message.body}</div></div></li>
   :<li key={message.id} className="turn turn--agent msg" data-author="agent"><div className="sender"><bdi>{message.author_name}</bdi></div>
    <div className="bubble bubble--agent md" dir="auto">{message.body.split(/\n{2,}/).map((part,at)=><p key={at}>{part}</p>)}</div></li>)}</ol>
 </div><script dangerouslySetInnerHTML={{__html:scrollToEnd}}/></div>;
}
