'use client';
// One turn of a Conversation (#4308): a component of its own, drawn again only when its own message or its place changes,
// its time formatted once. Where each part of the Conversation lives: docs/conversation-code.md.
import { Fragment, memo, useMemo, type MouseEvent } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { PersonFace } from '@/app/person-face';
import { AgentFace } from '@/components/agent-face';
import { ReplyFiles } from '@/app/reply-files';
import { Bubble, Words } from '@/app/reply-markdown';
import { ownDirection, named } from '@/lib/bidi';
import { AgentBubble, ReplyTurn } from '@/app/agent-reply';
import { liveReply, type LiveReply } from '@/app/run-activity';
import { referenceIcons } from '@/app/conversation-composer';
import { headQuote } from '@/lib/page-press.mjs';
import { leadingReferences } from '@/lib/reference-text.mjs';
import { citesOf, readableCites } from '@/lib/cites.mjs';
import { CiteCards } from '@/app/conversation/cites';
import { SentCarried } from '@/app/conversation/sent-carried';
import { SentFiles } from '@/app/conversation/sent-files';
import { isAsked, readAloudable, type ConversationMessage, type MessageReaction, type RunStep } from '@/lib/conversations';
import type { Reaction } from '@/lib/message-reactions.mjs';
import { BoardCards } from '@/app/conversation/board-card';
import { QuestionsLeft } from '@/app/conversation/question-left';
import { AppBoxes } from '@/app/conversation/app-box';
import { PluginBoxes } from '@/app/conversation/plugin-box';
import { SkillBoxes } from '@/app/conversation/skill-box';
import { SignInsAsked } from '@/app/conversation/sign-in-box';
import { WebhookBox } from '@/app/conversation/webhook-box';
import { TurnWork } from '@/app/turn-work';
import { MadeCard } from '@/app/agent-card';
import { AgentMadeToast, ReaderTime, clockOf } from '@/app/agent-made';
import { ModelLine } from '@/app/model-line';
import { useComposerPlace } from '@/app/composer-place';
import { modelOutcome } from '@/lib/model-causes';
import { MessageActions } from '@/app/message-actions';
import { ReactButton, ReactionRow } from '@/app/message-reactions';
import { TeamReactions } from '@/app/conversation/team-reactions';
import { MentionedWords } from '@/app/conversation/mentions';
import { AnswerCard } from '@/app/conversation/answers';
import { isSaid, saidIn } from '@/lib/team-chat-marks.mjs';
import { ReplyCard } from '@/app/reply-card';
import { answerWith } from '@/app/conversation/answer-with';
import { CompactedLine, FilesChanged, SubagentCard, withRelay } from '@/app/turn-cards';
import type { StepDetail } from '@/lib/step-detail.mjs';
import type { Arrival } from '@/lib/arrivals';
import type { ConversationRecord } from '@/lib/conversation-frame';
import { CardLine, RoutineLine, SignInLine } from '@/app/conversation/card-lines';
import { AnswerButton, BranchedFrom, ReplyActions, ReplyFace, SenderReading, branchable } from '@/app/conversation/reply-row';
import { useConversationText } from '@/app/conversation/text';
import { EditBox, EditButton, type Rerun } from '@/app/conversation/rerun';
import { SteerTag } from '@/app/conversation/steer-in';
import { UnsentLine } from '@/app/conversation/unsent';
import { CutNote, LimitLine, StopNote, StoppedByNote, SummaryNote, NoticeNote } from '@/app/conversation/notes';

// What each drawn message is known by for its rise (lib/arrivals), and the element it is drawn as (its key in the list).
// A message drawn as it was sent (`sending`, #756), and a turn still waiting (`queued`), are drawn again as the stored
// message once the record holds it or its Run starts, under a new id, so the person's words are known by their text and
// how many times it was said before, and are drawn as that one element: the stored message is the same one, the element
// stays in place, and a rise it began goes on without starting again (#1072: a new chat's first read can land while the
// message it sent still rises). A typed answer to a question is the person's words the same way. A made Agent's card is
// known by its Agent.
const saidKinds=new Set([undefined,'queued','sending','answer']);
export const arrivals=(messages:ConversationMessage[]):Arrival[]=>{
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
const madeArrival=(message:ConversationMessage,agent:string):Arrival=>({key:`made:${agent}`,element:`${message.kind||'m'}${message.id}/made:${agent}`});
export const madeArrivals=(messages:ConversationMessage[]):Arrival[]=>messages.flatMap(message=>message.cards?.flatMap(card=>card.kind==='made'?[madeArrival(message,card.agent.id)]:[])??[]);
// A team chat's line for a message to or from a profile that is no Agent of the Company (#1031), by its kind.
export const profileLines={profileFrom:'teamChatFromProfile',profileTo:'teamChatToProfile',profileReply:'teamChatReplyFromProfile'} as const;

// What a Step of a reply opens to, by the chat's own read: a private Conversation's, or a Team chat's by its Agent (#4530),
// which counts the Step from the end of the `count` drawn.
const stepLoader=(company:string,chat:'conversation'|'team',id:string,reply:number,count:number)=>async(step:number):Promise<StepDetail|null>=>{
 const [route,name,place]=chat==='team'?['team-chat-step','agent',count-1-step]:['conversation-step','conversation',step];
 const response=await fetch(`/api/${route}?company=${encodeURIComponent(company)}&${name}=${encodeURIComponent(id)}&reply=${reply}&step=${place}`,{cache:'no-store'});
 if(!response.ok) return null;
 const read=await response.json() as {state?:string,detail?:StepDetail};
 return read.state==='found'&&read.detail?read.detail:null;
};

// A team chat turn that ended with no reply, as the session keeps it: why, when the Engine's line names a cause a retry
// cannot fix or a rate limit, as the sender's own page says it (#2520). A new tab knows no Run to ask, only this line.
function NoReply({why,name,slug,rise}:{why:ConversationMessage['why'],name:string,slug:string,rise:string}) {
 const {t}=useI18n(); const owner=useComposerPlace()?.owner===true;
 if(why?.limited) return <li className={`turn turn--note${rise}`} data-author="engine" data-kind="noReply"><LimitLine kept agent={name} resets={why.resets}/></li>;
 return <li className={`note${rise}`} data-author="engine" data-kind="noReply" role="status" data-outcome={why?.cause?modelOutcome(why.cause):undefined}>
  <span>{why?.cause?<ModelLine cause={why.cause} agent={name} slug={slug} owner={owner}/>:named(t,'teamChatNoReply',name)}</span>
 </li>;
}

// What one turn is drawn from. `onScreen` is its place as the thread knows it; every other value belongs to the message
// itself, so a page landing above it leaves these the same and the turn is not drawn again.
export type TurnProps={
 message:ConversationMessage,
 slug:string,company:string,writer:boolean,details:boolean,names:boolean,showNames:boolean,
 agentName:string,agentId?:string|null,face:string,conversationId:string,zone:string|undefined,
 drawnKey:string,rise:string,open:boolean,editing:boolean,setEditing:(id:number|null)=>void,rerunBusy:boolean,
 latest:boolean,regenerateFrom?:ConversationMessage,later:boolean,
 reaction:MessageReaction|undefined,artifactKey?:string,knowledge:string,relay:SubagentViews,drawnCards:ReadonlySet<number>,
 // Opens the window a reply is handed to an Agent from (#5150); absent where it cannot be.
 canBranch:boolean,handed?:(message:ConversationMessage)=>void,
 // Opens the window it is put on a whiteboard from (#5242); absent where it cannot be.
 putOn?:(message:ConversationMessage)=>void,branchMadeAt?:string,
 fromConversation?:string,fromTitle?:string,fromAt?:string,
 tap:(event:MouseEvent<HTMLElement>,key:string)=>void,
 onReact:(reaction:MessageReaction,mine:Reaction|null)=>void,
 askBranch:(message:ConversationMessage)=>void,
 // Puts a Team chat's message in the box as the one it answers (#5083); absent where the reader writes nothing.
 onAnswer?:(message:ConversationMessage)=>void,
 setSaid:(words:string)=>void,rerun?:Rerun,
 rises:(item:Arrival)=>boolean,
 sendAgain:(id:number)=>void,canSendAgain:boolean,sendAgainBusy:boolean,
 stopAgain?:()=>void,cutAgain?:()=>void,cutRestarted:boolean,hideLimit:boolean,
 lead:boolean,permit:ConversationRecord['permit'],
};
type SubagentViews=Parameters<typeof withRelay>[1]|undefined;

// A message's file by its key: a private Conversation's by the Conversation, a Team chat's by the Agent whose chat it is (#4445).
export const fileHrefOf=(slug:string,chat:'conversation'|'team',id:string)=>(file:{id:number,key?:string})=>`/c/${slug}/files/${chat}/${id}/${file.key??''}`;
const noSteps:RunStep[]=[];
const queuedBehind=(message:ConversationMessage)=>(message.kind==='queued'||message.kind==='sending')&&!!message.behind;
export { queuedBehind };

// The reply being written (`live`) is a Turn too, so the stored one that takes its key keeps its elements (#5124).
export const Turn=memo(function Turn(props:TurnProps|{live:LiveReply}) {
 const {t}=useI18n(); const {c,cb}=useConversationText();
 const artifactKey='live' in props?undefined:props.artifactKey;
 const before=useMemo(()=>artifactKey?new Map(JSON.parse(artifactKey) as [string,number][]):undefined,[artifactKey]);
 if('live' in props) return liveReply(props.live,c,cb);
 const {message,slug,company,writer,details,names,showNames,agentName,agentId,face,conversationId,zone,drawnKey,rise,open,editing,setEditing,rerunBusy,latest,regenerateFrom,later,reaction,knowledge,relay,drawnCards,canBranch,handed,putOn,branchMadeAt,fromConversation,fromTitle,fromAt,tap,onReact,askBranch,onAnswer,setSaid,rerun,rises,sendAgain,canSendAgain,sendAgainBusy,stopAgain,cutAgain,cutRestarted,hideLimit,lead,permit}=props;
 const fileHref=fileHrefOf(slug,names?'team':'conversation',conversationId); const drawWith=answerWith(slug,fileHref);
 const faceOf=(size:number,agent?:string,name=agentName)=><span aria-hidden="true"><AgentFace agent={agent||face} name={name} size={size}/></span>;
 const reactable=writer&&message.reaction?.row!==undefined;
 const answer=onAnswer&&isSaid(message)&&!!saidIn(message)?()=>onAnswer(message):undefined;
 // A Team chat's reactions are the Members' by name (#5083); a private Conversation's are its person's and its Agent's.
 const reactionsOf=(agent:string,own:string,remove?:()=>void)=>reaction?.others?<TeamReactions reaction={reaction} agent={agent} face={own} c={c}/>:<ReactionRow reaction={reaction} agent={agent} face={own} c={c} remove={remove}/>;
 const editable=writer&&!!rerun&&message.row!==undefined&&!message.kind&&!message.posting;
 const readable=readAloudable(message);
 const regenerate=regenerateFrom&&rerun?()=>{ setSaid(c('messageRerunningSay',message.author_name)); rerun.regenerate(regenerateFrom); }:undefined;
 if(message.kind==='plain') return <li className={`note${rise}`} data-author="engine" data-kind="plain"><span dir="auto">{message.body}</span></li>;
 if(message.kind&&message.kind in profileLines) return <li className={`note${rise}`} data-author="engine" data-kind={message.kind}><span><b><bdi>{t(profileLines[message.kind as keyof typeof profileLines],message.to||'')}</bdi></b> <bdi dir="auto">{message.body}</bdi></span><ReplyFiles files={message.files} missed={message.missed} href={fileHref}/></li>;
 if(message.kind==='undelivered') return <li className={`note${rise}`} data-author="engine" data-kind="undelivered" role="status"><span><bdi>{t('teamChatUndelivered',message.to||'')}</bdi></span></li>;
 if(message.kind==='noReply') return <NoReply why={message.why} name={message.to||''} slug={slug} rise={rise}/>;
 if(message.kind==='replyUnread') return <li className={`note${rise}`} data-author="engine" data-kind="replyUnread" role="status"><span><bdi>{message.to?t('teamChatReplyUnread',message.to):t('teamChatRepliesUnread')}</bdi></span></li>;
 if(message.kind==='stoppedBy') return <li className={`turn turn--note${rise}`} data-author="engine" data-kind="stoppedBy"><StoppedByNote name={message.stoppedBy||''}/></li>;
 if(message.kind==='goalTurn') return <li className={`note${rise}`} data-author="engine" data-kind="goalTurn"><span>{t('teamChatGoalTurn')}</span></li>;
 if(message.kind==='loopTurn'&&message.loopRun!==undefined) return <li className={`note${rise}`} data-author="engine" data-kind="loopTurn"><span>{t('teamChatLoopTurn',message.loopRun)}</span></li>;
 if(message.kind==='processTurn') return <li className={`note${rise}`} data-author="engine" data-kind="processTurn"><span dir="auto">{message.body||c('conversationBackgroundNotice')}</span></li>;
 if(message.kind==='routineFailed') return <li className={`note note--icon${rise}`} data-author="engine" data-kind="routineFailed"><ShellIcon name="repeat" className="note__icon"/><span><bdi dir="auto">{t('teamChatRoutineFailed',message.to||'')}</bdi></span></li>;
 if(message.kind==='compacted') return <li className={`turn turn--note${rise}`} data-author="engine" data-kind="compacted"><CompactedLine c={c}/></li>;
 if(message.kind==='notice'&&message.notice) return <li className={`turn turn--note${rise}`} data-author="engine" data-kind="notice"><NoticeNote notice={message.notice} at={message.created_at} agent={agentName} slug={slug}/></li>;
 if(message.kind==='limit') return hideLimit?null:<li className={`turn turn--note${rise}`} data-author="engine" data-kind="limit"><LimitLine kept agent={agentName} resets={message.resets}/></li>;
 if(message.author==='engine') return <li className={`turn turn--note${rise}`} data-author="engine" data-kind="summary"><SummaryNote at={message.created_at} text={message.body}/></li>;
 if(message.author==='person') {
  const clock=clockOf(message.created_at,zone);
  return <li className={`turn turn--user msg${message.steer?' steer-in':''}${queuedBehind(message)?' is-queued':''}${message.posting?' is-sending':''}${open?' is-on':''}${rise}`} data-author="person" data-kind={message.kind} data-prompt={message.id} aria-busy={message.posting?true:undefined}>
  {/* A team chat names the Member over every message they sent (#1027); a shared Conversation with more than one writer
      names its writer too (#3903). A message whose row is gone is a Member's, unnamed. */}
  {showNames&&<div className="sender">
   <PersonFace person={message.author_id} name={message.author_name||t('teamChatMember')} photo={message.author_photo} size={28}/>
   <bdi className="sender--user">{message.author_name||t('teamChatMember')}</bdi>
   <ReaderTime at={message.created_at} clock={clock} withDay className="sender__time"/>
  </div>}
  {/* Words steered into a running Turn (#1499), where they landed: the small "Steer" line over them. */}
  {message.steer&&<SteerTag/>}
  {/* The message of the Team chat it answers (#5083) is a line over it, with who wrote that one. */}
  {message.answers&&<AnswerCard to={message.answers} agent={agentName}/>}
  {/* What the message references with "@" (#1501) is drawn above its words as chips, each by its own name, as the box
      showed them (design-reference-conversation: "above the bubble in a sent message"). */}
  {/* A spot of an Agent's page the message is about (#4565) is quoted above its words, inside their bubble. */}
  {/* The words of the Agent's replies it answers (#5034) are cards over it, with what the person said of each. */}
  {(()=>{ const {words:own,cites}=citesOf(message.body); const {references,words}=leadingReferences(own); const quoted=headQuote(words); return <>
   <CiteCards cites={cites}/>
   {references.length>0&&<div className="msg-refs" onClick={words.trim()?undefined:event=>tap(event,drawnKey)}>{references.map((reference,at)=><span key={at} className="rchip-set rchip-set--ref" data-ref={reference.kind}><span className="rchip"><ShellIcon name={referenceIcons[reference.kind]}/><bdi className="rchip__n" dir="auto">{reference.name}</bdi></span></span>)}</div>}
   {editing&&rerun?<EditBox c={c} message={message} time={clock} agent={agentName} later={later} busy={rerunBusy} close={()=>setEditing(null)} say={setSaid} rerun={words=>rerun.edit(message,words)}/>
   :!!words.trim()&&<Bubble className="bubble bubble--user" dir={ownDirection(words)} time={showNames?undefined:<ReaderTime at={message.created_at} clock={clock} withDay className="bubble__time"/>} onClick={event=>tap(event,drawnKey)}>{quoted?<><blockquote className="bubble__quote" dir="auto">{quoted.quote}</blockquote><Words text={quoted.words}/></>:message.mentions?.length?<MentionedWords text={words} mentions={message.mentions}/>:<Words text={words}/>}</Bubble>}
  </>; })()}
  {/* The board it was written beside, and the Tasks and nodes put into it (#5173). */}
  <SentCarried carries={message.carries} slug={slug}/>
  <SentFiles message={message} slug={slug} href={fileHref}/>
  {/* An Outside assistant's mark under the message it sent (#2135): the marker line the reader took off the Turn's text. */}
  {message.via&&<span className="msg-via" data-via={message.via}>{t('conversationViaAssistant',message.via)}</span>}
  {/* A press on a button of an Agent's page (#4565): the words are the button's. */}
  {message.pressed&&<span className="msg-via" data-pressed={message.pressed}>{t('pagePressed',message.pressed)}</span>}
  {/* The Agent's own reaction to the person's message (#1492), with its face. */}
  {reactionsOf(agentName,face)}
  {/* Copy under a person's message (#1477), once it is sent: their own, or in a team chat a Member's, named, with Reply and React
      (#5083). One of files alone has no words to tap on a phone, so its row stays. */}
  {(!!message.body.trim()||!!answer||reactable)&&!message.posting&&!editing&&<MessageActions user text={readableCites(message.body)} c={c} say={setSaid} open={open||!message.body.trim()}
   label={showNames&&message.author_name?c('messageActsTheirs',message.author_name,clock):c('messageActsYours',clock)}>
   {editable&&<EditButton c={c} message={message.id} off={message.archived?c('messageEditArchived'):undefined} open={()=>setEditing(message.id)}/>}{answer&&<AnswerButton run={answer}/>}
   {reactable&&<ReactButton mine={reaction?.mine??null} label={t('teamChatReactTo',message.author_name||t('teamChatMember'),clock)} c={c} choose={mine=>onReact(message.reaction!,mine)}/>}</MessageActions>}
  {queuedBehind(message)&&<span className="queued"><ShellIcon name="clock"/>{c('conversationQueued')}</span>}
  {message.kind==='answer'&&message.failed&&<p className="note" role="status">{c('conversationAnswerNotDelivered')}</p>}
  {message.lost&&<p className="note" data-outcome="lost">{t('conversationRunLost')}</p>}
  {/* A team chat turn of the reader's that ended with no reply (#3250): said under the message it was, never the newest,
      with why and where it is fixed when the Engine named a cause a retry cannot fix (#4397), or, when a rate limit ended
      it, with the limit's reset, as a Conversation says it (#2520). */}
  {/* Try again sends it as it was sent, its files with it (#5378); absent once this tab holds its files no more. */}
  {message.unanswered&&(message.unanswered!==true&&'limited' in message.unanswered
   ?<LimitLine kept said agent={agentName} resets={message.unanswered.resets} again={canSendAgain&&!sendAgainBusy?()=>sendAgain(message.id):undefined}/>
   :<p className="note" role="alert" data-outcome={message.unanswered===true?'not-answered':modelOutcome(message.unanswered.cause)}>
   {message.unanswered===true?t(canSendAgain?'teamChatNoAnswer':'teamChatNotAnswered'):<ModelLine cause={message.unanswered.cause} agent={agentName} slug={slug} owner={message.unanswered.owner} resets={message.unanswered.resets}/>}
   {canSendAgain&&<> <button type="button" className="link-btn" disabled={sendAgainBusy} onClick={()=>sendAgain(message.id)}>{c('conversationTryAgain')}</button></>}</p>)}
  {message.unsent&&<UnsentLine agent={agentName} again={canSendAgain?()=>sendAgain(message.id):undefined} busy={sendAgainBusy} waited={message.waited}/>}
 </li>;
 }
 const clock=clockOf(message.created_at,zone);
 const branches=fromConversation&&fromTitle&&fromAt?{conversation:fromConversation,title:fromTitle,at:fromAt}:null;
 return <ReplyTurn className={`turn turn--agent msg${open?' is-on':''}${rise}`} data-kind={message.kind} data-reply={message.id} onClick={event=>tap(event,drawnKey)}
   sender={<>{readable?<ReplyFace size={names?28:20} reply={message.id} agent={message.face||face} name={message.author_name}/>:faceOf(names?28:20,message.face,message.author_name)}<bdi>{message.author_name}</bdi>
    {readable&&<SenderReading reply={message.id}/>}
    {/* Another Agent's message or reply in a team chat, and this Agent's own message to another (#1031): the other side
        named on the sender line, as the Engine's head names it, never the head itself. */}
    {(message.kind==='fromAgent'||message.kind==='toAgent')&&message.to&&<span className="sender__to">{cb('agentMessageTo',message.to)}</span>}
    {/* A Routine's result in the team chat (#1029): the Agent's own output, named as that Routine's. */}
    {message.kind==='routine'&&message.to&&<span className="sender__to"><bdi dir="auto">{t('teamChatRoutineResult',message.to)}</bdi></span>}<ReaderTime at={message.created_at} clock={clock} withDay className="sender__time"/></>}
   // The Turn's thinking (#1487) and its Steps in the order they happened (#5523), as the Engine kept them.
   work={(!!message.thoughts?.length||!!message.steps?.list.length)&&<TurnWork thoughts={message.thoughts} steps={message.steps?.list??noSteps} c={c} cb={cb} opening={{load:stepLoader(company,names?'team':'conversation',conversationId,message.id,message.steps?.list.length??0)}}
    knowledge={knowledge&&!names?cb('conversationKnowledge',agentName,knowledge):undefined}/>}
   // The reply's words as Markdown (#1474), a link the Agent says still one its person can open (#1133).
   words={(!!message.body||!!message.files?.length)&&<AgentBubble text={message.body} c={c} files={message.files} href={fileHref} before={before} agent={message.author_name}/>}
   after={<>{message.steps?.list.flatMap((step,at)=>step.routine?[<RoutineLine key={at} slug={slug} routine={step.routine} details={details} rise={rise}/>]:step.card?[<CardLine key={at} slug={slug} card={step.card} rise={rise}/>]:step.signIns?step.signIns.map(one=><SignInLine key={`${at}:${one.app}:${one.agent.id}`} company={company} signIn={one} rise={rise}/>):[])}
  {branches&&message.author==='agent'&&<BranchedFrom slug={slug} from={{conversation:branches.conversation,title:branches.title}} agent={message.author_name} at={clockOf(branches.at,zone)}/>}</>}
   // The whiteboards it drew (#5051).
   boards={<BoardCards steps={message.steps?.list} company={company} slug={slug}/>}
   // The questions it left for a person (#5559).
   questions={<QuestionsLeft steps={message.steps?.list} company={company} slug={slug}/>}
   under={<>
   <ReplyFiles files={message.files} missed={message.missed} href={fileHref}/>
   {/* The cards the Turn left (#1488): the sub-agents it handed work to, then the files it changed. */}
   {(!!message.subagents?.length||!!message.changed?.length)&&<div className="tcards">
    {message.subagents?.map(sub=><SubagentCard key={sub.id} sub={relay?withRelay(sub,relay):sub} agent={message.author_name} face={message.face||face} c={c} cb={cb}/>)}
    {!!message.changed?.length&&<FilesChanged files={message.changed} href={fileHref} from={{company,conversation:conversationId,reply:message.id}} c={c} t={t}/>}</div>}
   {/* The reactions on the reply (#1492): its person's own, which they take off by pressing it, and its Agent's. */}
   {reactionsOf(message.author_name,message.face||face,reactable?()=>onReact(message.reaction!,null):undefined)}
   {/* The row under the Agent's words (#1477; group 6's): Copy, "Copy full response" when its Turn wrote them in several
       parts, Read aloud after them in a person's own Conversation (#1482), React where its reply can take one (#1492), and
       ⋯ with Branch (#1491), Hand to an Agent (#5150) and Put on a whiteboard (#5242). */}
   {(!!message.body.trim()||!!message.parts?.length||reactable||!!answer||!!regenerate)&&<ReplyActions message={message} readable={writer&&readable} c={c} say={setSaid}
    latest={latest} open={open} label={c('messageActsReply',message.author_name,clock)}
    regenerate={regenerate} answer={answer}
    react={reactable?{mine:reaction?.mine??null,label:c('messageReactTo',message.author_name,clock),choose:mine=>onReact(message.reaction!,mine)}:undefined}
    more={{label:c('conversationMoreForReply',message.author_name,clock),items:[...canBranch&&branchable(message)?[{key:'branch',icon:'branch' as const,label:c('conversationBranch'),run:()=>askBranch(message)}]:[],...handed?[{key:'hand',icon:'hand' as const,label:t('handOver'),run:()=>handed(message)}]:[],...putOn?[{key:'board',icon:'board' as const,label:c('boardPut'),run:()=>putOn(message)}]:[]]}}/>}
   {/* The reply another of its person's Conversations was branched from (#1491; design: .bnote): one quiet line. */}
   {branchMadeAt&&<p className="bnote"><ShellIcon name="branch"/><span>{c('conversationBranchMade')}</span><Link className="link-btn" href={`/c/${slug}/conversations/${branchMadeAt}`}>{c('conversationOpenBranch')}</Link></p>}
   {/* A tool the Engine could not run because the Company's work sandbox is down (#398): one plain line under the reply,
       which the Conversation still gave. */}
   {message.steps?.list.some(step=>step.sandbox)&&<p className="note" role="alert" data-outcome="sandbox">{t('workSandboxNotRunning')}</p>}
   {message.cards?.map(card=>card.kind==='made'?<Fragment key={card.agent.id}><MadeCard slug={slug} agent={card.agent} fresh={rises(madeArrival(message,card.agent.id))}/>{card.agent.fresh&&<AgentMadeToast company={company} slug={slug} agent={card.agent}/>}</Fragment>
    :<ReplyCard key={`reply${card.card.id}`} card={card.card} fresh={!isAsked(message)&&!drawnCards.has(card.card.id)} chips={lead} may={permit} drawWith={drawWith}/>)}
   </>}>
   {/* The Apps the reply asked to connect (#4561): each in its box, to press now or later. */}
   {agentId&&message.steps?.list.some(step=>step.apps)&&<AppBoxes steps={message.steps.list} company={company} agent={{id:agentId,name:agentName}} writer={writer}/>}
   {/* The Skills it offered (#4563), the same way. */}
   {agentId&&message.steps?.list.some(step=>step.skills)&&<SkillBoxes skills={message.steps.list.flatMap(step=>step.skills??[])} company={company} agent={{id:agentId,name:agentName}} writer={writer}/>}
   {/* And the plugins (#4564). */}
   {agentId&&message.steps?.list.some(step=>step.plugins)&&<PluginBoxes plugins={message.steps.list.flatMap(step=>step.plugins??[])} company={company} agent={{id:agentId,name:agentName}} writer={writer}/>}
   {/* The sign-ins and the one-time codes it asked for (#5402), and how each ended. */}
   {message.steps?.list.some(step=>step.signIn)&&<SignInsAsked asked={message.steps.list.flatMap(step=>step.signIn?[step.signIn]:[])} agent={message.author_name}/>}
   {/* The webhooks it made (#5330), whose secret an Administrator copies once. */}
   {message.steps?.list.flatMap(step=>step.webhook?[<WebhookBox key={step.webhook.copy} company={company} webhook={step.webhook}/>]:[])}
   {/* Who answered a Team chat's past question or Permission request (#2834), as the live card says it (#2083). */}
   {message.answeredBy&&<p className="note" data-outcome="answered-by">{t('teamChatAnsweredBy',message.answeredBy)}</p>}
   {/* A turn its person stopped (#1330) keeps the stop note under what it did, read from the Engine's session on every
       read; the newest one, just stopped here, takes over the line under the transcript and its Try again. */}
   {/* A Team chat's Turn a Member stopped (#2082): the Engine's own line stays the Agent's, and who stopped it is beside it. */}
   {message.stoppedBy&&<StoppedByNote name={message.stoppedBy}/>}
   {message.stopped&&<StopNote said={!!message.body.trim()} agent={message.author_name} again={stopAgain}/>}
   {/* A turn cut off before it replied (#1408), an Engine restart's, keeps its steps and says it was cut off under them,
       so its person reads what was done before Try again asks for it once more. */}
   {message.cut&&<CutNote agent={message.author_name} restarted={cutRestarted} again={cutAgain}/>}
  </ReplyTurn>;
});
