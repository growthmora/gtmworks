'use client';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { ShellIcon } from '@/components/shell-icon';
import { AgentDetails, HeadPill, useDetailsPanel, type DetailsAgent } from '@/app/agent-details';
import type { AgentDetailsView } from '@/app/agent-details-server';
import { ConversationTurns, useConversationText } from '@/app/conversation-thread';
import { useTeamLive } from './team-live';
import { repliesIn, withoutTurnReply } from './team-turn-reply';
import type { Asking } from '@/app/conversation/engine-run';
import { AskingCard, type AskingPost } from '@/app/conversation/asking-card';
import { referenceText, sameSentWords } from '@/lib/reference-text.mjs';
import { MessageBox, type MessageBoxHandle } from '@/app/conversation-composer';
import NewPrivateChatLink from '@/app/new-private-chat-link';
import { WorkingLine } from '@/app/run-activity';
import type { ConversationMessage } from '@/lib/conversations';
import type { ConversationRecord } from '@/lib/conversation-frame';
import { useAgentLost } from '@/app/sidebar-live';
import { AgentNoAccess } from '@/app/agent-no-access';
import { shownName, useAgentRenames } from '@/app/agent-renames';

// The Team chat's starters (#3706; design-reference-layout: Team chat starters, "they fill the box"): what each says, and
// the words it puts in the box for the person to change or send.
const starters=[['teamChatStarterPriorities','teamChatStarterPrioritiesWords'],['teamChatStarterCampaign','teamChatStarterCampaignWords'],['teamChatStarterReview','teamChatStarterReviewWords']] as const;

// An Agent's team chat (#1027, ADR 0037) drawn with the Conversation thread's own parts: the messages, the Member's name
// over each of their own, and the composer. A turn's Steps are drawn live (#2081, ADR 0041) by the same parts a private
// Conversation's Turn is, from gtmworks's own live read of the watch it holds on the chat (./team-live.ts), and the session
// is read when the turn ends, which holds the reply. Before a turn's first Step, or where the watch cannot be had, the page
// says the Agent is writing and reads the session as it did. Any Member who may write stops the turn (#2082, ADR 0041 item 5):
// the Stop is the composer's own, sent to gtmworks's own route, which stops the turn through the watch; the Engine's line for a
// stopped turn is drawn with the name of who stopped it, for every Member. A question or a Permission request the turn waits on
// (#2083, ADR 0041 item 6) is drawn as the card a private Conversation draws, for every Member, and any Member who may write
// answers it there; the press goes to gtmworks's own route, which answers through the watch. The first answer settles it, and
// the card says who answered, for every Member; a Viewer sees the card and cannot answer.
// A Member attaches files to a message (#2084, ADR 0041 item 10) as a private Conversation's box takes them: by the attach
// button, a paste and a drop, with the same limits. The files go to the Engine with the message and gtmworks keeps no copy; the
// message names them for every Member, by the name the Engine kept each under.
const pollEvery=2000;
const pollIdle=5000;
const pollFor=5*60*1000;
// How many reads in a row may fail before the page says the chat cannot be read (#4214): one is a moment on the network.
const unreadAfter=3;
// The wait before a send whose answer never came is asked again under its key: the Engine answers the Run it started.
const askAgainAfter=1000;
// The server's clean() of a stored body: control characters become spaces (a tab, LF and CR of a paste included), then
// trimmed. The page's own copy is cleaned the same way so it matches the one the session stores.
const cleanText=(text:string)=>text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]+/g,' ').trim();


// The messages just sent, after the stored ones until the session holds them: a send is answered before its turn starts,
// and the Engine queues it behind the turn already working the chat.
const withSent=(record:ConversationRecord,sent:ConversationMessage[]):ConversationRecord=>!sent.length?record:{...record,messages:[...record.messages,...sent]};
// The message a Run of the reader's ended without a reply to (#3250), marked so the thread says so under it.
const withUnanswered=(messages:ConversationMessage[],failed:number|null)=>failed===null?messages:messages.map(message=>message.id===failed?{...message,unanswered:true as const}:message);
// The session's past cards (#2834) the live read also draws, told by the question's words or the command asked for.
const withoutLive=(record:ConversationRecord,asking:readonly Asking[]):ConversationRecord=>{
 if(!asking.length) return record;
 const live=new Set(asking.flatMap(({card})=>card.kind==='question'?(card.parts??[{text:card.text}]).map(part=>`question:${part.text}`):[`permission:${card.command}`]));
 const drawnLive=(message:ConversationMessage)=>message.kind==='asked'&&!!message.cards?.some(each=>each.kind==='reply'&&live.has(each.card.kind==='question'?`question:${each.card.question}`:`permission:${each.card.command}`));
 return record.messages.some(drawnLive)?{...record,messages:record.messages.filter(message=>!drawnLive(message))}:record;
};

export default function TeamChat({slug,company,agent,personName,record:first,writer,writing:openAtFirst,more:moreAtFirst,nextOffset:offsetAtFirst,details=null,detailsOpen=true}:{slug:string,company:string,agent:{id:string,name:string,connection_id?:string,main?:boolean,made?:DetailsAgent['made']},personName:string,record:ConversationRecord,writer:boolean,writing:boolean,more:boolean,nextOffset:number,details?:Promise<AgentDetailsView>|AgentDetailsView|null,detailsOpen?:boolean}) {
 const {t}=useI18n(); const {c,cb}=useConversationText();
 const panel=useDetailsPanel(detailsOpen);
 const renamed=useAgentRenames(); const agentName=shownName(renamed,agent.id,agent.name);
 const detailsAgent=useMemo<DetailsAgent>(()=>({id:agent.id,connection_id:agent.connection_id??'',name:agentName,main:agent.main===true,made:agent.made??null}),[agent.id,agent.connection_id,agent.main,agent.made,agentName]);
 const lost=useAgentLost(agent.id);
 const [record,setRecord]=useState(first);
 const [sent,setSent]=useState<ConversationMessage[]>([]);
 const [open,setOpen]=useState(openAtFirst);
 const [more,setMore]=useState(moreAtFirst);
 const run=useRef<string|null>(null);
 // Counted up at each send: a read begun before a send answers for the Run before it, never for the new one (#3250).
 const sends=useRef(0);
 const [older,setOlder]=useState(false);
 const [moreFailed,setMoreFailed]=useState(false);
 const cursor=useRef(offsetAtFirst);
 // The newest message the page last read: a poll whose page does not hold it missed a whole page while the tab was
 // closed or hidden, so the transcript starts again on the newest page and the way back is offered.
 const newestSeen=useRef<number|null>(first.messages.at(-1)?.id??null);
 // The messages already on the page when each optimistic send began: a stored message older than the send (or another
 // Member's identical words) never consumes it.
 const pendingKnown=useRef(new Map<number,Set<number>>());
 // The message a Run of this reader's ended without a reply to, as the server ties it by the Run's delivery (#3250): said under
 // it, and while it is the chat's newest, the session's aged guess is not used for it. Another Member's newer message is open.
 const [failedTurn,setFailedTurn]=useState<number|null>(null);
 const failedTurnRef=useRef<number|null>(null);
 const transcript=useRef<HTMLDivElement>(null);
 // The replies the page held when the open Turn's first line was read: one the session holds beyond them is this Turn's own.
 const heldReplies=useRef(new Set<number>());
 // Every reply of the Agent's the page has read, noted as each read answers (not when React draws it), so the Turn that
 // begins right after another ended, its first line already buffered, holds the reply that Turn left.
 const seenReplies=useRef(new Set(repliesIn(first.messages)));
 const sentRef=useRef<ConversationMessage[]>([]);
 useEffect(()=>{ sentRef.current=sent; },[sent]);
 const nextId=useRef(-1);
 const readOnce=useRef(false);
 // Each read's number as it is asked, and the newest one laid on the page: an older answer coming later changes nothing (#4214).
 const asked=useRef(0); const laid=useRef(0);
 // The chat could not be read a few times in a row: what is drawn is what was last read, and nobody can say who is writing.
 const [unread,setUnread]=useState(false); const missed=useRef(0);

 // A message the person sent leaves the page's own list once the session holds it: the same words by the same Member, at
 // or after the moment they were sent, with the same files (#2084), each matched by the name the Engine kept it under.
 const sentAs=(message:ConversationMessage)=>message.files?.length?`${message.files.map(file=>file.ref??'').join('\n')}\n\n${message.body}`:message.body;
 const covered=(stored:ConversationMessage[])=>{
  setSent(list=>{
   const free=[...stored];
   return list.filter(mine=>{
    // The words as the session stores them, not a clock, and only a message this send put there: a browser a few seconds
    // fast no longer keeps its copy, and an older or another Member's identical words are not taken for it.
    const known=pendingKnown.current.get(mine.id);
    const at=free.findIndex(one=>one.author==='person'&&sameSentWords(sentAs(one),sentAs(mine))&&(!known||!known.has(one.id))&&(!one.author_name||one.author_name===mine.author_name));
    if(at<0) return true;
    free.splice(at,1); pendingKnown.current.delete(mine.id); return false;
   });
  });
 };

 // The session is read once: the newest page laid over the history already read, a message of both drawn once, and the
 // one the page sent let go once the session holds it. Answers what the read said, or null when it could not be read.
 const sync=async():Promise<{messages:ConversationMessage[],writing:boolean,failedMessage:number|null}|null>=>{
  // The Run this read names, if any: only its own answer speaks for it.
  const named=run.current; const mine=++asked.current;
  const response=await fetch(`/api/team-chat?company=${company}&agent=${agent.id}${named?`&run=${encodeURIComponent(named)}`:''}`,{cache:'no-store'}).catch(()=>null);
  const body=response?.ok?await response.json().catch(()=>null) as {messages:ConversationMessage[],writing:boolean,failedMessage:number|null,more:boolean,nextOffset:number}|null:null;
  // A failed read asked before one already laid on the page says nothing of now either.
  if(!body) { if(mine>laid.current&&++missed.current>=unreadAfter) setUnread(true); return null; }
  missed.current=0; setUnread(false);
  if(mine<laid.current) return body;
  laid.current=mine;
  const gap=!!body.more&&body.messages.length>0&&!body.messages.some(message=>message.id===newestSeen.current);
  if(gap) {
   // The page no longer reaches the last one read: a whole page was missed. The newest page is drawn whole and the
   // older one is asked for, rather than a transcript with a hole in it.
   setRecord(current=>({...current,messages:body.messages}));
   cursor.current=body.nextOffset; setMore(body.more);
  } else {
   setRecord(current=>{
    const known=new Set(body.messages.map(message=>message.id));
    return {...current,messages:[...current.messages.filter(message=>!known.has(message.id)),...body.messages]};
   });
   // The page holds what came before this page already, or its own way back to it: a page read again never offers it anew.
  }
  if(body.messages.length) newestSeen.current=body.messages.at(-1)!.id;
  for(const id of repliesIn(body.messages)) seenReplies.current.add(id);
  covered(body.messages);
  // The Run this page started is its own answer: once a read sees it ended, the session speaks for the chat again, and a
  // Run that ended with no reply marks its own message as not answered. Whichever read sees it first (the poll's, or the live
  // Turn's end) records it, so a read after it, which no longer names the Run and gets the session's aged guess that the
  // Agent is writing, does not take that turn for an open one (#2434). A read sent before the send's answer named no Run:
  // the session it read may not hold the message yet, so its "not writing" says nothing of the Run, and taking it for the
  // Run's end let the Run go before it was ever read (#2434, 1 of 50 repeats). The not-answered line is drawn under the
  // message the Run delivered, which the server names (#3250), never under another Member's newer one.
  if(named&&named===run.current&&!body.writing) {
   if(body.failedMessage!==null) { setFailedTurn(body.failedMessage); failedTurnRef.current=body.failedMessage; }
   run.current=null;
  }
  return body;
 };
 // The newest message is a turn of this reader's that ended with no reply: the session's guess that it is open is not used.
 const failedNewest=(messages:ConversationMessage[])=>failedTurnRef.current!==null&&messages.at(-1)?.id===failedTurnRef.current;
 const syncRef=useRef(sync); useEffect(()=>{ syncRef.current=sync; });

 // The session is read while the page is open: every couple of seconds while a turn is open, and every five seconds
 // otherwise, so another Member's message or a Routine's result shows without a reload. A page of history already loaded
 // stays, and the newest page is laid over it. A turn's Steps are not read here: they come live (useTeamLive), whose end is
 // read at once, so the reply is in before the live parts go.
 // shortcut: a turn still open after five minutes stops being followed by this read until the page is opened again (its
 // live Steps go on); upgrade if a team chat turn is seen to run that long.
 useEffect(()=>{
  let gone=false; let timer:ReturnType<typeof setTimeout>;
  const started=Date.now();
  const read=async()=>{
   if(gone) return;
   if(document.visibilityState==='visible') {
    try {
     const body=await syncRef.current();
     if(gone) return;
     // Read or not: a chat that cannot be read is not asked every two seconds for ever.
     if(open&&Date.now()-started>pollFor) { setOpen(false); return; }
     if(body) {
      // A turn seen while idle is followed faster; a turn still open after five minutes falls back to the idle read, so
      // a failed or stopped turn does not keep a page asking twice a second.
      const stuck=failedNewest(body.messages);
      if(body.writing&&!open&&!stuck) { setOpen(true); return; }
      if((!body.writing||stuck)&&!sentRef.current.length&&open) { setOpen(false); return; }
     }
    } catch { /* The next read tries again. */ }
   }
   if(!gone) timer=setTimeout(read,open?pollEvery:pollIdle);
  };
  // The first read is at once: a page the router drew from its cache (a team chat opened again from the sidebar) shows
  // what arrived since, and the read records the open, so the sidebar's mark goes (#1028). The server's draw records
  // none: a prefetch of the sidebar's link draws it too.
  timer=setTimeout(read,!readOnce.current?0:open?600:pollIdle);
  readOnce.current=true;
  return ()=>{ gone=true; clearTimeout(timer); };
 },[open,company,agent.id]);

 // The turn's live Steps. Its end reads the session: 'again' asks for it once more, as a turn's reply may land a moment later.
 // The replies the page held when the open Turn began, drawn by: a reply beyond them waits for the Turn's end (#2731).
 const [turnHeld,setTurnHeld]=useState<ReadonlySet<number>>(()=>new Set());
 const live=useTeamLive({company,agent:agent.id,began:()=>{ heldReplies.current=new Set(seenReplies.current); setTurnHeld(heldReplies.current); },ended:async()=>{
  const body=await syncRef.current().catch(()=>null);
  if(!body) return 'again';
  // The reply is in: the session holds one the page did not when this Turn began, so the live words go at once, and are
  // never drawn beside it. A Turn queued behind this one keeps the chat open, which says nothing of this Turn's reply.
  if(repliesIn(body.messages).some(id=>!heldReplies.current.has(id))) return 'read';
  // A reply that has not landed yet: the session's turn is still open, so the live parts stay and the read is asked again.
  // Nor does a Turn of the reader's that ended unanswered, whatever the session's guess (#2434, #3250): once a read took the
  // Run's answer, a read no longer names the Run, and the failed message, the chat's newest, would read as a Turn still open,
  // keeping the live parts and Stop for every retry. The read is asked again only while the server says a Turn is writing:
  // asking again while a later Member's message waits would hold the next Turn's live lines and prompts behind this read
  // (#3282), and a session-only reader keeps the server's own view of an open Turn.
  const newest=body.messages.at(-1);
  const ownFailed=!!newest&&(newest.id===body.failedMessage||newest.id===failedTurnRef.current);
  return body.writing&&!ownFailed?'again':'read';
 }});

 // One page of older messages, read when the Member asks for it; a failure says so and keeps the button.
 const earlier=async()=>{
  if(!more||older) return;
  setOlder(true); setMoreFailed(false);
  try {
   const response=await fetch(`/api/team-chat?company=${company}&agent=${agent.id}&offset=${cursor.current}`,{cache:'no-store'});
   if(!response.ok) { setMoreFailed(true); return; }
   const body=await response.json() as {messages:ConversationMessage[],more:boolean,nextOffset:number};
   setRecord(current=>{
    const known=new Set(current.messages.map(message=>message.id));
    return {...current,messages:[...body.messages.filter(message=>!known.has(message.id)),...current.messages]};
   });
   cursor.current=body.nextOffset; setMore(body.more);
  } catch { setMoreFailed(true); }
  finally { setOlder(false); }
 };

 // The transcript follows the newest message, as an open Conversation does.
 useEffect(()=>{ transcript.current?.scrollTo({top:transcript.current.scrollHeight}); },[record.messages.length,sent.length]);

 // A card the live read draws while its Turn is open (#2083) is drawn there alone: the session's copy of it (#2834), read by a
 // poll meanwhile, waits until the Turn's end lets the live one go; so does the Turn's reply (#2731, ./team-turn-reply.ts).
 const shown=useMemo(()=>withoutLive(withSent({...record,messages:withUnanswered(withoutTurnReply(record.messages,live.working?turnHeld:null),failedTurn)},sent),live.asking),[record,sent,live.asking,live.working,turnHeld,failedTurn]);
 // Stop (#2082): the turn running now, by the chat alone: its generation and the Engine's method are the server's. The Engine's
 // line for it and the name kept for the stop are read at once, so the stopper sees who stopped it without waiting for a poll.
 const stopTurn=async():Promise<string|null>=>{
  const response=await fetch('/api/team-chat-stop',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent:agent.id})}).catch(()=>null);
  if(!response?.ok) {
   const body=await response?.json().catch(()=>null) as {error?:string}|null;
   return typeof body?.error==='string'&&/^(teamChat[A-Za-z]+|signedOut)$/.test(body.error)?body.error:'teamChatStopFailed';
  }
  await syncRef.current().catch(()=>null);
  return null;
 };
 const stopFor=writer&&(open&&!unread||live.working)?{label:c('conversationStop',agentName),run:stopTurn}:undefined;
 // An answer to the card (#2083): the bodies the private Conversation's card sends, to the Team chat's own route, by the chat
 // and the Engine's id of the prompt alone.
 const answerPost:AskingPost=async body=>{
  const prompt=body.intent==='permit'?body.permission:body.question;
  const payload=body.intent==='permit'?{company,agent:agent.id,prompt,choice:body.choice}:{company,agent:agent.id,prompt,parts:body.parts};
  try {
   const response=await fetch('/api/team-chat-answer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   return {ok:response.ok,body:await response.json() as Record<string,unknown>};
  } catch { return {ok:false,body:{}}; }
 };
 // Each card the Turn asked, in order, each settled one saying who answered it.
 const card=live.asking.length?<>{live.asking.map(asking=><Fragment key={asking.card.id}>
  <AskingCard company={company} conversation={agent.id} asking={asking} writer={writer} chips={false} settle={live.settle} post={answerPost}/>
  {asking.settled?.by&&<p className="note" data-outcome="answered-by">{t('teamChatAnsweredBy',asking.settled.by)}</p>}
 </Fragment>)}</>:undefined;
 const send=async(message:string,sendKey:string,files:File[]=[]):Promise<string|null>=>{
  // `queued` and not `sending`: the Conversation's thread draws a `sending` message with a live turn of its own, and a
 // team chat turn has no live steps (#1027).
  const id=nextId.current; nextId.current=id-1;
  // A message's files are named under it at once (#2084), each by the name the page has and the line it would be sent as,
  // matched to the one the Engine kept it under once the session holds the message (sentAs).
  const named=files.map((file,n)=>({id:n,name:file.name,ref:referenceText('file',file.name)}));
  const mine:ConversationMessage={id,author:'person',author_name:personName,body:cleanText(message),created_at:new Date().toISOString(),kind:'queued',...(named.length?{files:named}:{})};
  pendingKnown.current.set(mine.id,new Set(record.messages.map(message=>message.id)));
  setSent(list=>[...list,mine]); setOpen(true);
  // A new message is the reader's try again: the turn that was not answered no longer stands over the chat (#3250). One that
  // does not go leaves the chat as it was, its last turn still not answered and nobody writing (#4214).
  const wasFailed=failedTurnRef.current; const wasOpen=open;
  setFailedTurn(null); failedTurnRef.current=null; sends.current+=1;
  // The Run before stays named until the new one is: a send the server refuses leaves it followed, and its end still read.
  // Files go as a form (#2084), the same fields a message of words alone posts in JSON.
  const form=new FormData();
  if(files.length) { for(const [name,value] of Object.entries({company,agent:agent.id,message,sendKey})) form.set(name,value); for(const file of files) form.append('files',file); }
  const post=()=>fetch('/api/team-chat',files.length?{method:'POST',body:form}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent:agent.id,message,sendKey})}).catch(()=>null);
  // No answer at all, or one that could not say: the message may have gone. The same key asked again starts no second Run.
  let response=await post();
  if(!response) { await new Promise(resolve=>setTimeout(resolve,askAgainAfter)); response=await post(); }
  if(response?.ok) {
   const body=await response.json().catch(()=>null) as {run?:string}|null;
   if(typeof body?.run==='string') run.current=body.run;
  }
  if(!response?.ok) {
   setSent(list=>list.filter(one=>one!==mine));
   pendingKnown.current.delete(mine.id);
   if(!sentRef.current.some(one=>one!==mine)) setOpen(wasOpen);
   if(wasFailed!==null&&failedTurnRef.current===null) { failedTurnRef.current=wasFailed; setFailedTurn(wasFailed); }
   const body=await response?.json().catch(()=>null) as {error?:string}|null;
   const key=typeof body?.error==='string'&&(/^(teamChat[A-Za-z]+|signedOut)$/.test(body.error)||/^attach[A-Za-z]+Refused$/.test(body.error)||body.error==='conversationTooLong')?body.error:response?'teamChatFailed':'teamChatMaybeSent';
   return key;
  }
  return null;
 };

 const box=useRef<MessageBoxHandle>(null);
 // Only work already visible in the shared transcript belongs here. The private Conversation's shelf is personal.
 const writing=open&&!unread; const running=writing||live.working;
 if(lost) return <div className="convo team-chat"><AgentNoAccess name={agentName}/></div>;
 return <div className="convo team-chat">
  <div className="chat">
   <HeadPill panel={details?panel:undefined} agent={agentName} face={<span aria-hidden="true"><AgentFace agent={agent.id} size={18}/></span>} title={t('teamChatWith',agentName)} beside={writer&&<NewPrivateChatLink className="head-pen" slug={slug} agent={agent.id} name={agentName} shown={t('teamChatPrivate')}/>}/>
   <div className="team-body">
    <div className="transcript" ref={transcript}>
     <div className="transcript__col">
      <p className="priv-line"><ShellIcon name="team"/><span>{t('teamChatLine',agentName)}</span></p>
      {more&&<p className="note"><button type="button" className="link-btn" onClick={()=>void earlier()} disabled={older}>{older?t('teamChatEarlierLoading'):t('teamChatEarlier')}</button>{moreFailed&&<> {t('teamChatEarlierFailed')}</>}</p>}
      <ConversationTurns slug={slug} company={company} record={shown} writer={writer} asked={()=>{}} live={{...live,card}} names/>
     </div>
    </div>
    {running&&<section className="team-work" data-shelf aria-label={t('teamChatWork',agentName)}>
     <div><ShellIcon name="cpu"/><span>{t('teamChatRunning','1')}</span></div>
    </section>}
    <div className="composer-area">
     {unread&&<p className="note convo-status" role="alert" data-outcome="unread">{t('teamChatUnread')} <button type="button" className="link-btn" onClick={()=>void sync()}>{t('tryAgain')}</button></p>}
     {writing&&!live.working&&<WorkingLine view={null} writing agent={agentName} face={agent.id} c={c} cb={cb}/>}
     {writer&&shown.messages.length===0&&<div className="chat-starters" role="group" aria-label={t('teamChatStartFrom')}>
      {starters.map(([name,words])=><button key={name} type="button" className="chat-starters__btn" onClick={()=>box.current?.fill(t(words,agentName))}>{t(name)}</button>)}
     </div>}
     {writer
      ?<MessageBox ref={box} key={agent.id} draft={`team-chat:${company}:${agent.id}`} placeholder={t('teamChatWrite',agentName)} attach anyFile links={false} drawn shortcuts voice={{company,agent:agent.id}} to={agent.id} stop={stopFor} send={(message,sendKey,files)=>send(message,sendKey,files)}/>
      :<p className="ro-line" role="note"><ShellIcon name="eye"/><span>{t('viewOnly')}</span></p>}
     {writer&&<p className="team-hint">{t('teamChatHint')}</p>}
    </div>
   </div>
  </div>
  {details&&<AgentDetails key={agent.id} panel={panel} agent={detailsAgent} details={details} slug={slug} suggest={writer?text=>box.current?.fill(text):undefined}/>}
 </div>;
}
