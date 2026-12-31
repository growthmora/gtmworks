'use client';
import { use, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { sayHref } from '@/lib/said-command.mjs';
import { partUrl, useSettingsPart } from '@/app/settings-part-read';
import { ChatOptions } from '@/app/conversation/chat-options';
import { ChatView } from '@/app/conversation/chat-view';
import { useChatNames } from '@/app/chat-name';
import { TryAgain } from './try-again';

// The Agent's Activity › Conversations (#3707, #4042; design-reference-layout/app/agents.js AG.parts.activity and
// agent-settings.js AG.gauge): the reader's Conversations with this Agent, each with its context gauge and own options.
// The list and each session's options are read from the browser after the section is drawn (ADR 0030), from the settings
// part `agentConversations` and `/api/conversation-options`, so no page waits on the Engine. Beside the reader's own
// Conversation (`ownChat`), a list without it was read before its first message made its session: it is read again once the
// thread holds a message of that session (a `row`), and until it lists it (#4132). An empty chat asks for nothing more.
// A list that left out a chat still being started (`starting`) is read again until it holds it, wherever it is drawn (#5502).
type Conversation={id:string,title:string};
type List={state:'found',conversations:Conversation[],starting?:true};

export function AgentConversations({company,agent,agentName,slug,writer,asked:drawnAt=0,ownChat}:{company:string;agent:string;agentName:string;slug:string;writer:boolean;asked?:number;ownChat?:string}) {
 const {t}=useI18n();
 const router=useRouter();
 const [saidAt,setSaidAt]=useState(0); const asked=Math.max(drawnAt,saidAt);
 const lacks=(data?:List)=>!!ownChat&&!data?.conversations?.some(chat=>chat.id===ownChat);
 const read=useSettingsPart<List>(partUrl(company,'agentConversations',{agent}),asked,data=>data?.state==='found'&&Array.isArray(data.conversations),
  data=>data?.starting===true||saidAt>0&&lacks(data));
 const found=read.data?.state==='found'?read.data.conversations:null;
 // The reader's first chat, said in and not listed yet, is loading, never "no conversation yet" (#4134).
 const starting=found?.length===0&&(read.data?.starting===true||saidAt>0&&lacks(read.data));
 const conversations=starting?null:found;
 const named=useChatNames(conversations??[],()=>agentName);
 const live=use(ChatView)?.live; const missing=!!found&&!saidAt&&lacks(read.data);
 useEffect(()=>{
  if(!live||!missing) return;
  const look=()=>{ if(live.get()?.record.messages.some(message=>message.row!==undefined)) setSaidAt(Date.now()); };
  look();
  return live.subscribe(look);
 },[live,missing]);
 const reading=!conversations&&(starting?read.state!=='failed':read.state==='reading');
 const status=!conversations?(reading?t('agentConversationsLoading'):t('agentConversationsUnread')):'';
 return <section className="dp-sec agent-convos" aria-labelledby="dp-convos-h" aria-busy={reading||undefined}>
  <h3 className="dp-label" id="dp-convos-h"><span>{t('agentConversations')}{conversations&&conversations.length>0&&<> <span className="muted num">{conversations.length}</span></>}</span></h3>
  <div className={status&&!reading?'panel-card':'sr-only'} role="status">{status&&(reading?<span>{status}</span>:<p className="panel-empty"><span>{status}</span> <TryAgain again={read.again} asking={read.asking}/></p>)}</div>
  {reading&&<div className="panel-card sk-hold" aria-hidden="true"><div className="sk sk-line"/></div>}
  {conversations&&(!conversations.length
   ?<div className="panel-card"><p className="panel-empty">{t('agentConversationsEmpty',agentName)}</p></div>
   :<ul className="panel-card agent-convos__list">{named.map(chat=><li key={chat.id} className="agent-convo" data-conversation={chat.id}>
     <ChatOptions company={company} conversation={chat.id} writer={writer} refresh={String(asked)}
      onPlan={writer?()=>router.push(sayHref(`/c/${slug}/conversations/${chat.id}`,'plan')):undefined}>
      <p className="agent-convo__t"><Link className="agent-convo__link" dir="auto" href={`/c/${slug}/conversations/${chat.id}`}>{chat.title}</Link></p>
     </ChatOptions>
    </li>)}</ul>)}
 </section>;
}
