import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { supabaseConfig } from './supabase-config';
import type { supabase } from './supabase';
import { beginsTurn, isAside, stoppedByAfter, type ConversationMessage, type MessageFile } from './conversations';
import { pastedContent, referenceValue } from './attachments.mjs';
import { namedFileTags } from './media-tags.mjs';
import { readReplyFile, servedFile } from './reply-files.mjs';
import { withSandboxState } from './reply-message-files';
import type { PageMessage } from './conversation-steps';
import { namedMade } from './team-chat-made';
import { attachedFiles, clean, handedOver, heldBesideIn, teamFiles, withEarlierFiles, type HeldByProfile, type TeamFiles } from './team-chat-files';
import type { ConversationRecord } from './conversation-frame';
import type { SessionMessage } from './engine.mjs';
import { agentEngine, agentTurn, handleOfProfile, isWakeTurn, seenAgents } from './engine/handle.mjs';
import { openAgentTeamChat } from './team-chat-open.mjs';
import { teamChatTimes } from './conversation-list';
import { companyPageReads } from './company-page-reads';
import { keptByServer } from './team-chat-kept.mjs';
import { teamChatNews } from './team-chat-news.mjs';
import { isUuid } from './uuid.mjs';
import { teamChatHead, teamChatHeadLimit, teamChatHeadOf } from './outside-assistant-mark.mjs';
import { kanbanNotices } from './kanban-notice.mjs';
import { pressMark, pressOf } from './page-press.mjs';
import { commandInvocationText } from './skill-invocation.mjs';
import { asTyped, asWords, referencesIn } from './reference-text.mjs';
import { carriedOf, withCarried, type CarriedRef } from './carried-boards.mjs';
import { carriedFor } from './carried-check.mjs';
import { spokenReply } from './silent-reply.mjs';
import { leftWork, silentRow } from './silent-turn';
import { standingTurn, producerNotice } from './standing-turn.mjs';
import { failedSurface, isCutRow, isFailedRow, isStopRow, limitOf } from './stopped-turn';
import { namedStops, stopWindow } from './team-chat-stops.mjs';
import { answerWindow, namedAnswers } from './team-chat-answers.mjs';
import { pastCards, type CardWait } from './team-chat-cards';
import { callsBefore, endsSilent, madeCall, replySteps, rowsBefore } from './team-chat-steps';
import { readVoiceNote, voiceNotes, withVoiceNotes } from './reply-voice-notes.mjs';
import { agentReaction, type Reaction } from './message-reactions.mjs';
import { teamChatSender } from './team-chat-sends.mjs';
import { followTeamRun } from './team-chat-told.mjs';
import { mentionedIn, ownMentions, teamChatReaders } from './team-chat-mentions.mjs';
import { atOf, deliveryOf, idOf, textOf } from './team-chat-message.mjs';
import { markTeamChatMessage, teamChatAuthor, teamChatWordsJoin } from './team-chat-writer.mjs';
import { withoutAttachedContext, withoutWorkCopies, withWorkCopies } from './team-chat-words.mjs';
import { answered, isAgentsOwn, isSaid, marksOf, saidIn, says, withMarks, type Answered, type Mentioned, type Told } from './team-chat-marks.mjs';
import { earlierLeast, wordsIn } from './team-chat-earlier.mjs';
import { giveReactionsBack, keepReaction, readReactions, takeReactions, type Reacted } from './team-chat-reactions';
import { liveAskingOf } from './conversation-live.mjs';
import { choicesFor, isBuild } from './asked-build.mjs';
import { buildPressUnread, logBuildPress } from './asked-build-log.mjs';
import { delegationRow } from './turn-cards.mjs';
import { engineNote } from './engine-notes.mjs';
import { agentRowSummary, carriedId, carriedSummary, liveRows } from './compaction-carrier.mjs';
import type { PermissionChoice } from './engine.mjs';
import type { StepDetail } from './step-detail.mjs';
import { refusalCause, type ModelCause, type NotAnswered } from './model-causes';

type Database=Awaited<ReturnType<typeof supabase>>;
type AgentEngine=Extract<Awaited<ReturnType<typeof agentEngine>>,{state:'found'}>['engine'];

// An Agent's team chat (#1027, ADR 0037): the Engine's Bot Chat of its profile, read through the module that owns it
// (lib/engine/bot-chat.mjs). gtmworks keeps no message of it. It keeps one row per message a person sends, the Engine's
// delivery id and the Member, so the name over a person's message is read through that row; a message whose row is
// missing is shown as a Member's with no name, never under another's.
//
// The Engine stores a person's message under the head gtmworks writes into the Run's input, in the shape the Engine uses
// for a message from another Agent (`Message from <name>: …`), and the screen never shows that head. A Routine's result
// is drawn as that Routine's (#1029). Agents message each other from their team chats with the Engine's own
// message_agent (#1031), read through the module that owns the Bot Chat (agentTurn): another Agent's message and its reply
// coming back are drawn with that Agent's face and name, this Agent's own message with the one it went to, and a message
// to or from a profile that is no Agent the reader is shown (the root profile, the Company's shared space) as a plain line
// naming that profile. The wake gtmworks starts when a reply lands is its own words and never shown. Any other user turn
// is one not drawn yet (the Engine's own notice): it is a plain line of the chat, never hidden.
const personHead=new RegExp(`^Message from (?!🤖)([^:\\n]{1,${teamChatHeadLimit}}): ?`);
// A Routine's result (#1029): the Engine delivers a job that sends to its own Bot Chat as a user turn under this wrapper
// (v0.23.0 cron/scheduler_delivery.py bot_chat_message), the job's name in it. The screen draws the result as that
// Routine's, under its name, and never the wrapper. A failed run's notice takes the same lane, marked `diagnostic`
// (_deliver_to_bot_chat's for_failure), and reads `⚠️ Cron '<name>' failed: …`: it is one line in plain words. A run
// that stayed silent sends nothing, so there is nothing to draw.
// Only its stable head is matched (the job's name, then `output —`), so a reworded instruction inside the brackets is
// still never shown.
const routineWrapper=/^\[Cronjob "(.{1,200}?)" output —[^\]\n]{0,400}\]\s*/;
const routineFailure=/^⚠️ ?Cron '/u;
// A message a Member sent with files (#2084): the Run's words open with one `@file:` line for each, then a blank line, then the
// head (lib/engine/turns/team-files.mjs); the Engine keeps the lines and adds what it read of each file under its own heading
// after the words (agent/context_references.py). The thread draws the lines as the message's files, each named by the name
// the Engine kept it under and keeping its line (`ref`), as a private Conversation's are (lib/conversation-messages.ts), and
// never the Engine's block, which is the Agent's reading and not what the Member wrote.
const fileLines=/^((?:@file:(?:`[^`\n]+`|"[^"\n]+"|'[^'\n]+'|\S+)\n)+)\n/;
/** A stored user message's files and the rest of its words, the Engine's block after them left out: a link typed with "@url:" has
 * one too, whose page is the Agent's reading. */
const withFiles=(raw:string):{files:MessageFile[],rest:string}=>{
 const lines=fileLines.exec(raw);
 const links=referencesIn(raw).flatMap(reference=>reference.kind==='url'?[reference.raw]:[]);
 if(!lines) return {files:[],rest:withoutAttachedContext(raw,links)};
 const files=lines[1].trimEnd().split('\n').map((ref,id)=>{
  const value=referenceValue(ref.slice('@file:'.length));
  return {id,name:value.slice(value.lastIndexOf('/')+1),ref,...(pastedContent.test(value)?{pasted:true as const}:{})};
 });
 return {files,rest:withoutWorkCopies(withoutAttachedContext(raw.slice(lines[0].length),[...files.map(file=>file.ref),...links]),files.length)};
};
// What a page draws: the Agent's frame, the chat's messages as the Conversation thread draws them, whether a turn is
// open (the last stored turn has no reply yet, so the Agent is writing it), and whether a page of older messages is
// still to be read (`more`, from `nextOffset`).
// `readAt`: when the read of the chat's messages began, the most an open can say the reader has seen (#1028).
// `failedMessage`: the message a Run the sender's page names delivered, when that Run ended with no reply to it (#3250).
// `runEnd`: how that Run ended, once it did (runEndOf, #4397).
// `reacted` (#5083): the reactions of the chat's messages this page does not hold that changed since the reader's last read of them,
// and the moment the next asks from; null when they could not be read, and the messages say nothing of theirs.
export type TeamChatPage={state:'found',agent:{id:string,name:string},session:string,record:ConversationRecord,writing:boolean,failedMessage:number|null,runEnd:TeamRunEnd|null,writer:boolean,more:boolean,nextOffset:number,readAt:string,reacted:{at:string,older:[number,Reacted][]}|null}
 |{state:'missing'}|{state:'unread',agent:{id:string,name:string}}|{state:'failed'};

/** The name over each person's message, by the Engine's delivery id: the row gtmworks keeps, read only for the messages
 * on this page (PostgREST answers 1,000 rows at most, and a chat may be longer). The name is read through the row
 * (team_chat_writer_names), so a Member who left the Company keeps it over what they wrote (#1028). @param {Database} db */
export async function writerNames(db:Database,{company,agent,deliveries}:{company:string,agent:string,deliveries:string[]}) {
 if(!deliveries.length) return new Map<string,string>();
 const {data,error}=await db.rpc('team_chat_writer_names',{c:company,agent,deliveries});
 if(error||!Array.isArray(data)) return new Map<string,string>();
 return new Map((data as {delivery_id:unknown,name:unknown}[]).flatMap(row=>typeof row?.delivery_id==='string'&&typeof row?.name==='string'?[[row.delivery_id,row.name] as [string,string]]:[]));
}

/** Who stopped the Turns whose closing lines are on this page (#2082), read through the rows gtmworks keeps for each stop and
 * joined to the Engine's own line by the moment (lib/team-chat-stops.mjs). Only the stops kept in the session the page draws
 * take part (#3122): one the Agent's old session took, before it moved, never names a line of this one. A line with no name is
 * left as the Engine wrote it, and an empty one the Engine hides is not drawn, unless the Turn made Steps (#4530). @param {Database} db */
async function stoppedNames(db:Database,{company,agent,session,messages,older,newer}:{company:string,agent:string,session:string,messages:ConversationMessage[],older:boolean,newer:boolean}):Promise<ConversationMessage[]> {
 const lines=messages.flatMap(message=>message.stoppedBy===''?[{id:message.id,at:message.created_at}]:[]);
 if(!lines.length) return messages;
 const since=new Date(Math.min(...lines.map(line=>Date.parse(line.at)).filter(Number.isFinite))-stopWindow);
 let stops:{at:string,name:string}[]=[];
 if(Number.isFinite(since.getTime())) {
  const {data,error}=await db.rpc('team_chat_stops_since',{c:company,agent,since:since.toISOString(),session});
  if(!error&&Array.isArray(data)) stops=(data as {stopped_at:unknown,name:unknown}[]).flatMap(row=>typeof row?.stopped_at==='string'&&typeof row?.name==='string'?[{at:row.stopped_at,name:row.name}]:[]);
 }
 // A page that has earlier or later messages unread may be missing the line a stop near its edge belongs to: that stop names
 // none here, rather than the nearer of the lines in view (#2725).
 const times=messages.map(message=>Date.parse(message.created_at)).filter(Number.isFinite);
 const named=namedStops(lines,stops,{from:older&&times.length?Math.min(...times)+stopWindow:undefined,to:newer&&times.length?Math.max(...times)-stopWindow:undefined});
 return messages.flatMap(message=>{
  if(message.stoppedBy!=='') return [message];
  const {stoppedBy:_unknown,...rest}=message;
  const name=named.get(message.id);
  const drawn=says(rest)||!!rest.steps;
  if(name) return [drawn?{...rest,stoppedBy:name}:{...rest,author:'engine' as const,kind:'stoppedBy' as const,stoppedBy:name}];
  return drawn?[rest]:[];
 });
}

/** Who answered each past question and Permission request on this page (#2834), read through the rows gtmworks keeps for each
 * answer and joined to the card by the moment (lib/team-chat-answers.mjs), only the answers kept in the session the page draws
 * (#3122). A card no row names (answered elsewhere, or a name that could not be kept) is drawn with no name, never another's. @param {Database} db */
export async function answeredNames(db:Database,{company,agent,session,messages,waits,older,newer}:{company:string,agent:string,session:string,messages:ConversationMessage[],waits:Map<number,CardWait>,older:boolean,newer:boolean}):Promise<ConversationMessage[]> {
 // Every card takes part in the join, a closed one too: it names nobody, yet the answer nearest it is its own and never another
 // card's (a Member's answer that reached the Engine after the card closed, or one no card is drawn for, stays unnamed).
 const cards=messages.flatMap(message=>{ const wait=waits.get(message.id); return wait?[{id:message.id,...wait}]:[]; });
 if(!cards.some(card=>card.settled)) return messages;
 const since=new Date(Math.min(...cards.map(card=>Date.parse(card.from)).filter(Number.isFinite))-answerWindow);
 if(!Number.isFinite(since.getTime())) return messages;
 const {data,error}=await db.rpc('team_chat_answers_since',{c:company,agent,since:since.toISOString(),session});
 if(error||!Array.isArray(data)) return messages;
 const answers=(data as {answered_at:unknown,name:unknown}[]).flatMap(row=>typeof row?.answered_at==='string'&&typeof row?.name==='string'?[{at:row.answered_at,name:row.name}]:[]);
 // A page that has earlier or later messages unread may be missing the card an answer near its edge belongs to: that answer
 // names none here, rather than the nearer of the cards in view.
 const times=messages.map(message=>Date.parse(message.created_at)).filter(Number.isFinite);
 const named=namedAnswers(cards,answers,{from:older&&times.length?Math.min(...times)+answerWindow:undefined,to:newer&&times.length?Math.max(...times)-answerWindow:undefined});
 return messages.map(message=>{ const name=named.get(message.id); return name&&waits.get(message.id)?.settled?{...message,answeredBy:name}:message; });
}

// The messages as the thread draws them: the person's words with the Member's name over them, the Agent's own reply, a
// Routine's result under its name or its failure as one line, a past question or Permission request as its settled card
// (#2834), and every other user turn as a plain line. Only bookkeeping is dropped: the Engine's hidden and delegation rows, and gtmworks's wake.
type Agents=Map<string,{id:string,name:string}>;
/** How many lines past its first a message's files are looked for on: the plugin's own bound (session_reads.py MOST_BELOW). */
const mostLines=49;
/** One stored message of an exchange between Agents as the thread draws it (#1031), or null when it is none. */
function agentLines(message:SessionMessage,context:SessionMessage[],{agents,agentName,files}:{agents:Agents,agentName:string,files:TeamFiles}):PageMessage[]|null {
 const turn=agentTurn(message,context);
 if(!turn) return null;
 const at=atOf(message); const id=idOf(message);
 // This Agent's own message goes under its name with the one it went to; another Agent's message or reply under that
 // Agent's face and name, to this one.
 const line=(side:'to'|'from'|'reply',profile:string,body:string,offset=0):PageMessage=>{
  const other=agents.get(profile);
  const own=()=>handedOver(body,id+offset,files.profile,files);
  // A profile the reader is not shown hands no file on: its line keeps a file's name where its path was. This Agent's own
  // message to it hands over this Agent's files all the same.
  if(!other) return {id:id+offset,...(side==='to'?own():{body:namedFileTags(clean(body),[profile])}),created_at:at,author:'engine',author_name:'',to:handleOfProfile(profile),kind:side==='to'?'profileTo':side==='reply'?'profileReply':'profileFrom'};
  const base={id:id+offset,created_at:at,...(side==='to'?own():handedOver(body,id+offset,profile,files))};
  return side==='to'?{...base,author:'agent',author_name:agentName,to:other.name,kind:'toAgent'}:{...base,author:'agent',author_name:other.name,face:other.id,to:agentName,kind:'fromAgent'};
 };
 return turn.map((part,offset)=>{
  if(part.kind==='asked') return line('to',part.profile,part.body,offset);
  if(part.kind==='from') return line('from',part.profile,part.body);
  // A delivery that failed says so in one line, naming the profile it was for; the Engine's words are not shown. A reply
  // whose words the Engine clipped and no record on the pages read holds says it came back, never that it failed (#3548), and one of
  // several asked at once that gave no reply says only that (#5509).
  if(part.kind!=='answered') return {id:id+offset,author:'engine',author_name:'',body:'',to:part.profile&&(agents.get(part.profile)?.name??handleOfProfile(part.profile)),created_at:at,kind:part.kind==='unread'?'replyUnread':part.kind};
  return line('reply',part.profile,part.body,offset);
 });
}

// A notice of work the Agent left running (producerNotice) holds the command's output and the Engine's instructions to the
// Agent: the line says what happened, by the title the Engine gives the row, else by the notice's first line. Any other row's
// words are as they are.
function noticeLine(message:SessionMessage,raw:string) {
 const title=producerNotice(message);
 return title===null?raw:title||raw.replace(/^\[(?:IMPORTANT: )?/,'').split('\n',1)[0].replace(/[.\]]+$/,'');
}

// Whether a Task's news is of one given to an Agent the reader is not shown: the Engine names the profile, which no page is given.
const hiddenAssignee=(news:string,agents:Agents,own:string)=>{ const profile=/^Assignee: @((?:ag|co)-\S+)$/m.exec(news)?.[1]; return !!profile&&profile!==own&&!agents.has(profile); };

// `context` is the page with the messages read beside it (an ask's answer from the tool may be on the newer page), which
// are read only to resolve an ask and a Turn's Steps, and never drawn; the page starts at `from` in it. `newest`: the page is the chat's newest.
// `files`: whose folders the files an Agent names are read in, and what the page learns of them (TeamFiles).
// `waits` is filled with the wait of each card, by its message id, which who answered is joined to.
/** @param {{messages:SessionMessage[],context:SessionMessage[],from:number,newest:boolean,names:Map<string,string>,agentName:string,agents:Agents,waits:Map<number,CardWait>,files:TeamFiles}} read */
export function drawn({messages,context,from,newest,names,agentName,agents,waits,files:handed}:{messages:SessionMessage[],context:SessionMessage[],from:number,newest:boolean,names:Map<string,string>,agentName:string,agents:Agents,waits:Map<number,CardWait>,files:TeamFiles}):PageMessage[] {
 // A row the Engine folded its compaction summary into (#4624) is read as the message it carries, on the whole context: a
 // request restated after the compaction is not drawn while its original is there.
 context=liveRows(context); messages=context.slice(from,from+messages.length);
 // The voice notes a Turn left on its way to the reply at `at` of `context` (#4567), with the reply's files.
 const withSpoken=<Reply extends {files?:MessageFile[]}>(reply:Reply,at:number)=>{
  const notes=voiceNotes(rowsBefore(context,at),handed.profile,idOf);
  return notes.length?{...reply,files:withVoiceNotes(reply.files??[],notes)}:reply;
 };
 return messages.flatMap((message,at):PageMessage[]=>{
  const summary=carriedSummary(message);
  const said=drawnRow(message,at);
  // The summary is the folded line a private Conversation draws (#2142), above the words it was written before.
  return summary===null?said:[{id:carriedId(idOf(message)),author:'engine',author_name:'',body:summary,created_at:atOf(message),kind:'summary'},...said];
 });
 function drawnRow(message:SessionMessage,at:number):PageMessage[] {
  const exchanged=agentLines(message,context,{agents,agentName,files:handed});
  if(exchanged) return exchanged;
  if(message?.role==='user') {
   // The message the Engine writes to begin a goal's next Turn or a loop's run (#5069) is one short line, and never its words. Read
   // before what is hidden: a Turn a Resume began is one too.
   const standing=standingTurn(message);
   if(standing) return [{id:idOf(message),author:'engine' as const,author_name:'',body:'',created_at:atOf(message),...(standing.kind==='loop'?{kind:'loopTurn' as const,loopRun:standing.run}:{kind:'goalTurn' as const})}];
   // What the Engine hides is its own bookkeeping (a compaction summary alone, a request it restated), never a turn: the
   // Conversation's reader hides it the same way. The wake gtmworks started is its own words, never a turn of a person's. The row a background delegation's
   // result comes back in is the Engine's instructions and the sub-agents' raw results, never a turn either (#3332, #1488);
   // nor is a note the Engine wrote for the Agent of a model or a personality switched (#4477).
   if(message.display_kind==='hidden'||engineNote(message)||isWakeTurn(message)||delegationRow(message)) return [];
   const raw=textOf(message?.content).toWellFormed();
   const routine=routineWrapper.exec(raw);
   if(routine) {
    const name=clean(routine[1]);
    const id=idOf(message); const output=clean(raw.slice(routine[0].length));
    const metadata=message.display_metadata as {notification_category?:unknown}|undefined;
    if(metadata?.notification_category==='diagnostic'||routineFailure.test(output)) return [{id,author:'engine' as const,author_name:'',body:'',to:name,created_at:atOf(message),kind:'routineFailed' as const}];
    const result=handedOver(output,id,handed.profile,handed);
    return says(result)?[{id,author:'agent' as const,author_name:agentName,...result,to:name,created_at:atOf(message),kind:'routine' as const}]:[];
   }
   const {files:named,rest}=withFiles(raw);
   const head=personHead.exec(rest);
   if(head) {
    const delivery=deliveryOf(message);
    // A message an Outside assistant sent carries its name in the head after the Member's (#2137): drawn as the mark under it.
    const {assistant}=teamChatHeadOf(head[1]);
    // A press on a button of an Agent's page (#4565) carries its marker line after the head, said under it the same way.
    // The message it answers, the reactions told with it (#5083) and the Members it mentions (#5084) are lines after its words,
    // never drawn as they travel.
    // So are the board that was open beside the chat and the Tasks and nodes put into it (#5173), the last of them.
    const {words:marks,carries}=carriedOf(rest.slice(head[0].length));
    const {words:said,to,mentions}=marksOf(marks); const press=assistant?null:pressOf(said);
    // A Skill or a command run here (#4476) is stored as the Engine's instructions to the Agent: what its writer typed is drawn.
    const typed=asTyped(press?.text??said);
    const words=clean(press||assistant?typed:commandInvocationText(typed)??typed);
    const id=idOf(message); const files=attachedFiles(named,id,handed);
    // The Agent's own reaction to it (#4567), as the Engine keeps it on the message's row.
    return [{id,author:'person' as const,author_name:(delivery&&names.get(delivery))||'',body:words,created_at:atOf(message),...(files.length?{files}:{}),...(assistant?{via:assistant}:{}),...(press?{pressed:press.page}:{}),...(to?{answers:{...to,quote:clean(asTyped(to.quote))}}:{}),...(mentions.length?{mentions:mentions.map(({name})=>({name:asTyped(name)}))}:{}),...(carries.length?{carries}:{}),...(endsSilent(context,from+at)?{silent:true as const}:{}),...agentReaction(message.display_metadata)}];
   }
   // The news of a Task made in this chat (#4787): a line of what became of it, as in a private Conversation. One given to an
   // Agent the reader is not shown is left out, as the Task itself is (lib/team-chat-made.ts).
   const [notice]=kanbanNotices(raw);
   if(notice) return hiddenAssignee(raw,agents,handed.profile)?[]:[{id:idOf(message),author:'engine' as const,author_name:'',body:notice.title,created_at:atOf(message),kind:'notice' as const,notice}];
   const body=clean(noticeLine(message,raw));
   return body?[{id:idOf(message),author:'engine' as const,author_name:'',body,created_at:atOf(message),kind:'plain' as const}]:[];
  }
  // The summary alone in a row of the Agent's (#4624) is no reply, and draws nothing here, as in a `user` row.
  if(agentRowSummary(message)!==null) return [];
  // The line the Engine closes a Turn a Member stopped with (#2082) stays the Agent's message; `stoppedBy` is set once the row
  // gtmworks keeps for the stop is read (a row with no name leaves the line as it was, and an empty one is not drawn). It keeps
  // the Steps the Turn made before the stop, as a reply keeps its Turn's (#4530).
  if(message?.role==='assistant'&&isStopRow(message)&&!isCutRow(message)) {
   const id=idOf(message);
   return [{id,author:'agent' as const,author_name:agentName,...withSpoken(handedOver(textOf(message?.content),id,handed.profile,handed),from+at),created_at:atOf(message),...replySteps(context,from+at),stoppedBy:''}];
  }
  // The line the Engine closes a turn that failed (#1493) or was cut short (#3194) with is its own, never the Agent's words:
  // the Steps the Turn made stay, under the line that it was cut off, and a Turn that made none says the Agent did not answer.
  if(isFailedRow(message)&&!isStopRow(message)||isCutRow(message)) {
   const id=idOf(message); const steps=replySteps(context,from+at);
   return [steps.steps?{id,author:'agent' as const,author_name:agentName,body:'',created_at:atOf(message),...steps,cut:true as const}:{id,author:'engine' as const,author_name:'',body:'',to:agentName,created_at:atOf(message),kind:'noReply' as const,why:whyOfLine(message)}];
  }
  const cards=message?.role==='assistant'?pastCards(context,from+at,newest,agentName):[];
  if(cards.length) {
   for(const card of cards) waits.set(card.message.id,{from:card.from,to:card.to,settled:card.settled});
   return cards.map(card=>card.message);
  }
  // An assistant message that made a call is no reply, even with narration: the turn's reply comes after its results.
  if(message?.role==='assistant'&&!madeCall(message)) {
   const id=idOf(message); const said=spokenReply(textOf(message?.content));
   const reply=withSpoken(withEarlierFiles(handedOver(said,id,handed.profile,handed),callsBefore(context,from+at).map(call=>({id:idOf(call),text:textOf(call.content)})),handed,said),from+at);
   const steps=replySteps(context,from+at);
   // A reply that only says there is nothing to say is none (#4679); what else its Turn did is still drawn.
   return says(reply)||silentRow(message)&&leftWork(steps)?[{id,author:'agent' as const,author_name:agentName,...reply,created_at:atOf(message),...steps}]:[];
  }
  return [];
 }
}
// A Run whose last stored turn has no reply is open. The age bound keeps a failed or stopped turn from reading as
// "writing" for ever: a turn older than ten minutes is taken as ended.
// shortcut: ten minutes of age stands in for a Run the session route cannot name; upgrade if a chat turn is seen to run
// longer while a page opens onto it.
const openSeconds=10*60*1000;
export const openTurn=(messages:ConversationMessage[])=>{
 const last=messages.at(-1);
 // A failed Routine's notice is not answered: the Engine mutes the Agent's reply to it. A Routine's result is drawn as
 // the Agent's words, but the Agent's answer to it is still to come, so its turn is open.
 // A past question's or Permission request's card (#2834) is no reply either: the Turn went on after it was answered.
 // Nor is another Agent's message or reply to this one (#1031, #3548): it is drawn under that Agent's name, and this
 // Agent's answer to it is still to come.
 if(!last||last.kind==='routineFailed'||(last.author==='agent'&&last.kind!=='routine'&&last.kind!=='asked'&&last.kind!=='fromAgent')) return false;
 const at=Date.parse(last.created_at);
 return !Number.isFinite(at)||Date.now()-at<openSeconds;
};

/** A background delegation's result the Agent has not answered yet ends the chat (#3332): its row is not drawn, so the newest
 * drawn message may be the Agent's acknowledgement, while the Agent still works toward its answer, through calls and their
 * results, after the row. Open while the newest stored row is under ten minutes old, as `openTurn` takes a turn. */
export function delegationOpen(stored:SessionMessage[]):boolean {
 const last=stored.at(-1);
 if(!last) return false;
 for(const message of stored.toReversed()) {
  if(delegationRow(message)) {
   const at=Date.parse(atOf(last));
   return !Number.isFinite(at)||Date.now()-at<openSeconds;
  }
  // The Engine's own note ends nothing (#4477).
  if(engineNote(message)) continue;
  // A call and its result are the Turn going on; anything else (the Agent's reply, a person's message) ends the walk.
  if(message?.role==='tool'||madeCall(message)) continue;
  return false;
 }
 return false;
}

/** Where the message a Run delivered is among these stored rows, or -1. */
const deliveredAt=(stored:SessionMessage[],delivery:string|undefined)=>delivery?stored.findIndex(message=>message?.role==='user'&&deliveryOf(message)===delivery):-1;
// How a Run ends that gave no reply.
const endedUnanswered=['failed','stopped','lost'];

/** The drawn message a Run delivered, by the delivery id its record names and the stored message carries as `bot:<delivery_id>`,
 * when nothing the Agent wrote answers it before the next person's message (#3250). In a shared chat the newest message can be
 * another Member's, written after it: the failed turn is the Run's own message, never the newest. Null when the Run names no
 * delivery or these rows do not hold its message. A question's or Permission request's card is no reply. */
export function unansweredMessageId(stored:SessionMessage[],messages:readonly Omit<ConversationMessage,'steps'>[],delivery:string|undefined):number|null {
 const own=stored[deliveredAt(stored,delivery)];
 if(!own) return null;
 const id=idOf(own);
 const at=messages.findIndex(message=>message.id===id);
 if(at<0||messages[at].silent||stoppedByAfter(messages,at)) return null;
 for(const later of messages.slice(at+1)) {
  // What follows a message that begins another Turn answers that one, not this.
  if(beginsTurn(later)) break;
  // A settled question's or Permission request's card is the Turn going on, no reply to it (#2834).
  // Another Agent's message or reply to this one (#1031) is no answer of this Agent's either (#3548).
  // Nor are the Steps a stopped Turn made before it wrote anything (#4530).
  if(later.author==='agent'&&!isAside(later)&&later.kind!=='fromAgent'&&says(later)) return null;
 }
 return id;
}

// The causes a retry cannot fix, by the code the Engine marks a failed turn's line with: a Bot Chat Turn's Run record holds
// the provider's own words (`HTTP 402: …`), whose status names a cause at best.
const causeOfCode=new Map<unknown,ModelCause>([['auth','keyRefused'],['auth_permanent','keyRefused'],['billing','noCredit'],['model_not_found','modelMissing'],['model_entitlement','modelMissing']]);
/** The Engine's failed-turn line for the turn of the message at `at`, the first before the next message a `user` row holds. */
function closingLine(stored:SessionMessage[],at:number) {
 if(at<0) return undefined;
 const closing=stored.slice(at+1).find(message=>message?.role==='user'||isFailedRow(message));
 return isFailedRow(closing)?closing:undefined;
}
/** Why, by the line the Engine closed the turn with: the cause a retry cannot fix, or the rate limit, when it names one. */
function whyOfLine(line:SessionMessage|undefined):NotAnswered {
 const cause=line&&causeOfCode.get(failedSurface(line).code);
 if(cause) return {cause};
 const limit=limitOf(line);
 return limit?{limited:true,...limit}:{};
}
/** The end of the Run a page names: `unstored` when it ended with no reply and the rows read hold no message it delivered, as a
 * Run that fails before its model call never stores the one it carried (#4397), with the cause when the Engine named one a
 * retry cannot fix, or the rate limit that ended it, with its reset (#2520). */
export type TeamRunEnd={unstored:boolean}&NotAnswered;
/** Null while the Run is open, and for one that could not be read, which says nothing of its message (#4214).
 * shortcut: a Run whose record names no delivery, or whose message is older than the pages the read goes back through (#5179),
 * reads as unstored too; the page marks only a copy the session never gave it, so upgrade if a stored message is ever seen
 * marked twice. */
export function runEndOf(held:{state:string,delivery?:string,noModel?:boolean,modelRefused?:keyof typeof refusalCause,resetsAt?:string}|null,stored:SessionMessage[]):TeamRunEnd|null {
 if(!held||held.state!=='completed'&&!endedUnanswered.includes(held.state)) return null;
 const at=deliveredAt(stored,held.delivery);
 const line=closingLine(stored,at);
 // The code on the Engine's line is its own reading of the provider's whole answer, so it comes before the Run's words: a
 // spent budget answered 403 is billing there, and reads by its status as a refused key.
 const {cause:coded,...limit}=whyOfLine(line);
 const cause=held.noModel?'noModel':coded??(held.modelRefused?refusalCause[held.modelRefused]:undefined);
 return {unstored:held.state!=='completed'&&at<0,
  ...(cause?{cause,...(held.resetsAt?{resets:held.resetsAt}:{})}:limit)};
}

/** The chat on the Agent's profile, marked with its name, found or made, through the one way a team chat comes to be
 * (lib/team-chat-open.mjs). */
async function openChat(engine:AgentEngine,{company,name,limit}:{company:string,name:string,limit?:number}) {
 return openAgentTeamChat(engine,{company,name,limit});
}

/** The team chat of an Agent the reader may see, made when it is first needed: a Member opening it. An Agent that is not
 * found for them is `missing`; an Engine that cannot answer is `unread`.
 * @param {Database} db @param {{company:string,agent:string,make?:boolean,offset?:number,run?:string,reactedSince?:string}} target @returns {Promise<TeamChatPage>} */
export async function teamChatPage(db:Database,{company,agent,make=true,offset=0,run,reactedSince}:{company:string,agent:string,make?:boolean,offset?:number,run?:string,reactedSince?:string}):Promise<TeamChatPage> {
 if(!isUuid(company)||!isUuid(agent)||!Number.isSafeInteger(offset)||offset<0) return {state:'missing'};
 const target=await agentEngine(db,{company,agent});
 if(target.state==='profileMissing') return {state:'missing'};
 if(target.state!=='found'&&target.state!=='noEngine') return {state:target.state==='failed'?'failed':'missing'};
 const row={id:target.agent.agent,name:target.agent.name};
 if(target.state==='noEngine') return {state:'unread',agent:row};
 // A page opened makes the chat the first time; a read while it is being written finds the one it has.
 // Its newest page comes with it, unless a Run is read between the two (below) or an older page is asked for.
 const limit=offset===0&&typeof run!=='string'?50:undefined;
 let readAt=new Date().toISOString();
 // Asked with it: whether the reader may write (a Viewer reads the chat and has no composer), and the Agents they are shown,
 // by profile: the other side of a message between Agents is drawn with its face and name only when the reader may see it,
 // and as a plain line naming its profile otherwise.
 const [opened,writable,agentsShown]=await Promise.all([make?openChat(target.engine,{company,name:row.name,limit}):target.engine.botChat.find({limit}),db.rpc('conversation_can_write',{c:company}),seenAgents(db,company)]);
 const shown=agentsShown??[];
 if(opened.state!=='found') return opened.state==='missing'?{state:'missing'}:{state:'unread',agent:row};
 // The Run the sender names is read before the chat (#3250): a Run read as ended then has its message in the read that follows,
 // so the failed turn is never missed for a read of the chat made just before the message was stored.
 const heldRun=offset===0&&typeof run==='string'?await target.engine.runs.read(run).catch(()=>null):null;
 const first=opened.page;
 if(!first) readAt=new Date().toISOString();
 // The rows `from` to `to` drawn to be judged, never shown: with no writer's name, and who waited on a card not noted.
 const drawnBare=(rows:SessionMessage[],from:number,to:number,newest:boolean)=>drawn({messages:rows.slice(from,to),context:rows,from,newest,names:new Map(),agentName:row.name,agents:otherAgents(shown,row.id),waits:new Map(),files:teamFiles(target.engine.profile)});
 // An older page reaches back until it draws enough messages, however many calls stand between them (#5142); the newest, which an
 // open chat reads every few seconds, stays the newest rows.
 const enough=(rows:SessionMessage[],from:number)=>wordsIn(drawnBare(rows,from,rows.length,false))>=earlierLeast;
 // A long Turn pushes the message that began it off the newest page (#5179): the pages before it, a bounded number, are read
 // beside it until they hold the message of a Run that ended without a reply.
 const unansweredDelivery=heldRun&&endedUnanswered.includes(heldRun.state)?heldRun.delivery:undefined;
 const read=await target.engine.botChat.read(opened.session,{offset,limit:50,first,...(offset>0?{enough}:{}),...(unansweredDelivery?{wants:rows=>deliveredAt(rows,unansweredDelivery)<0}:{})});
 if(read.state!=='found') return {state:'unread',agent:row};
 const deliveries=[...new Set(read.messages.flatMap(message=>{ const delivery=deliveryOf(message); return delivery?[delivery]:[]; }))];
 const {engine}=target; const names=await writerNames(db,{company,agent,deliveries});
 const waits=new Map<number,CardWait>();
 const draw=(has?:HeldByProfile)=>{
  const files=teamFiles(engine.profile,has);
  return {files,thread:drawn({messages:read.messages,context:[...read.prefix,...read.messages,...read.suffix],from:read.prefix.length,newest:offset===0,names,agentName:row.name,agents:otherAgents(shown,row.id),waits,files})};
 };
 // A page that names files alone, beside a full path, is drawn again once their folders say which they hold.
 const drawnOnce=draw();
 const has=await heldBesideIn(drawnOnce.files,company,async profile=>{ const one=profile===engine.profile?target:await targetOfProfile(db,company,shown,profile); return one.state==='found'?one.engine:null; });
 // shortcut: each read of the chat asks the work sandbox while the page names a work folder's file; upgrade if an open Team
 // chat's polls are seen to load it.
 const thread=await namedMade(db,{company,messages:await withSandboxState((has?draw(has):drawnOnce).thread,engine.files),seen:shown,writer:writable.data===true});
 const session=opened.session;
 const [withNames,reactions,own]=await Promise.all([
  stoppedNames(db,{company,agent,session,messages:thread,older:read.more,newer:offset>0}).then(stopped=>answeredNames(db,{company,agent,session,messages:stopped,waits,older:read.more,newer:offset>0})),
  readReactions(db,{company,agent,messages:thread.filter(isSaid).map(message=>message.id),deliveries,since:reactedSince}),
  ownMentions(db,{company,agent,messages:thread.filter(message=>message.mentions).map(message=>message.id)})]);
 const written=new Set(read.messages.flatMap(message=>reactions?.own.has(deliveryOf(message)??'')?[idOf(message)]:[]));
 // Nobody reacts to their own message, nor to one whose writer is not known yet: it may be their own.
 const said=own.size?withNames.map(message=>own.has(message.id)?{...message,mentions:message.mentions?.map((one,at)=>at===own.get(message.id)?{...one,own:true as const}:one)}:message):withNames;
 const messages=!reactions?said:said.map(message=>{
  const on=reactions.of.get(message.id); const mayReact=isSaid(message)&&(message.author==='agent'||!!message.author_name&&!written.has(message.id));
  return mayReact||on?{...message,reaction:{...(mayReact?{row:message.id}:{}),mine:on?.mine??null,agent:message.reaction?.agent??null,others:on?.others??[]}}:message;
 });
 const inPage=new Set(messages.map(message=>message.id));
 // A page before the newest is history: the writing line belongs to the chat's newest turn only. A Run the sender names
 // says whether it is still open and which message of theirs it ended without a reply to (#3250); without one (another
 // Member's page), a turn whose last stored message is not the Agent's and is under ten minutes old is taken as open.
 const rows=[...read.prefix,...read.messages]; const deliveredFrom=deliveredAt(rows,unansweredDelivery);
 // One before the page is judged with what was said between it and the page, which the page does not draw.
 const between=deliveredFrom>=0&&deliveredFrom<read.prefix.length?drawnBare(rows,deliveredFrom,read.prefix.length,true):[];
 const failedMessage=unansweredMessageId(rows,[...between,...messages],unansweredDelivery);
 return {state:'found',agent:row,session:opened.session,writer:writable.data===true,more:read.more,nextOffset:offset+read.rows,readAt,
  // A Turn the Engine closed with its stop line, or as failed, is over, though that line may be one it hides (#2082).
  // A Run that could not be read now says nothing: the chat itself does, as it does for another Member's page (#4214).
  writing:offset===0&&(heldRun&&heldRun.state!=='unreachable'?heldRun.state==='running':(openTurn(messages)||delegationOpen(read.messages))&&!isStopRow(read.messages.at(-1))&&!isFailedRow(read.messages.at(-1))&&!silentRow(read.messages.at(-1))),failedMessage,runEnd:runEndOf(heldRun,rows),
  record:{conversation:{id:row.id,agent_id:row.id,agent_name:row.name,face:row.id},messages,usage:null,pending:false,failed:false,working:null,canStop:false},
  reacted:reactions&&{at:reactions.at,older:[...reactions.of].filter(([id])=>!inPage.has(id))}};
}

/** The Team chat of an Agent the reader may see and the session it has now, never made, for one read of something in it: what
 * the reader may not see, and a chat that is not there, are `missing` alike. @param {Database} db */
async function heldChat(db:Database,{company,agent}:{company:string,agent:string}) {
 if(!isUuid(company)||!isUuid(agent)) return {state:'missing' as const};
 const target=await agentEngine(db,{company,agent});
 if(target.state==='failed') return {state:'notNow' as const};
 if(target.state!=='found') return {state:'missing' as const};
 const chat=await target.engine.botChat.held();
 if(chat.state!=='found'||!('session' in chat)) return {state:chat.state==='missing'?'missing' as const:'notNow' as const};
 return {state:'found' as const,target,session:chat.session};
}

// A message to several Agents, and the one notice their replies come back in (#5509), are drawn as one line for each, numbered from
// the message's own id (agentLines).
const holds=(id:number)=>(each:SessionMessage)=>{ const line=id-idOf(each); return line===0||line>0&&line<=mostLines&&(agentTurn(each,[each])?.length??0)>line; };

/** One message of the chat as the page draws it, by its number, however old (#5083), with who wrote it. `missing`: the chat holds no
 * such message, or it is none a Member may answer or react to. @param {Database} db */
async function saidMessage(db:Database,target:{engine:AgentEngine,agent:{agent:string,name:string}},{company,session,message:id}:{company:string,session:string,message:number}):Promise<{state:'found',message:PageMessage,delivery:string|null}|{state:'missing'|'notNow'}> {
 const {engine}=target; const agent=target.agent.agent;
 const [at,shown]=await Promise.all([engine.sessions.find(session,holds(id),{message:id,below:mostLines}),seenAgents(db,company)]);
 if(at.state!=='found') return {state:at.state==='missing'?'missing':'notNow'};
 if(!shown) return {state:'notNow'};
 const delivery=deliveryOf(at.message); const names=await writerNames(db,{company,agent,deliveries:delivery?[delivery]:[]});
 const inPage=(messages:SessionMessage[],before:SessionMessage[]=[],after:SessionMessage[]=[])=>drawn({messages,context:[...before,...messages,...after],from:before.length,newest:false,names,agentName:target.agent.name,agents:otherAgents(shown,agent),waits:new Map(),files:teamFiles(engine.profile)}).find(one=>one.id===id);
 let message=inPage([at.message]);
 if(!message||agentTurn(at.message,[at.message])?.[0].kind==='asked') {
  // One drawn from the messages round it, as a reply of a voice note alone, whose sound an earlier row holds, or a message to other
  // Agents, whom the tool's answer after it names (#5509).
  const read=await engine.botChat.read(session,{offset:Math.max(0,at.offset-24),limit:50});
  if(read.state!=='found') return {state:read.state==='missing'?'missing':'notNow'};
  message=inPage(read.messages,read.prefix,read.suffix);
 }
 return message&&isSaid(message)?{state:'found',message,delivery}:{state:'missing'};
}

/** A Member's reaction on a message of the chat, put, changed or taken off with null (#5083). It starts no Turn. The server checks the
 * act as a message is checked, an active Member, not a Viewer, on an Agent they may see, and reads in the Engine that the message is
 * in the chat and is not their own; the row it keeps is theirs alone, so two Members' never meet.
 * @param {Database} db */
export async function reactInTeamChat(db:Database,{company,agent,person,message,reaction}:{company:string,agent:string,person:string,message:number,reaction:Reaction|null}):Promise<{state:'kept'|'notFound'|'notAllowed'|'gone'|'own'|'failed'}> {
 const [chat,{data:writable,error}]=await Promise.all([heldChat(db,{company,agent}),db.rpc('conversation_can_write',{c:company})]);
 if(chat.state==='missing') return {state:'notFound'};
 if(error||chat.state!=='found') return {state:'failed'};
 if(writable!==true) return {state:'notAllowed'};
 let ofAgent=false;
 if(reaction) {
  const found=await saidMessage(db,chat.target,{company,session:chat.session,message});
  if(found.state!=='found') return {state:found.state==='missing'?'gone':'failed'};
  if(found.message.author==='person') {
   const read=found.delivery?await readReactions(db,{company,agent,messages:[],deliveries:[found.delivery]}):null;
   if(!read||!found.message.author_name) return {state:'failed'};
   if(read.own.has(found.delivery!)) return {state:'own'};
  }
  ofAgent=isAgentsOwn(found.message);
 }
 return {state:await keepReaction({company,agent,person,message,reaction,ofAgent})};
}

/** One Step of a reply in the Team chat opened (#4530): its arguments, its answer and the parts a person copies, with keys and
 * tokens left out (lib/step-detail.mjs), read from the Engine when the Step is pressed and kept nowhere, for anyone who may read
 * that chat. The reply is found by its number however old, and `step` is how many Steps the
 * page drew after it: counted from the end, it names the same call however far back the page's read and this one reached.
 * @param {Database} db @param {{company:string,agent:string,reply:number,step:number}} target */
export async function teamChatStep(db:Database,{company,agent,reply,step}:{company:string,agent:string,reply:number,step:number}):Promise<{state:'found',detail:StepDetail}|{state:'missing'|'notNow'}> {
 if(!Number.isSafeInteger(reply)||reply<0||!Number.isSafeInteger(step)||step<0) return {state:'missing'};
 const chat=await heldChat(db,{company,agent});
 if(chat.state!=='found') return {state:chat.state};
 const {engine}=chat.target; const own=(message:SessionMessage)=>idOf(message)===reply;
 const at=await engine.sessions.find(chat.session,own,{message:reply});
 if(at.state!=='found') return {state:at.state==='missing'?'missing':'notNow'};
 const read=await engine.botChat.read(chat.session,{offset:at.offset,limit:50});
 if(read.state!=='found') return {state:read.state==='missing'?'missing':'notNow'};
 const rows=[...read.prefix,...read.messages];
 const detail=replySteps(rows,rows.findIndex(own),{details:true,profile:engine.profile}).steps?.list.at(-1-step)?.detail;
 return detail?{state:'found',detail}:{state:'missing'};
}

/** One file an Agent's message in the Team chat hands over (#4445), or a Member's message carried (#4534), by its key under its message, for anyone who may read that
 * chat: read from the Engine each time and kept nowhere. The message is found again in the Bot Chat's session and drawn as the
 * page draws it, so a key opens exactly what the page offered, from the folder of the Agent that wrote it, and nothing of an
 * Agent the reader is not shown or of an `attachments/` folder, but for the file a Member's own message carried there. `notNow` is an Engine or a work sandbox that cannot be read
 * now, never a file that is gone.
 * @param {Database} db @param {{company:string,agent:string,file:string,look?:boolean}} target `look`: whether it is there and its size alone */
export async function readTeamChatFile(db:Database,{company,agent,file,look}:{company:string,agent:string,file:string,look?:boolean}):ReturnType<typeof readReplyFile> {
 const key=/^[fv](\d{1,15})-\d{1,2}$/.exec(file);
 if(!key) return {state:'missing'};
 const id=Number(key[1]);
 const chat=await heldChat(db,{company,agent});
 if(chat.state!=='found') return {state:chat.state};
 const {target}=chat; const {engine}=target;
 // A voice note (#4567) is the chat's own Agent's, found by the row that recorded it.
 const note=await readVoiceNote(engine,chat.session,file,{company,idOf,look});
 if(note) return note;
 const at=await engine.sessions.find(chat.session,holds(id),{message:id,below:mostLines});
 if(at.state!=='found') return {state:at.state==='missing'?'missing':'notNow'};
 const shown=await seenAgents(db,company);
 if(!shown) return {state:'notNow'};
 const inPage=(messages:SessionMessage[],before:SessionMessage[]=[],after:SessionMessage[]=[])=>{
  const files=teamFiles(engine.profile);
  // A file handed over beside a call is drawn under the reply that ends the Turn, however many calls later.
  if(messages.length===1&&madeCall(messages[0])) withEarlierFiles({},[{id:idOf(messages[0]),text:textOf(messages[0].content)}],files,'');
  drawn({messages,context:[...before,...messages,...after],from:before.length,newest:false,names:new Map(),agentName:target.agent.name,agents:otherAgents(shown,agent),waits:new Map(),files});
  return files.named.get(file);
 };
 let named=inPage([at.message]);
 if(!named) {
  // Not in the message alone: one drawn from the messages round it, as a clipped reply whose words are in the chat's own
  // record of them (lib/engine/bot-chat.mjs), or a message to an Agent the tool's answer names.
  const read=await engine.botChat.read(chat.session,{offset:Math.max(0,at.offset-24),limit:50});
  if(read.state!=='found') return {state:read.state==='missing'?'missing':'notNow'};
  named=inPage(read.messages,read.prefix,read.suffix);
 }
 if(!named) return {state:'missing'};
 if(named.attached) return servedFile(await engine.files.attached(named.path,{look}),look);
 const writer=named.profile===engine.profile?target:await targetOfProfile(db,company,shown,named.profile);
 if(writer.state!=='found') return {state:writer.state==='failed'?'notNow':'missing'};
 return readReplyFile(writer.engine,named.path,company,{look});
}
export type Shown=NonNullable<Awaited<ReturnType<typeof seenAgents>>>;
// The other Agents the reader is shown, by profile.
export const otherAgents=(shown:Shown,agent:string):Agents=>new Map(shown.flatMap(one=>typeof one.profile==='string'&&one.agent!==agent?[[one.profile,{id:one.agent,name:one.name}] as const]:[]));
/** An Agent the reader is shown, by its profile, with its Engine (agentEngine). */
const targetOfProfile=(db:Database,company:string,shown:Shown,profile:string)=>agentEngine(db,{company,agent:shown.find(each=>each.profile===profile)?.agent});

/** The Agent's team chat made if it is missing (#1029): a Routine's switch turned on needs it, because the Engine
 * delivers a result only into a Bot Chat the profile has. Answers `found` once the chat is there.
 * @param {Database} db @param {{company:string,agent:string}} target */
export async function openTeamChat(db:Database,{company,agent}:{company:string,agent:string}):Promise<'found'|'missing'|'refused'|'unreachable'|'failed'> {
 const target=await agentEngine(db,{company,agent});
 if(target.state==='noEngine') return 'unreachable';
 if(target.state!=='found') return target.state==='failed'?'failed':'missing';
 const {state}=await openChat(target.engine,{company,name:target.agent.name});
 return state==='found'||state==='missing'||state==='refused'||state==='unreachable'?state:'failed';
}

/** One person's message as one Run in the chat. The server checks the send as a Conversation's is: an active Member, not a
 * Viewer, on an Agent they may see. `via` is the Outside assistant that sent it (#2137), named after the Member in the head.
 * `files` (#2084) are put on the Engine first, each answering the `@file:` line the Run's words open with, and copied into the
 * Agent's work folder, whose path the words end with (#3255); one the Engine or the work folder did not take stops the send
 * (`filesRefused`), and nothing of them is kept here.
 * The Engine's Run is what carries it, under the sender's name and the send key, so the
 * same send replays the same Run. Nothing of the words is kept here. A try with files that lost what an earlier one staged,
 * whose key the Engine refuses for other words, is `unresolved`: the message may be in the chat already (lib/team-chat-sends.mjs).
 * Only those lines name a file to the Engine: a reference typed in the words is words (`asWords`, lib/reference-text.mjs).
 * `refs`: the `@file:` lines the stored message names its files by, told by the try that put them on the Engine.
 * @param {Database} db @param {{company:string,agent:string,person:string,message:string,sendKey:string,via?:string}} send
 * `pressed` (#4565): the page whose button the Member pressed, whose words these are; the marker line says so to the Agent.
 * `answers` (#5083): the number of the message it answers. Who wrote that one and what it says are read in the chat here, never
 * taken from the page, and one the chat no longer holds is `answeredGone`. The reactions put on the Agent's messages since the last
 * message go with it, in one line (lib/team-chat-marks.mjs).
 * `mentions` (#5084): the Members it mentions, by id. Each must be a Member who may read this chat now, whose "@name" the words hold,
 * else nothing goes (`mentionGone`). `carry` (#5173): a board every reader of the chat may see, and Tasks and nodes of such boards.
 * The Agent is told their names in one line, and they are told once the message is in the chat.
 * @returns {Promise<{state:'started',run:string,refs?:string[],engine:any}|{state:'notFound'|'notAllowed'|'failed'|'filesRefused'|'unresolved'|'answeredGone'|'mentionGone'}>} */
export async function sendTeamChat(db:Database,{company,agent,person,message,sendKey,via,pressed,answers,mentions=[],files=[],carry=[]}:{company:string,agent:string,person:string,message:string,sendKey:string,via?:string,pressed?:string,answers?:number,mentions?:string[],files?:{name:string,type:string,body:Uint8Array}[],carry?:readonly CarriedRef[]}):Promise<{state:'started',run:string,refs?:string[],engine:AgentEngine}|{state:'refused',error:string,status:number}|{state:'notFound'|'notAllowed'|'failed'|'filesRefused'|'unresolved'|'answeredGone'|'mentionGone'}> {
 if(!isUuid(company)||!isUuid(agent)) return {state:'notFound'};
 const target=await agentEngine(db,{company,agent});
 if(target.state==='invalid'||target.state==='missing') return {state:'notFound'};
 if(target.state!=='found') return {state:'failed'};
 const {data:writable,error}=await db.rpc('conversation_can_write',{c:company});
 if(error) return {state:'failed'};
 if(writable!==true) return {state:'notAllowed'};
 const [{data:me},readers]=await Promise.all([db.from('people').select('name').eq('id',person).maybeSingle<{name:string}>(),mentions.length?teamChatReaders(db,{company,agent}):[]]);
 if(!readers) return {state:'failed'};
 const named:Mentioned[]|null=mentionedIn(readers,{message,people:mentions});
 if(!named) return {state:'mentionGone'};
 const carried=await carriedFor(db,{company,person,agent,refs:carry});
 if(carried.state!=='ok') return carried;
 // An Administrator's message is marked before it is sent, so the turn it starts finds its right (#4607). A press never is: its
 // words are an Agent's (ADR 0086).
 const [opened,models]=await Promise.all([openChat(target.engine,{company,name:target.agent.name}),pressed?async()=>{}:markTeamChatMessage(db,{engine:target.engine,company,person,agent,sendKey})]);
 if(opened.state!=='found') return {state:'failed'};
 let to:Answered|null=null;
 if(answers!==undefined) {
  const found=await saidMessage(db,target,{company,session:opened.session,message:answers});
  if(found.state!=='found') { void models(); return {state:found.state==='missing'?'answeredGone':'failed'}; }
  to=answered(found.message);
 }
 // Beside words near the length the Engine takes with their author (lib/team-chat-writer.mjs) they wait for the next message.
 const told=withCarried(withMarks(message,{to:null,mentions:named,told:[]}),carried.carries).length>wordsWithTold?[]:await toldReactions(db,target,{company,session:opened.session,key:sendKey});
 const untold=()=>giveReactionsBack({company,agent,key:sendKey});
 await target.engine.teamChat.beforeMessage({agent,company});
 // A send tried again with its key sends the same Run, its files staged once (lib/team-chat-sends.mjs).
 let kept:string[]|undefined; let without=false;
 const sent=await sendOnce({key:`${agent}:${person}:${sendKey}`,files,
  attach:files=>target.engine.teamChat.attach({session:opened.session,files}),
  start:async({refs,paths})=>{
   if(refs.length) kept=refs;
   const carry=(all:readonly Told[])=>{ const input=`${refs.length?`${refs.join('\n')}\n\n`:''}${asWords(withWorkCopies(`${teamChatHead(me?.name,via)}${pressed?`${pressMark(pressed)}\n`:''}${withCarried(withMarks(message,{to,mentions:named,told:all}),carried.carries)}`,paths))}`;
    return target.engine.botChat.send({session:opened.session,input,idempotencyKey:`team-chat:${sendKey}`,author:pressed?undefined:teamChatAuthor({person,sendKey,input})}); };
   let run=await carry(told);
   // An earlier try whose answer was lost went before these reactions were put: asked as it went, the key answers its Run, and
   // they wait for the next message.
   if(told.length&&typeof run!=='string'&&run?.state==='keyConflict') { run=await carry([]); without=typeof run==='string'; }
   // The key carried a message already, told of other reactions or under a name changed since: this one may be it.
   return !files.length&&typeof run!=='string'&&run?.state==='keyConflict'?{state:'unknown'}:run;
  }}).catch(async error=>{ await untold(); throw error; }).finally(()=>{ void models(); });
 if(without||sent.state!=='started'&&sent.state!=='unresolved') await untold();
 // Told on their browsers when it is answered (#5081), and the Members it mentions of it (#5084).
 if(sent.state==='started') await followTeamRun({run:sent.run,company,agent,profile:target.engine.profile,person,mentions});
 return sent.state==='started'?{state:'started',run:sent.run,...(kept?{refs:kept}:{}),engine:target.engine}:{state:sent.state};
}
const sendOnce=teamChatSender();
// Twenty reactions, each with its name and its message's first words, stay under the 5,000 characters this leaves.
const wordsWithTold=11000;

/** What the message about to go tells the Agent of the reactions on its own messages (#5083): each message's reactions by which, with
 * who put them, and its first words as the chat says them now. One whose message the chat no longer holds is left out.
 * @param {Database} db */
async function toldReactions(db:Database,target:{engine:AgentEngine,agent:{agent:string,name:string}},{company,session,key}:{company:string,session:string,key:string}):Promise<Told[]> {
 const taken=await takeReactions({company,agent:target.agent.agent,key});
 const quotes=new Map(await Promise.all([...new Set(taken.map(one=>one.message))].map(async message=>[message,await saidMessage(db,target,{company,session,message}).catch(()=>({state:'notNow' as const}))] as const)));
 const told=new Map<string,Told>();
 for(const {message,reaction,name} of taken) {
  const found=quotes.get(message)!; if(found.state==='missing') continue;
  const same=told.get(`${message}:${reaction}`);
  if(same) same.names.push(name); else told.set(`${message}:${reaction}`,{message,reaction,names:[name],quote:found.state==='found'?saidIn(found.message):''});
 }
 return [...told.values()];
}

// The record of who stopped a Turn or answered its prompt, by the server's own client (lib/team-chat-kept.mjs).
const keeper=()=>createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});

/** A Member stops the Turn running in an Agent's Team chat (#2082, ADR 0041 items 5 and 7). The server checks the act as a
 * message is checked: an active Member, not a Viewer, on an Agent they may see. The stop is the Engine's own `session.interrupt`
 * through the watch this process holds on the chat, with the Turn's execution generation (never the Run's stop, which cannot
 * end a Bot Chat's Turn); the Member's name is then kept against that generation, so every Member's chat draws who stopped it.
 * `over`: the Turn had ended already. `none`: no Turn is open as the watch knows it. `unreachable`: the Engine cannot be asked.
 * `declined`: the place read here was read while the watch's own latest read was, and is another, so which chat is the Agent's
 * is not settled: nothing is sent to a chat the Agent may have left (#3156), and the person presses Stop again.
 * @param {Database} db @param {{company:string,agent:string,person:string}} stop
 * @returns {Promise<{state:'stopped'|'over'|'none'|'declined'|'notFound'|'notAllowed'|'unreachable'|'failed'}>} */
export async function stopTeamChat(db:Database,{company,agent,person}:{company:string,agent:string,person:string}):Promise<{state:'stopped'|'over'|'none'|'declined'|'notFound'|'notAllowed'|'unreachable'|'failed'}> {
 if(!isUuid(company)||!isUuid(agent)) return {state:'notFound'};
 const target=await agentEngine(db,{company,agent});
 if(target.state==='invalid'||target.state==='missing'||target.state==='profileMissing') return {state:'notFound'};
 if(target.state!=='found') return {state:'unreachable'};
 const {data:writable,error}=await db.rpc('conversation_can_write',{c:company});
 if(error) return {state:'failed'};
 if(writable!==true) return {state:'notAllowed'};
 const stopped=await target.engine.teamChat.stop(agent);
 const keep=(turn:{generation:number,session:string|null,at?:number})=>keptByServer(keeper(),'write_team_chat_stop',()=>({c:company,agent,person,generation:turn.generation,session:turn.session??'',ago:turn.at===undefined?null:`${((performance.now()-turn.at)/1000).toFixed(3)} seconds`}));
 if(stopped.state!=='stopped') {
  // A Stop whose connection dropped as it went out may have been taken (#5807): the Member is told it could not be sent, and
  // named once the watch, attached again, knows that the Turn was theirs to have stopped, at the moment the Stop was sent
  // and not at this late write's, which may be nearer to another stopped Turn's line (#5828).
  if('later' in stopped) void stopped.later.then(turn=>turn?keep(turn):undefined).catch(()=>{});
  return {state:stopped.state};
 }
 // The stop stood; a name that could not be kept leaves the Engine's line as it is, with no name beside it. The write is
 // tried again a few times, since it is the one record of who stopped. Only the server writes it (the service role, as the
 // browser's routes hold it): the Member was checked above, and no signed-in caller can write a name beside a Turn.
 // It is kept with the session the Engine stopped it in (#3122), so only that session's page names it.
 await keep(stopped);
 return {state:'stopped'};
}

// The choices a Team chat's Permission request offers (#2083). "Always allow" stays in a private Conversation for now: there it
// is kept under the Agent's hold with the record of who allowed it, which is a Conversation's (lib/conversation-steer.ts).
// shortcut: no Always allow in a Team chat; upgrade when the record of who allowed a rule can name a Team chat.
export const teamChatChoices:readonly PermissionChoice[]=['once','session','deny'];

/** A part of a question's answer as the card sends it: a pick by its place among the choices drawn, several, or the words. */
export type TeamChatGiven={choice:number|number[]}|{text:string}|{skip:true};

/** A Member answers the question or the Permission request the Agent's Team chat Turn waits on (#2083, ADR 0041 items 6 and 7).
 * The server checks the act as a message is checked: an active Member, not a Viewer, on an Agent they may see; a choice is one
 * the request offered and the Member's Role may send. The prompt is named by the Engine's id and read from the watch this
 * process holds on the chat, and a pick names a choice by its place among those the card draws, as a private Conversation's.
 * The answer is the session's own reply method through the watch; the first settles it, and the Member's name is then kept
 * against the prompt's id, so every Member's card says who answered. `taken`: another answer settled it first, with who
 * answered when it was answered here; `gone`: the Turn no longer waits on it. `declined`: the place read here was read while
 * the watch's own latest read was, and is another, so which chat is the Agent's is not settled: nothing is sent to a chat
 * the Agent may have left (#3156), and the person answers again.
 * @param {Database} db
 * @returns {Promise<{state:'answered',answer?:string|string[],choice?:PermissionChoice,name:string|null}|{state:'taken',name:string|null}|{state:'gone'|'declined'|'notFound'|'notAllowed'|'buildNotAllowed'|'invalid'|'unreachable'|'failed'}>} */
export async function answerTeamChat(db:Database,{company,agent,person,prompt,given,choice}:{company:string,agent:string,person:string,prompt:string,given?:TeamChatGiven,choice?:PermissionChoice}):Promise<{state:'answered',answer?:string|string[],choice?:PermissionChoice,name:string|null}|{state:'taken',name:string|null}|{state:'gone'|'declined'|'notFound'|'notAllowed'|'buildNotAllowed'|'invalid'|'unreachable'|'failed'}> {
 if(!isUuid(company)||!isUuid(agent)) return {state:'notFound'};
 const target=await agentEngine(db,{company,agent});
 if(target.state==='invalid'||target.state==='missing'||target.state==='profileMissing') return {state:'notFound'};
 if(target.state!=='found') return {state:'unreachable'};
 const {data:writable,error}=await db.rpc('conversation_can_write',{c:company});
 if(error) return {state:'failed'};
 if(writable!==true) return {state:'notAllowed'};
 // A build an Agent asks for is allowed once, by an Administrator by their Role now (#5027), read on the request as the watch holds it.
 let build:{description:string,command:string}|undefined, administrator=false;
 const mayAnswer=(ask:{kind:string,description?:string,command?:string})=>{
  if(choice===undefined||!isBuild(ask)) return true;
  build={description:ask.description??'',command:ask.command??''};
  return choicesFor(ask,[choice],administrator).length>0;
 };
 if(choice!==undefined) {
  const [{data:may},{data:owner}]=await Promise.all([db.rpc('permission_choices',{c:company}),db.rpc('is_company_owner',{c:company})]);
  administrator=owner===true;
  if(!teamChatChoices.includes(choice)||!((may as PermissionChoice[]|null)??[]).includes(choice)) return {state:'notAllowed'};
 }
 // The Agent's place read here was read while the watch's own latest read was, and is another: which chat is the Agent's is
 // not settled, so the answer is declined rather than sent to a chat the Agent may have left (#3156). The live route's next
 // check moves the watch, and the person answers again.
 if(target.engine.teamChat.unsettled(agent)) return {state:'declined'};
 // The words of a pick are the ones the card drew, read from what this process holds of the prompt, never from the page.
 let answer:string|string[]|undefined;
 if(given!==undefined) {
  const ask=target.engine.teamChat.asked(agent,prompt);
  const card=ask?liveAskingOf('',ask,[]):null;
  // A question already answered here is told taken, with who answered; one this process never held, or no longer waits, gone.
  if(!ask) { const answered=target.engine.teamChat.answered(agent,prompt); return answered?{state:'taken',name:answered.name}:{state:'gone'}; }
  // "Not now" on a box for a person's press (#4561, #4563): whoever may write in the chat may let the Turn go on without it.
  if(ask.kind==='box') {
   if(!('skip' in given)) return {state:'invalid'};
   const left=await target.engine.teamChat.answer(agent,{prompt,leave:true,by:async()=>null});
   return left.state==='answered'?{state:'answered',name:null}:left;
  }
  if(card?.kind!=='question'||'skip' in given) return {state:'invalid'};
  if('text' in given) answer=card.multiple?[given.text]:given.text;
  else if(typeof given.choice==='number') answer=card.choices[given.choice];
  else if(card.multiple&&new Set(given.choice).size===given.choice.length) { const picked=given.choice.map(index=>card.choices[index]); answer=picked.some(pick=>pick===undefined)?undefined:picked; }
  if(answer===undefined||typeof answer==='string'&&!answer.trim()) return {state:'invalid'};
  // The words answer inside the Turn: one an Administrator's message began on the main Agent keeps no right after another's.
  if(!await teamChatWordsJoin(db,{engine:target.engine,company,person})) return {state:'unreachable'};
 }
 
 const answered=await target.engine.teamChat.answer(agent,{prompt,...(answer!==undefined?{answer}:{}),...(choice!==undefined?{choice,may:mayAnswer}:{}),by:async(session:string|null)=>{
  // The answer stood; the name is kept against the prompt's id and read back through that row, the one record of who answered.
  // Only the server writes it (the service role): the Member was checked above, and no signed-in caller can write a name beside
  // a prompt. A name that could not be kept leaves the card with none.
  // It is kept with the session the Engine took it in (#3122), and read back from that session.
  await keptByServer(keeper(),'write_team_chat_answer',()=>({c:company,agent,person,prompt,session:session??''}));
  const {data}=await db.rpc('team_chat_answers_of',{c:company,agent,prompts:[prompt],session:session??''});
  const row=Array.isArray(data)?(data as {name:unknown}[])[0]:undefined;
  return typeof row?.name==='string'&&row.name?row.name:null;
 }});
 if(answered.state==='answered'&&build) await logBuildPress({company,agent,person,allowed:choice==='once',asked:build,teller:null});
 if(answered.state==='unreachable'&&build) buildPressUnread({company,agent,allowed:choice==='once'});
 if(answered.state==='notAllowed') return {state:'buildNotAllowed'};
 if(answered.state==='answered') return {state:'answered',...(answer!==undefined?{answer}:{}),...(choice!==undefined?{choice}:{}),name:answered.name};
 return answered;
}

/** The writer's row for the Run just started, written once the Engine answers its delivery id. A Run queued behind another
 * turn has it only when its turn starts, so this waits for it, and stops when the Run ends or the wait does (fifty minutes:
 * the turn before it may wait on a Member's answer, and the sender's own session, which writes the row, lasts an hour, #4214): a message
 * whose row is not written shows as a Member's, with no name. Rejects with the database's own error when it refused the
 * write until the wait ended.
 * @param {Database} db @param {{runs:{read:(run:string)=>Promise<{state:string,delivery?:string}>}}} engine
 * @param {{company:string,agent:string,run:string,waitMs?:number}} held */
export async function recordTeamChatWriter(db:Database,engine:{runs:{read:(run:string)=>Promise<{state:string,delivery?:string}>}},{company,agent,run,waitMs=50*60*1000}:{company:string,agent:string,run:string,waitMs?:number}) {
 const end=Date.now()+waitMs;
 // A Run admitted at once answers its delivery in the first read; one queued behind another turn answers it when its turn
 // starts, so the wait falls back to a slower check rather than asking the Engine twice a second for minutes. A read that
 // could not reach the Engine proves nothing and is tried again until the deadline; only a Run that ended without a
 // delivery is let go. Once the delivery is known, a write the database refused is tried again just the same: the row is
 // the same and its insert is idempotent.
 let delivery=null;
 for(let attempt=0;;attempt++) {
  if(!delivery) {
   const held=await engine.runs.read(run);
   if(typeof held.delivery==='string') delivery=held.delivery;
   else if((held.state!=='running'&&held.state!=='unreachable')||Date.now()>end) return;
  }
  if(delivery) {
   const {error}=await db.rpc('write_team_chat_writer',{c:company,agent,delivery});
   if(!error) return;
   // A write the database kept refusing is told to the caller, which says it in one server line; a Run that simply ended
   // without a delivery is no failure and returns above.
   if(Date.now()>end) throw new Error(`write_team_chat_writer: ${error.message||'refused'}`);
  }
  await new Promise(resolve=>setTimeout(resolve,attempt<20?500:attempt<80?5000:15000));
 }
}

/** The reader saw the chat (#1028): the mounted page read its newest messages while it was shown (app/api/team-chat GET),
 * never a server draw, which a prefetch of the sidebar's link also makes, and never a read that failed. The open says
 * they saw up to when that read began (`readAt`), so a message that arrived during it stays new. An open that cannot be
 * written leaves the mark. @param {Database} db */
export async function sawTeamChat(db:Database,{company,agent,readAt}:{company:string,agent:string,readAt:string}) {
 await db.rpc('open_team_chat',{c:company,agent,seen:readAt}).then(()=>{},()=>{});
}

/** The reader's team chats that hold something new (#1028): each Agent whose chat's last message is newer than when the
 * reader last opened it, with that message's time. The time is read from the Engine with the sidebar's own session-list
 * reads (lib/conversation-list.ts); gtmworks keeps only when each Member opened each chat. Null when either read failed,
 * so the sidebar keeps the marks it shows. @param {Database} db @param {string} company */
export async function teamChatMarks(db:Database,company:string):Promise<Record<string,string>|null> {
 if(!isUuid(company)) return null;
 // When the reader opened each team chat comes with the Company's page reads when a page asked them (#3672).
 const [chats,opens]=await Promise.all([teamChatTimes(db,company).catch(()=>null),companyPageReads(db,company).then(async(given):Promise<{data:unknown,error:unknown}>=>given?{data:given.team_opened,error:null}:await db.rpc('team_chat_opened',{c:company}))]);
 if(!chats||opens.error||!Array.isArray(opens.data)) return null;
 const opened=new Map((opens.data as {agent:unknown,opened_at:unknown}[]).flatMap(row=>typeof row?.agent==='string'&&typeof row?.opened_at==='string'?[[row.agent,row.opened_at] as [string,string]]:[]));
 return teamChatNews({chats,opened});
}
