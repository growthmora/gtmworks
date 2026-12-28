import 'server-only';
import { createHash } from 'node:crypto';
import type { supabase } from './supabase';
import { type ChangedFile, type ConversationMessage, type MadeAgent, type MessageFile, type Thought } from './conversations';
import type { SessionMessage, SessionUsage } from './engine.mjs';
import { agentEngine, companyEngine, heldSession, stopMarked, profileGone, seenAgents, stepsBetween, thoughtTime } from './engine/handle.mjs';
import { logActionFailure } from './diagnostics.mjs';
import { fileTagName } from './media-tags.mjs';
import { ownReplyFile } from './reply-files.mjs';
import { earlierFiles, filesNamed, heldFiles, withSandboxState, type NamedFile } from './reply-message-files';
import type { BoardCarried } from './carried-boards.mjs';
import { messageParts, sentFiles, textOf, type Reader } from './conversation-messages/parts';
import { importedSources } from './foreign-log.mjs';
import { openingFor } from './lead-opening.mjs';
import { namedMessages, type PageMessage } from './conversation-steps';
import { permissionAsked, questionTool, questionsAt, type AskedQuestion } from './conversation-questions';
import { answerDrawn, answerFiles, answerRow, withAnswerFiles } from './conversation-messages/answers';
import { agentWords, isCutRow, isFailedRow, isStopRow, limitOf, stoppedTurn } from './stopped-turn';
import { voiceNotes, withVoiceNotes } from './reply-voice-notes.mjs';
import { agentReaction, rowReactions } from './message-reactions.mjs';
import { linkedChatsOf, linkedTeamChats } from './conversation-links.mjs';
import { commandInvocationText } from './skill-invocation.mjs';
import { leftWork, silentRow } from './silent-turn';
import type { FileChange } from './file-changes.mjs';
import { changedFiles, compactedMessage, delegationRow, subagentCards } from './turn-cards.mjs';
import { isKanbanNotice, kanbanNotices, taskTitle, wantsTitle } from './kanban-notice.mjs';
import { conversationWriters } from './conversation-writers.mjs';
import { engineNote } from './engine-notes.mjs';
import { queuedRow, stillQueued } from './queued-rows.mjs';
import { agentRowSummary, carriedId, carriedSummary, liveRows, standsFor, summaryAlone, summaryIn } from './compaction-carrier.mjs';

export type Database=Awaited<ReturnType<typeof supabase>>;
export type Found={id:string,agent_id:string|null,agent_name:string,hermes_session_id?:string|null,lead_opening?:boolean,person_id?:string,created_at?:string};
type ConversationMessagesPage={state:'found',messages:ConversationMessage[],nextOffset:number,hasMore:boolean}|{state:'none'|'notSeen'|'missing'|'agentMissing'|'refused'|'unreachable'|'older'};
/** @param {SessionMessage} [message] */
function atOf(message?:SessionMessage) {
 const seconds=Number(message?.timestamp);
 return Number.isFinite(seconds)?new Date(seconds*1000).toISOString():new Date(0).toISOString();
}
/** A message's own key, short enough for the record's numeric id and stable across pages and refreshes: the Engine's own
 * uid or id, else the message itself (the wire fake keeps no id), so the same message is the same row on every read. */
export function idOf(message:SessionMessage) {
 const key=message?.message_uid??message?.id??`${message?.role}:${Number(message?.timestamp)||0}:${textOf(message?.content)}:${JSON.stringify(message?.tool_calls??message?.tool_call_id??message?.display_kind??'')}`;
 return Number.parseInt(createHash('sha1').update(String(key)).digest('hex').slice(0,10),16);
}
// The Engine's own notes start no turn (lib/engine-notes.mjs): what the Engine does after the one a turn its restart cut is run
// again with (auto_continue, #1486) is the cut turn's, drawn under the person's message, which a Try again asks again; a model or
// a personality switched in the middle of a Turn (#4477) leaves it the same Turn.
// A person's words steered into a running Turn (#1499): the Engine keeps them as a row of their own after the Step they
// landed after (`display_kind: steer`, docs/engine-probes/conversation-socket.md line 2.3), and the Turn answers them. It
// starts the turn its answer is drawn under, so the Steps before it stay above it, where they were made.
const steerRow=(message?:SessionMessage)=>message?.role==='user'&&message.display_kind==='steer';
const startsTurn=(message?:SessionMessage)=>message?.role==='user'&&!engineNote(message)&&(message.display_kind!=='hidden'||summaryAlone(message));
// An assistant message that made a call is no reply, even when it carries narrative words: the Engine marks it
// finish_reason tool_calls, and the turn's reply comes after its results.
const toolTurn=(message?:SessionMessage)=>message?.role==='assistant'&&(message.finish_reason==='tool_calls'||(Array.isArray(message.tool_calls)&&message.tool_calls.length>0&&message.finish_reason!=='stop'));
const replyText=(message:SessionMessage|undefined,{profile,images,held}:Reader)=>messageParts(message,profile,images,held).body;
/** Of the files these messages' replies name alone beside a full path (#4445), those their folder holds now. */
export const heldBeside=(messages:SessionMessage[],engine:{profile:string,files:Parameters<typeof heldFiles>[1]},company:string)=>
 heldFiles(messages.flatMap(message=>message?.role==='assistant'?messageParts(message,engine.profile).beside:[]),engine.files,{profile:engine.profile,company});
// Every part of a turn's words in order (#1477): what the Agent wrote beside its steps, then its reply, for "Copy full
// response". Read from the session with the turn, never kept; carried only when they say more than the reply's own
// `body`: several parts, or words beside a step before a reply that is a file alone.
const replyParts=(turn:SessionMessage[],body:string,reader:Reader)=>{
 const parts=turn.filter(agentWords).map(message=>replyText(message,reader)).filter(text=>text.trim());
 return parts.length>1||(parts.length===1&&parts[0]!==body)?{parts}:{};
};
// The model's reasoning the Engine kept with an Agent's message (#1487), as Hermes Desktop's chat reads it from the same
// rows (chat-messages/hydration.ts): the Engine's display copy when it made one, else the reasoning, else its provider's
// form, else the readable parts of its structured details (their summaries, texts and thinking, never a signature or
// opaque data). Empty when the Engine kept none.
const readableKinds:Record<string,string>={'reasoning.summary':'summary','reasoning.text':'text'};
function detailsText(details:unknown):string {
 let blocks=details;
 if(typeof blocks==='string') {
  const trimmed=blocks.trim();
  if(!trimmed.startsWith('[')&&!trimmed.startsWith('{')) return trimmed;
  try { blocks=JSON.parse(trimmed); } catch { return ''; }
 }
 const said:string[]=[];
 const walk=(node:unknown)=>{
  if(Array.isArray(node)) { node.forEach(walk); return; }
  if(!node||typeof node!=='object') return;
  const record=node as Record<string,unknown>;
  const field=typeof record.type==='string'?readableKinds[record.type]:undefined;
  const text=field?record[field]:record.thinking;
  if(typeof text==='string'&&text.trim()&&!said.includes(text.trim())) said.push(text.trim());
  for(const [key,value] of Object.entries(record)) if(!['signature','projection','data','type'].includes(key)&&value&&typeof value==='object') walk(value);
 };
 walk(blocks);
 return said.join('\n\n');
}
const reasoningOf=(message:SessionMessage)=>{
 if(message.role!=='assistant'||message.display_kind==='hidden') return '';
 const shown=message.display_reasoning;
 if(typeof shown==='string') return shown.trim();
 const text=[message.reasoning,message.reasoning_content].find(each=>typeof each==='string'&&each.trim());
 return typeof text==='string'?text.trim():detailsText(message.reasoning_details);
};
// A Turn's thinking: what it reasoned before each of its model calls, in order, and how long it thought when the socket
// holder still knows (`thoughtMsOf`, by how the person's message the Turn answered is known). None when it kept none.
type ThoughtMsOf=(message:Named)=>number|null;
const thoughtOf=(turn:SessionMessage[],thoughtMsOf:ThoughtMsOf):{thought?:Thought}=>{
 const text=turn.map(reasoningOf).filter(Boolean).join('\n\n');
 if(!text) return {};
 const named=namedOf(turn[0]); const ms=named.row===undefined?null:thoughtMsOf(named);
 return {thought:{text,...(ms!==null?{ms}:{})}};
};
// The Run that submitted a person's message (#980): the Engine stamps each API Run's input row with its own id
// (`display_metadata.submission_id`, docs/engine-probes/conversation-read.md), which the page uses to hide a retry's own
// copy of the message it already shows. Null for a row the Engine did not stamp.
// A message the socket forwarded to the session's owner while the gateway ran a Turn of its own there (a Kanban wake,
// #2882) is stamped with the id the forward gave it (tui_gateway/owner_forward.py: "desktop-forward-<hex>"): the socket's
// own send, no Run, so it is matched as a socket send's row is, by its row and its words, and drawn once.
const forwarded=/^desktop-forward-/;
/** @param {SessionMessage} [message] */
const runOf=(message?:SessionMessage)=>{
 const meta=message?.display_metadata;
 const id=meta&&typeof meta==='object'&&'submission_id' in meta?(meta as {submission_id?:unknown}).submission_id:undefined;
 return typeof id==='string'&&id&&!forwarded.test(id)? id:null;
};
// The Engine's own row number of a person's message no Run stamped: a Turn on the Engine's socket (#1473) names the row it
// wrote (prompt.submit's user_row_id), which the page uses as it uses a Run's stamp. Null when the row has none.
const rowOf=(message?:SessionMessage)=>{
 const id=(message as {id?:unknown}|undefined)?.id;
 return typeof id==='number'&&Number.isSafeInteger(id)&&id>0?id:null;
};
// The message's own uid, which stays its own when the Engine writes the session's rows again and its row number does not (#4477).
const uidOf=(message?:SessionMessage)=>{ const uid=(message as {message_uid?:unknown}|undefined)?.message_uid; return typeof uid==='string'&&uid?uid:undefined; };
// How a person's message is known (lib/conversation-same-message.mjs): its row, its uid, and the uids of the messages it stands for,
// when the Engine wrote it again after a compaction (#5220). Nothing for a row with no number.
type Named={row?:number,uid?:string,standsFor?:string[]};
const namedOf=(message?:SessionMessage):Named=>{
 const row=rowOf(message); if(row===null) return {};
 const uid=uidOf(message); const others=uid?standsFor(message):[];
 return {row,...(uid?{uid}:{}),...(others.length?{standsFor:others}:{})};
};
// The reactions on a message as the Engine keeps them on its row (#1492, lib/message-reactions.mjs). An Agent's reply
// carries its row, which its person reacts to, and what is on it; a person's message carries only the Agent's own
// reaction: a person does not react to their own words (design-reference-conversation/NOTES.md, "The row under a message").
const reactionOn=(message:SessionMessage|undefined,whose:'reply'|'person'):{reaction?:ConversationMessage['reaction']}=>{
 if(whose==='person') return agentReaction(message?.display_metadata);
 const held=rowReactions(message?.display_metadata);
 // An Agent reacts only to the person's message (design-reference-conversation/NOTES.md, "Reactions"): under a reply
 // only the person's own is drawn.
 const row=rowOf(message);
 return row===null&&!held?.mine?{}:{reaction:{...(row!==null?{row}:{}),mine:held?.mine??null,agent:null}};
};
// Whether an Agent's message is a reply a person reads: words, or a file it names.
const hasReply=(message:SessionMessage|undefined,profile:string,images?:ReadonlySet<string>)=>{ const {body,paths}=messageParts(message,profile,images); return !!body.trim()||paths.length>0; };
// The row of a reply a person reads and may react to (#1492): an Agent's message with words or a file, on the Engine's row
// `row`. A person's own message, a tool call or a step is no such row, though the Engine would keep a reaction on it.
export const isReplyRow=(message:SessionMessage|undefined,row:number,profile:string)=>message?.role==='assistant'&&rowOf(message)===row&&!toolTurn(message)&&hasReply(message,profile);
// A Conversation's file (#880) is told by the message it is in and its place there: `i<message>-<n>` a person's n-th
// image, `f<message>-<n>` the n-th file the Agent's reply names. The address names no path; each read finds the message
// again in the Engine's session and reads the file from there.
// `c<tool row>-<n>` the n-th file one of a Turn's file tools changed (#1488), by the diff the Engine kept on that row.
// `v<tool row>-<n>` a voice note the Turn left (#4567), by the row that recorded it (lib/reply-voice-notes.mjs).
// `a<tool row>-<n>` the n-th image that went with the answers to a question (#5400), by the row that holds them.
export const fileKey=/^([ifcva])(\d{1,15})-(\d{1,2})$/;
type NamedChange=ChangedFile&{work?:true,changes?:FileChange[]};
/** The files a message carries: a person's images, files and links, or those an Agent's reply names (filesNamed).
 * @param {SessionMessage} message @param {number} id @param {Reader} reader */
function namedFiles(message:SessionMessage,id:number,reader:Reader):{files:NamedFile[],missed:string[],via?:string,pressed?:string,carries?:BoardCarried[]} {
 const {paths,beside,images:shown,refs,copies=[],via,pressed,carries}=messageParts(message,reader.profile,reader.images,reader.held);
 const files:NamedFile[]=sentFiles({images:shown,refs,copies},n=>`i${id}-${n}`);
 const named=filesNamed(id,{paths,beside},reader);
 return {files:[...files,...named.files],missed:named.missed,...(via?{via}:{}),...(pressed?{pressed}:{}),...(carries?{carries}:{})};
}
// The cards a Turn leaves under its reply (#1488, lib/turn-cards.mjs), read from its rows `from` to `to`: the sub-agents
// it handed work to, each as the session says it is now (working only on the session's newest page, whose read reaches
// its newest row), and the files it changed. A changed file is named inside its
// Agent's own folder, and opens as a file its reply names does when it is one of that Agent's own (ownReplyFile); any
// other is named alone and does not open.
function turnCards(all:SessionMessage[],from:number,to:number,profile:string,newest:boolean,details:Details):{subagents?:ConversationMessage['subagents'],changed?:NamedChange[]} {
 const rows=all.slice(from,to+1);
 const subagents=subagentCards(rows,all,newest);
 const changed=changedFiles(rows).map((file,at):NamedChange=>{
  const own=ownReplyFile(file.path,profile);
  const place=`${idOf(file.row)}-${file.n}`;
  return {id:at,at:place,name:own?(own.folder?`${own.folder}/${own.name}`:own.name):fileTagName(file.path),kind:file.kind,...(file.added===undefined?{}:{added:file.added,removed:file.removed}),...(file.cut?{cut:true as const}:{}),...(details==='changes'?{changes:file.changes}:{}),
   ...(own&&!file.unread&&file.kind!=='deleted'?{key:`c${place}`}:{}),...(own?.root==='work'?{work:true as const}:{})};
 });
 return {...(subagents.length?{subagents}:{}),...(changed.length?{changed}:{})};
}
// The page's messages as the transcript draws them (#875): the person's words as theirs, one reply for each turn — its
// last assistant message with words, the interim narration dropped — with the tool calls that turn made beside it (never
// matched by time), and the Engine's compaction summary as the Engine's. Tool results are read for their step's end and
// drawn under the reply. `prefix` is the page before, when the page starts in the middle of a turn.
// A question the Agent asked (#1328) is a turn of the thread of its own, where it was asked: its card, answered with the
// answer given, closed when it never was, or open where the session ends on it (lib/conversation-questions.ts). Its call
// is then no step of the reply. `newest`: the page is the session's newest.
// The words the Agent wrote in the message that asked it (#1637, as #647 promised), or in one whose call asked its
// person's permission, are drawn on that turn above its card, with the files they name: not the interim narration, which
// stays out, but what its person read and answered. A permission request leaves no card after its Turn, so its words are
// such a turn alone. They are drawn there once: a stopped turn whose last words they were does not draw them again.
// A turn its person stopped (#1330) is the Agent's turn all the same, drawn where the Engine's row that closed it is
// (lib/stopped-turn.ts): `stopped`, with its steps, the words the Agent had written by then and the files they name, and
// each question it asked that nobody answered, closed. The Engine's own line in that row is never the Agent's words.
// A stopped turn's questions nobody answered are drawn closed in that turn, so not as turns of their own too.
// Each reply and each stopped or cut turn carries its Turn's thinking (#1487), its time by `thoughtMsOf`.
/** @param {SessionMessage[]} page @param {SessionMessage[]} prefix @param {SessionMessage[]} suffix @param {string} agentName @param {Reader} reader @param {boolean} newest */
// `details`: each Step carries what it opens to (`steps`, #1475), or each changed file its lines (`changes`, #5485), for the
// read of one; a page never asks for them.
type Details='steps'|'changes'|undefined;
export function pageMessages(page:SessionMessage[],prefix:SessionMessage[],suffix:SessionMessage[],agentName:string,reader:Reader,newest:boolean,thoughtMsOf:ThoughtMsOf=()=>null,details?:Details):PageMessage[] {
 const {profile,images}=reader;
 const all=liveRows([...prefix,...page,...suffix]);
 const shown:PageMessage[]=[];
 // A message the Engine archived with no words left (#1488): one line where it was, for each run of them in a row.
 const compacted=(message:SessionMessage,turn:number)=>{
  if(shown.at(-1)?.kind==='compacted') return;
  shown.push({id:idOf(message),author:'engine',author_name:'',body:'',created_at:atOf(message),kind:'compacted',turn:turnKey(turn)});
 };
 // The Engine's compaction summary: one folded line, opened to its text (#2142).
 const folded=(id:number,body:string,message:SessionMessage,turn:number)=>{ shown.push({id,author:'engine',author_name:'',body,created_at:atOf(message),kind:'summary',turn:turnKey(turn)}); };
 // The turn a message belongs to, by its first message's own key, so a page read later names the same turn.
 const turnKey=(at:number)=>String(all[at]?.message_uid??all[at]?.id??idOf(all[at]));
 // The last message of each turn that has words is its reply: Hermes keeps the interim narration ("Let me check…")
 // beside the call it made, and the old record showed the Run's final output alone.
 const lastText=new Map<number,number>();
 /** The message that ended a turn with nothing to say (#4679), drawn as no reply. */ const silentAt=new Map<number,number>(); const silent=()=>silentAt.has(turn)&&!lastText.has(turn);
 // The row that closed a stopped turn, unless the turn replied after it.
 const stopRow=new Map<number,number>();
 // The last message of each turn after its person's, where a turn cut off before it replied is drawn (#1408). A turn
 // that reaches past the page and its suffix is drawn on the newer page that holds its end.
 const lastOf=new Map<number,number>();
 const turnAt:number[]=[];
 let turn=0;
 for(let index=0;index<all.length;index++) {
  if(startsTurn(all[index])) turn=index;
  // A person's row the page does not draw (the Engine's hidden row) is no place to draw the turn at.
  else if(all[index]?.role!=='user'&&agentRowSummary(all[index])===null) lastOf.set(turn,index);
  turnAt[index]=turn;
  if(isStopRow(all[index])) stopRow.set(turn,index);
  else if(silentRow(all[index])&&!toolTurn(all[index])) silentAt.set(turn,index);
  else if(all[index]?.role==='assistant'&&!toolTurn(all[index])&&!isFailedRow(all[index])&&hasReply(all[index],profile,images)) lastText.set(turn,index);
 }
 // The questions drawn where the message at `index` asked them: those of a turn stopped later only once answered, the
 // rest drawn closed in the stopped turn.
 const askedAt=(index:number)=>{ const stopped=(stopRow.get(turnAt[index])??-1)>index; return questionsAt(all,index,newest).filter(asked=>!stopped||asked.state==='answered'); };
 // An answer as its person wrote it, with what went with it (#5400).
 const answeredAt=(asked:AskedQuestion,index:number)=>{ const cut=asked.key.lastIndexOf(':'); const call=asked.key.slice(0,cut);
  const result=all.slice(index+1).find(one=>one?.role==='tool'&&one.tool_call_id===call); return answerDrawn(asked,result,result?idOf(result):0,reader); };
 const besideAsk=(message:SessionMessage|undefined,index:number)=>!!message&&toolTurn(message)&&agentWords(message)&&(askedAt(index).length>0||permissionAsked(all,index));
 turn=0;
 for(let index=0;index<prefix.length;index++) if(startsTurn(all[index])) turn=index;
 for(let index=prefix.length;index<prefix.length+page.length;index++) {
  const message=all[index];
  if(startsTurn(message)) turn=index;
  const body=replyText(message,reader);
  if(message?.role==='user') {
   if(summaryAlone(message)) { folded(idOf(message),summaryIn(message.content)??'',message,turn); continue; }
   // A summary folded into this row (#4624) is a line of its own, above the words it carried.
   const carried=carriedSummary(message);
   if(carried!==null) folded(carriedId(idOf(message)),carried,message,turn);
   // One of the Engine's notes (startsTurn) is not the person's words, and the Engine's row of a
   // sub-agent's result (#1488) is the Engine's, never the person's: its card says it.
   if(message.display_kind==='hidden'||engineNote(message)||delegationRow(message)) continue;
   // The Engine's Kanban notifier wakes the session a Task was made from with a message of its own (#844, lib/kanban-notice.mjs):
   // never the person's words, it is drawn as the Engine's line naming the Task and what happened to it (#2882), so the
   // Agent's answer under it has its cause on the screen.
   const notices=kanbanNotices(body);
   notices.forEach((each,at)=>{ const notice=each.title?each:{...each,title:taskTitle(all,each.task,textOf)};
    shown.push({id:at?carriedId(idOf(message)+at/64):idOf(message),author:'engine',author_name:'',body:notice.title,created_at:atOf(message),kind:'notice',notice,turn:turnKey(turn)}); });
   if(notices.length) continue;
   if(compactedMessage(message)) { compacted(message,turn); continue; }
   const {files,via,pressed,carries}=namedFiles(message,idOf(message),reader);
   // A Skill or a command run from "/" is drawn as the person typed it, never the whole message it wrote (#1490, #5068).
   if(body.trim()||files.length||carries) { const run=runOf(message); const waits=queuedRow(message); const named=run||waits?{}:namedOf(message); shown.push({id:idOf(message),author:'person',author_name:'',body:commandInvocationText(body)??body,created_at:atOf(message),turn:turnKey(turn),...(via?{via}:{}),...(pressed?{pressed}:{}),...(files.length?{files}:{}),...(carries?{carries}:{}),...(run?{run}:{}),...(silent()?{silent:true as const}:{}),...named,...reactionOn(message,'person'),...(steerRow(message)?{steer:true as const}:{}),...(newest&&waits&&stillQueued(all,index)?{queued:true as const}:{})}); }
   continue;
  }
  const compaction=agentRowSummary(message);
  if(compaction!==null) { folded(idOf(message),compaction,message,turn); continue; }
  if(compactedMessage(message)) { compacted(message,turn); continue; }
  // Only a Turn a person's message or the Engine's summary started is the person's: the Engine's Kanban notice wakes a Turn
  // of its own, and a sub-agent's result is the Engine's (#2882).
  const started=startsTurn(all[turn])&&!isKanbanNotice(replyText(all[turn],reader))&&!delegationRow(all[turn]);
  // The person's Turn a provider's rate limit ended (#1493, #2520): its limit and reset are drawn under their message, read
  // from the session on every read, so a later Turn's end (a wake's that failed) never stands in its place.
  // A Turn that made calls or wrote before the limit keeps them, drawn as a Turn that did not finish, with the limit under
  // them as a message of its own (its id the row's, the work's one made from it, as a question's is).
  const limit=started?limitOf(message):null;
  const limitNote=limit?{id:idOf(message),author:'engine' as const,author_name:'',body:'',created_at:atOf(message),kind:'limit' as const,turn:turnKey(turn),...(limit.resets?{resets:limit.resets}:{})}:null;
  const stoppedLater=(stopRow.get(turn)??-1)>index;
  const beside=besideAsk(message,index)?{body:replyText(message,reader),...namedFiles(message,idOf(message),reader)}:null;
  const besideOf=()=>beside?{body:beside.body,...(beside.files.length?{files:beside.files}:{}),...(beside.missed.length?{missed:beside.missed}:{})}:{body:''};
  const asks=askedAt(index);
  asks.forEach((asked,at)=>{
   const {key,question,choices,multiple,...state}=answeredAt(asked,index);
   const id=Number.parseInt(createHash('sha1').update(`question:${key}`).digest('hex').slice(0,10),16);
   shown.push({id,author:'agent',author_name:agentName,...(at===0?besideOf():{body:''}),created_at:atOf(message),turn:turnKey(turn),kind:'asked',
    cards:[{kind:'reply',card:{id,kind:'question',title:question,question,choices,multiple,...state}}]});
  });
  if(beside&&!asks.length) shown.push({id:idOf(message),author:'agent',author_name:agentName,...besideOf(),created_at:atOf(message),turn:turnKey(turn),kind:'asked'});
  // A turn cut off before it replied (#1408): it ended with neither a reply nor a stop row, as one an Engine restart cut
  // leaves it, and it made steps. It is drawn at its last message as a stopped turn is, with its steps and the lines for
  // what they made, and the Conversation says the Agent was cut off. The newest one may still be the Run working now,
  // which the page does not draw as cut while it follows it (app/c/[slug]/conversations/[id]/conversation.tsx).
  // Only a turn a person's message or the Engine's summary started is one (`started`): the Engine's Kanban notice wakes no
  // turn of the person's to cut. The page is read back to a turn's start (lib/engine/sessions.mjs); one whose start was not
  // read is not known as a person's, and is not drawn as cut.
  // Its end is known only where the next turn starts or the session ends: a turn that reaches the end of what was read on
  // an older page (its newer page not read, a hidden row its last) may still reply there, and is drawn on the newer page.
  const ended=newest||all.slice(index+1).some(startsTurn);
  const endsHere=lastOf.get(turn)===index&&!lastText.has(turn)&&!silentAt.has(turn)&&!stopRow.has(turn);
  // A turn a person steered (#1499) did not end: its Steps are drawn under the message that started it, with no reply of
  // their own and nothing cut, and the steer's own turn carries the reply. What it wrote beside them stays for Copy (#1837).
  if(endsHere&&steerRow(all.slice(index+1).find(startsTurn))) {
   const steps=stepsBetween(all,turn,index,{details:details==='steps'});
   const list=(steps?.list??[]).filter(step=>step.tool!==questionTool);
   // A voice note recorded before the steer is on no reply of its own either (#4567).
   const notes=voiceNotes(all.slice(turn,index+1),profile,idOf);
   if(list.length) shown.push({id:idOf(message),author:'agent',author_name:agentName,body:'',created_at:atOf(message),turn:turnKey(turn),steered:true,...(notes.length?{files:notes}:{}),...replyParts(all.slice(turn,index+1),'',reader),...thoughtOf(all.slice(turn,index+1),thoughtMsOf),
    steps:{list,seconds:steps?.seconds??null},...turnCards(all,turn,index,profile,newest,details)});
   if(limitNote) shown.push(limitNote);
   continue;
  }
  const cut=endsHere&&started&&ended;
  // A turn the Engine closed with its own "did not complete" row (a lost turn discarded, #1407, or one that failed after
  // its calls) is cut short too, never stopped: nobody stopped it. So is a Turn the Engine started itself (a Kanban wake)
  // that its gateway closed with the boundary naming no error: it failed, and no person's Stop reached it (#3028).
  const closedCut=stopRow.get(turn)===index&&(isCutRow(message)||!started&&message?.display_kind==='failed_turn');
  if(stopRow.get(turn)===index&&!((lastText.get(turn)??-1)>index)||cut) {
   const short=cut||closedCut||!!limitNote;
   const {words,questions}=stoppedTurn(all.slice(turn,index+1));
   const said=words&&!besideAsk(words,all.indexOf(words))?words:null;
   const steps=stepsBetween(all,turn,index,{details:details==='steps'});
   const {files:handed,missed}=said?namedFiles(said,idOf(said),reader):{files:[],missed:[]};
   const files=withVoiceNotes(handed,voiceNotes(all.slice(turn,index),profile,idOf));
   // The card's id is the one the row that asked it draws it with, so a page that holds both copies tells them as one (#2373).
   const cards=questions.map(asked=>({kind:'reply' as const,card:{id:Number.parseInt(createHash('sha1').update(`question:${asked.key}`).digest('hex').slice(0,10),16),
    kind:'question' as const,title:asked.question,question:asked.question,choices:asked.choices,multiple:asked.multiple,state:'closed' as const}}));
   const list=(steps?.list??[]).filter(step=>step.tool!==questionTool);
   // A cut turn with no step of its own is no turn to draw: the person's message keeps "No reply" (#980). Its questions
   // are drawn where they were asked, as any turn's are.
   if((cut||limitNote)&&!list.length&&!said) { if(limitNote) shown.push(limitNote); continue; }
   shown.push({id:limitNote?Number.parseInt(createHash('sha1').update(`limited:${idOf(message)}`).digest('hex').slice(0,10),16):idOf(message),author:'agent',author_name:agentName,body:said?replyText(said,reader):'',created_at:atOf(message),turn:turnKey(turn),...(short?{cut:true as const}:{stopped:true as const}),...(words?replyParts(all.slice(turn,index+1),said?replyText(said,reader):'',reader):{}),...thoughtOf(all.slice(turn,index+1),thoughtMsOf),
    steps:{list,seconds:steps?.seconds??null},...(files.length?{files}:{}),...(missed.length?{missed}:{}),...(!short&&cards.length?{cards}:{}),...turnCards(all,turn,index,profile,newest,details)});
   if(limitNote) shown.push(limitNote);
   continue;
  }
  if(message?.role==='assistant'&&(silent()&&silentAt.get(turn)===index||lastText.get(turn)===index&&hasReply(message,profile,images))&&!stoppedLater) {
   const steps=stepsBetween(all,turn,index,{details:details==='steps'});
   const {files:own,missed}=namedFiles(message,idOf(message),reader);
   // What the Turn handed over beside a call, whose words are not drawn; a row drawn on its own (besideAsk) keeps its own.
   const calls=all.slice(turn,index).filter((each,at)=>toolTurn(each)&&!besideAsk(each,turn+at));
   const files=withVoiceNotes([...earlierFiles(calls.map(each=>({id:idOf(each),text:textOf(each.content)})),textOf(message.content),profile,({id})=>namedFiles(calls.find(each=>idOf(each)===id)!,id,reader).files),...own],voiceNotes(all.slice(turn,index),profile,idOf));
   const reply:PageMessage={id:idOf(message),author:'agent',author_name:agentName,body,created_at:atOf(message),turn:turnKey(turn),...replyParts(all.slice(turn,index+1),body,reader),...thoughtOf(all.slice(turn,index+1),thoughtMsOf),steps:{list:(steps?.list??[]).filter(step=>step.tool!==questionTool),seconds:steps?.seconds??null},
    ...(files.length?{files}:{}),...(missed.length?{missed}:{}),...turnCards(all,turn,index,profile,newest,details),...(silent()?{}:reactionOn(message,'reply'))};
   if(!silent()||leftWork(reply)) shown.push(reply);
  }
  if(limitNote) shown.push(limitNote);
 }
 return shown;
}
// The main Agent's opening of a new Company's first Conversation (#882, lib/lead-opening.mjs): gtmworks's own words, in
// its person's language as they read it, with their first name and the Company's, drawn as the Agent's first message.
// No copy of it is kept: an Engine session holds no message without a Run, and a Run would put a person's before it.
async function openingOf(db:Database,company:string,found:Found):Promise<ConversationMessage|null> {
 if(!found.lead_opening||!found.person_id) return null;
 const [{data:person},{data:place}]=await Promise.all([
  db.from('people').select('name').eq('id',found.person_id).maybeSingle<{name:string}>(),
  db.from('companies').select('name').eq('id',company).maybeSingle<{name:string}>(),
 ]);
 if(!person||!place) return null;
 const body=openingFor({owner:person.name,lead:found.agent_name,company:place.name});
 // Its id is made as a session message's is (idOf), from a key no session message has, so every read names it alike;
 // it is as old as the row, which is older than any message of the session.
 return {id:Number.parseInt(createHash('sha1').update(`lead-opening:${found.id}`).digest('hex').slice(0,10),16),author:'agent',author_name:found.agent_name,body,
  created_at:found.created_at??new Date(0).toISOString()};
}

// The images a person's row of a session imported from another app may draw (#2009): the Engine stages an image only for
// a Turn of a Conversation's own and writes the `@image:` line naming it on that Turn's row, while the rows the foreign
// importer wrote came in before the session started. So an image staged at or after the session's start is a Turn's, and
// any other marker is the log's own words. The facts are the Engine's: the session's `source` names the app the importer
// took it from (hermes_state_portability.py import_foreign_history, hermes_cli/foreign_sessions.py _SOURCE_DB_NAMES) and
// its start is the import's, and the Engine's files route lists each staged `upload_*` image with its time. `undefined`
// for a session confirmed not imported, whose markers are read as they were; `null` when it cannot be told (the session's
// record or the images folder could not be read), so no marker is drawn until it can be; nothing of this is kept in gtmworks.
type ImageTrustEngine={sessions:{record(session:string):Promise<{state:'found'|'missing'|'unreachable',source?:string|null,startedAt?:number|null}>},files:{socketUploads(since:number):Promise<{state:'found',paths:string[]}|{state:'unreachable'}>}};
/** @param {ImageTrustEngine} engine @param {string} session @param {SessionMessage[]} messages @returns {Promise<ReadonlySet<string>|undefined|null>} */
export async function personImageTrust(engine:ImageTrustEngine,session:string,messages:SessionMessage[]):Promise<ReadonlySet<string>|undefined|null> {
 const names=(text:string)=>/@image:|\[Image attached at: |\[screenshot/.test(text);
 if(!messages.some(message=>(message?.role==='user'||answerRow(message))&&names(textOf(message.content)))) return undefined;
 const record=await engine.sessions.record(session).catch(()=>null);
 // A record the Engine could not answer is not a session known not to be imported (#2009 review): nothing is drawn from
 // its markers until it can be read.
 if(!record||record.state!=='found') return null;
 if(!record.source||!importedSources.some(source=>source===record.source)) return undefined;
 if(record.startedAt===null||record.startedAt===undefined) return null;
 const staged=await engine.files.socketUploads(record.startedAt*1000).catch(()=>null);
 return staged?.state==='found'?new Set<string>(staged.paths):null;
}
// One page of a Conversation's messages from its Agent's Engine session (#875), read through the Engine handle on the
// profile the reader sees the Agent on. None when the Conversation has no session yet or its Company no Engine; notSeen
// when the Agent is hidden from the reader; agentMissing when the Engine no longer holds the Agent's profile (#1058),
// which is not made again. gtmworks keeps none of it. The Conversation the main Agent opened draws its
// opening above the session's first message, and alone before its Owner answers, when it has no session yet (#882).
/** @param {Database} db @param {string} company @param {Found} found @param {{offset:number,limit:number}} page */
export async function conversationMessagesPage(db:Database,company:string,found:Found,{offset,limit}:{offset:number,limit:number}):Promise<ConversationMessagesPage> {
 if(found.agent_id) {
  const target=await agentEngine(db,{company,agent:found.agent_id});
  // An Agent whose profile the Engine no longer holds is missing (#1058), told from the Engine's whole profile list. The
  // page's read never waits on that list (#3078): a session the Engine answers has its profile, so the list is asked only
  // when there is no session to read, or the session read found nothing (the Engine answers a lost profile's not found).
  const profileLost=async()=>target.state==='found'&&await profileGone(company,target.agent.profile);
  // A new Conversation's first opening is drawn before its first Run: the main Agent's greeting is no session message.
  // A Conversation with no session draws no message rather than refusing, as it did before the Agent's profile was read.
  if(!found.hermes_session_id) {
   if(await profileLost()) return {state:'agentMissing'};
   const opening=found.lead_opening?await openingOf(db,company,found):null;
   return opening?{state:'found',messages:[opening],nextOffset:0,hasMore:false}:{state:'none'};
  }
  if(target.state==='missing') return {state:'notSeen'};
  if(target.state==='noEngine'||target.state==='invalid') return {state:'none'};
  if(target.state!=='found') return {state:'unreachable'};
  // A Turn's session on the Engine's socket (#1473): a first send writes the id gtmworks chose on the row, then the Engine
  // makes a session of its own, which the row takes once it is open. In between the session this process holds is read,
  // and while the send still opens it, or the Engine has not stored the session this process made (#1921), the
  // Conversation holds no message yet: it is never missing.
  const socket=heldSession(found.id);
  const session=socket&&'session' in socket?socket.session:found.hermes_session_id;
  // A Turn this process just stopped is read once its boundary carries the stop's mark (#3194), so it reads stopped.
  if(offset===0) await stopMarked(found.id);
  const read=await target.engine.sessions.messages(session,{offset,limit,wants:(rows,from)=>wantsTitle(rows,from,textOf)});
  if(read.state==='missing'&&await profileLost()) return {state:'agentMissing'};
  // The opened Conversation's first send gave it a session id before its Run started: a start the Engine refused leaves
  // a session it does not hold, and the opening is still all there is; so it is while the session is made.
  if(read.state==='missing'&&found.lead_opening) {
   const opening=await openingOf(db,company,found);
   if(opening) return {state:'found',messages:[opening],nextOffset:0,hasMore:false};
  }
  // Asked again after the wait: a send refused meanwhile leaves the session the Engine's to answer, not one still made.
  const heldNow=read.state==='missing'?heldSession(found.id):null;
  if(heldNow&&('opening' in heldNow||heldNow.made)) return {state:'none'};
  // The Engine answered a sub-agent's session for this one (#3400): its rows are never drawn as the Conversation's.
  if(read.state!=='found'&&read.strayed) logActionFailure('conversation',new Error('The agent engine answered a sub-agent\'s session in place of the Conversation\'s'));
  if(read.state!=='found') return {state:read.state};
  // Who wrote each person's message of the page (#3903), by the rows and uids the session read names them by (#4542), read
  // beside what the page asks next. A Conversation with one writer draws its messages the same.
  const persons=read.messages.flatMap(message=>message?.role==='user'?[namedOf(message)]:[]);
  const written=found.person_id?conversationWriters(db,{company,conversation:found.id,owner:found.person_id,messages:persons}).catch(()=>()=>null):null;
  const trust=await personImageTrust(target.engine,session,[...read.messages,...read.prefix,...read.suffix]);
  const held=await heldBeside([...read.prefix,...read.messages,...read.suffix],target.engine,company);
  const messages=await withSandboxState(pageMessages(read.messages,read.prefix,read.suffix,found.agent_name,{profile:target.engine.profile,images:trust===null?new Set<string>():trust,held},offset===0,message=>thoughtTime(found.id,message)),target.engine.files);
  const made=messages.some(message=>message.steps?.list.some(step=>step.card||step.signIns||step.made));
  const routed=made||messages.some(message=>message.steps?.list.some(step=>step.routine?.profile||step.webhook));
  let named=messages as ConversationMessage[];
  if(routed) {
   const born=[...new Set(messages.flatMap(message=>message.steps?.list.flatMap(step=>step.made?[step.made.profile]:[])??[]))];
   // The Company's Engine profiles name a Card's Agent only: a page that only puts a Routine or a webhook on another Agent reads them
   // from the reader's seen Agents, and must not wait for the Engine (#1980).
   const [seen,engine,agents]=await Promise.all([seenAgents(db,company),made?companyEngine(company,{reader:db}):null,madeAgents(db,company,born,found.person_id??null)]);
   named=namedMessages(messages,seen??[],engine?.profiles??[],agents);
  }
  named=await withLinkedChats(db,company,found.person_id,named);
  if(written) {
   const writerOf=await written;
   named=named.map(message=>{
    if(message.author!=='person') return message;
    const who=writerOf(message);
    return who?{...message,author_id:who.id,author_name:who.name,author_photo:who.photo}:message;
   });
  }
  const hasMore=read.more&&read.rows>0;
  const opening=hasMore?null:await openingOf(db,company,found);
  return {state:'found',messages:opening?[opening,...named]:named,nextOffset:offset+read.rows,hasMore};
 }
 if(!found.hermes_session_id&&found.lead_opening) {
  const opening=await openingOf(db,company,found);
  return opening?{state:'found',messages:[opening],nextOffset:0,hasMore:false}:{state:'none'};
 }
 return {state:'none'};
}

// The Agents the main Agent made in this page's Steps (#1548), by profile, as the reader's session reads their rows: an
// Agent hidden from the reader, or gone, has no card. It is new to the person who asked for it until they open it.
export async function madeAgents(db:Database,company:string,profiles:string[],person:string|null):Promise<Map<string,Omit<MadeAgent,'apps'>>> {
 if(!profiles.length) return new Map();
 const {data,error}=await db.from('hermes_agents').select('id,connection_id,name,created_at,profile,requested_by,requester_opened_at').eq('company_id',company).in('profile',profiles);
 if(error||!data) return new Map();
 // The About is the Engine's (#2104): the made card fills it from the screen's one read, never from a row.
 return new Map(data.map(row=>[row.profile as string,{id:row.id,connection_id:row.connection_id,name:row.name,job:'',fresh:!!person&&row.requested_by===person&&!row.requester_opened_at,created_at:row.created_at}]));
}

// The Conversations a page's messages link (#1505), each turned from the session it names into the reader's own
// Conversation, which its chip opens; the session itself is not handed to the page beyond the line Try again sends.
async function withLinkedChats(db:Database,company:string,person:string|undefined,messages:ConversationMessage[]):Promise<ConversationMessage[]> {
 const linked=messages.flatMap(message=>[...message.files??[],...answerFiles(message)].flatMap(file=>typeof file.linked==='string'?[file]:[]));
 if(!linked.length) return messages;
 const chats=await linkedChatsOf(db,company,linked.map(file=>file.linked as string),person).catch(()=>new Map<string,string>());
 // One no Conversation of theirs holds may be a Team chat they read (#3706): its chip opens it, named for its Agent.
 const others=linked.filter(file=>!chats.has(file.linked as string)&&file.ref).map(file=>file.ref as string);
 const teams=others.length?await linkedTeamChats(db,company,others).catch(()=>new Map<string,{chat:string,name:string}>()):new Map<string,{chat:string,name:string}>();
 const named=(file:MessageFile):MessageFile=>{
  if(typeof file.linked!=='string') return file;
  const chat=chats.get(file.linked); const team=teams.get(file.linked);
  return {...file,linked:true as const,...(chat?{chat}:team?{chat:team.chat,team:team.name}:{})};
 };
 return messages.map(message=>withAnswerFiles(message.files?.some(file=>typeof file.linked==='string')?{...message,files:message.files.map(named)}:message,named));
}

// The Conversation's token use (#347), its session detail's, on a request of its own after the messages (ADR 0030): null
// when the Conversation has no session, the Engine does not know it, or the reader may not see its Agent. The Engine
// counts only finished Turns, so before any ended it counts none: that is no usage yet, never "0 tokens used" (#1549).
/** @param {Database} db @param {string} company @param {Found} found */
export async function conversationUsage(db:Database,company:string,found:Found):Promise<SessionUsage|null> {
 if(!found.agent_id||!found.hermes_session_id) return null;
 const target=await agentEngine(db,{company,agent:found.agent_id});
 const usage=target.state==='found'?await target.engine.sessions.tokenUse(found.hermes_session_id):null;
 return usage&&usage.input+usage.output>0?usage:null;
}

export { messageParts, textOf, type Reader } from './conversation-messages/parts';
// A Conversation's files, a reply read aloud and one Step opened each read the session as the thread draws it, in a file
// of their own (#1753): lib/conversation-messages/.
export { conversationFiles, filesOf, readConversationFile, sessionFiles, type ConversationFile } from './conversation-messages/files';
export { drawnNumber } from './conversation-messages/number';
export { speakConversationReply } from './conversation-messages/speak';
export { conversationChange, conversationStep } from './conversation-messages/step';
