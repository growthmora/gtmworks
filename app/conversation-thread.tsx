'use client';
// The strings only a Conversation shows live in conversation.en.json and conversation.ar.json, in the chunk of the
// routes that draw one (its own page, and a Card's sheet on the board), not in the catalogue every company route loads
// (page weight, #55).
import conversationEn from '@/lib/messages/conversation.en.json';
import conversationAr from '@/lib/messages/conversation.ar.json';
import { Fragment, Suspense, lazy, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode, type Ref } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { ShellIcon } from '@/components/shell-icon';
import { ReplyFiles } from '@/app/reply-files';
import { Bubble } from '@/app/reply-markdown';
import { AgentBubble } from '@/app/agent-reply';
import { artifactsBefore } from '@/lib/reply-embeds.mjs';
import { MessageBox, postMessage, referenceIcons, postMessageAnswer, postMessageWithFilesAnswer, type MessageBoxHandle, type ReferenceList, type ReferenceSource, type Sent, type SlashList, type SlashSource } from '@/app/conversation-composer';
import { leadingReferences } from '@/lib/reference-text.mjs';
import { addCommandNote, useCommandNotes, type CommandNote, type CommandSaid } from '@/lib/command-notes';
import { useSidebarRefresh } from '@/app/sidebar-live';
import { isAsked, readAloudable, type ConversationMessage, type LeadCard, type RunStepCard, type RunStepSignIn, type Thought } from '@/lib/conversations';
import { signInToApp } from '@/app/app-sign-in';
import { appByKey } from '@/lib/app-catalogue.mjs';
import { appsChanged } from '@/app/company-apps-read';
import { useAppsReader, useAppsSheet } from '@/app/apps-sheet-open';
import { StepsList } from '@/app/run-steps';
import { ThinkingBlock } from '@/app/thinking-block';
import { LiveTurn, WorkingLine, useLanding, type LiveRun } from '@/app/run-activity';
import { showRoutines } from '@/app/details-routines';
import { formOf, scheduleLabel } from '@/lib/routine-schedule.mjs';
import { MadeCard } from '@/app/agent-card';
import { AgentMadeToast, ReaderTime, clockOf, useZone } from '@/app/agent-made';
import { MessageActions } from '@/app/message-actions';
import { ReactButton, ReactionRow, useReactions } from '@/app/message-reactions';
import { ReplyMore, type Branching } from '@/app/conversation-branch';
import { ReplyCard } from '@/app/reply-card';
import { CompactedLine, FilesChanged, SubagentCard, useSubagentRelay, withRelay } from '@/app/turn-cards';
import { ModelLine } from '@/app/model-line';
import { modelOutcome } from '@/lib/model-causes';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { StepDetail } from '@/lib/step-detail.mjs';
import { localeFor } from '@/lib/i18n.mjs';
import { useReportRun } from '@/lib/live-runs';
import { useArrivals, useSentIntoNewChat, type Arrival } from '@/lib/arrivals';
import { useSending, type Send, type Sending } from '@/lib/sending';
import { linkLabel, pastedContent } from '@/lib/attachments.mjs';
import { ReadAloudButton, ReadingTag, requestOf, useReadingReply, useReadNewReplies } from '@/app/read-aloud';
import { useVoiceLines, VoiceLine } from '@/app/live-voice';
import { counted } from '@/lib/i18n.mjs';
import type { Reaction } from '@/lib/message-reactions.mjs';

export type ThreadConversation=ConversationRecord['conversation'];
type Text=(key:string,...values:unknown[])=>string;
type BidiText=(key:string,...values:ReactNode[])=>ReactNode[];
const replyCardIds=(messages:ConversationRecord['messages'])=>messages.flatMap(message=>message.cards?.flatMap(card=>card.kind==='reply'?[card.card.id]:[])??[]);
// What each drawn message is known by for its rise (lib/arrivals), and the element it is drawn as (its key in the list).
// A message drawn as it was sent (`sending`, #756), and a turn still waiting (`queued`), are drawn again as the stored
// message once the record holds it or its Run starts, under a new id, so the person's words are known by their text and
// how many times it was said before, and are drawn as that one element: the stored message is the same one, the element
// stays in place, and a rise it began goes on without starting again (#1072: a new chat's first read can land while the
// message it sent still rises). A typed answer to a question is the person's words the same way. A made Agent's card is
// known by its Agent.
const saidKinds=new Set([undefined,'queued','sending','answer']);
const arrivals=(messages:ConversationRecord['messages']):Arrival[]=>{
 const said=new Map<string,number>();
 return messages.map(message=>{
  const element=`${message.kind||'m'}${message.id}`;
  if(message.author!=='person'||!saidKinds.has(message.kind)) return {key:element,element};
  const times=said.get(message.body)??0; said.set(message.body,times+1);
  const key=`said:${times}:${message.body}`;
  return {key,element:key};
 });
};
// A card can be drawn first in a turn of its own and moved into the Agent's reply once it is in, which draws it again
// as a new element: the element names its turn, so the moved card stays still.
const madeArrival=(message:ConversationRecord['messages'][number],agent:string):Arrival=>({key:`made:${agent}`,element:`${message.kind||'m'}${message.id}/made:${agent}`});
const madeArrivals=(messages:ConversationRecord['messages']):Arrival[]=>messages.flatMap(message=>message.cards?.flatMap(card=>card.kind==='made'?[madeArrival(message,card.agent.id)]:[])??[]);
// A team chat's line for a message to or from a profile that is no Agent of the Company (#1031), by its kind.
const profileLines={profileFrom:'teamChatFromProfile',profileTo:'teamChatToProfile',profileReply:'teamChatReplyFromProfile'} as const;
// The cause of a model error a retry cannot fix (#457), as the record names it.
const refusalCause={credit:'noCredit',key:'keyRefused',model:'modelMissing',access:'noAccess'} as const;

export function useConversationText() {
 const {language}=useI18n(); const own:Record<string,string>=language==='ar'?conversationAr:conversationEn;
 const c:Text=(key,...values)=>own[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)] ?? ''));
 // The same, each value isolated in its own direction (a name or a rule in the other script).
 const cb:BidiText=(key,...values)=>own[key].split(/\{(\d+)\}/).map((part,index)=>index%2?<bdi key={index}>{values[Number(part)]}</bdi>:part);
 return {c,cb};
}

// What a Conversation draws while it is open: its frame, with each message its person sends drawn at once, before the
// send is answered (#756, `sending`), and the Agent shown working from then. Its messages are its Engine session's, which
// the Conversation's own view reads and lays in (app/c/[slug]/conversations/[id]/conversation.tsx); nothing here asks
// the server for a record (#883).
export function useConversationRecord({company,initial}:{company:string,initial:ConversationRecord}) {
 const {list:sendingList,start:sending,reading,release,end,claim,handed}=useSending({company,conversation:initial.conversation.id});
 const drawn=useMemo(()=>withSending(initial,sendingList),[initial,sendingList]);
 return {record:drawn,sending,reading,release,end,claim,handed};
}
// The record as drawn: the messages just sent after it, and the Agent working on them. A message whose Run ended without
// the Engine storing it (#1101) is the person's and takes its place by its time; one still on its way or working is last.
const withSending=(record:ConversationRecord,list:Sending[]):ConversationRecord=>{
 if(!list.length) return record;
 const drawn=list.map(sending=>({id:sending.id,author:'person' as const,author_name:'',body:sending.body,created_at:sending.at,kind:'sending' as const,
  ...(sending.ended?{ended:true as const}:{}),...(sending.posting?{posting:true as const}:{}),...(sending.run?{run:sending.run}:{}),...(!sending.ended&&sending.queued?{behind:true as const}:{}),...(sending.files.length?{files:sending.files.map((name,at)=>({id:at,name}))}:{})}));
 const ended=drawn.filter(message=>message.ended);
 const active=drawn.filter(message=>!message.ended);
 // A message whose Run ended takes its place by its time; those still on their way or working are last (#1101).
 const messages=[...record.messages,...ended].sort((one,two)=>one.created_at.localeCompare(two.created_at)).concat(active);
 return {...record,pending:active.length>0,messages};
};

const noChange=()=>()=>{};
// The transcript while the Conversation is still loading (#172; design-reference: skeletonHTML): the person's message,
// a reply with its face, and a reply with a card.
// `ask` is a script the server's HTML runs where the placeholder stands, as it is parsed, before the page's code: it marks
// the placeholder `data-held` when the browser holds what the page will draw at once, which keeps it out of sight however
// late that code arrives (#172, #1072). The page drawn in the browser has no such question: it is never rendered there.
export function ChatPlaceholder({ask}:{ask?:string}) {
 const {c}=useConversationText();
 const drawnHere=useSyncExternalStore(noChange,()=>true,()=>false);
 const line=(width:number)=><div className="sk sk-line" style={{width:`${width}%`}}/>;
 // The mark is the parser's, never React's: the hydrated element keeps it without a mismatch.
 return <div className="transcript sk-hold" aria-busy="true" suppressHydrationWarning>{ask&&!drawnHere&&<script dangerouslySetInnerHTML={{__html:ask}}/>}<span className="sr-only">{c('chatLoading')}</span><div className="transcript__col" aria-hidden="true">
  <div className="sk-msg" style={{alignSelf:'flex-end',width:'55%'}}>{line(100)}{line(70)}</div>
  <div className="sk-msg" style={{width:'80%'}}><div className="sk" style={{width:20,height:20,borderRadius:'50%'}}/>{line(90)}{line(95)}{line(60)}</div>
  <div className="sk-msg" style={{width:'90%'}}>{line(100)}{line(80)}<div className="sk" style={{height:180,borderRadius:'var(--gw-r-card)',width:'100%'}}/></div>
 </div></div>;
}

// The messages as the reference draws them (design-reference: msgHTML): the Agent's turns on the start side, the
// person's on the end side, with every card and line the Conversation has; then whether the Agent is working, and for
// whom, or that the reply failed, and why when the Company has no model to reply with (#422) or its model call cannot
// succeed on a retry (#457). While the Agent works, a message sent meanwhile waits as its sender's next turn (marked as
// the reference marks a queued message).
// A question the Agent waits on (#138) is answered from its card: a pick goes to the waiting Run, and the record is asked
// for again at once. While it waits, the Agent is not shown working. The main Agent's question draws as the reference's
// chip card, any other Agent's as the lettered card (#143).
// A request the Agent's Run waits on to allow an action (#163) is decided from its card with the choices this person may
// send, and the record is asked for again at once; while it waits, the Agent is still working. A Viewer sees the wait
// line.
// `details`: the Agent's details are beside this chat, so a Routine the Agent made is a way into them (#205).
// `live` (#876): a Conversation whose messages are the Engine's draws its open Run from its own live read, the reply as
// it is written and its steps (app/api/conversation-live).
// `ending` (#879): a Run seen to fail or stop did not finish, and `again` sends the person's message again; `stopped`
// (#878): its person stopped it, mid-reply or before it wrote any. `card` is what the Run waits on its person for,
// drawn in its live turn. `retry` (#1408): Try again under the last turn when it was cut off before it replied and no Run
// was seen to end here.
// `details` (#1475): what each call of the open Turn opens to, by its `call` (a Turn on the Engine's socket only).
// `retrying` (#1493): a Turn a provider's rate limit ended is retried at the limit's reset, when (`at`, this page's clock),
// with its Cancel; `limit`: a Turn a rate limit ended that is not retried (its retry cancelled, or a reset already past or
// too far to wait for), with the reset when the Engine named it, and Try again.
// `question`: the Run whose open question waits on the person.
export type EngineLive={view:LiveRun|null,reply:string,thought?:Thought|null,thinking?:boolean,working:boolean,details?:ReadonlyMap<string,StepDetail>,ending?:'unfinished',stopped?:'reply'|'before'|null,restarted?:boolean,again?:()=>void,retry?:()=>void,card?:ReactNode,question?:string,
 retrying?:{at:number,cancel?:()=>void},limit?:{resets?:string}};
// A person's message the Engine queued behind the Run working now (#877), still waiting its turn.
const queuedBehind=(message:ConversationMessage)=>(message.kind==='queued'||message.kind==='sending')&&!!message.behind;
// `subagentsEnded` (#1488): told once every sub-agent a Turn handed work to ended while the page relayed them, so the page
// reads on: the Engine answers their result in a Turn of its own.
// `branching` (#1491): a person's own Conversation on the Engine's socket offers to branch from a reply, and draws where it
// parts from its person's other Conversations: the line after the reply it goes on from, and the quiet line under a reply
// another was branched from.
export function ConversationTurns({slug,company,record,writer,asked,details=false,live:engineLive,names=false,branching,subagentsEnded}:{slug:string,company:string,record:ConversationRecord,writer:boolean,asked:()=>void,details?:boolean,live:EngineLive,names?:boolean,branching?:Branching,subagentsEnded?:()=>void}) {
 const {t,language}=useI18n(); const {c,cb}=useConversationText(); const zone=useZone();
 const {conversation,messages,pending,failed}=record;
 // The sub-agents' cards fill as they work (#1488), from the live route's relay while the page shows one.
 const subagents=useMemo(()=>messages.flatMap(message=>message.subagents??[]),[messages]);
 const relay=useSubagentRelay(company,conversation.id,subagents,()=>subagentsEnded?.());
 // A Step of a reply opened (#1475) is read from the Engine's session (app/api/conversation-step); the Team chat's are
 // not its reader's own Conversation, and open to their raw line as before (`names`).
 const stepOf=(reply:number)=>async(step:number):Promise<StepDetail|null>=>{
  const response=await fetch(`/api/conversation-step?company=${encodeURIComponent(company)}&conversation=${encodeURIComponent(conversation.id)}&reply=${reply}&step=${step}`,{cache:'no-store'});
  if(!response.ok) return null;
  const read=await response.json() as {state?:string,detail?:StepDetail};
  return read.state==='found'&&read.detail?read.detail:null;
 };
 const clock=(at:string)=>clockOf(at,language,zone,'2-digit');
 // What a Copy under a message last said, on one polite line a screen reader reads (#1477).
 const [said,setSaid]=useState('');
 const modelCause=record.noModel?'noModel' as const:record.modelRefused?refusalCause[record.modelRefused.reason]:null;
 // A card an Agent shows while the chat is open rises in once (design-reference: card-in); those already there do not.
 const [drawnCards]=useState(()=>new Set(replyCardIds(messages)));
 // So does a message, a line or the card of an Agent Lead made (design-reference: msg-in, agentCardHTML's card-in):
 // what the Conversation held when it opened stays still, unless it was opened by the first message just sent into it.
 const drawn=arrivals(messages);
 // Each artifact's version is counted across the Conversation (#1489): how many of each came in the Agent's earlier messages.
 // The last entry counts every message drawn, for the reply still being written after them.
 const artifacts=useMemo(()=>artifactsBefore([...messages.map(message=>message.author==='agent'?message.body:''),'']),[messages]);
 const {rises}=useArrivals([...drawn,...madeArrivals(messages)],{fresh:useSentIntoNewChat(conversation.id)});
 // While the Agent works, the line under the transcript and the turn's steps follow its Run live (#646). The reply that
 // lands after live steps were drawn takes their place without rising in again, its list open if the live one was.
 // A message just sent sets the Agent working at once (#756), a typed answer to the question it waits on too.
 const working=(pending&&!record.asking)||messages.some(message=>message.kind==='sending'&&!message.ended)||!!engineLive?.working;
 // The reply's wait is measured where the Run's end is seen live (lib/waits useReplyWait, #1066).
 const newest=messages.findLast(message=>message.author==='agent'&&!isAsked(message))?.id??null;
 // The open Run's steps are its own live read's (#876), which the Conversation's view follows.
 const steps=engineLive.view;
 const landing=useLanding({working,live:steps,newest,reply:engineLive?.reply});
 // Read replies aloud (#1482): the newest reply that can be read, read as it lands while the person's switch is on.
 const readable=messages.findLast(readAloudable);
 // The newest reply whose turn has ended: the Agent is done, or a later turn has started (a message that waited its turn).
 const ended=messages.findLast((message,index)=>readAloudable(message)&&(!working||messages.slice(index+1).some(later=>!!later.turn&&later.turn!==message.turn)));
 // The person's message the reply's turn answers.
 const askerOf=(turn:string|undefined)=>turn?messages.find(message=>message.author==='person'&&message.turn===turn):undefined;
 const asker=askerOf(ended?.turn);
 useReadNewReplies({ended:ended?{id:ended.id,at:ended.created_at,body:ended.body,asked:asker?.body??null,request:requestOf(asker)}:null,latest:readable?.id??null,working,
  asking:record.asking===true,askingFor:requestOf({run:engineLive?.question})});
 // On a phone, a tap on a reply, or on a person's message, opens the row under it (design-reference-conversation/NOTES.md,
 // Phone); the keyboard reaches the row by focus, so the tap has no key of its own.
 const row=useOpenRow();
 // Reactions on a reply (#1492): the person's choice is drawn at once; a refused one says why on the polite line.
 const reacting=useReactions({company,conversation:conversation.id,failed:error=>setSaid(t(error))});
 // A reply its person may react to: their own Conversation, and the Engine's row of it, which only a Company whose Turns
 // run on the socket is given (lib/conversation-messages.ts). A reply that is only a file takes one too.
 const reactable=(message:ConversationMessage)=>writer&&message.reaction?.row!==undefined;
 useEffect(()=>{ reacting.settle(messages); },[messages]); // eslint-disable-line react-hooks/exhaustive-deps
 const isOn=(index:number)=>row.open===drawn[index].element;
 // The open Run's face, on the page and in a Card's sheet alike (#184, #700): thinking until its first step, working
 // after it, done once it ended well in front of the reader. A Run waiting on its person's answer (#138) has ended for
 // the face, as the reference's has when its question card is drawn, and waits on them; one that failed or was stopped
 // shows the state the sidebar reads for it.
 // On the Engine's live read (#878) the Run waiting on its question stays the live turn that draws the card, and the face
 // waits on its person.
 const waitsOnPerson=!!engineLive&&record.asking===true;
 useReportRun(conversation.agent_id,waitsOnPerson?'ended':working?(steps&&(steps.steps.length||steps.now)?'working':'thinking'):failed||record.asking?'ended':'well');
 const live=landing.view;
 // The Run working now replies under the message it carries: the person's messages still queued behind it (#877) stay
 // under its live turn, as the reference draws a message typed mid-step, never above it (#1101, #1118). The live turn
 // is one more keyed item of the list, so no message or the turn itself is drawn again as the queue moves on.
 let liveAt=messages.length;
 while(liveAt>0&&messages[liveAt-1].author==='person'&&queuedBehind(messages[liveAt-1])) liveAt--;
 // A command run from the box (#1490) is one quiet line after the message that was last when it ran, and a live voice
 // conversation's line (#1496) is over its exchanges, after the message that was the newest as it started; the live turn
 // keeps its place among the messages, after every line placed at or before it.
 const notes=useCommandNotes(conversation.id);
 const voiceLines=useVoiceLines(conversation.id,messages.at(-1)?.id??null);
 const noteAt=(note:CommandNote)=>{ if(note.after===null) return 0; const index=messages.findIndex(message=>message.id===note.after); return index<0?messages.length:index+1; };
 const lines=[
  ...voiceLines.map((line,index)=>({at:line.after===null?0:messages.findIndex(message=>message.id===line.after)+1,after:line.after,node:<VoiceLine key={`voice${index}`} length={line.length}/>}))
   .filter(line=>line.after===null||line.at>0),
  ...notes.map(note=>({at:noteAt(note),after:note.after,node:<CommandLine key={note.key} note={note} slug={slug}/>})),
 ];
 const liveShown=liveAt+lines.filter(line=>line.at<=liveAt).length;
 const withLines=(turns:ReactNode[])=>{
  if(!lines.length) return turns;
  const out:ReactNode[]=[];
  turns.forEach((turn,index)=>{ for(const line of lines) if(line.at===index) out.push(line.node); out.push(turn); });
  for(const line of lines) if(line.at>=turns.length) out.push(line.node);
  return out;
 };
 const withLiveTurn=(turns:ReactNode[])=>!working?turns:[...turns.slice(0,liveShown),<LiveTurn key={`live${live?.run??''}`} view={live} agent={conversation.agent_name} face={conversation.face} c={c} cb={cb} open={landing.open} toggled={landing.toggled} reply={engineLive?.reply} thought={engineLive?.thought} thinking={engineLive?.thinking} before={artifacts.at(-1)} details={engineLive?.details}>{engineLive?.card}</LiveTurn>,...turns.slice(liveShown)];
 // A question the Agent asked (#1328) is drawn from the session once its live card was, or as the chat opens: it never
 // rises in again, nor does its card.
 const rise=(index:number)=>rises(drawn[index])&&!isAsked(messages[index])&&!(messages[index].author==='agent'&&landing.landed(messages[index].id))?' msg-in':'';
 // The sender's face: the Conversation's Agent's, or the one the message itself names — a job command's answer is the
 // target Agent's, drawn with its own face (#358).
 // A file of the Conversation (#880), by its key under its message in the Engine's session.
 const fileHref=(file:{id:number,key?:string})=>`/c/${slug}/files/conversation/${conversation.id}/${file.key??''}`;
 const face=(size:number,agent?:string,name=conversation.agent_name)=><span aria-hidden="true"><AgentFace agent={agent||conversation.face} name={name} size={size}/></span>;
 // Where this Conversation parts from its person's others (#1491): the newest branch made from a reply (they come newest first), and the reply
 // this one was branched from.
 const from=branching?.lines?.from??null;
 const branchedAt=(message:ConversationMessage)=>message.author==='agent'?branching?.lines?.branches.find(branch=>branch.reply===message.id)?.conversation:undefined;
 return <>
  <ol className="turns" aria-label={t('conversationMessages')}>{withLiveTurn(withLines(messages.map((message,index)=>
   // A turn of a kind this screen does not draw yet (#1027: another Agent's message, the Engine's own notice) is a plain
   // line of the chat, never hidden.
   message.kind==='plain'?<li key={`plain${message.id}`} className={`note${rise(index)}`} data-author="engine" data-kind="plain"><span dir="auto">{message.body}</span></li>
   // A message to or from a profile that is no Agent of the Company (#1031: the Engine's root profile, the Company's
   // shared space, an Agent this reader is not shown) is a plain line naming that profile, never hidden.
   :message.kind&&message.kind in profileLines?<li key={`${message.kind}${message.id}`} className={`note${rise(index)}`} data-author="engine" data-kind={message.kind}><span><b><bdi>{t(profileLines[message.kind as keyof typeof profileLines],message.to||'')}</bdi></b> <bdi dir="auto">{message.body}</bdi></span></li>
   // A message another profile was sent and that did not reach it (#1031): one line naming it, the Engine's words aside.
   :message.kind==='undelivered'?<li key={`undelivered${message.id}`} className={`note${rise(index)}`} data-author="engine" data-kind="undelivered" role="status"><span><bdi>{t('teamChatUndelivered',message.to||'')}</bdi></span></li>
   // A Routine that failed says so in the team chat (#1029), in plain words, under its name; the Engine's notice is not shown.
   :message.kind==='routineFailed'?<li key={`routineFailed${message.id}`} className={`note note--icon${rise(index)}`} data-author="engine" data-kind="routineFailed"><ShellIcon name="repeat" className="note__icon"/><span><bdi dir="auto">{t('teamChatRoutineFailed',message.to||'')}</bdi></span></li>
   // The Engine's own compaction summary (#875) is the Engine's, never a person's message: a quiet line between the
   // turns, marked as the Engine's, with the words it kept of the turns it compacted.
   // Where the Engine compacted a message it can no longer show (#1488): one plain line, in its place.
   :message.kind==='compacted'?<li key={`compacted${message.id}`} className={`turn turn--note${rise(index)}`} data-author="engine" data-kind="compacted"><CompactedLine c={c}/></li>
   :message.author==='engine'?<li key={`summary${message.id}`} className={`note note--icon${rise(index)}`} data-author="engine" data-kind="summary"><ShellIcon name="spark" className="note__icon"/><span><b>{c('conversationEngineSummary')}</b>{!!message.body&&<> <bdi dir="auto">{message.body}</bdi></>}</span></li>
   :message.author==='person'?<li key={drawn[index].element} className={`turn turn--user msg${queuedBehind(message)?' is-queued':''}${message.posting?' is-sending':''}${isOn(index)?' is-on':''}${rise(index)}`} data-author="person" data-kind={message.kind} data-prompt={message.id} aria-busy={message.posting?true:undefined}>
   {/* A team chat names the Member over every message they sent (#1027); a message whose row is gone is a Member's, unnamed. */}
   {names&&<div className="sender sender--user"><bdi>{message.author_name||t('teamChatMember')}</bdi></div>}
   {/* What the message references with "@" (#1501) is drawn above its words as chips, each by its own name, as the box
       showed them (design-reference-conversation: "above the bubble in a sent message"). */}
   {(()=>{ const {references,words}=leadingReferences(message.body); return <>
    {references.length>0&&<div className="msg-refs" onClick={words.trim()?undefined:event=>row.tap(event,drawn[index].element)}>{references.map((reference,at)=><span key={at} className="rchip-set rchip-set--ref" data-ref={reference.kind}><span className="rchip"><ShellIcon name={referenceIcons[reference.kind]}/><bdi className="rchip__n" dir="auto">{reference.name}</bdi></span></span>)}</div>}
    {!!words.trim()&&<Bubble className="bubble bubble--user" c={c} time={<ReaderTime at={message.created_at} className="bubble__time"/>} onClick={event=>row.tap(event,drawn[index].element)}>{words}</Bubble>}
   </>; })()}
   {/* A message being sent has no stored files to open yet: their names alone (#756). */}
   {!!message.files?.length&&message.kind==='sending'&&<div className="msg-files">{message.files.map(file=>/^https?:\/\//i.test(file.name)
    ?<span key={file.id} className="file-chip file-chip--ref"><ShellIcon name="link"/><bdi dir="ltr">{linkLabel(file.name)}</bdi></span>
    :<span key={file.id} className="file-chip"><ShellIcon name="clip"/><bdi dir="auto">{pastedContent.test(file.name)?t('attachPasted'):file.name}</bdi></span>)}</div>}
   {/* A person's image on the Engine (#880) is drawn from the session that carried it to the Agent, as a thumbnail of
       itself; it has no name of its own there. */}
   {!!message.files?.length&&message.kind!=='sending'&&<div className="msg-files">{message.files.map(file=>file.key
    ?<a key={file.key} className="file-thumb" href={fileHref(file)} target="_blank" rel="noreferrer" aria-label={t('attachOpen',file.name||c('conversationImage',file.id+1))} data-file={file.key}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the file's own private route, never an optimised image */}
      <img src={fileHref(file)} alt={file.name||c('conversationImage',file.id+1)} loading="lazy"/></a>
    // A Turn's link (#1494) is a filled chip that opens the person's own address; a file it carried stays the Engine's,
    // in the session's attachments, and is named only, a large paste as "Pasted content".
    :file.link?<a key={file.id} className="file-chip file-chip--ref" href={file.link} target="_blank" rel="noopener noreferrer"><ShellIcon name="link"/><bdi dir="ltr">{linkLabel(file.link)}</bdi></a>
    :file.ref?<span key={file.id} className="file-chip" data-ref="file"><ShellIcon name="clip"/><bdi dir="auto">{file.pasted?t('attachPasted'):file.name}</bdi></span>
    :<a key={file.id} className="file-chip" href={fileHref(file)} target="_blank" rel="noreferrer"><ShellIcon name="clip"/><bdi dir="auto">{file.name}</bdi></a>)}</div>}
   {/* The Agent's own reaction to the person's message (#1492), with its face. */}
   <ReactionRow reaction={message.reaction} agent={conversation.agent_name} face={conversation.face} c={c}/>
   {/* Copy under a person's message (#1477), once it is sent: their own, or in a team chat a Member's, named. */}
   {!!message.body.trim()&&!message.posting&&<MessageActions user text={message.body} c={c} say={setSaid} open={isOn(index)}
    label={names&&message.author_name?c('messageActsTheirs',message.author_name,clock(message.created_at)):c('messageActsYours',clock(message.created_at))}/>}
   {queuedBehind(message)&&<span className="queued"><ShellIcon name="clock"/>{c('conversationQueued')}</span>}
   {message.kind==='answer'&&message.failed&&<p className="note" role="status">{c('conversationAnswerNotDelivered')}</p>}
   {message.kind==='note'&&<span className="queued" data-addressed>{c('conversationAddressed',message.to||'')}</span>}
   {message.lost&&<p className="note" data-outcome="lost">{t('conversationRunLost')}</p>}
  </li>:<Fragment key={`${message.kind||'m'}${message.id}`}><li className={`turn turn--agent msg${isOn(index)?' is-on':''}${rise(index)}`} data-author="agent" data-kind={message.kind} onClick={event=>row.tap(event,drawn[index].element)}>
   <div className="sender">{readAloudable(message)?<ReplyFace reply={message.id} agent={message.face||conversation.face} name={message.author_name}/>:face(20,message.face,message.author_name)}<bdi>{message.author_name}</bdi>
    {readAloudable(message)&&<SenderReading reply={message.id}/>}
    {/* Another Agent's message or reply in a team chat, and this Agent's own message to another (#1031): the other side
        named on the sender line, as the Engine's head names it, never the head itself. */}
    {(message.kind==='fromAgent'||message.kind==='toAgent')&&message.to&&<span className="sender__to">{cb('agentMessageTo',message.to)}</span>}
    {/* A Routine's result in the team chat (#1029): the Agent's own output, named as that Routine's. */}
    {message.kind==='routine'&&message.to&&<span className="sender__to"><bdi dir="auto">{t('teamChatRoutineResult',message.to)}</bdi></span>}<ReaderTime at={message.created_at} className="sender__time"/></div>
   {/* The Turn's thinking (#1487), above its Steps, as the Engine kept it. */}
   {message.thought&&<ThinkingBlock thought={message.thought} c={c}/>}
   {!!message.steps?.list.length&&<StepsList steps={message.steps} c={c} cb={cb} opened={landing.opened(message.id)} opening={names?undefined:{load:stepOf(message.id)}}/>}
   {/* The reply's words as Markdown (#1474), a link the Agent says still one its person can open (#1133); a long one
       folds, unless it landed while its person watched it being written. */}
   {(!!message.body||!!message.files?.length)&&<AgentBubble text={message.body} c={c} files={message.files} href={fileHref} open={landing.landed(message.id)||landing.kept(message.id)} before={artifacts[index]} agent={message.author_name}/>}
   <ReplyFiles files={message.files} missed={message.missed} href={fileHref}/>
   {/* The cards the Turn left (#1488): the sub-agents it handed work to, then the files it changed. */}
   {(!!message.subagents?.length||!!message.changed?.length)&&<div className="tcards">
    {message.subagents?.map(sub=><SubagentCard key={sub.id} sub={withRelay(sub,relay)} agent={message.author_name} face={message.face||conversation.face} c={c} cb={cb}/>)}
    {!!message.changed?.length&&<FilesChanged files={message.changed} href={fileHref} c={c} t={t}/>}</div>}
   {/* The reactions on the reply (#1492): its person's own, which they take off by pressing it, and its Agent's. */}
   <ReactionRow reaction={reacting.shown(message.reaction)} agent={message.author_name} face={message.face||conversation.face} c={c}
    remove={reactable(message)?()=>reacting.react(message.reaction!,null):undefined}/>
   {/* The row under the Agent's words (#1477; group 6's): Copy, "Copy full response" when its Turn wrote them in several
       parts, Read aloud after them in a person's own Conversation (#1482), React where its reply can take one (#1492), and
       ⋯ with Branch (#1491). */}
   {(!!message.body.trim()||!!message.parts?.length||reactable(message))&&<ReplyActions message={message} readable={writer&&readAloudable(message)} c={c} say={setSaid}
    latest={message.id===readable?.id||(message.id===newest&&!working)} open={isOn(index)} label={c('messageActsReply',message.author_name,clock(message.created_at))}
    react={reactable(message)?{mine:reacting.shown(message.reaction)?.mine??null,label:c('messageReactTo',message.author_name,clock(message.created_at)),choose:mine=>reacting.react(message.reaction!,mine)}:undefined}
    branch={writer&&branching?.lines?.may&&branchable(message)&&!(working&&message.id===newest)?{label:c('conversationMoreForReply',message.author_name,clock(message.created_at)),run:()=>branching.ask(message)}:undefined}/>}
   {/* The reply another of its person's Conversations was branched from (#1491; design: .bnote): one quiet line. */}
   {branchedAt(message)&&<p className="bnote"><ShellIcon name="branch"/><span>{c('conversationBranchMade')}</span><Link className="link-btn" href={`/c/${slug}/conversations/${branchedAt(message)}`}>{c('conversationOpenBranch')}</Link></p>}
   {/* A tool the Engine could not run because the Company's work sandbox is down (#398): one plain line under the reply,
       which the Conversation still gave. */}
   {message.steps?.list.some(step=>step.sandbox)&&<p className="note" role="alert" data-outcome="sandbox">{t('workSandboxNotRunning')}</p>}
   {message.cards?.map(card=>card.kind==='made'?<Fragment key={card.agent.id}><MadeCard slug={slug} agent={card.agent} fresh={rises(madeArrival(message,card.agent.id))}/>{card.agent.fresh&&<AgentMadeToast company={company} slug={slug} agent={card.agent}/>}</Fragment>
    :<ReplyCard key={`reply${card.card.id}`} card={card.card} fresh={!isAsked(message)&&!drawnCards.has(card.card.id)} chips={record.lead===true} may={record.permit}/>)}
   {/* A turn its person stopped (#1330) keeps the stop note under what it did, read from the Engine's session on every
       read; the newest one, just stopped here, takes over the line under the transcript and its Try again. */}
   {message.stopped&&<StopNote said={!!message.body.trim()} agent={message.author_name} again={writer&&index===messages.length-1&&engineLive?.ending&&engineLive.stopped?engineLive.again:undefined}/>}
   {/* A turn cut off before it replied (#1408), an Engine restart's, keeps its steps and says it was cut off under them,
       so its person reads what was done before Try again asks for it once more. */}
   {message.cut&&<CutNote agent={message.author_name} restarted={index===messages.length-1&&!!engineLive?.ending&&!!engineLive.restarted} again={writer&&index===messages.length-1?engineLive?.ending&&!engineLive.stopped?engineLive.again:engineLive?.retry:undefined}/>}
  </li>{message.steps?.list.flatMap((step,at)=>step.routine?[<RoutineLine key={at} routine={step.routine} details={details} rise={rise(index)}/>]:step.card?[<CardLine key={at} slug={slug} card={step.card} rise={rise(index)}/>]:step.signIns?step.signIns.map(one=><SignInLine key={`${at}:${one.app}:${one.agent.id}`} company={company} signIn={one} rise={rise(index)}/>):[])}
   {from&&message.author==='agent'&&message.id===from.reply&&<BranchedFrom slug={slug} from={from} agent={message.author_name} at={clock(from.at)}/>}</Fragment>)))}
  </ol>
  <p className="sr-only" aria-live="polite">{said}</p>
  {working&&!waitsOnPerson&&<WorkingLine view={live} thinking={engineLive?.thinking} working={record.workingFor?cb('conversationWorkingForPerson',record.workingFor):undefined} agent={conversation.agent_name} face={conversation.face} c={c} cb={cb}/>}
  {engineLive?.retrying&&<RetryLine at={engineLive.retrying.at} agent={conversation.agent_name} cancel={writer?engineLive.retrying.cancel:undefined}/>}
  {failed&&(modelCause
   // The Company has no model at all (#422), or a model error a retry cannot fix (#457): sending again cannot work, so
   // the line says its cause and where the Owner fixes it.
   ?<p className="note convo-status" role="alert" data-outcome={modelOutcome(modelCause)}><ModelLine cause={modelCause} agent={record.modelRefused?.agent??conversation.agent_name} slug={slug} owner={(record.noModel??record.modelRefused)?.owner===true} resets={record.modelRefused?.resetsAt} ranOut={record.modelRefused?.ranOut}/></p>
   // A Conversation on the Engine (#879): the reply did not finish, or none came, and Try again sends the words again.
   // A Run its person stopped (#878; design-reference: stopRun's note): it stopped mid-reply, or before it replied.
   // Once the transcript holds the stopped turn, its own note says it (#1330), and this line is not drawn twice.
   // A provider's rate limit (#1493): not a model the Owner must fix, and the same words may be sent again.
   :engineLive?.ending&&engineLive.limit?<LimitLine agent={conversation.agent_name} resets={engineLive.limit.resets} again={writer?engineLive.again:undefined}/>
   :engineLive?.ending&&engineLive.stopped?(messages.at(-1)?.stopped?null:<StopNote status said={engineLive.stopped==='reply'} agent={conversation.agent_name} again={writer?engineLive.again:undefined}/>)
   // A Run that did not finish after steps is a cut turn once the session is read again (#1408): its own note says it.
   :engineLive?.ending&&messages.at(-1)?.cut?null
   // One the Engine's restart cut says why (#1486).
   :engineLive?.ending?<p className="note convo-status" role="alert" data-outcome="unfinished">{c(engineLive.restarted?'conversationNotFinishedRestart':'conversationNotFinished')}
    {writer&&engineLive.again&&<> <button type="button" className="link-btn" onClick={engineLive.again}>{c('conversationTryAgain')}</button></>}</p>
   :<p className="note convo-status" role="alert">{t('conversationReplyFailed')}</p>)}
 </>;
}

// A reply that can be read aloud (#1482): an Agent's reply in its Engine session, with words. A stopped or cut-off turn,
// the main Agent's opening (no message of the session) and a question's card are not.
// The reply's face is awake while it is read aloud (design-reference-conversation/NOTES.md, "While it reads").
function ReplyFace({reply,agent,name}:{reply:number,agent:string,name:string}) {
 const reading=useReadingReply(reply);
 return <span aria-hidden="true"><AgentFace agent={agent} name={name} size={20} state={reading?'working':undefined}/></span>;
}
// On a phone only the newest reply shows its row, as a phone has no hover: a tap on another message opens its row, and a
// second tap or Esc closes it (design-reference-conversation/NOTES.md, Phone). A tap on a link, a button or a Step's
// summary inside the turn, or one that ends a text selection, is its own. A message is named by its drawn key.
const phone='(max-width: 767px)';
function useOpenRow() {
 const [open,setOpen]=useState<string|null>(null);
 useEffect(()=>{
  if(open===null) return;
  const close=(event:KeyboardEvent)=>{ if(event.key==='Escape') setOpen(null); };
  document.addEventListener('keydown',close); return ()=>document.removeEventListener('keydown',close);
 },[open]);
 return {open,tap:(event:MouseEvent<HTMLElement>,key:string)=>{
  if(!window.matchMedia(phone).matches||(event.target as Element).closest('a,button,summary')||window.getSelection()?.toString()) return;
  setOpen(was=>was===key?null:key);
 }};
}
// The sender line says "Reading aloud" while this reply is read (design-reference-conversation/4-voice.html: .read-tag).
function SenderReading({reply}:{reply:number}) {
 return useReadingReply(reply)?<ReadingTag/>:null;
}
// The row under a reply (#1477, #1482, #1492; design-reference-conversation: .msg-acts): Copy, then Read aloud where it works
// (a person's own Conversation, a reply with words to speak). It shows in full on the newest reply and while it reads.
// React after them where the reply can take one (#1492), and ⋯ (#1491) holds Branch into a new Conversation, where the
// reply can be branched from.
function ReplyActions({message,readable,react,branch,...row}:{message:ConversationMessage,readable:boolean,react?:{mine:Reaction|null,label:string,choose:(reaction:Reaction|null)=>void},branch?:{label:string,run:()=>void},c:(key:string,...values:unknown[])=>string,say:(words:string)=>void,latest:boolean,open:boolean,label:string}) {
 const reading=useReadingReply(message.id);
 return <MessageActions text={message.body} parts={message.parts} reading={reading} {...row}>{readable&&<ReadAloudButton reply={message.id} at={message.created_at}/>}
  {react&&<ReactButton mine={react.mine} label={react.label} c={row.c} choose={react.choose}/>}
  {branch&&<ReplyMore label={branch.label} item={row.c('conversationBranch')} note={row.c('conversationBranchNote')} run={branch.run}/>}</MessageActions>;
}
// A reply a Conversation can be branched from (#1491): an Agent's own answer in it, with words, neither stopped nor cut off
// nor a question; the Engine carries the messages up to it.
const branchable=(message:ConversationMessage)=>message.author==='agent'&&!message.kind&&!message.stopped&&!message.cut&&!!message.body.trim()&&!isAsked(message);
// The line after the reply a branch goes on from (#1491; design: the branch note), with the way back to the original.
function BranchedFrom({slug,from,agent,at}:{slug:string,from:{conversation:string,title:string},agent:string,at:string}) {
 const {c}=useConversationText();
 const [before,after]=c('conversationBranchedFrom','\u0000',agent,at).split('\u0000');
 return <li className="turn turn--note" data-kind="branched"><p className="turn-note"><ShellIcon name="branch"/><span>{before}<b><bdi dir="auto">{from.title}</bdi></b>{after}</span>
  <Link className="link-btn" href={`/c/${slug}/conversations/${from.conversation}`}>{c('conversationOpenOriginal')}</Link></p></li>;
}

// A Run its person stopped (#878; design-reference: stopRun's note): it stopped mid-reply, or before it replied, and
// Try again sends the person's message again. Under the transcript while the Run's end is seen live (`status`), and in
// the stopped turn itself once the Engine's session holds it (#1330).
function StopNote({said,agent,again,status=false}:{said:boolean,agent:string,again?:()=>void,status?:boolean}) {
 const {c,cb}=useConversationText();
 return <p className={`note note--icon${status?' convo-status':''}`} role={status?'status':undefined} data-outcome="stopped"><ShellIcon name="stop" className="note__icon"/><span>{cb(said?'conversationStoppedMidReply':'conversationStoppedBefore',agent)}
  {again&&<> <button type="button" className="link-btn" onClick={again}>{c('conversationTryAgain')}</button></>}</span></p>;
}

// A retry at a rate limit's reset (#1493; Hermes Desktop's "Retrying at HH:mm — in 12m 03s" with Cancel): when it is sent,
// in the reader's own clock, and a count of the time left, drawn again each second. Cancel lets the retry go: the person's
// message stays, to send again.
function RetryLine({at,agent,cancel}:{at:number,agent:string,cancel?:()=>void}) {
 const {c,cb}=useConversationText(); const {language}=useI18n(); const zone=useZone();
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{ const tick=setInterval(()=>setNow(Date.now()),1000); return ()=>clearInterval(tick); },[]);
 const left=Math.max(0,Math.ceil((at-now)/1000)); const minutes=Math.floor(left/60); const seconds=left%60;
 const secondsText=c(...counted('stepsSeconds',seconds)); const minutesText=c(...counted('stepsMinutes',minutes));
 const wait=!minutes?secondsText:seconds?c('stepsMinutesSeconds',minutesText,secondsText):minutesText;
 const when=new Date(at);
 return <p className="note note--icon convo-status" role="status" data-outcome="retry-at"><ShellIcon name="clock" className="note__icon"/><span>{cb('conversationRetryAt',agent,
  <time dateTime={when.toISOString()} data-utc={zone}>{clockOf(when,language,zone,'2-digit')}</time>,<span data-left={left}>{wait}</span>)}
  {cancel&&<> <button type="button" className="link-btn" onClick={cancel}>{c('conversationRetryCancel')}</button></>}</span></p>;
}
// A Turn a rate limit ended that is not retried (#1493): it says so, with the reset the Engine named, and Try again.
function LimitLine({agent,resets,again}:{agent:string,resets?:string,again?:()=>void}) {
 const {c,cb}=useConversationText(); const {language}=useI18n(); const zone=useZone();
 const when=resets?new Date(resets):null;
 return <p className="note convo-status" role="alert" data-outcome="rate-limit">{cb('conversationRateLimited',agent)}
  {when&&!Number.isNaN(when.getTime())&&<> {cb('conversationRateLimitResets',<time dateTime={when.toISOString()} data-utc={zone}>{clockOf(when,language,zone,'2-digit')}</time>)}</>}
  {again&&<> <button type="button" className="link-btn" onClick={again}>{c('conversationTryAgain')}</button></>}</p>;
}

// A turn cut off before it replied (#1408): it ended with steps and no reply, as when its Engine restarted, and Try again
// sends the person's message again. Its words are a stopped turn's, in its own form. The one this page just saw the
// Engine's restart cut names that as why (`restarted`, #1486).
function CutNote({agent,restarted=false,again}:{agent:string,restarted?:boolean,again?:()=>void}) {
 const {c,cb}=useConversationText();
 return <p className="note note--icon" data-outcome="cut"><ShellIcon name="alert" className="note__icon"/><span>{cb(restarted?'conversationCutOffRestart':'conversationCutOff',agent)}
  {again&&<> <button type="button" className="link-btn" onClick={again}>{c('conversationTryAgain')}</button></>}</span></p>;
}

// What goes under the messages (design-reference: composerHTML): the composer for a person who may write, whose stop
// square stops the open run for the person who started it, or a Manager or Owner; the view-only line for a Viewer. The
// Conversation's own page adds its usage line; a Card's sheet draws none. While the record is still on its way (#172) it
// already takes a message, with no stop square, and keeps the usage line's place.
// A message sent is drawn in the transcript at once (`sending`, #756), so the box lets it go as it is sent and takes it
// back if the send is refused.
// A Conversation whose messages are the Engine's steers its open Run through `steer` (#878): its stop square stops the
// Run the page follows, and while the Run waits on a question the person's typed words answer it (`answer`) rather than
// start another Run; a refused answer stays in the box.
// "/" in a private Conversation (#1490): the list gtmworks has filtered for the person (app/api/conversation-commands),
// and a message that begins with "/" run there first. A command's words come back as a quiet line of the thread; a
// Skill's run, or a command that writes a message, is the Conversation's next Turn; a refusal says who can run it; and
// words that name no command (`words`) go as a message, as they were typed.
const commandRefusals={writer:'commandRefusedWriter',manager:'commandRefusedManager',administrator:'commandRefusedAdministrator',nobody:'commandRefusedNobody',hidden:'commandRefusedHidden'} as const;
type Agents=Extract<CommandSaid,{kind:'agents'}>;
type CommandAnswer={state:'words'}|{state:'refused',name:string,who:keyof typeof commandRefusals}|{state:'output',name:string,output:string}|{state:'prefill',name:string,text:string}
 |{state:'started',name:string,run?:string,queued?:boolean,row?:number,notice?:string}
 // Hermes's own commands of #1502, worded here in the reader's language (lib/conversation-commands.mjs).
 |{state:'whoami',name:string,role:string}|{state:'needsWords',name:string}|{state:'background',name:string,conversation:string}|{state:'side',name:string,asked:string,answer:string|null}
 |({state:'agents',name:string}&Omit<Agents,'kind'>);
// The answers a line in the thread says, and what it says.
function saidOf(answer:CommandAnswer):CommandSaid|null {
 switch(answer.state) {
 case 'whoami': return {kind:'whoami',role:answer.role};
 case 'needsWords': return {kind:'needsWords'};
 case 'background': return {kind:'background',conversation:answer.conversation};
 case 'side': return {kind:'side',asked:answer.asked,answer:answer.answer};
 case 'agents': return {kind:'agents',agents:answer.agents,processes:answer.processes};
 default: return null;
 }
}
function slashSource(company:string,conversation:string,agent:string|null):SlashSource {
 return {read:async()=>{
  try {
   const response=await fetch(`/api/conversation-commands?${new URLSearchParams({company,conversation,...(agent?{agent}:{})})}`,{cache:'no-store'});
   if(!response.ok) return null;
   const read=await response.json() as {commands:SlashList['commands'],skills:SlashList['skills'],plugins:SlashList['commands']};
   return {commands:[...read.commands,...read.plugins],skills:read.skills};
  } catch { return null; }
 }};
}
// "@" in a private Conversation (#1501): one folder of the Agent's own work folder and its tools, as gtmworks lists them
// for the person (app/api/conversation-references); '' is the folder's top.
function referenceSource(company:string,conversation:string,agent:string|null):ReferenceSource {
 return {read:async folder=>{
  try {
   const response=await fetch(`/api/conversation-references?${new URLSearchParams({company,conversation,...(agent?{agent}:{}),...(folder?{folder}:{})})}`,{cache:'no-store'});
   if(!response.ok) return null;
   return await response.json() as ReferenceList;
  } catch { return null; }
 }};
}
async function runCommand(body:{company:string,conversation:string,agent?:string,text:string,sendKey:string}):Promise<{failure:string|null,answer:CommandAnswer|null}> {
 try {
  const response=await fetch('/api/conversation-commands',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!response.ok) return {failure:((await response.json()).error as string)||'conversationFailed',answer:null};
  return {failure:null,answer:await response.json() as CommandAnswer};
 } catch { return {failure:'conversationFailed',answer:null}; }
}
const sentBefore=(messages:readonly ConversationMessage[])=>messages.filter(message=>message.author==='person'&&message.body.trim()).map(message=>message.body).reverse();
export type Steer={stop?:()=>Promise<string|null>,answer?:(text:string)=>Promise<string|null>};
// `anyFile`: the Company's Conversations run their Turns on the Engine's socket, so the box takes any file and links (#1494).
export function ConversationComposer({company,conversation,record,writer,asked,sending,box,usage,sent,steer,anyFile=false}:{company:string,conversation:ThreadConversation,record:ConversationRecord|null,writer:boolean,asked:()=>void,sending?:Send,box?:Ref<MessageBoxHandle>,usage:boolean,sent?:()=>void,steer?:Steer,anyFile?:boolean}) {
 const {t,language}=useI18n(); const {c}=useConversationText();
 // A Run waiting on its person's answer is not working (#138): the box keeps its send arrow, as the reference's does.
 const working=record?.asking?null:record?.working; const canStop=record?.canStop;
 const count=(value:number)=>new Intl.NumberFormat(localeFor(language)).format(value);
 // What the person sent in this Conversation, the newest first, for Up in the empty box (#1468, A10): Hermes Desktop
 // reads it from the session's own messages each time (composer-input-history.ts), and so does this, from the record.
 const messages=record?.messages; const history=useMemo(()=>sentBefore(messages??[]),[messages]);
 const slash=useMemo(()=>slashSource(company,conversation.id,conversation.agent_id),[company,conversation.id,conversation.agent_id]);
 const references=useMemo(()=>referenceSource(company,conversation.id,conversation.agent_id),[company,conversation.id,conversation.agent_id]);
 const refreshList=useSidebarRefresh();
 return <>
  {writer?<MessageBox key={conversation.id} draft={conversation.id} ref={box} history={history} anyFile={anyFile} agent={conversation.agent_name} placeholder={t('writeTo',conversation.agent_name)} voice={conversation.agent_id?{company,agent:conversation.agent_id}:undefined} to={conversation.agent_id} stop={steer?.stop?{label:c('conversationStop',conversation.agent_name),run:steer.stop}:working&&canStop?{label:c('conversationStop',conversation.agent_name),run:async()=>{
   const failure=await postMessage({company,conversation:conversation.id,intent:'stop'});
   if(!failure) asked();
   return failure;
  }}:undefined} drawn={!!sending&&!steer?.answer} slash={slash} references={references} send={async(message,sendKey,files,_after,links):Promise<Sent>=>{
   if(steer?.answer&&!files.length&&!links.length) return await steer.answer(message);
   const typed=message.trim();
   // A message that begins with "/" (not gtmworks's own /agent) is run as a command first, when it names one (#1490).
   if(!files.length&&!links.length&&/^\/\w/.test(typed)&&!/^\/agent(\s|$)/.test(typed)) {
    const after=record?.messages.at(-1)?.id??null;
    const {failure,answer}=await runCommand({company,conversation:conversation.id,...(conversation.agent_id?{agent:conversation.agent_id}:{}),text:typed,sendKey});
    if(failure||!answer) return failure??'conversationFailed';
    if(answer.state==='refused') return {blocked:t(commandRefusals[answer.who]??'commandRefusedHidden',answer.name),name:answer.name};
    if(answer.state==='output') { addCommandNote(conversation.id,{name:answer.name,output:answer.output,after}); return null; }
    if(answer.state==='prefill') return {fill:answer.text};
    const said=saidOf(answer);
    if(said&&'name' in answer) {
     addCommandNote(conversation.id,{name:answer.name,output:'',after,said});
     // A /bg's background session is a Conversation of the person's own: the list shows it at once.
     if(said.kind==='background') refreshList?.();
     return null;
    }
    if(answer.state==='started') {
     // A Turn a command starts may come with the Engine's notice (/moa's model for this one Turn): a line of its own.
     if(answer.notice) addCommandNote(conversation.id,{name:answer.name,output:answer.notice,after});
     // The Skill's run is drawn as the message the person sent, as any message is, while its Turn works.
     sending?.(sendKey,typed,[])?.(null,{...(answer.run?{run:answer.run}:{}),...(answer.queued?{queued:true}:{}),...(answer.row!==undefined?{row:answer.row}:{})});
     asked(); sent?.();
     return null;
    }
   }
   // A message on its way names its files and its links under it, as it will once sent.
   const settled=sending?.(sendKey,message,[...files,...links.map(link=>({name:link}))]);
   const fields={company,conversation:conversation.id,message,sendKey,...(links.length?{links}:{})};
   const {failure,answer}=files.length?await postMessageWithFilesAnswer(fields,files):await postMessageAnswer(fields);
   // A Run whose end the page was told before this answer (#1101) is not followed again: a read would find no Run and
   // take back the line its end gave.
   const over=settled?.(failure,answer)===true;
   if(!failure) { if(!over) asked(); sent?.(); }
   return failure??{accepted:answer};
  }}/>:<p className="ro-line" role="note"><ShellIcon name="eye"/><span>{t('viewOnly')}</span></p>}
  {usage&&(record?.usage?<p className="chat-usage" data-usage>{t(...counted('conversationUsage',record.usage.input+record.usage.output,count(record.usage.input+record.usage.output),count(record.usage.input),count(record.usage.output)))}</p>
   :<p className="chat-usage" aria-hidden="true">{'\u00a0'}</p>)}
 </>;
}

// A command run from the box (#1490; design-reference-conversation: 2-commands-skills-search, .turn--note): one quiet
// centred line in the thread, its name and the words the Engine answered, never the person's message.
// Hermes's own commands of #1502 say what they did in the reader's language: a /bg links the Conversation it runs in, a
// /btw shows its question and the answer, /agents what runs beside this Conversation, /whoami the reader's Role.
function CommandLine({note,slug}:{note:CommandNote,slug:string}) {
 const {t}=useI18n();
 const said=note.said;
 const words=said?<SaidWords said={said} name={note.name} slug={slug}/>
  :note.output.trim()?<span className="turn-note__out" dir="auto">{note.output.trim()}</span>:t('commandRan');
 return <li className="turn turn--note" data-kind="command" data-command={note.name}><p className="turn-note" role="status"><ShellIcon name="slash"/>
  <span><span className="menu__code" dir="ltr">{note.name}</span>{said?.kind==='side'&&<> <bdi dir="auto">{said.asked}</bdi></>} · {words}</span></p></li>;
}
function SaidWords({said,name,slug}:{said:CommandSaid,name:string,slug:string}) {
 const {t}=useI18n();
 switch(said.kind) {
 case 'whoami': return <span className="turn-note__out">{t('commandWhoami',t(said.role))}</span>;
 case 'needsWords': return <span className="turn-note__out">{t('commandNeedsWords',name)}</span>;
 case 'background': return <><span>{t('commandBackgroundStarted')}</span> <Link className="link-btn" href={`/c/${slug}/conversations/${said.conversation}`}>{t('commandBackgroundOpen')}</Link></>;
 case 'side': return said.answer===null?<span className="turn-note__out">{t('commandSideLate')}</span>:<span className="turn-note__out" dir="auto">{said.answer.trim()||t('commandRan')}</span>;
 case 'agents': return <span className="turn-note__out">{agentsWords(t,said)}</span>;
 }
}
// The words of /agents as Hermes Desktop lays them out (slash-desktop-commands.ts formatAgents): the sub-agents, each
// under its parent by its depth, with its state and its tool calls, then the background processes still running.
const agentStates:Record<string,string>={running:'commandAgentRunning',completed:'commandAgentDone',done:'commandAgentDone',failed:'commandAgentFailed',error:'commandAgentFailed',interrupted:'commandAgentStopped',cancelled:'commandAgentStopped'};
function agentsWords(t:(key:string,...args:string[])=>string,{agents,processes}:Agents):string {
 if(!agents.length&&!processes.length) return t('commandAgentsNone');
 const lines:string[]=[];
 if(agents.length) {
  lines.push(t('commandAgentsSub',String(agents.length)));
  for(const row of agents) lines.push(`${'  '.repeat(row.depth-1)}- [${agentStates[row.status]?t(agentStates[row.status]):row.status}] ${row.goal||t('commandAgentUnnamed')}${row.tools?` · ${t('commandAgentTools',String(row.tools))}`:''}`);
 }
 if(processes.length) {
  lines.push(t('commandAgentsProcesses',String(processes.length)));
  for(const row of processes) lines.push(`- ${row.command}`);
 }
 return lines.join('\n');
}

// Under a reply in which the Agent made a Routine (#205; design-reference: routineFromChat's note): its name and when it
// runs, and the way to it in the details beside the chat (design-reference: showRoutines).
// The schedule is in words as the Routine's row has it (lib/routine-schedule.mjs), in the interface's language.
function RoutineLine({routine,details,rise}:{routine:{name:string,schedule:string},details:boolean,rise:string}) {
 const {t}=useI18n();
 const schedule=scheduleLabel(t,{expr:formOf(routine.schedule)?routine.schedule:null,display:routine.schedule});
 return <li className={`note note--icon${rise}`} data-kind="routine"><ShellIcon name="repeat" className="note__icon"/><span><bdi>{t('chatRoutineMade',routine.name,schedule)}</bdi></span>
  {details&&<button type="button" className="link-btn note__link" onClick={showRoutines}>{t('chatRoutineSee')}</button>}</li>;
}

// Under a reply in which the Agent made a Card with the Engine's own Kanban tool (spec #831, #844; design-reference:
// the chat's note with the board icon): the Card's Agent and title, and the way to the Card over the board. It is drawn
// from the step the Engine reported for the call, so gtmworks keeps nothing for it, and no Handover row is made.
function CardLine({slug,card,rise}:{slug:string,card:RunStepCard,rise:string}) {
 const {cb,c}=useConversationText();
 return <li className={`note note--icon${rise}`} data-kind="card"><ShellIcon name="board" className="note__icon"/>
  <span><bdi>{card.agent?cb('chatCardMade',card.agent.name):c('chatCardMadeAlone')}</bdi> · <bdi dir="auto">{card.title}</bdi></span>
  <Link className="link-btn note__link" href={`/c/${slug}/work/board?card=${encodeURIComponent(card.id)}`}>{c('chatCardOpen')}</Link></li>;
}

// Under a reply in which the main Agent gave an Agent an App with a browser sign-in (#1135, spec #1124): the App waits
// for the Administrator's own sign-in for that Agent, started here with the same sign-in as Settings, Apps and an Agent's
// Connected tools (app/app-sign-in.ts), so the App is connected without leaving the Conversation. /api/company-apps
// checks the Owner again and logs the connect. Drawn from the step the Engine reported for the call; gtmworks keeps
// nothing for it, so a reply read again offers it again, and a second sign-in of a connected App only renews it.
function SignInLine({company,signIn,rise}:{company:string,signIn:RunStepSignIn,rise:string}) {
 const {t}=useI18n(); const {cb,c}=useConversationText(); const openSheet=useAppsSheet(); const reader=useAppsReader(company);
 const [state,setState]=useState<'waiting'|'connecting'|'connected'>('waiting'); const [error,setError]=useState('');
 const name=appByKey(signIn.app)?.name??signIn.app;
 const signInNow=async()=>{
  if(state!=='waiting') return;
  setError(''); setState('connecting');
  const result=await signInToApp({company,agent:signIn.agent.id,app:signIn.app,openApp:key=>openSheet?.(null,key,signIn.agent.id)});
  if('state' in result&&result.state==='connected') { setState('connected'); void appsChanged(reader); return; }
  setState('waiting');
  if('error' in result) setError(result.error);
 };
 return <li className={`note note--icon${rise}`} data-kind="sign-in"><ShellIcon name={state==='connected'?'check':'plug'} className="note__icon"/>
  <span>{cb(state==='connected'?'chatAppSignedIn':'chatAppSignIn',name,signIn.agent.name)}</span>
  {state!=='connected'&&<button type="button" className="link-btn note__link" aria-disabled={state==='connecting'} onClick={()=>void signInNow()}>{state==='connecting'?t('connectConnecting'):c('chatAppSignInDo')}</button>}
  {error&&<span className="note__error" role="alert">{t(error)}</span>}</li>;
}

// The tool calls the Engine reported for the reply's Run (#141; design-reference: stepsHTML, toggle-steps) are drawn by
// StepsList (app/run-steps.tsx).
