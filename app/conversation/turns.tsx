'use client';
import { readOrder } from '@/lib/read-order';
import { Fragment, useCallback, useEffect, use, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { read as readRoute } from '@/lib/together.mjs';
import { useI18n } from '@/lib/i18n-client';
import { locale } from '@/lib/i18n.mjs';
import { knowledgeParts } from '@/lib/company-knowledge.mjs';
import { artifactsBefore } from '@/lib/reply-embeds.mjs';
import { MadeArea } from '@/app/artifact-area';
import { BoardCards } from '@/app/conversation/board-card';
import { QuestionsLeft } from '@/app/conversation/question-left';
import { useConversationText } from '@/app/conversation/text';
import { partUrl } from '@/app/settings-part-read';
import { readAloudable, isAsked, isStandingTurn, type ConversationMessage, type MessageReaction, type Thought } from '@/lib/conversations';
import type { Reaction } from '@/lib/message-reactions.mjs';
import { noteIndex, useCommandNotes } from '@/lib/command-notes';
import { WorkingLine, useLanding, type LiveRun } from '@/app/run-activity';
import { holdPress } from '@/app/conversation/held-press';
import { HeldWork } from '@/app/conversation/held-work';
import { nearEnd, teamNear } from '@/lib/conversation-moves';
import { SteerIn, viewParts } from '@/app/conversation/steer-in';
import type { ShownSteer } from '@/app/conversation/engine-run';
import { useReportRun, watchedRun } from '@/lib/live-runs';
import { useArrivals, useSentIntoNewChat } from '@/lib/arrivals';
import { requestOf, useReadNewReplies } from '@/app/read-aloud';
import { useVoiceLines, VoiceLine } from '@/app/live-voice';
import { CommandLine } from '@/app/conversation/command-line';
import { BackgroundEndNote, LimitLine, NoConnectionLine, RetryLine, StopNote } from '@/app/conversation/notes';
import { useOpenRow, branchable, handable } from '@/app/conversation/reply-row';
import { useHandOver } from '@/lib/hand-over-ask';
import { BoardPut, boardsChanged, type PutAsked } from '@/app/conversation/board-put';
import { ChatView } from '@/app/conversation/chat-view';
import { useReactions, type KeepReaction } from '@/app/message-reactions';
import { useSubagentRelay } from '@/app/turn-cards';
import { ModelLine } from '@/app/model-line';
import { modelOutcome, refusalCause } from '@/lib/model-causes';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { StepDetail } from '@/lib/step-detail.mjs';
import { shownName, useAgentRenames } from '@/app/agent-renames';
import { useZone } from '@/app/agent-made';
import type { Branching } from '@/app/conversation-branch';
import type { Rerun } from '@/app/conversation/rerun';
import { Turn, arrivals, fileHrefOf, madeArrivals, profileLines, queuedBehind, type TurnProps } from '@/app/conversation/turn';

const replyCardIds=(messages:ConversationRecord['messages'])=>messages.flatMap(message=>message.cards?.flatMap(card=>card.kind==='reply'?[card.card.id]:[])??[]);
// A team chat's line for a message to or from a profile that is no Agent of the Company (#1031), by its kind.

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
export type EngineLive={view:LiveRun|null,steers?:readonly ShownSteer[],reply:string,thoughts?:readonly Thought[],writing?:boolean,wait?:string,summing?:boolean,asks?:boolean,working:boolean,details?:ReadonlyMap<string,StepDetail>,noConnection?:boolean,ending?:'unfinished',stopped?:'reply'|'before'|null,restarted?:boolean,unfollowed?:boolean,again?:()=>void,retry?:()=>void,card?:ReactNode,question?:string,
 retrying?:{at:number,cancel?:()=>void},limit?:{resets?:string,arm?:()=>void},
 // A message not sent (#1940): its "Send again", by the drawn message's id, absent where it cannot be sent again. A Team chat's
 // message the Agent did not answer has its "Try again" here too (#5378).
 sendAgain?:{of:(id:number)=>(()=>void)|undefined,busy:boolean}};
// A person's message the Engine queued behind the Run working now (#877), still waiting its turn.
// `subagentsEnded` (#1488): told once every sub-agent a Turn handed work to ended while the page relayed them, so the page
// reads on: the Engine answers their result in a Turn of its own.
// `branching` (#1491): a person's own Conversation on the Engine's socket offers to branch from a reply, and draws where it
// parts from its person's other Conversations: the line after the reply it goes on from, and the quiet line under a reply
// another was branched from.
// `rerun` (#1504): a person's own Conversation on the Engine's socket offers Regenerate under the latest reply and Edit
// under their messages, each run again from the Engine's row of the message (app/conversation/rerun.tsx).
// `team` (#5083): what a Team chat's messages offer whoever writes in it: to be answered, and to be reacted to by its own route.
// `older`: how many of its newest rows are read, while older ones are left (#5242).
export type TeamActs={answer:(message:ConversationMessage)=>void,keep:KeepReaction,older:()=>number|null};
export function ConversationTurns({slug,company,record,writer,asked,details=false,live:engineLive,names=false,branching,subagentsEnded,rerun,rerunning=false,team}:{slug:string,company:string,record:ConversationRecord,writer:boolean,asked:()=>void,details?:boolean,live:EngineLive,names?:boolean,branching?:Branching,subagentsEnded?:()=>void,rerun?:Rerun,rerunning?:boolean,team?:TeamActs}) {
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
 // a detail, so it is the first row of the card the newest reply's work opens to (#2476), never a line under the thread.
 // A reader who writes nothing here (a Company Viewer) may not read Company knowledge (Settings' rule), so it is not
 // asked for: the server's refusal would only be an error in the browser's console (#3701, the layout walk).
 const [knowledgePages,setKnowledgePages]=useState<string[]>([]); const [knowledgeReads]=useState(readOrder);
 useEffect(()=>{
  if(!writer) return;
  return knowledgeReads.ask(()=>readRoute(partUrl(company,'knowledgePages')).then(response=>response.ok?response.json() as Promise<{data?:{pages?:unknown}}>:null),
   body=>{ if(Array.isArray(body.data?.pages)) setKnowledgePages(body.data.pages.filter((page): page is string=>typeof page==='string')); });
 },[company,writer,knowledgeReads]);
 const knowledgeLine=knowledgePages.length?new Intl.ListFormat(locale,{type:'conjunction'}).format(knowledgeParts.flatMap(([part,title])=>knowledgePages.includes(part)?[t(title)]:[])):'';
 // The sub-agents' cards fill as they work (#1488), from the live route's relay while the page shows one.
 const subagents=useMemo(()=>messages.flatMap(message=>message.subagents??[]),[messages]);
 const relay=useSubagentRelay(company,conversation.id,subagents,()=>subagentsEnded?.());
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
 const beforeKeys=useMemo(()=>artifacts.slice(0,-1).map(map=>map.size?JSON.stringify([...map].sort(([a],[b])=>a<b?-1:a>b?1:0)):undefined),[artifacts]);
 // What the Agent made opens large beside the chat (#4562): the replies its versions are in, and the files it handed over or changed.
 const madeTexts=useMemo(()=>messages.map(message=>message.author==='agent'?message.body:''),[messages]);
 const madeFiles=useMemo(()=>messages.flatMap(message=>message.author==='agent'?[...message.files??[],...message.changed??[]]:[]),[messages]);
 const {rises}=useArrivals([...drawn,...madeArrivals(messages)],{fresh:useSentIntoNewChat(conversation.id)});
 // While the Agent works, the line under the transcript and the turn's steps follow its Run live (#646). The reply that
 // lands after live steps or words were drawn takes their place without rising in again.
 // A message just sent sets the Agent working at once (#756), a typed answer to the question it waits on too.
 const working=(pending&&!record.asking)||messages.some(message=>message.kind==='sending'&&!message.ended)||!!engineLive?.working;
 // The reply's wait is measured where the Run's end is seen live (lib/waits useReplyWait, #1066).
 const newest=messages.findLast(message=>message.author==='agent'&&!isAsked(message))?.id??null;
 // The open Run's steps are its own live read's (#876), which the Conversation's view follows.
 const steps=engineLive.view;
 // The reply that lands is the Turn's own: a Routine's result or another Agent's exchange stored after it (`kind`) is none.
 const landing=useLanding({working,live:steps,reply:engineLive.reply,newest:messages.findLast(message=>message.author==='agent'&&!message.kind)?.id??null});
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
 const reacting=useReactions({company,conversation:conversation.id,failed:error=>setSaid(t(error)),keep:team?.keep});
 useEffect(()=>{ reacting.settle(messages); },[messages]); // eslint-disable-line react-hooks/exhaustive-deps
 // Regenerate and edit (#1504): only someone who may write here, on a message the Engine names by its row. Regenerate is
 // the latest reply's alone, once it is done, and asks again for the person's last message; an edit of any message of the
 // person's goes on from its new words, a Turn still running stopped first.
 const [editing,setEditing]=useState<number|null>(null);
 // A Regenerate writes the person's message on a row of its own, so the read that lands after it names it anew. An editor
 // opened meanwhile, with what was typed in it, stays on that message: it is drawn as the same element, its words the same.
 const [editedAs,setEditedAs]=useState<string|null>(null);
 const editedNow=editing===null?undefined:drawn[messages.findIndex(message=>message.id===editing)]?.element;
 if(editedNow!==undefined) { if(editedNow!==editedAs) setEditedAs(editedNow); }
 else if(editing!==null) {
  const anew=drawn.findIndex(item=>item.element===editedAs);
  setEditing(anew<0?null:messages[anew].id);
 }
 const lastSaid=messages.findLastIndex(message=>message.author==='person');
 // A Turn the Engine began by itself since then has no message of the person's to run again: Regenerate under its reply
 // would cut the Conversation back past every such Turn.
 const begunAlone=messages.findLastIndex(isStandingTurn)>lastSaid;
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
 // keeps its place among the messages, after every line placed at or before it but one that came while it ran.
 const notes=useCommandNotes(conversation.id);
 const voiceLines=useVoiceLines(conversation.id,messages.at(-1)?.id??null);
 const lines=[
  ...voiceLines.map((line,index)=>({at:line.after===null?0:messages.findIndex(message=>message.id===line.after)+1,after:line.after,during:false,node:<VoiceLine key={`voice${index}`} length={line.length}/>}))
   .filter(line=>line.after===null||line.at>0),
  ...notes.map(note=>({at:noteIndex(note,messages),after:note.after,during:note.during!==undefined,node:<CommandLine key={note.key} note={note} slug={slug}/>})),
 ];
 const liveShown=liveAt+lines.filter(line=>line.at<liveAt||line.at===liveAt&&!line.during).length;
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
 const liveParts=viewParts(live,engineLive.thoughts??[],landedSteers);
 // What the line in the reply cannot say, the line under the transcript or the card does, and then it alone speaks (#5660).
 const saidElsewhere=waitsOnPerson||!!engineLive.noConnection||!!engineLive.wait||!!engineLive.summing||!!engineLive.asks;
 const steerIn=(steer:ShownSteer)=><SteerIn key={`steer${steer.id}`} steer={steer} slug={slug} href={fileHrefOf(slug,'conversation',conversation.id)}/>;
 const liveTurns=liveParts.flatMap((part,at)=>{
  const last=at===liveParts.length-1;
  const turn=<Turn key={last?`live${live?.run??''}`:`live${live?.run??''}:${at}`} live={{...part,agent:conversation.agent_name,face:conversation.face,part:at,last,works:last&&!saidElsewhere,folds:landing.folds,
   reply:last?engineLive?.reply:undefined,writing:last&&engineLive?.writing,before:artifacts.at(-1),details:engineLive?.details,boards:<BoardCards steps={part.view?.steps} company={company} slug={slug}/>,questions:<QuestionsLeft steps={part.view?.steps} company={company} slug={slug}/>,children:last?engineLive?.card:undefined}}/>;
  return last?[turn]:[turn,steerIn(landedSteers[at])];
 });
 // What moves with the live Turn's rows (#5811, app/conversation/held-work.tsx): a call, a thought, a steer, and the end that folds them.
 const turnsRef=useRef<HTMLOListElement>(null);
 const atWork=working?[newest,live?.run,live?.until,...liveParts.map(({view:part,thoughts})=>`${part?.steps.length} ${part?.now?.call} ${thoughts.reduce((sum,{text})=>sum+text.length,0)}`)].join('|'):`${newest}`;
 const withLiveTurn=(turns:ReactNode[])=>!working?turns:[...turns.slice(0,liveShown),...liveTurns,...waitingSteers.map(steerIn),...turns.slice(liveShown)];
 // A question the Agent asked (#1328) is drawn from the session once its live card was, or as the chat opens: it never
 // rises in again, nor does its card.
 const rise=(index:number)=>rises(drawn[index])&&!isAsked(messages[index])&&!(messages[index].author==='agent'&&landing.landed(messages[index].id))?' msg-in':'';
 // The sender's face: the Conversation's Agent's, or the one the message itself names — a job command's answer is the
 // target Agent's, drawn with its own face (#358).
 // Where this Conversation parts from its person's others (#1491): the newest branch made from a reply (they come newest first), and the reply
 // this one was branched from.
 const from=branching?.lines?.from??null;
 const tapRef=useRef(row.tap); const reactRef=useRef(reacting.react); const askRef=useRef(branching?.ask); const sendRef=useRef(engineLive?.sendAgain?.of);
 useEffect(()=>{ tapRef.current=row.tap; reactRef.current=reacting.react; askRef.current=branching?.ask; sendRef.current=engineLive?.sendAgain?.of; });
 const onTap=useCallback((event:MouseEvent<HTMLElement>,key:string)=>tapRef.current(event,key),[]);
 const onReact=useCallback((reaction:MessageReaction,mine:Reaction|null)=>reactRef.current(reaction,mine),[]);
 const askBranch=useCallback((message:ConversationMessage)=>askRef.current?.(message),[]);
 // A reply handed to an Agent (#5150): a private Conversation's goes to that Conversation, which the page then follows; a Team
 // chat's, whose id is its Agent's, to a new one of the person's own.
 const handOver=useHandOver(); const askedRef=useRef(asked); useEffect(()=>{ askedRef.current=asked; });
 const {id:chat,agent_id:chatAgent,agent_name:chatName}=conversation;
 const handReply=useCallback((message:ConversationMessage)=>handOver?.({kind:'reply',words:message.parts?.join('\n\n')??message.body,name:message.author_name,
  ...(names?{team:true,href:`/c/${slug}/team/${chat}`}:{href:`/c/${slug}/conversations/${chat}`,conversation:{id:chat,agent:chatAgent,agentName:chatName},taken:()=>askedRef.current()})}),[handOver,names,slug,chat,chatAgent,chatName]);
 // A reply put on a whiteboard (#5242), by a message to the Agent that wrote it: in this chat, or from a Team chat in a new one.
 const view=use(ChatView); const [putting,setPutting]=useState<PutAsked|null>(null); const older=names?team?.older:view?.store.cursor;
 const putNow=useRef({messages,older}); useEffect(()=>{ putNow.current={messages,older}; });
 const putReply=useCallback((message:ConversationMessage)=>setPutting({words:message.parts?.join('\n\n')??message.body,
  changed:boardsChanged(putNow.current.messages),older:putNow.current.older?.()??null}),[setPutting]);
 const puts=writer&&(names?!!team:!!chatAgent&&!!view?.send);
 const sendAgain=useCallback((id:number)=>sendRef.current?.(id)?.(),[]);
 const laterAfter=useMemo(()=>{
  const out=new Array<boolean>(messages.length); let seen=false;
  for(let at=messages.length-1;at>=0;at--) { out[at]=seen; seen=seen||messages[at].author!=='engine'; }
  return out;
 },[messages]);
 const keyOf=(message:ConversationMessage,index:number)=>{
  if(message.kind==='plain') return `plain${message.id}`;
  if(message.kind&&message.kind in profileLines) return `${message.kind}${message.id}`;
  if(message.kind==='undelivered') return `undelivered${message.id}`;
  if(message.kind==='noReply'||message.kind==='replyUnread') return `${message.kind}${message.id}`;
  if(message.kind==='stoppedBy') return `stoppedBy${message.id}`;
  if(isStandingTurn(message)) return `${message.kind}${message.id}`;
  if(message.kind==='routineFailed') return `routineFailed${message.id}`;
  if(message.kind==='compacted') return `compacted${message.id}`;
  if(message.kind==='notice'&&message.notice) return `notice${message.id}`;
  if(message.kind==='limit') return `limit${message.id}`;
  if(message.author==='engine') return `summary${message.id}`;
  if(message.author==='person') return drawn[index].element;
  const run=landing.tookPlaceOf(message.id);
  return run===undefined?`${message.kind||'m'}${message.id}`:`live${run}`;
 };
 return <MadeArea chat={conversation.id} texts={madeTexts} files={madeFiles} c={c}>
  <HeldWork root={turnsRef} work={atWork} near={names?teamNear:nearEnd}><ol ref={turnsRef} className="turns" aria-label={t('conversationMessages')} onPointerDown={holdPress}>{withLiveTurn(withLines(messages.map((message,index)=>{
   const isLast=index===messages.length-1;
   const lastAsked=messages[lastSaid];
   const regenerateFrom=writer&&!!rerun&&!working&&message.id===newest&&index>lastSaid&&!begunAlone&&lastAsked?.row!==undefined&&!lastAsked?.kind&&!lastAsked?.archived?lastAsked:undefined;
   const branchMadeAt=message.author==='agent'?branching?.lines?.branches.find(branch=>branch.reply===message.id)?.conversation:undefined;
   const fromThis=from&&message.author==='agent'&&message.id===from.reply?from:null;
   const props:TurnProps={
    message,slug,company,writer,details,names,showNames,agentName:conversation.agent_name,agentId:conversation.agent_id,face:conversation.face,conversationId:conversation.id,zone,
    drawnKey:drawn[index].element,rise:rise(index),open:row.open===drawn[index].element,editing:editing===message.id,setEditing,rerunBusy:editing===message.id&&rerunning,
    latest:message.id===readable?.id||(message.id===newest&&!working),regenerateFrom,later:laterAfter[index],
    reaction:reacting.shown(message.reaction),artifactKey:message.author==='agent'?beforeKeys[index]:undefined,
    knowledge:message.id===newest?knowledgeLine:'',relay:message.subagents?.length?relay:undefined,drawnCards,
    canBranch:writer&&!!branching?.lines?.may&&branchable(message)&&!(working&&message.id===newest),
    handed:writer&&handOver&&handable(message)?handReply:undefined,
    // The newest reply is still being written while the Agent works and nobody wrote after it.
    putOn:puts&&handable(message)&&!(working&&message.id===newest&&index>lastSaid)?putReply:undefined,branchMadeAt,
    fromConversation:fromThis?.conversation,fromTitle:fromThis?.title,fromAt:fromThis?.at,
    tap:onTap,onReact,askBranch,onAnswer:team?.answer,setSaid,rerun,rises,sendAgain,
    // Whether it can be sent again is a value, so the turn is drawn again as it changes; the refs are for presses alone (#4350).
    canSendAgain:(!!message.unsent||!!message.unanswered)&&!!engineLive?.sendAgain?.of(message.id),
    sendAgainBusy:message.unsent||message.unanswered?!!engineLive?.sendAgain?.busy:false,
    stopAgain:message.stopped&&writer&&isLast&&engineLive?.ending&&engineLive.stopped?engineLive.again:undefined,
    cutAgain:message.cut&&writer&&isLast?(engineLive?.ending&&!engineLive.stopped?engineLive.again:engineLive?.retry):undefined,
    cutRestarted:!!message.cut&&isLast&&!!engineLive?.ending&&!!engineLive.restarted,
    hideLimit:message.kind==='limit'&&isLast&&!!engineLive?.ending&&!!engineLive.limit,
    lead:record.lead===true,permit:record.permit,
   };
   return <Turn key={keyOf(message,index)} {...props}/>;
  })))}</ol></HeldWork>
  <p className="sr-only" aria-live="polite">{said}</p>
  {working&&!waitsOnPerson&&(engineLive?.noConnection?<NoConnectionLine/>:<WorkingLine view={live} senderAbove wait={engineLive?.wait} summing={engineLive?.summing} asks={engineLive?.asks} working={record.workingFor?cb('conversationWorkingForPerson',record.workingFor):undefined} agent={conversation.agent_name} face={conversation.face} c={c}/>)}
  {engineLive?.retrying&&<RetryLine at={engineLive.retrying.at} agent={conversation.agent_name} cancel={writer?engineLive.retrying.cancel:undefined}/>}
  {failed&&(modelCause
   // The Company has no model at all (#422), or a model error a retry cannot fix (#457): the line says its cause and where
   // the Owner fixes it. Try again is for once it is fixed (#5378), which this page does not hear of.
   ?<p className="note convo-status" role="alert" data-outcome={modelOutcome(modelCause)}><ModelLine cause={modelCause} agent={record.modelRefused?.agent??conversation.agent_name} slug={slug} owner={(record.noModel??record.modelRefused)?.owner===true} resets={record.modelRefused?.resetsAt} ranOut={record.modelRefused?.ranOut}/>
    {writer&&engineLive?.again&&<> <button type="button" className="link-btn" onClick={engineLive.again}>{c('conversationTryAgain')}</button></>}</p>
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
 {putting&&<BoardPut slug={slug} company={company} chat={{id:chat,agent:names?chat:chatAgent!,agentName:chatName,team:names}} asked={putting} send={view?.send} close={()=>setPutting(null)}/>}
 </MadeArea>;
}
