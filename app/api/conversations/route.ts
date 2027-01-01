import { hasThing, type CarriedRef } from '@/lib/carried-boards.mjs';
import { after, NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { supabaseConfig } from '@/lib/supabase-config';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { attachedLink, bodyLengthRefused, imageMarkerRefusal, imageMarkerWords, maxLinkedChats, maxLinks, turnFileRefusal, turnFilesProblem, turnRequestBytes } from '@/lib/attachments.mjs';
import { assistantMarkRefusal, assistantMarkWords } from '@/lib/outside-assistant.mjs';
import type { PermissionChoice } from '@/lib/engine.mjs';
import { conversationMessagesPage, conversationUsage } from '@/lib/conversation-messages';
import { bringBack } from '@/lib/conversation-session-marks';
import { sendToEngine, turnFilesOf } from '@/lib/conversation-send';
import { takenSend } from '@/lib/conversation-start.mjs';
import { answerConversationTurn, armConversationRetry, permitConversationTurn, steerConversationTurn, stopConversationTurn } from '@/lib/conversation-steer';
import { attachedCommandRefusal } from '@/lib/conversation-commands.mjs';
import { reactToReply } from '@/lib/conversation-react';
import { isReaction } from '@/lib/message-reactions.mjs';
import { branchConversation, conversationBranches } from '@/lib/conversation-branch';
import { rerunConversation } from '@/lib/conversation-rerun';
import { movedTold } from '@/lib/conversation-choice';
import { isRoleId, readyRoleAsk } from '@/lib/ready-roles';
import { isUuid } from '@/lib/uuid.mjs';
import { carriedAsked, carriedJsonChars } from '@/lib/carried-check.mjs';
import { linkable } from '@/lib/conversation-links.mjs';
import { messageJsonChars, messageTooLong } from '@/lib/message-length.mjs';
import { drawnWords, pressedPage, pressRefusal } from '@/lib/page-press.mjs';
import { readableConversation } from '@/lib/conversation-access';

type Database=Awaited<ReturnType<typeof supabase>>;
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refusals:Record<string,[string,number]>={P0002:['conversationNotFound',404],'42501':['conversationNotAllowed',403]};
const refuse=(error:string,status:number)=>reply({error},status);
// A message sent as JSON: its words escaped at worst (lib/message-length.mjs, so escaping never refuses words within the
// limit, #1585) with 4,000 characters for its other fields, its links, each up to 2,000 characters with its quotes and
// comma (#1494), and the Conversations it links, each an id with its quotes and comma (#1505), and what it carries by ids (#5173). The words themselves are
// measured once parsed.
const jsonBodyChars=messageJsonChars+4000+maxLinks*(2000+400)+maxLinkedChats*40+carriedJsonChars;
// Words past the limit of one message, steer, typed answer or edit have their own answer, never a failed send's.
const tooLong=()=>refuse('conversationTooLong',400);
const service=()=>createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
const refuseFor=(code:string|undefined)=>refuse(...(refusals[code||'']||['conversationFailed',500]));
const permissionChoices:readonly unknown[]=['once','session','always','deny'] satisfies PermissionChoice[];
// The Turn the browser follows (#1473), and an id the Engine gave what it waits on: lib/conversation-steer.ts checks
// both against the Turn the socket holder keeps open for the Conversation.
const runId=(value:unknown):value is string=>typeof value==='string'&&/^[\w.:-]{1,200}$/.test(value);
const askedId=(value:unknown):value is string=>typeof value==='string'&&/^[\w@-]{1,120}$/.test(value);
const steered=(done:object)=>'error' in done?refuse(String(done.error),Number((done as {status?:unknown}).status)||500):reply(done);

// What goes with a person's words beside their files, a message's or an answer's, or null when it cannot be read.
function attachedTo(body:Record<string,unknown>):{links:string[],chats:string[],carry:CarriedRef[]}|null {
 const links=body.links===undefined?[]:Array.isArray(body.links)&&body.links.length<=maxLinks?body.links.map(attachedLink):null;
 // The person's own Conversations the message links (#1505), by their ids: lib/conversation-links.mjs checks each is theirs.
 const chats=body.chats===undefined?[]:Array.isArray(body.chats)&&body.chats.length<=maxLinkedChats&&body.chats.every(linkable)?body.chats as string[]:null;
 // The board open beside the chat and the Tasks and nodes put into the message (#5173), by ids alone: their names and words are
 // read as this person's by lib/carried-check.mjs, never taken from the page.
 const carry=carriedAsked(body.carry);
 return links&&!links.includes(null)&&chats&&carry?{links:links as string[],chats,carry}:null;
}

// A message is the next Turn of its Conversation on the Engine's socket (#1473, ADR 0046), started by
// lib/conversation-start.mjs once the database checked the send; nothing of it is stored here. This route only checks the request's shape and turns
// refusals into answers. Who wrote it is the signed-in person: no field of the request names an author, and any such
// field is ignored. A message names no Card (#846), and a send that names one is refused. Images go with the message
// (#155): the check runs before anything is sent, and they are staged on the Engine and kept nowhere here (#1494).
// Nothing of the request is logged. A pick in the ready-made gallery names its role and no words (#993): its message is
// the role's words and instructions, built here so the instructions never reach the browser (lib/ready-roles.ts).
// A message takes files of any kind and links (#1494): each link an http or https address (lib/attachments.mjs
// attachedLink), at most maxLinks. `pinned`: a new Conversation stays with the Agent it names, whoever the words call (#5242).
async function send(db:Database,person:string,body:Record<string,unknown>,chosen:File[],companyName:string) {
 if(body.role!==undefined) {
  if(!isRoleId(body.role)||body.message!==undefined||body.rerun!==undefined||body.messageId!==undefined||chosen.length||body.links!==undefined||body.chats!==undefined||body.carry!==undefined) return refuse('conversationFailed',400);
  const asked=readyRoleAsk(body.role,companyName);
  body={...body,message:asked};
 }
 if(![body.conversation,body.sendKey].every(isUuid)||body.agent!==undefined&&!isUuid(body.agent)) return refuse('conversationFailed',400);
 if(body.card!==undefined) return refuse('conversationFailed',400);
 // A new Conversation in one of its Agent's projects (#1497) names the project by the Engine's own id; the holder reads its
 // folder from the Engine, never from the page.
 if(body.project!==undefined&&!(typeof body.project==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(body.project))) return refuse('conversationFailed',400);
 if(body.rerun!==undefined&&body.rerun!==true&&body.rerun!=='true') return refuse('conversationFailed',400);
 if(body.messageId!==undefined&&!(typeof body.messageId==='number'&&Number.isSafeInteger(body.messageId)&&body.messageId>=0)&&!(typeof body.messageId==='string'&&/^\d{1,15}$/.test(body.messageId))) return refuse('conversationFailed',400);
 if(typeof body.message!=='string') return refuse('conversationFailed',400);
 if(messageTooLong(body.message)) return tooLong();
 // Try again on a Conversation whose last message is the person's with no reply (#980): a Turn on that message, whose
 // words and own id the server checks against the session, never a second message stored.
 const rerun=body.rerun===true||body.rerun==='true';
 // A queued hand-off asked again under its key starts no second Turn: it replays the one it started, or is refused unknown.
 const again=body.again===true||body.again==='true';
 // Words that would read back as an image attached to the message (#1632): an image in a person's row is drawn only from
 // a marker the Engine wrote for an image staged with that message. Only new words are checked: Try again sends the
 // stored row's own, and a hand-off asked again adds none. A Turn from an Outside assistant's mark is the same (#2135):
 // only /mcp writes it, and a browser send starting with one would read back as another assistant's.
 if(!rerun&&!again&&imageMarkerWords(body.message)) return refuse(imageMarkerRefusal,400);
 if(!rerun&&!again&&assistantMarkWords(body.message)) return refuse(assistantMarkRefusal,400);
 const messageId=typeof body.messageId==='string'?Number(body.messageId):body.messageId as number|undefined;
 const attached=attachedTo(body); if(!attached||rerun&&attached.carry.length) return refuse('conversationFailed',400);
 const {links,chats,carry}=attached; const put=hasThing(carry);
 // A press on a button of a page the Agent made (#4565) is words alone, no longer than a button may send, and names its page.
 if(body.pressed!==undefined) {
  if(typeof body.pressed!=='string'||rerun||chosen.length||links.length||chats.length||carry.length) return refuse('conversationFailed',400);
  const why=pressRefusal(body.message);
  if(why) return refuse(why,400);
  Object.assign(body,{message:drawnWords(body.message)});
 }
 const pressed=typeof body.pressed==='string'?pressedPage(body.pressed):undefined;
 const company=body.company as string;
 // A file the Agent cannot read, more of them than a message carries, or a message whose words and files pass the
 // request it goes in: refused here, with one line saying why, and nothing is stored or sent.
 const problem=turnFilesProblem(chosen,body.message);
 if(problem) return refuse(turnFileRefusal(problem),400);
 const conversation=body.conversation as string;
 const messageKey=body.sendKey as string;
 // A send this process already took under its key is answered by its Turn, never classified as a new command: the live
 // catalogue may know a name now that it did not when the send went (#1918). One whose Turn did not start is classified
 // below, as a new send.
 const taken=!rerun&&(chosen.length||links.length||chats.length||put)?takenSend(conversation,messageKey):null;
 if(taken) {
  const done=await taken;
  if(done.state==='started') {
   // Writing in an archived Conversation brings it back (#881): its session's archived mark is cleared after the answer.
   after(()=>bringBack(db,company,conversation,person));
   return reply({conversation,...(done.run?{run:done.run}:{}),...(done.row!==undefined?{row:done.row}:{}),engine:true,...(done.queued?{queued:true}:{}),again:true});
  }
 }
 // A command with an attachment is not sent (#1509, A39): a command never goes with a file, a link or a linked
 // Conversation. The box says why before it sends; this is its check.
 const commandRefusal=!rerun&&(chosen.length||links.length||chats.length||put)?await attachedCommandRefusal(db,{company,conversation,person,...(typeof body.agent==='string'?{agent:body.agent}:{}),text:body.message}):null;
 if(commandRefusal) return refuse(commandRefusal.error,commandRefusal.status);
 // A message sent again may be files and links alone, which its own row carries (lib/conversation-send.ts).
 if(!rerun&&!chosen.length&&!links.length&&!chats.length&&!put&&!body.message.trim()) return refuse('conversationFailed',400);
 const engine=await sendToEngine(db,service(),{company,person,conversation,agent:body.agent as string|undefined,message:body.message,sendKey:messageKey,images:chosen,links,chats,...(carry.length?{carry}:{}),rerun,messageId,project:body.project as string|undefined,idle:body.idle===true||body.idle==='true',...(again?{again:true}:{}),...(body.pinned===true?{pinned:true}:{}),...(pressed?{pressed}:{})});
 // A rerun whose message is no longer the Conversation's last: the page reads the session again, where the reply or
 // the newer message is.
 if(engine.state==='nothing') return reply({state:'nothing'});
 if(engine.state==='started') {
  // Writing in an archived Conversation brings it back (#881): its session's archived mark is cleared after the answer.
  after(()=>bringBack(db,company,conversation,person));
  return reply({conversation,...(engine.run?{run:engine.run}:{}),...(engine.row!==undefined?{row:engine.row}:{}),engine:true,...(engine.queued?{queued:true}:{}),...(engine.again?{again:true}:{}),...(engine.running?{running:true}:{}),...await movedTold(db,{company,person,conversation},engine.moved)});
 }
 return engine.code?(engine.code==='22023'?refuse('conversationFailed',400):refuseFor(engine.code)):refuse(engine.error??'conversationFailed',engine.status??500);
}

// Stop (#878, #1473): the browser names the Turn it follows, and only the Conversation's person stops it, with the
// Engine's own stop.
async function stop(db:Database,body:Record<string,unknown>,person:string) {
 if(!isUuid(body.conversation)||!runId(body.run)) return refuse('conversationFailed',400);
 return steered(await stopConversationTurn(db,{company:body.company as string,conversation:body.conversation,run:body.run,person}));
}

// Retry at the reset (#2520): the press that schedules a far rate limit's retry (lib/conversation-steer.ts).
async function arm(db:Database,body:Record<string,unknown>,person:string) {
 if(!isUuid(body.conversation)) return refuse('conversationFailed',400);
 // The reset the person saw, so a limit a newer Turn ended on is not armed in its place.
 const reset=typeof body.resetsAt==='number'&&Number.isFinite(body.resetsAt)?body.resetsAt:undefined;
 return steered(await armConversationRetry(db,{company:body.company as string,conversation:body.conversation,reset,person}));
}

// Steer (#1499): the person's words sent into the Turn the page follows, named by it, on the Engine's socket; the Agent
// reads them after its current Step. Images and files go with them (#5168), checked as a message's are; never without words.
async function steer(db:Database,body:Record<string,unknown>,person:string,chosen:File[]=[]) {
 const text=typeof body.text==='string'?body.text.trim():'';
 if(!isUuid(body.conversation)||!runId(body.run)||!text) return refuse('conversationFailed',400);
 if(messageTooLong(text)) return tooLong();
 if(imageMarkerWords(text)) return refuse(imageMarkerRefusal,400);
 if(assistantMarkWords(text)) return refuse(assistantMarkRefusal,400);
 const problem=turnFilesProblem(chosen,text);
 if(problem) return refuse(turnFileRefusal(problem),400);
 const carry=carriedAsked(body.carry); if(!carry) return refuse('conversationFailed',400);
 const files=await turnFilesOf(chosen);
 return steered(await steerConversationTurn(db,{company:body.company as string,conversation:body.conversation,run:body.run,text,...(files.length?{files}:{}),...(carry.length?{carry}:{}),person,...(isUuid(body.sendKey)?{key:body.sendKey}:{})}));
}

// An answer to the question the Agent's Turn waits on (#138, #1484): it names the Turn and the question the Engine gave
// it, and is a pick (the choice's index, never its text), several picks on a question where several may be picked (#648),
// or the person's typed words. Only the Conversation's person answers. A question may have several parts (`parts`): each
// a pick, several picks, words or a skip, in the question's order. What the message box sends with its words (#5400), images and files,
// links, linked Conversations and the Tasks and nodes put into it, is checked as a message's is and answers each part given as `box`.
async function answer(db:Database,body:Record<string,unknown>,person:string,chosen:File[]=[]) {
 const isChoiceIndex=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<4;
 const picksOf=(value:unknown)=>Array.isArray(value)&&value.length>=1&&value.length<=4&&value.every(isChoiceIndex)?value as number[]:null;
 // A form carries its parts as the text of their list.
 if(typeof body.parts==='string') try { body.parts=JSON.parse(body.parts); } catch { return refuse('conversationFailed',400); }
 const attached=attachedTo(body); if(!attached) return refuse('conversationFailed',400);
 const boxed=chosen.length>0||attached.links.length>0||attached.chats.length>0||hasThing(attached.carry);
 const givenOf=(part:Record<string,unknown>)=>{ const picks=picksOf(part.choice); return boxed&&(part===body||part.box===true)?{box:true as const}:typeof part.text==='string'?(part.text.trim()?{text:part.text}:null):isChoiceIndex(part.choice)?{pick:part.choice}:picks?{picks}:null; };
 if(!isUuid(body.conversation)||!runId(body.run)||!askedId(body.question)) return refuse('conversationFailed',400);
 // Typed words past the limit, in the answer or one of its parts, have their own answer.
 const typed=[body,...(Array.isArray(body.parts)?body.parts:[])].map(part=>part&&typeof part==='object'?(part as Record<string,unknown>).text:undefined);
 if(typed.some(text=>typeof text==='string'&&messageTooLong(text))) return tooLong();
 if(typed.some(text=>typeof text==='string'&&imageMarkerWords(text))) return refuse(imageMarkerRefusal,400);
 if(typed.some(text=>typeof text==='string'&&assistantMarkWords(text))) return refuse(assistantMarkRefusal,400);
 const text=typeof body.text==='string'?body.text:'';
 const problem=boxed?turnFilesProblem(chosen,text):null; if(problem) return refuse(turnFileRefusal(problem),400);
 const steer={company:body.company as string,conversation:body.conversation,run:body.run,question:body.question,person,...(boxed?{box:{text,files:await turnFilesOf(chosen),...attached}}:{})};
 if(Array.isArray(body.parts)&&body.skip!==true) {
  if(body.parts.length<2||body.parts.length>5) return refuse('conversationFailed',400);
  const parts=body.parts.map(part=>part&&typeof part==='object'?(part as Record<string,unknown>).skip===true?{skip:true as const}:givenOf(part as Record<string,unknown>):null);
  if(parts.some(part=>!part)) return refuse('conversationFailed',400);
  return steered(await answerConversationTurn(db,{...steer,answer:{parts:parts as NonNullable<(typeof parts)[number]>[]}}));
 }
 // A skip alone answers only the box that connects an App (#4561): "Not now".
 const given=body.skip===true?{skip:true as const}:givenOf(body);
 if(!given) return refuse('conversationFailed',400);
 return steered(await answerConversationTurn(db,{...steer,answer:given}));
}

// A choice on the request the Agent's Turn waits on (#163, #1484): one of four fixed words, never text, naming the Turn
// and the request the Engine gave it; "For the rest of this Conversation" is `session`. Only the Conversation's person decides; "Always allow" from a Role that may not send
// it is refused (permission_choices) before the Engine is asked. Nothing of the request is logged.
async function permit(db:Database,body:Record<string,unknown>,person:string) {
 if(!isUuid(body.conversation)||!runId(body.run)||!askedId(body.permission)||!permissionChoices.includes(body.choice)) return refuse('conversationFailed',400);
 return steered(await permitConversationTurn(db,{company:body.company as string,conversation:body.conversation,run:body.run,permission:body.permission,choice:body.choice as PermissionChoice,person}));
}

// A page of the Conversation's messages, read from its Agent's Engine session (#875): the last 50 when it opens, then
// the 50 before each time the person scrolls back. This is the messages' own request, never the page's (ADR 0030): the
// frame, the Agent and the composer are drawn without it, and the browser keeps the last page it read while this one
// answers. The Conversation's owner or an Administrator of its Company reads it (lib/conversation-access), and another
// Member of the Company or of another Company is answered not found as the row is. `none` is a Conversation with no
// Engine session yet, which holds no message.
async function messages(db:Database,person:string,company:string,conversation:string,offset:unknown,limit:unknown) {
 const from=typeof offset==='string'?Number.parseInt(offset,10):0;
 const size=typeof limit==='string'?Number.parseInt(limit,10):50;
 if(!Number.isSafeInteger(from)||from<0||!Number.isSafeInteger(size)||size<1||size>50) return refuse('conversationFailed',400);
 const found=await readableConversation<{id:string,agent_id:string|null,agent_name:string,hermes_session_id:string|null,lead_opening:boolean,person_id:string,created_at:string}>(db,{company,person,conversation,columns:'id,agent_id,agent_name,hermes_session_id,lead_opening,person_id,created_at'});
 if(found.state==='failed') return refuse('conversationUnread',503);
 if(found.state==='missing') return refuse('conversationNotFound',404);
 const read=await conversationMessagesPage(db,company,found.row,{offset:from,limit:size}).catch(()=>null);
 if(!read) return refuse('conversationUnread',503);
 if(read.state==='notSeen') return refuse('conversationNotFound',404);
 return reply(read);
}

// The Conversation's token use (#347), its Engine session's detail read on its own request after the messages (ADR 0030).
// Its owner or an Administrator of its Company asks (lib/conversation-access); a session the Engine does not know is
// null, and the page keeps no usage line.
async function usage(db:Database,person:string,company:string,conversation:string) {
 const found=await readableConversation<{id:string,agent_id:string|null,agent_name:string,hermes_session_id:string|null,person_id:string}>(db,{company,person,conversation,columns:'id,agent_id,agent_name,hermes_session_id'});
 if(found.state==='failed') return refuse('conversationUnread',503);
 if(found.state==='missing') return refuse('conversationNotFound',404);
 return reply({usage:await conversationUsage(db,company,found.row).catch(()=>null)});
}

// A reaction on the Agent's reply (#1492): the Engine's row of the reply and one of the six, or null to take the person's
// off; lib/conversation-react.ts checks the person and the Conversation, and the Engine keeps it on that row.
async function react(db:Database,body:Record<string,unknown>,person:string) {
 const row=body.row;
 if(!isUuid(body.conversation)||!(typeof row==='number'&&Number.isSafeInteger(row)&&row>0)||!(body.reaction===null||isReaction(body.reaction))) return refuse('conversationFailed',400);
 return steered(await reactToReply(db,{company:body.company as string,conversation:body.conversation,row,reaction:body.reaction,person}));
}

// Branch (#1491): the person's own Conversation goes on from one of its Agent's replies, named by the id the thread draws
// it by, in a new Conversation of theirs whose id the page chose (the same id asked again makes no second one).
async function branch(db:Database,person:string,body:Record<string,unknown>) {
 const replyId=typeof body.reply==='number'&&Number.isSafeInteger(body.reply)&&body.reply>=0?body.reply:null;
 if(!isUuid(body.conversation)||!isUuid(body.branch)||replyId===null||body.conversation===body.branch) return refuse('conversationFailed',400);
 const made=await branchConversation(db,service(),{company:body.company as string,person,conversation:body.conversation,reply:replyId,branch:body.branch});
 if(made.state==='branched') return reply(made);
 return 'code' in made?refuseFor(made.code):refuse(made.error,made.status);
}

// Regenerate and edit (#1504): the person's own Conversation run again from one of their messages, named by the Engine's
// row of it, with the send key the page chose (the same press asked again runs once). Regenerate sends no words: they
// are the message's own, read from the session; an edit sends the new ones. lib/conversation-rerun.ts checks the person,
// the Conversation and the message, and the Engine cuts the session before it.
async function rerun(db:Database,person:string,body:Record<string,unknown>) {
 const row=body.row; const edit=body.intent==='edit';
 if(!isUuid(body.conversation)||!isUuid(body.sendKey)||!(typeof row==='number'&&Number.isSafeInteger(row)&&row>0)) return refuse('conversationFailed',400);
 if(edit?typeof body.message!=='string'||!body.message.trim():body.message!==undefined) return refuse('conversationFailed',400);
 if(edit&&messageTooLong(body.message as string)) return tooLong();
 if(edit&&imageMarkerWords(body.message as string)) return refuse(imageMarkerRefusal,400);
 if(edit&&assistantMarkWords(body.message as string)) return refuse(assistantMarkRefusal,400);
 const company=body.company as string; const conversation=body.conversation;
 const done=await rerunConversation(db,service(),{company,person,conversation,row,message:edit?body.message as string:undefined,sendKey:body.sendKey});
 if(done.state==='nothing') return reply({state:'nothing'});
 if(done.state==='started') {
  after(()=>bringBack(db,company,conversation,person));
  return reply({conversation,...(done.run?{run:done.run}:{}),...(done.row!==undefined?{row:done.row}:{}),engine:true,...await movedTold(db,{company,person,conversation},done.moved)});
 }
 return done.code?(done.code==='22023'?refuse('conversationFailed',400):refuseFor(done.code)):refuse(done.error??'conversationFailed',done.status??500);
}

// Where the Conversation parts from another of its person's (#1491), read on its own request after the messages (ADR 0030).
async function branches(db:Database,person:string,company:string,conversation:string) {
 const read=await conversationBranches(db,{company,person,conversation}).catch(()=>undefined);
 if(read===undefined) return refuse('conversationUnread',503);
 if(read===null) return refuse('conversationNotFound',404);
 return reply(read);
}

// Each write's intent and its handler; any other intent is a message to send.
const writes={stop,arm,steer,answer,permit,react};

async function respond(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('signedOut',401);
  const writing=request.method==='POST';
  // A message with images goes as a form (#155): the same fields a text-only send posts in JSON, and the images as
  // `files`. Any other write is the JSON it always was; nothing of either is logged.
  const contentType=request.headers.get('content-type')||'';
  const form=writing&&contentType.startsWith('multipart/form-data');
  if(writing&&(!(contentType.startsWith('application/json')||form)||crossSiteWrite(request.headers))) return refuse('conversationNotAllowed',403);
  let body:Record<string,unknown>; let chosen:File[]=[];
  if(!writing) body=Object.fromEntries(request.nextUrl.searchParams);
  else if(form) {
   // A message no Conversation could take is refused before its bytes are read: one request is at most what the app's
   // proxy passes on whole (a Turn's limit, #1494), and a chunked form, which declares no length, is refused too rather than read without a bound.
   if(bodyLengthRefused(request.headers.get('content-length'),turnRequestBytes)) return refuse('attachFilesRequestRefused',413);
   const fields=await request.formData();
   const field=(name:string)=>{ const value=fields.get(name); return typeof value==='string'?value:undefined; };
   const card=field('card');
   // A form sends a text's line breaks as CRLF (the HTML form encoding), where the box and a JSON send keep the person's
   // own LF: the message is read back as they typed it (#880), so the Agent's words and the drawn ones are the same.
   const typed=(name:string)=>field(name)?.replace(/\r\n/g,'\n');
   const links=fields.getAll('links');
   const chats=fields.getAll('chats');
   body={company:field('company'),conversation:field('conversation'),sendKey:field('sendKey'),message:typed('message'),run:field('run'),text:typed('text'),agent:field('agent'),intent:field('intent'),rerun:field('rerun'),messageId:field('messageId'),project:field('project'),carry:field('carry'),question:field('question'),parts:field('parts'),...(card!==undefined?{card:Number(card)}:{}),...(links.length?{links}:{}),...(chats.length?{chats}:{})};
   // Every file is passed to the check, an empty one included: it is refused with the line, never silently dropped.
   chosen=fields.getAll('files').filter((file):file is File=>file instanceof File);
   if(chosen.length&&body.intent!==undefined&&body.intent!=='steer'&&body.intent!=='answer') return refuse('conversationFailed',400);
  } else {
   // A body past the allowance holds words past the limit, whatever else it holds: the box's own client sends no more.
   const raw=await request.text(); if(raw.length>jsonBodyChars) return tooLong();
   body=JSON.parse(raw);
  }
  if(!isUuid(body.company)) return refuse('conversationFailed',400);
  const {data:company,error:unread}=await db.from('companies').select('id,name').eq('id',body.company).maybeSingle();
  if(unread) return refuse('conversationUnchecked',503);
  if(!company) return refuse('conversationNotFound',404);
  // The route's permission (lib/route-permissions.mjs), with the role read now: a Viewer's send is refused here, and
  // the database refuses it again (conversation_can_write) before the engine is called.
  // Signed out, refused and could not be checked are three answers (#4225): a Role that could not be read refuses nobody.
  const allowed=await routePermission(db,'app/api/conversations/route.ts',request.method,body.company,user.id);
  if(allowed==='failed') return refuse('conversationUnchecked',503);
  if(allowed!=='allowed') return refuse('conversationNotAllowed',403);
  if(writing&&body.intent==='branch') return await branch(db,user.id,body);
  if(writing&&(body.intent==='regenerate'||body.intent==='edit')) return await rerun(db,user.id,body);
  if(writing) return await (typeof body.intent==='string'&&Object.hasOwn(writes,body.intent)?writes[body.intent as keyof typeof writes](db,body,user.id,chosen):send(db,user.id,body,chosen,company.name));
  if(body.conversation===undefined) {
   // What the composer needs: whether this person may chat (any Member but a Viewer, #287), and the company's agents.
   const {data:writer}=await db.rpc('conversation_can_write',{c:body.company});
   const {data:agents}=writer?await db.from('hermes_agents').select('id,connection_id,name,is_default').eq('company_id',body.company).order('name'):{data:[]};
   return reply({writer:!!writer,agents:agents||[]});
  }
  if(body.intent==='read') return isUuid(body.conversation)?await messages(db,user.id,body.company,body.conversation,body.offset,body.limit):refuse('conversationNotFound',404);
  if(body.intent==='usage') return isUuid(body.conversation)?await usage(db,user.id,body.company,body.conversation):refuse('conversationNotFound',404);
  if(body.intent==='branches') return isUuid(body.conversation)?await branches(db,user.id,body.company,body.conversation):refuse('conversationNotFound',404);
  return refuse('conversationFailed',400);
 } catch { logActionFailure('conversation',new Error('Conversation request failed')); return refuse('conversationFailed',400); }
}
export const GET=respond;
export const POST=respond;
