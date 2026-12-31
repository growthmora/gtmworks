import type { BuildRequest } from './asked-build.mjs';
import type { PermissionChoice } from './engine.mjs';
import type { Reaction } from './message-reactions.mjs';
import type { Answered } from './team-chat-marks.mjs';
import type { BoardCarried } from './carried-boards.mjs';
import type { KanbanNotice } from './kanban-notice.mjs';
import type { ModelCause, NotAnswered } from './model-causes';
import type { PluginOffered } from './engine/agent-plugin-offers.mjs';
import type { SignInAsked } from './engine/sign-in-asks.mjs';
import type { SkillOffered } from './engine/skill-offers.mjs';
export type { PermissionChoice };
// The conversation record as the page shows it: run ids stay on the server. A note is a person's message addressed to
// another Member (`to`, no run); a queued message waits for the Agent to finish the current reply (`queued`), or was
// not sent because the engine would not start it (`failed`). A person's answer to a question (`answer`, #138) is
// `failed` when it never reached the Engine: the Run had ended or stopped waiting before it was delivered.
// The Handover is gone (#1031): a Conversation draws no "Handed to" row; Agents message each other from their team chats
// (`kind` fromAgent, toAgent and the profile lines). The rule record is gone (#929). The request queues are gone (#930).
// gtmworks's own cards are gone (#1059): a Conversation draws only the Engine's own question and permission request,
// from the Run's live turn.
// An App the make tool gave the new Agent and the state it answered (#2517): it works, waits for the Administrator's own
// sign-in for that Agent, or the Agent had it already.
export type MadeApp={app:string,state:'working'|'sign_in'|'had'};
export type MadeAgent={id:string,connection_id:string,name:string,job:string,apps:MadeApp[],fresh:boolean,created_at:string};
// A question and a permission request are the Engine's own: open until its person answers it, then answered with that
// answer (a claimed answer still on its way to the Engine is drawn answered), or closed once the Engine no longer waits.
type Permission={id:number,kind:'permission',title:string,description:string,command:string,choices:PermissionChoice[],tool?:string,cut?:true,build?:BuildRequest};
type Question={id:number,kind:'question',title:string,question:string,choices:string[],multiple:boolean};
// A part of a question of several the person skipped (#1484) is `skipped`. A Team chat's past Permission request allowed is
// `allowed` (#2834): the Engine's session says it was allowed and keeps no choice (lib/team-chat-cards.ts).
// What went with an answer from the message box (#5400): its files, links and linked Conversations, and the Tasks and nodes put into it.
export type AnswerWith={files?:MessageFile[],carries?:BoardCarried[]};
export type ReplyCard=(Question&({state:'open'}|{state:'answered',answer:string|string[],with?:AnswerWith}|{state:'skipped'}|{state:'closed'}))
 |(Permission&({state:'open'}|{state:'decided',choice:PermissionChoice,at:string}|{state:'allowed',at:string}|{state:'closed'}));
export type LeadCard={kind:'made',agent:MadeAgent}|{kind:'reply',card:ReplyCard};
// The tool calls the Engine made for the Run of an Agent's reply (#141), in the Engine's order, and the Run's length in
// seconds, read from the Agent's session when the chat opens (#346). A call whose result never came is `started`; one
// the Engine could not run because the Company's work sandbox is down is `failed` with `sandbox` (#398).
// A step that made a Card (#844) names it: its task id, its title, and the Agent it was given to as the reader sees it
// (null when the Card went to no Agent of the Company), never the profile.
export type RunStepCard={id:string,title:string,agent:{id:string,name:string,face:string}|null};
// A Routine a Step made (#205): its name and schedule, and, for one the main Agent put on another Agent (#1885), that Agent.
export type RunStepRoutine={name:string,schedule:string,agent?:{id:string,name:string}};
// An App the main Agent gave an Agent that waits for the Administrator's sign-in for that Agent (#1135).
export type RunStepSignIn={app:string,agent:{id:string,name:string}};
// A webhook the main Agent made (#5330), and the id its secret may be copied by, once, by an Administrator.
export type RunStepWebhook={name:string,copy:string,agent:{id:string,name:string}};
// The Apps a box asked to connect (#4561), the Engine's id of its card, and whether each was connected by the time the Turn went on.
type RunStepApp={app:string,card:string,connected:boolean};
// `skills` and `plugins`: the Skills (#4563) and the plugins (#4564) a box offered, as its card closed.
// `signIn` (#5402): the sign-in or the one-time code a box asked for, and how the box ended.
// `whiteboard` (#5051): the board a call made or changed, by its id alone; `whiteboardThings` (#5242): what it made and changed on it,
// by their short ids. `question` (#5559): the question a call left for a person, by its id alone.
// `call` (#1475): the open Turn's own name for a live call, which what it opens to is sent under.
export type RunStep={call?:string,tool:string,preview:string|null,state:'started'|'done'|'failed',label?:string,error?:string,sandbox?:true,routine?:RunStepRoutine,webhook?:RunStepWebhook,card?:RunStepCard,whiteboard?:string,whiteboardThings?:string[],question?:number,signIns?:RunStepSignIn[],apps?:RunStepApp[],skills?:SkillOffered[],plugins?:PluginOffered[],signIn?:SignInAsked};
export type RunSteps={list:RunStep[],seconds:number|null};
// A file a person sent with a message (#155; design-reference: filesHTML), or an Agent handed over in its reply (#708):
// its name, the id its own route serves it by, and whether it is a raster image the page draws as a thumbnail.
// One of a Conversation on the Engine (#880) is served by its `key` instead, read again from the Engine each time it is
// opened (lib/conversation-messages.ts readConversationFile), and its `id` is its place under its message; a person's
// image there has no name of its own, and an Agent's file whose work sandbox is stopped is `notNow`, listed and not opened.
// A Turn's file and link (#1494) are named, never opened: `link` the address a person attached, `pasted` a large paste.
// `own` (#4534): a file this page is sending, by the name its image's own copy is kept under in this tab (lib/sent-images.ts).
// `linked`: a Conversation the message links (#1505), by its Engine session; `chat` the reader's own Conversation that
// session is, when it is one they see (lib/conversation-links.mjs linkedChatsOf), which the chip opens. The page is given
// `linked` as true alone; the line Try again sends again is `ref`, as a file's and a link's are, and `copy` is where the Agent's
// tools open that file (#4633). `said`: the words of a voice note (#4567, lib/reply-voice-notes.mjs), under its sound.
export type MessageFile={id:number,name:string,said?:string,image?:true,media?:'video'|'audio',key?:string,state?:'notNow',link?:string,pasted?:true,ref?:string,copy?:string,linked?:string|true,chat?:string,team?:string,own?:string};
// The cards a Turn leaves under its reply (#1488, lib/turn-cards.mjs): a sub-agent it handed work to, as the session says
// it is and, while this process follows it, as it works (lib/engine/turns.mjs: its Steps, `lines`, the newest of `count`,
// and its result in a line, `summary`); and a file it changed, named inside its Agent's folder, with its lines added and
// removed, absent where they are not known (`cut`: the Engine kept a part of the change), what the Turn did to it, and `at`, the row and
// place of its newest change, which a read of its lines asks for. A changed file with a key opens as a file the reply names does.
export type SubagentLine={tool:string,preview:string|null};
export type SubagentCard={id:string,goal:string,state:'working'|'done'|'failed'|'stopped'|'ended',seconds?:number,endedAt?:string,summary?:string,lines?:SubagentLine[],count?:number,unread?:true};
// `kind` (#5485): made by the Turn, edited, deleted, or written whole with what was there before not known, which has no lines
// to count. The lines themselves are read when its row is opened (lib/conversation-messages/step.ts), never carried here.
export type ChangedFile=MessageFile&{added?:number,removed?:number,cut?:true,at:string,kind:'new'|'edited'|'deleted'|'written'};
// A message its person just sent is drawn by the page before its record holds it (`sending`, #756, lib/sending.ts),
// `posting` until the send is answered; no record the server reads has one. On the Engine (#877) it names its Run once
// the Engine took it (`run`), and is `behind` while the Engine says it waits its turn behind another.
// An Agent's turn its person stopped (#1330) is `stopped`: its words are those it had written by then, if any.
// One that ended with steps and neither a reply nor a stop, as an Engine restart cuts it (#1408), or that the Engine
// closed with its own "did not complete" row (a lost turn discarded, #1407), is `cut`, drawn as a stopped one is.
// An Agent's reply written in more than one part, its words split by its steps, carries every part in order (`parts`,
// #1477), the last its `body`.
/** A reply that can be read aloud (#1482): an Agent's reply to a turn, not stopped or cut, with words. The thread draws
 * Read aloud under it and the speech route speaks only it, so interim words the thread does not show are never spoken. */
export function readAloudable(message:Pick<ConversationMessage,'author'|'kind'|'turn'|'stopped'|'cut'|'body'>) {
 return message.author==='agent'&&!message.kind&&!!message.turn&&!message.stopped&&!message.cut&&!!message.body.trim();
}
// The reactions on a message (#1492), as the Engine keeps them on its row (lib/message-reactions.mjs): its person's own
// and its Agent's. `row` is the Engine's row of an Agent's reply, which its person reacts to, given only where the
// Conversation's Turns run on the Engine's socket, where a reaction is written. In a Team chat (#5083) the Members' are gtmworks's
// (lib/team-chat-reactions.ts): `others` are everyone's but the reader's, by name, and `row` is the message's own number, given
// where the reader may react: on any message but their own.
export type MessageReaction={row?:number,mine:Reaction|null,agent:Reaction|null,others?:{reaction:Reaction,name:string}[]};
// `steer` (#1499): a person's words steered into the Agent's running Turn, drawn where they landed; `steered`: the Steps that
// Turn made before them, which have no reply of their own: the reply after the steer answers both. `unsent` (#1940): a
// message sent here whose answer was lost and whose Turn never began, which no read of the session holds. `answeredBy` (#2834):
// who answered a Team chat's past question or Permission request, read through the row kept for the answer. `stoppedBy` (#2082):
// in a Team chat, the Member who stopped the Turn this line closes, read through the row gtmworks keeps (lib/team-chat-stops.mjs).
// `uid` (#4477): the person's message's own on the Engine, the same when the Engine writes it on another `row` (lib/conversation-same-message.mjs).
// `standsFor` (#5220): the uids of the messages it stands for beside its own, when the Engine wrote it again after a compaction.
// `limit` (#3028): the Engine's line under the person's message a provider's rate limit left with no reply, `resets` when the limit lifts.
// `silent` (#4679): a person's message whose Turn the Agent ended with nothing to say, a reaction at most: answered, never "No reply".
// `answers` (#5083): the message of the Team chat this one answers (lib/team-chat-marks.mjs).
// `mentions` (#5084): the Members it mentions by "@name" in its words, in the order it names them; `own`: the reader.
// `queued` (#5168): a message the Engine queued behind the Turn that runs, drawn after it until its own Turn begins (lib/queued-rows.mjs).
// `pressed` (#4565): the page whose button the person pressed; the words are the button's (lib/page-press.mjs).
// `goalTurn`, `loopTurn` (#5069): a Turn the Engine began by itself for a goal, or for the run `loopRun` of a loop
// (lib/standing-turn.mjs). `processTurn`: a private Conversation's Turn for a result of the Agent's background work, `body`
// the Engine's short title of it, '' when it gave none.
// `carries` (#5173): the board that was open beside the chat, and the Tasks and nodes put into it (lib/carried-boards.mjs).
// `archived`: the Engine compacted this message out of the session's live history (#1488): no rewind reaches it, so it is
// not edited or run again.
export type ConversationMessage={id:number,author:'person'|'agent'|'engine',author_name:string,author_id?:string,author_photo?:string|null,body:string,turn?:string,lost?:boolean,created_at:string,kind?:'queued'|'made'|'asked'|'answer'|'sending'|'summary'|'plain'|'routine'|'routineFailed'|'fromAgent'|'toAgent'|'profileFrom'|'profileTo'|'profileReply'|'undelivered'|'noReply'|'replyUnread'|'compacted'|'stoppedBy'|'notice'|'limit'|'goalTurn'|'loopTurn'|'processTurn',to?:string,failed?:boolean,behind?:true,key?:string,posting?:true,ended?:true,unsent?:true,/** A kept message the chat lost (app/conversation/waiting-kept.ts): what of it is to be added again, and its Delete. */waited?:{add:string[],drop:()=>void},silent?:true,stopped?:true,cut?:true,parts?:string[],agent_id?:string|null,face?:string,cards?:LeadCard[],steps?:RunSteps,files?:MessageFile[],missed?:string[],run?:string,row?:number,uid?:string,standsFor?:string[],archived?:true,subagents?:SubagentCard[],changed?:ChangedFile[],thoughts?:Thought[],reaction?:MessageReaction,steer?:true,steered?:true,queued?:true,unanswered?:true|{cause:ModelCause,owner:boolean,resets?:string}|{limited:true,resets?:string},why?:NotAnswered,via?:string,pressed?:string,stoppedBy?:string,answeredBy?:string,notice?:KanbanNotice,resets?:string,answers?:Answered,mentions?:{name:string,own?:true}[],carries?:BoardCarried[],loopRun?:number};
// One piece of the Agent's thinking in a Turn (#1487): the reasoning the Engine kept with it, read from the session, never kept
// here, the number of the Turn's Steps it came after (`after`, #5523), and how long it took (`ms`) while the server that followed
// the Turn still knows; a read without it shows none.
export type Thought={text:string,after:number,ms?:number};
// A question the Agent asked (#1328) is drawn as a turn of the thread, yet it is neither the person's message nor the
// Agent's reply: the reply's wait, the no-reply check and Try again look past it. So are the words the Agent wrote with it,
// or with a call that asked its person's permission (#1637), which it carries above its card, or alone.
export const isAsked=(message:{kind?:ConversationMessage['kind']})=>message.kind==='asked';
// The line of a Turn the Engine began by itself (#5069): what follows it answers that Turn.
export const isStandingTurn=(message:{kind?:ConversationMessage['kind']})=>message.kind==='goalTurn'||message.kind==='loopTurn'||message.kind==='processTurn';
/** Whether a Team chat's stored message begins another Turn than the one before it: a person's, a Routine's result or failure, or a
 * goal's or a loop's own. */
export const beginsTurn=(message:Pick<ConversationMessage,'author'|'kind'>)=>message.author==='person'||message.kind==='routine'||message.kind==='routineFailed'||isStandingTurn(message);
/** Whether a person's stop ended the Turn the Team chat's message at `at` began: a line naming who stopped it (#2082) stands
 * before the next Turn. Such a message is not one the Agent did not answer. */
export const stoppedByAfter=(messages:readonly Pick<ConversationMessage,'author'|'kind'|'stoppedBy'>[],at:number)=>{
 for(const later of messages.slice(at+1)) { if(beginsTurn(later)) break; if(later.stoppedBy) return true; }
 return false;
};
// A provider's limit drawn under the person's message (#1493, #3028) is neither too: Try again and the no-reply check look
// past it, and past a question, to the person's message and the Turn that did not answer it.
export const isAside=(message:{kind?:ConversationMessage['kind']})=>message.kind==='asked'||message.kind==='limit';
// An Agent's turn that ended with no reply, stopped (#1330) or cut off (#1408): drawn after the person's message it
// answered, and no answer to it, so Try again sends that message.
export const unanswered=(message?:{author?:string,stopped?:true,cut?:true})=>message?.author==='agent'&&!!(message.stopped||message.cut);
export const conversationColumns='id,agent_id,kept_agent_id,agent_name,hermes_session_id,hermes_agents(connection_id,is_default)';
// The buttons one person sees on the Engine's open permission request: the choices their role may send (`may`,
// permission_choices) that the Engine offered, in the reference's order.
export const offeredChoices=(card:Extract<ReplyCard,{kind:'permission'}>,may:readonly PermissionChoice[]):PermissionChoice[]=>
 (['deny','always','session','once'] as const).filter(choice=>card.choices.includes(choice)&&may.includes(choice));
// A chat is named by its first message: its first line, or, for a message that carries images alone, its first file
// (design-reference: send's title). A chat with no message yet keeps the Agent's name.
// The Agent's face is asked for by the Agent's id (components/agent-face). A Conversation keeps its Agent's id when
// that Agent is removed (#702), so it keeps the look it had; one detached before that names none, and shows the first
// letter of the name it keeps.
export const faceOf=(conversation:{agent_id:string|null,kept_agent_id?:string|null})=>conversation.agent_id||conversation.kept_agent_id||'';
