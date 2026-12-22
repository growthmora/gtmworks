'use client';
import { useRouter } from 'next/navigation';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { sayHref } from '@/lib/said-command.mjs';
import { partUrl, useSettingsPart } from '@/app/settings-part-read';
import { waitingInShape } from '@/lib/settings-part-good.mjs';
import { ChatOptions } from '@/app/conversation/chat-options';

// The Agent's Activity › Conversations (#3707, #4042; design-reference-layout/app/agents.js AG.parts.activity and
// agent-settings.js AG.gauge): the reader's Conversations with this Agent, each with its context gauge and own options.
// The list and each session's options are read from the browser after the section is drawn (ADR 0030), from the settings
// part `agentConversations` and `/api/conversation-options`, so no page waits on the Engine.
type Conversation={id:string,title:string};
type List={state:'found',conversations:Conversation[],starting:boolean};

export function AgentConversations({company,agent,agentName,slug,writer,asked=0}:{company:string;agent:string;agentName:string;slug:string;writer:boolean;asked?:number}) {
 const {t}=useI18n();
 const router=useRouter();
 const read=useSettingsPart<List>(partUrl(company,'agentConversations',{agent}),asked,data=>data?.state==='found'&&Array.isArray(data.conversations),data=>waitingInShape('agentConversations',data));
 // A first chat still starting (#4134) is loading, never "no conversation yet".
 const starting=read.data?.starting===true&&!read.data.conversations.length;
 const conversations=read.data?.state==='found'&&!starting?read.data.conversations:null;
 const reading=!conversations&&(starting?read.state!=='failed':read.state==='reading');
 return <section className="dp-sec agent-convos" aria-labelledby="dp-convos-h" aria-busy={reading||undefined}>
  <h3 className="dp-label" id="dp-convos-h"><span>{t('agentConversations')}{conversations&&conversations.length>0&&<> <span className="muted num">{conversations.length}</span></>}</span></h3>
  <p className="set-hint">{t('agentConversationsSub')}</p>
  {!conversations
   ? (reading?<><span className="sr-only">{t('agentConversationsLoading')}</span><div className="panel-card sk-hold" aria-hidden="true"><div className="sk sk-line"/></div></>
    :<div className="panel-card"><p className="panel-empty">{t('agentConversationsUnread')}</p></div>)
   :!conversations.length
   ?<div className="panel-card"><p className="panel-empty">{t('agentConversationsEmpty',agentName)}</p></div>
   :<ul className="panel-card agent-convos__list">{conversations.map(chat=><li key={chat.id} className="agent-convo" data-conversation={chat.id}>
     <p className="agent-convo__t"><Link className="agent-convo__link" href={`/c/${slug}/conversations/${chat.id}`}>{chat.title}</Link></p>
     <ChatOptions company={company} conversation={chat.id} writer={writer} refresh={String(asked)}
      onPlan={writer?()=>router.push(sayHref(`/c/${slug}/conversations/${chat.id}`,'plan')):undefined}/>
    </li>)}</ul>}
 </section>;
}
