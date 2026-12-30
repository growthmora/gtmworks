'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { useReadAgain, type Refreshed } from '@/app/conversation/engine-page';
import { readOrder } from '@/lib/read-order';
import type { ConversationMessage } from '@/lib/conversations';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { DetailsAgent } from '@/app/agent-details';
import type { AgentDetailsView } from '@/app/agent-details-server';
import { useDetailsPanel } from '@/app/details-panel';
import TeamChat from './team-chat';
import type { ShelfResumes } from './team-shelf';

type Loaded={agent:{id:string,name:string},messages:ConversationMessage[],writer:boolean,writing:boolean,more:boolean,nextOffset:number};
type Answer=Loaded&{failedMessage?:number|null};

// A Team chat whose first read failed (#4157): as a private Conversation's failed first read, it says the chat could not
// be read, with Try again, and reads again on its own (useReadAgain) until a read lands or an answer says it never will.
// Once one lands the chat takes the line's place with no reload.
export default function TeamChatNotRead({slug,company,agent,personName,resumes,details=null,detailsAgent=null}:{slug:string,company:string,agent:string,personName:string,resumes?:ShelfResumes,details?:Promise<AgentDetailsView>|AgentDetailsView|null,detailsAgent?:DetailsAgent|null}) {
 const {t}=useI18n();
 const [chat,setChat]=useState<Loaded|null>(null); const [reads]=useState(readOrder);
 // No chat is drawn yet, so there are no details beside it; the chat that takes this line's place says its own.
 useDetailsPanel(null);
 const refresh=async():Promise<Refreshed>=>{
  // The read again on its own and "Try again" are often out together: the first to land with the chat is the one drawn.
  const taken=await reads.take<Loaded|'stop'>(async signal=>{
   const response=await fetch(`/api/team-chat?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}`,{cache:'no-store',signal});
   if(response.ok) {
    const body=await response.json() as Partial<Answer>;
    if(typeof body?.agent?.id!=='string'||typeof body.agent.name!=='string'||!Array.isArray(body.messages)||typeof body.writer!=='boolean'||typeof body.writing!=='boolean'||typeof body.more!=='boolean'||typeof body.nextOffset!=='number'||!Number.isSafeInteger(body.nextOffset)) return null;
    return {agent:{id:body.agent.id,name:body.agent.name},messages:body.messages,writer:body.writer,writing:body.writing,more:body.more,nextOffset:body.nextOffset};
   }
   await response.arrayBuffer().catch(()=>{});
   return response.status===400||response.status===401||response.status===403||response.status===404?'stop':null;
  });
  if(!taken) return 'read';
  if(!taken.answer) return 'again';
  if(taken.answer==='stop') return 'stop';
  reads.fence(); setChat(taken.answer);
  return 'read';
 };
 useReadAgain(refresh,!chat);
 if(chat) {
  const record:ConversationRecord={conversation:{id:chat.agent.id,agent_id:chat.agent.id,agent_name:chat.agent.name,face:chat.agent.id},messages:chat.messages,usage:null,pending:false,failed:false,working:null,canStop:false};
  return <TeamChat slug={slug} company={company} agent={detailsAgent??chat.agent} personName={personName} record={record} writer={chat.writer} writing={chat.writing} more={chat.more} nextOffset={chat.nextOffset} resumes={resumes} details={details}/>;
 }
 return <div className="chat"><div className="transcript"><div className="transcript__col"><p className="note" role="alert" data-outcome="unread">{t('teamChatUnread')} <button type="button" className="link-btn" onClick={()=>void refresh()}>{t('tryAgain')}</button></p></div></div></div>;
}
