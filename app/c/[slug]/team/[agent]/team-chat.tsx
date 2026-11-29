'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { ShellIcon } from '@/components/shell-icon';
import { HeadPill } from '@/app/agent-details';
import { ConversationTurns, useConversationText } from '@/app/conversation-thread';
import { MessageBox } from '@/app/conversation-composer';
import { WorkingLine } from '@/app/run-activity';
import type { ConversationMessage } from '@/lib/conversations';
import type { ConversationRecord } from '@/lib/conversation-frame';

// An Agent's team chat (#1027, ADR 0037) drawn with the Conversation thread's own parts: the messages, the Member's name
// over each of their own, and the composer. A team chat turn streams nothing live and cannot be stopped, so the page says
// the Agent is writing while a turn is open and reads the session when it ends; one line says there is no Stop here and
// points to the person's own Conversation, which keeps live steps and Stop.
const pollEvery=2000;
const pollFor=5*60*1000;

// The messages just sent, after the stored ones until the session holds them: a send is answered before its turn starts,
// and the Engine queues it behind the turn already working the chat.
const withSent=(record:ConversationRecord,sent:ConversationMessage[]):ConversationRecord=>!sent.length?record:{...record,messages:[...record.messages,...sent]};

export default function TeamChat({slug,company,agent,personName,record:first,writer,writing:openAtFirst}:{slug:string,company:string,agent:{id:string,name:string},personName:string,record:ConversationRecord,writer:boolean,writing:boolean}) {
 const {t}=useI18n(); const {c,cb}=useConversationText();
 const [record,setRecord]=useState(first);
 const [sent,setSent]=useState<ConversationMessage[]>([]);
 const [open,setOpen]=useState(openAtFirst);
 const transcript=useRef<HTMLDivElement>(null);
 const sentRef=useRef<ConversationMessage[]>([]);
 useEffect(()=>{ sentRef.current=sent; },[sent]);
 const nextId=useRef(-1);

 // A message the person sent leaves the page's own list once the session holds it: the same words by the same Member, at
 // or after the moment they were sent.
 const covered=(stored:ConversationMessage[])=>{
  setSent(list=>{
   const free=[...stored];
   return list.filter(mine=>{
    const at=free.findIndex(one=>one.author==='person'&&one.body===mine.body&&Date.parse(one.created_at)>=Date.parse(mine.created_at)-2000);
    if(at<0) return true;
    free.splice(at,1); return false;
   });
  });
 };

 // While a turn is open the session is read every couple of seconds: a Bot Chat turn sends only its end, so the reply is
 // read from the session once it lands. Reading stops when no turn is open and every sent message is stored.
 useEffect(()=>{
  if(!open) return;
  let gone=false; let timer:ReturnType<typeof setTimeout>;
  const started=Date.now();
  const read=async()=>{
   if(gone) return;
   try {
    const response=await fetch(`/api/team-chat?company=${company}&agent=${agent.id}`,{cache:'no-store'});
    if(response.ok) {
     const body=await response.json() as {messages:ConversationMessage[],writing:boolean};
     if(gone) return;
     setRecord(current=>({...current,messages:body.messages}));
     covered(body.messages);
     if(!body.writing&&!sentRef.current.length) { setOpen(false); return; }
     if(Date.now()-started>pollFor) { setOpen(false); return; }
    }
   } catch { /* The next read tries again. */ }
   if(!gone) timer=setTimeout(read,pollEvery);
  };
  timer=setTimeout(read,600);
  return ()=>{ gone=true; clearTimeout(timer); };
 },[open,company,agent.id]);

 // The transcript follows the newest message, as an open Conversation does.
 useEffect(()=>{ transcript.current?.scrollTo({top:transcript.current.scrollHeight}); },[record.messages.length,sent.length]);

 const shown=useMemo(()=>withSent(record,sent),[record,sent]);
 const send=async(message:string,sendKey:string):Promise<string|null>=>{
  // `queued` and not `sending`: the Conversation's thread draws a `sending` message with a live turn of its own, and a
 // team chat turn has no live steps (#1027).
  const mine:ConversationMessage={id:nextId.current--,author:'person',author_name:personName,body:message,created_at:new Date().toISOString(),kind:'queued'};
  setSent(list=>[...list,mine]); setOpen(true);
  const response=await fetch('/api/team-chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent:agent.id,message,sendKey})}).catch(()=>null);
  if(!response?.ok) {
   setSent(list=>list.filter(one=>one!==mine));
   if(!sent.length) setOpen(false);
   const body=await response?.json().catch(()=>null) as {error?:string}|null;
   const key=typeof body?.error==='string'&&/^teamChat[A-Za-z]+$/.test(body.error)?body.error:'teamChatFailed';
   return key;
  }
  return null;
 };

 return <div className="convo">
  <div className="chat">
   <HeadPill agent={agent.name} face={<span aria-hidden="true"><AgentFace agent={agent.id} size={32}/></span>} title={t('teamChatWith',agent.name)}/>
   <div className="transcript" ref={transcript}>
    <div className="transcript__col">
     <p className="priv-line"><ShellIcon name="team"/><span>{t('teamChatLine',agent.name)}</span></p>
     <ConversationTurns slug={slug} company={company} record={shown} writer={writer} asked={()=>{}} live={{view:null,reply:'',working:false}} names/>
    </div>
   </div>
   <div className="composer-area">
    {open&&<WorkingLine view={null} writing agent={agent.name} face={agent.id} c={c} cb={cb}/>}
    <p className="note note--icon" data-outcome="team-chat"><ShellIcon name="stop" className="note__icon"/><span>{t('teamChatNoStop',agent.name)} <Link className="link-btn" href={`/c/${slug}/chat/${agent.id}`}>{t('teamChatPrivate')}</Link></span></p>
    {writer
     ?<MessageBox placeholder={t('teamChatWrite',agent.name)} attach={false} drawn voice={{company,agent:agent.id}} to={agent.id} send={(message,sendKey)=>send(message,sendKey)}/>
     :<p className="ro-line" role="note"><ShellIcon name="eye"/><span>{t('viewOnly')}</span></p>}
   </div>
  </div>
 </div>;
}
