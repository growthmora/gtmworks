'use client';
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { locale } from '@/lib/i18n.mjs';
import { knowledgeParts } from '@/lib/company-knowledge.mjs';
import { PersonFace } from '@/app/person-face';
import { AgentFace } from '@/components/agent-face';
import { ShellIcon } from '@/components/shell-icon';
import { ReplyFiles } from '@/app/reply-files';
import { Bubble, Words } from '@/app/reply-markdown';
import { ownDirection } from '@/lib/bidi';
import { AgentBubble } from '@/app/agent-reply';
import { artifactsBefore } from '@/lib/reply-embeds.mjs';
import { referenceIcons } from '@/app/conversation-composer';
import { leadingReferences } from '@/lib/reference-text.mjs';
import { LinkedChatChip } from '@/app/conversation/linked-chat';
import { useCommandNotes, type CommandNote } from '@/lib/command-notes';
import { partUrl } from '@/app/settings-part-read';
import { isAsked, readAloudable, type ConversationMessage, type LeadCard, type Thought } from '@/lib/conversations';
import { StepsList } from '@/app/run-steps';
import { ThinkingBlock } from '@/app/thinking-block';
import { LiveTurn, WorkingLine, useLanding, type LiveRun } from '@/app/run-activity';
import { SteerIn, SteerTag, viewParts } from '@/app/conversation/steer-in';
import type { ShownSteer } from '@/app/conversation/engine-run';
import { MadeCard } from '@/app/agent-card';
import { AgentMadeToast, ReaderTime, clockOf, useZone } from '@/app/agent-made';
import { MessageActions } from '@/app/message-actions';
import { ReactionRow, useReactions } from '@/app/message-reactions';
import type { Branching } from '@/app/conversation-branch';
import { ReplyCard } from '@/app/reply-card';
import { CompactedLine, FilesChanged, SubagentCard, useSubagentRelay, withRelay } from '@/app/turn-cards';
import { ModelLine } from '@/app/model-line';
import { modelOutcome } from '@/lib/model-causes';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { StepDetail } from '@/lib/step-detail.mjs';
import { useReportRun, watchedRun } from '@/lib/live-runs';
import { useArrivals, useSentIntoNewChat, type Arrival } from '@/lib/arrivals';
import { linkLabel, pastedContent } from '@/lib/attachments.mjs';
import { requestOf, useReadNewReplies } from '@/app/read-aloud';
import { useVoiceLines, VoiceLine } from '@/app/live-voice';
import { CardLine, RoutineLine, SignInLine } from '@/app/conversation/card-lines';
import { CommandLine } from '@/app/conversation/command-line';
import { BackgroundEndNote, CutNote, LimitLine, NoConnectionLine, RetryLine, StopNote, StoppedByNote, SummaryNote, NoticeNote } from '@/app/conversation/notes';
import { BranchedFrom, ReplyActions, ReplyFace, SenderReading, branchable, useOpenRow } from '@/app/conversation/reply-row';
import { useConversationText } from '@/app/conversation/text';
import { EditBox, EditButton, type Rerun } from '@/app/conversation/rerun';
import { UnsentLine } from '@/app/conversation/unsent';
import { shownName, useAgentRenames } from '@/app/agent-renames';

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
// `steers` (#1499): those sent into the open Turn, landed or waiting for its current Step.
// `noConnection` (#1588): the page cannot reach gtmworks's server, so the working line says so in place of its step.
export type EngineLive={view:LiveRun|null,steers?:readonly ShownSteer[],reply:string,thought?:Thought|null,thinking?:boolean,wait?:string,working:boolean,details?:ReadonlyMap<string,StepDetail>,noConnection?:boolean,ending?:'unfinished',stopped?:'reply'|'before'|null,restarted?:boolean,unfollowed?:boolean,again?:()=>void,retry?:()=>void,card?:ReactNode,question?:string,
 retrying?:{at:number,cancel?:()=>void},limit?:{resets?:string,arm?:()=>void},
 // A message not sent (#1940): its "Send again", by the drawn message's id, absent where it cannot be sent again.
 sendAgain?:{of:(id:number)=>(()=>void)|undefined,busy:boolean}};
// A person's message the Engine queued behind the Run working now (#877), still waiting its turn.
const queuedBehind=(message:ConversationMessage)=>(message.kind==='queued'||message.kind==='sending')&&!!message.behind;
// `subagentsEnded` (#1488): told once every sub-agent a Turn handed work to ended while the page relayed them, so the page
// reads on: the Engine answers their result in a Turn of its own.
// `branching` (#1491): a person's own Conversation on the Engine's socket offers to branch from a reply, and draws where it
// parts from its person's other Conversations: the line after the reply it goes on from, and the quiet line under a reply
// another was branched from.
// `rerun` (#1504): a person's own Conversation on the Engine's socket offers Regenerate under the latest reply and Edit
// under their messages, each run again from the Engine's row of the message (app/conversation/rerun.tsx).
export function ConversationTurns({slug,company,record,writer,asked,details=false,live:engineLive,names=false,branching,subagentsEnded,rerun}:{slug:string,company:string,record:ConversationRecord,writer:boolean,asked:()=>void,details?:boolean,live:EngineLive,names?:boolean,branching?:Branching,subagentsEnded?:()=>void,rerun?:Rerun}) {
 const {t}=useI18n(); const {c,cb}=useConversationText(); const zone=useZone();
 const renamed=useAgentRenames();
 const {conversation:drawnConversation,messages:drawnMessages,pending,failed}=record;
 // A name this tab saved since the page was drawn (#4165) is the one the Conversation shows, its replies' sender lines too.
 const conversation=useMemo(()=>drawnConversation.agent_id?{...drawnConversation,agent_name:shownName(renamed,drawnConversation.agent_id,drawnConversation.agent_name)}:drawnConversation,[drawnConversation,renamed]);
 const messages=useMemo(()=>drawnMessages.map(message=>message.author==='agent'&&(!message.face||message.face===conversation.face)&&message.author_name!==conversation.agent_name?{...message,author_name:conversation.agent_name}:message),[drawnMessages,conversation.agent_name,conversation.face]);
 // A Conversation two or more people wrote in names each person's message with its writer's name and photo (#3903), as
 // a Team chat names every Member; a Conversation one person wrote in looks as it did.
 const showNames=names||new Set(messages.filter(message=>message.author==='person'&&(message.author_id||message.author_name)).map(message=>message.author_id??`name:${message.author_name}`)).size>1;
 // The Company knowledge the Agent is given (#2064), read after the page as every Engine-backed part is (ADR 0030):
 // current Company knowledge, never a claim about what a finished reply used. The Engine reports no use of a Skill. It is
 // a detail, so it is the first row of the newest reply's steps fold (#2476), never a line under the thread.
 // A reader who writes nothing here (a Company Viewer) may not read Company knowledge (Settings' rule), so it is not
 // asked for: the server's refusal would only be an error in the browser's console (#3701, the layout walk).
 const [knowledgePages,setKnowledgePages]=useState<string[]>([]);
 useEffect(()=>{
  if(!writer) return;
  let gone=false;
  fetch(partUrl(company,'knowledgePages'),{cache:'no-store'})
   .then(response=>response.ok?response.json() as Promise<{data?:{pages?:unknown}}>:null)
   .then(body=>{ if(!gone&&Array.isArray(body?.data?.pages)) setKnowledgePages(body.data.pages.filter((page): page is string=>typeof page==='string')); })
   .catch(()=>{});
  return ()=>{ gone=true; };
 },[company,writer]);
 const knowledgeLine=knowledgePages.length?new Intl.ListFormat(locale,{type:'conjunction'}).format(knowledgeParts.flatMap(([part,title])=>knowledgePages.includes(part)?[t(title)]:[])):'';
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
 const clock=(at:string)=>clockOf(at,zone);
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
 // A reply its person may react to: their own Conversation, and the Engine's row of it (lib/conversation-messages.ts). A
 // reply that is only a file takes one too.
 const reactable=(message:ConversationMessage)=>writer&&message.reaction?.row!==undefined;
 useEffect(()=>{ reacting.settle(messages); },[messages]); // eslint-disable-line react-hooks/exhaustive-deps
 const isOn=(index:number)=>row.open===drawn[index].element;
 // Regenerate and edit (#1504): only someone who may write here, on a message the Engine names by its row. Regenerate is
 // the latest reply's alone, once it is done, and asks again for the person's last message; an edit of any message of the
 // person's goes on from its new words, a Turn still running stopped first.
 const [editing,setEditing]=useState<number|null>(null);
 const lastSaid=messages.findLastIndex(message=>message.author==='person');
 const editable=(message:ConversationMessage)=>writer&&!!rerun&&message.row!==undefined&&!message.kind&&!message.posting;
 const regenerable=(message:ConversationMessage,index:number)=>writer&&!!rerun&&!working&&message.id===newest&&index>lastSaid&&messages[lastSaid]?.row!==undefined&&!messages[lastSaid].kind;
 // The open Run's face, on the page and in a Card's sheet alike (#184, #700): thinking until its first step, working
 // after it, done once it ended well in front of the reader. A Run waiting on its person's answer (#138) has ended for
 // the face, as the reference's has when its question card is drawn, and waits on them; one that failed or was stopped
 // shows the state the sidebar reads for it.
 // On the Engine's live read (#878) the Run waiting on its question stays the live turn that draws the card, and the face
 // waits on its person.
 const waitsOnPerson=!!engineLive&&record.asking===true;
 // A Turn the Engine holds in its retry of a provider's usage limit waits on that limit, on every face (#3194).
 useReportRun(conversation.agent_id,watchedRun({waitsOnPerson,working,stepped:!!(steps&&(steps.steps.length||steps.now)),wait:engineLive?.wait,failed:!!failed,asking:!!record.asking}));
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
 // The open Turn is cut where steers landed in it (#1499): its Steps before each, the steer as the person's own message, then
 // the rest, which alone carries the call made now, the reply and its card; a steer still waiting comes after it all.
 const landedSteers=engineLive.steers?.filter(steer=>steer.state==='landed')??[];
 const waitingSteers=engineLive.steers?.filter(steer=>steer.state==='waiting')??[];
 const liveParts=viewParts(live,landedSteers);
 const liveTurns=liveParts.flatMap((part,at)=>{
  const last=at===liveParts.length-1;
  const turn=<LiveTurn key={last?`live${live?.run??''}`:`live${live?.run??''}:${at}`} view={part} agent={conversation.agent_name} face={conversation.face} c={c} cb={cb} open={landing.open} toggled={landing.toggled}
   reply={last?engineLive?.reply:undefined} thought={at===0?engineLive?.thought:undefined} thinking={at===0||last?engineLive?.thinking:undefined} before={artifacts.at(-1)} details={engineLive?.details}>{last?engineLive?.card:undefined}</LiveTurn>;
  return last?[turn]:[turn,<SteerIn key={`steer${landedSteers[at].id}`} steer={landedSteers[at]}/>];
 });
 const withLiveTurn=(turns:ReactNode[])=>!working?turns:[...turns.slice(0,liveShown),...liveTurns,...waitingSteers.map(steer=><SteerIn key={`steer${steer.id}`} steer={steer}/>),...turns.slice(liveShown)];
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
   // A delivery whose result the Engine clipped, with no record of it in the chat (#3548): its outcome is not known here, so
   // the line claims none, guesses no words, and never says undelivered.
   :message.kind==='replyUnread'?<li key={`replyUnread${message.id}`} className={`note${rise(index)}`} data-author="engine" data-kind="replyUnread" role="status"><span><bdi>{t('teamChatReplyUnread',message.to||'')}</bdi></span></li>
   // A Routine that failed says so in the team chat (#1029), in plain words, under its name; the Engine's notice is not shown.
   // The stop of a Turn whose line the Engine hides (#2082): the name of who stopped it is the whole line.
   :message.kind==='stoppedBy'?<li key={`stoppedBy${message.id}`} className={`turn turn--note${rise(index)}`} data-author="engine" data-kind="stoppedBy"><StoppedByNote name={message.stoppedBy||''}/></li>
   :message.kind==='routineFailed'?<li key={`routineFailed${message.id}`} className={`note note--icon${rise(index)}`} data-author="engine" data-kind="routineFailed"><ShellIcon name="repeat" className="note__icon"/><span><bdi dir="auto">{t('teamChatRoutineFailed',message.to||'')}</bdi></span></li>
   // The Engine's own compaction summary (#875) is the Engine's, never a person's message: one folded line between the
   // turns, the words it kept of the turns it compacted, opening to its text (#2142).
   // Where the Engine compacted a message it can no longer show (#1488): one plain line, in its place.
   :message.kind==='compacted'?<li key={`compacted${message.id}`} className={`turn turn--note${rise(index)}`} data-author="engine" data-kind="compacted"><CompactedLine c={c}/></li>
   // The Engine's Kanban notice (#2882): the Task and what happened to it, over the Agent's answer to it.
   :message.kind==='notice'&&message.notice?<li key={`notice${message.id}`} className={`turn turn--note${rise(index)}`} data-author="engine" data-kind="notice"><NoticeNote notice={message.notice} at={message.created_at} agent={conversation.agent_name} slug={slug}/></li>
   // A provider's rate limit that left the person's message with no reply (#1493, #2520), read from the session: its line
   // and reset under the message. The newest one, just seen end here, is the live line under the transcript, with its buttons.
   :message.kind==='limit'?(index===messages.length-1&&engineLive?.ending&&engineLive.limit?null
    :<li key={`limit${message.id}`} className={`turn turn--note${rise(index)}`} data-author="engine" data-kind="limit"><LimitLine kept agent={conversation.agent_name} resets={message.resets}/></li>)
   :message.author==='engine'?<li key={`summary${message.id}`} className={`turn turn--note${rise(index)}`} data-author="engine" data-kind="summary"><SummaryNote at={message.created_at} text={message.body}/></li>
   :message.author==='person'?<li key={drawn[index].element} className={`turn turn--user msg${message.steer?' steer-in':''}${queuedBehind(message)?' is-queued':''}${message.posting?' is-sending':''}${isOn(index)?' is-on':''}${rise(index)}`} data-author="person" data-kind={message.kind} data-prompt={message.id} aria-busy={message.posting?true:undefined}>
   {/* A team chat names the Member over every message they sent (#1027); a shared Conversation with more than one writer
       names its writer too (#3903). A message whose row is gone is a Member's, unnamed. */}
   {showNames&&<div className="sender">
    <PersonFace person={message.author_id} name={message.author_name||t('teamChatMember')} photo={message.author_photo} size={28}/>
    <bdi className="sender--user">{message.author_name||t('teamChatMember')}</bdi>
    <ReaderTime at={message.created_at} withDay className="sender__time"/>
   </div>}
   {/* Words steered into a running Turn (#1499), where they landed: the small "Steer" line over them. */}
   {message.steer&&<SteerTag/>}
   {/* What the message references with "@" (#1501) is drawn above its words as chips, each by its own name, as the box
       showed them (design-reference-conversation: "above the bubble in a sent message"). */}
   {(()=>{ const {references,words}=leadingReferences(message.body); return <>
    {references.length>0&&<div className="msg-refs" onClick={words.trim()?undefined:event=>row.tap(event,drawn[index].element)}>{references.map((reference,at)=><span key={at} className="rchip-set rchip-set--ref" data-ref={reference.kind}><span className="rchip"><ShellIcon name={referenceIcons[reference.kind]}/><bdi className="rchip__n" dir="auto">{reference.name}</bdi></span></span>)}</div>}
    {editing===message.id&&rerun?<EditBox c={c} message={message} time={clock(message.created_at)} agent={conversation.agent_name}
      later={messages.slice(index+1).some(later=>later.author!=='engine')} close={()=>setEditing(null)} say={setSaid} rerun={words=>rerun.edit(message,words)}/>
    :!!words.trim()&&<Bubble className="bubble bubble--user" c={c} dir={ownDirection(words)} time={showNames?undefined:<ReaderTime at={message.created_at} withDay className="bubble__time"/>} onClick={event=>row.tap(event,drawn[index].element)}><Words text={words}/></Bubble>}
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
    // A Conversation it linked (#1505) is a filled chip that opens it, when it is one of the reader's own.
    :file.linked?<LinkedChatChip key={file.id} chat={file.chat} team={file.team} slug={slug}/>
    :file.link?<a key={file.id} className="file-chip file-chip--ref" href={file.link} target="_blank" rel="noopener noreferrer"><ShellIcon name="link"/><bdi dir="ltr">{linkLabel(file.link)}</bdi></a>
    :file.ref?<span key={file.id} className="file-chip" data-ref="file"><ShellIcon name="clip"/><bdi dir="auto">{file.pasted?t('attachPasted'):file.name}</bdi></span>
    :<a key={file.id} className="file-chip" href={fileHref(file)} target="_blank" rel="noreferrer"><ShellIcon name="clip"/><bdi dir="auto">{file.name}</bdi></a>)}</div>}
   {/* An Outside assistant's mark under the message it sent (#2135): the marker line the reader took off the Turn's text. */}
   {message.via&&<span className="msg-via" data-via={message.via}>{t('conversationViaAssistant',message.via)}</span>}
   {/* The Agent's own reaction to the person's message (#1492), with its face. */}
   <ReactionRow reaction={message.reaction} agent={conversation.agent_name} face={conversation.face} c={c}/>
   {/* Copy under a person's message (#1477), once it is sent: their own, or in a team chat a Member's, named. */}
   {!!message.body.trim()&&!message.posting&&editing!==message.id&&<MessageActions user text={message.body} c={c} say={setSaid} open={isOn(index)}
    label={showNames&&message.author_name?c('messageActsTheirs',message.author_name,clock(message.created_at)):c('messageActsYours',clock(message.created_at))}>
    {editable(message)&&<EditButton c={c} message={message.id} open={()=>setEditing(message.id)}/>}</MessageActions>}
   {queuedBehind(message)&&<span className="queued"><ShellIcon name="clock"/>{c('conversationQueued')}</span>}
   {message.kind==='answer'&&message.failed&&<p className="note" role="status">{c('conversationAnswerNotDelivered')}</p>}
   {message.lost&&<p className="note" data-outcome="lost">{t('conversationRunLost')}</p>}
   {/* A team chat turn of the reader's that ended with no reply (#3250): said under the message it was, never the newest. */}
   {message.unanswered&&<p className="note" role="alert" data-outcome="not-answered">{t('teamChatNotAnswered')}</p>}
   {message.unsent&&<UnsentLine agent={conversation.agent_name} again={engineLive.sendAgain?.of(message.id)} busy={engineLive.sendAgain?.busy}/>}
  </li>:<Fragment key={`${message.kind||'m'}${message.id}`}><li className={`turn turn--agent msg${isOn(index)?' is-on':''}${rise(index)}`} data-author="agent" data-kind={message.kind} data-reply={message.id} onClick={event=>row.tap(event,drawn[index].element)}>
   <div className="sender">{readAloudable(message)?<ReplyFace size={names?28:20} reply={message.id} agent={message.face||conversation.face} name={message.author_name}/>:face(names?28:20,message.face,message.author_name)}<bdi>{message.author_name}</bdi>
    {readAloudable(message)&&<SenderReading reply={message.id}/>}
    {/* Another Agent's message or reply in a team chat, and this Agent's own message to another (#1031): the other side
        named on the sender line, as the Engine's head names it, never the head itself. */}
    {(message.kind==='fromAgent'||message.kind==='toAgent')&&message.to&&<span className="sender__to">{cb('agentMessageTo',message.to)}</span>}
    {/* A Routine's result in the team chat (#1029): the Agent's own output, named as that Routine's. */}
    {message.kind==='routine'&&message.to&&<span className="sender__to"><bdi dir="auto">{t('teamChatRoutineResult',message.to)}</bdi></span>}<ReaderTime at={message.created_at} withDay className="sender__time"/></div>
   {/* The Turn's thinking (#1487), above its Steps, as the Engine kept it. */}
   {message.thought&&<ThinkingBlock thought={message.thought} c={c}/>}
   {!!message.steps?.list.length&&<StepsList steps={message.steps} c={c} cb={cb} opened={landing.opened(message.id)} opening={names?undefined:{load:stepOf(message.id)}}
    knowledge={knowledgeLine&&message.id===newest?cb('conversationKnowledge',conversation.agent_name,knowledgeLine):undefined}/>}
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
   {(!!message.body.trim()||!!message.parts?.length||reactable(message)||regenerable(message,index))&&<ReplyActions message={message} readable={writer&&readAloudable(message)} c={c} say={setSaid}
    latest={message.id===readable?.id||(message.id===newest&&!working)} open={isOn(index)} label={c('messageActsReply',message.author_name,clock(message.created_at))}
    regenerate={regenerable(message,index)&&rerun?()=>{ setSaid(c('messageRerunningSay',message.author_name)); rerun.regenerate(messages[lastSaid]); }:undefined}
    react={reactable(message)?{mine:reacting.shown(message.reaction)?.mine??null,label:c('messageReactTo',message.author_name,clock(message.created_at)),choose:mine=>reacting.react(message.reaction!,mine)}:undefined}
    branch={writer&&branching?.lines?.may&&branchable(message)&&!(working&&message.id===newest)?{label:c('conversationMoreForReply',message.author_name,clock(message.created_at)),run:()=>branching.ask(message)}:undefined}/>}
   {/* The reply another of its person's Conversations was branched from (#1491; design: .bnote): one quiet line. */}
   {branchedAt(message)&&<p className="bnote"><ShellIcon name="branch"/><span>{c('conversationBranchMade')}</span><Link className="link-btn" href={`/c/${slug}/conversations/${branchedAt(message)}`}>{c('conversationOpenBranch')}</Link></p>}
   {/* A tool the Engine could not run because the Company's work sandbox is down (#398): one plain line under the reply,
       which the Conversation still gave. */}
   {message.steps?.list.some(step=>step.sandbox)&&<p className="note" role="alert" data-outcome="sandbox">{t('workSandboxNotRunning')}</p>}
   {message.cards?.map(card=>card.kind==='made'?<Fragment key={card.agent.id}><MadeCard slug={slug} agent={card.agent} fresh={rises(madeArrival(message,card.agent.id))}/>{card.agent.fresh&&<AgentMadeToast company={company} slug={slug} agent={card.agent}/>}</Fragment>
    :<ReplyCard key={`reply${card.card.id}`} card={card.card} fresh={!isAsked(message)&&!drawnCards.has(card.card.id)} chips={record.lead===true} may={record.permit}/>)}
   {/* Who answered a Team chat's past question or Permission request (#2834), as the live card says it (#2083). */}
   {message.answeredBy&&<p className="note" data-outcome="answered-by">{t('teamChatAnsweredBy',message.answeredBy)}</p>}
   {/* A turn its person stopped (#1330) keeps the stop note under what it did, read from the Engine's session on every
       read; the newest one, just stopped here, takes over the line under the transcript and its Try again. */}
   {/* A Team chat's Turn a Member stopped (#2082): the Engine's own line stays the Agent's, and who stopped it is beside it. */}
   {message.stoppedBy&&<StoppedByNote name={message.stoppedBy}/>}
   {message.stopped&&<StopNote said={!!message.body.trim()} agent={message.author_name} again={writer&&index===messages.length-1&&engineLive?.ending&&engineLive.stopped?engineLive.again:undefined}/>}
   {/* A turn cut off before it replied (#1408), an Engine restart's, keeps its steps and says it was cut off under them,
       so its person reads what was done before Try again asks for it once more. */}
   {message.cut&&<CutNote agent={message.author_name} restarted={index===messages.length-1&&!!engineLive?.ending&&!!engineLive.restarted} again={writer&&index===messages.length-1?engineLive?.ending&&!engineLive.stopped?engineLive.again:engineLive?.retry:undefined}/>}
  </li>{message.steps?.list.flatMap((step,at)=>step.routine?[<RoutineLine key={at} slug={slug} routine={step.routine} details={details} rise={rise(index)}/>]:step.card?[<CardLine key={at} slug={slug} card={step.card} rise={rise(index)}/>]:step.signIns?step.signIns.map(one=><SignInLine key={`${at}:${one.app}:${one.agent.id}`} company={company} signIn={one} rise={rise(index)}/>):[])}
   {from&&message.author==='agent'&&message.id===from.reply&&<BranchedFrom slug={slug} from={from} agent={message.author_name} at={clock(from.at)}/>}</Fragment>)))}
  </ol>
  <p className="sr-only" aria-live="polite">{said}</p>
  {working&&!waitsOnPerson&&(engineLive?.noConnection?<NoConnectionLine/>:<WorkingLine view={live} thinking={engineLive?.thinking} wait={engineLive?.wait} working={record.workingFor?cb('conversationWorkingForPerson',record.workingFor):undefined} agent={conversation.agent_name} face={conversation.face} c={c} cb={cb}/>)}
  {engineLive?.retrying&&<RetryLine at={engineLive.retrying.at} agent={conversation.agent_name} cancel={writer?engineLive.retrying.cancel:undefined}/>}
  {failed&&(modelCause
   // The Company has no model at all (#422), or a model error a retry cannot fix (#457): sending again cannot work, so
   // the line says its cause and where the Owner fixes it.
   ?<p className="note convo-status" role="alert" data-outcome={modelOutcome(modelCause)}><ModelLine cause={modelCause} agent={record.modelRefused?.agent??conversation.agent_name} slug={slug} owner={(record.noModel??record.modelRefused)?.owner===true} resets={record.modelRefused?.resetsAt} ranOut={record.modelRefused?.ranOut}/></p>
   // A Conversation on the Engine (#879): the reply did not finish, or none came, and Try again sends the words again.
   // A Run its person stopped (#878; design-reference: stopRun's note): it stopped mid-reply, or before it replied.
   // Once the transcript holds the stopped turn, its own note says it (#1330), and this line is not drawn twice.
   // A provider's rate limit (#1493): not a model the Owner must fix, and the same words may be sent again.
   :engineLive?.ending&&engineLive.limit?<LimitLine agent={conversation.agent_name} resets={engineLive.limit.resets} arm={writer?engineLive.limit.arm:undefined} again={writer?engineLive.again:undefined}/>
   :engineLive?.ending&&engineLive.stopped?(messages.at(-1)?.stopped?null:<StopNote status said={engineLive.stopped==='reply'} agent={conversation.agent_name} again={writer?engineLive.again:undefined}/>)
   // A Run that did not finish after steps is a cut turn once the session is read again (#1408): its own note says it.
   :engineLive?.ending&&messages.at(-1)?.cut?null
   // A /bg's task whose end this process stopped following (#1757): it may still run, and its reply shows once stored.
   :engineLive?.ending&&engineLive.unfollowed?<BackgroundEndNote/>
   // One the Engine's restart cut says why (#1486).
   :engineLive?.ending?<p className="note convo-status" role="alert" data-outcome="unfinished">{c(engineLive.restarted?'conversationNotFinishedRestart':'conversationNotFinished')}
    {writer&&engineLive.again&&<> <button type="button" className="link-btn" onClick={engineLive.again}>{c('conversationTryAgain')}</button></>}</p>
   :<p className="note convo-status" role="alert">{t('conversationReplyFailed')}</p>)}
 </>;
}

// The tool calls the Engine reported for the reply's Run (#141; design-reference: stepsHTML, toggle-steps) are drawn by
// StepsList (app/run-steps.tsx).
