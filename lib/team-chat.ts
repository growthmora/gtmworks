import 'server-only';
import { createHash } from 'node:crypto';
import type { supabase } from './supabase';
import type { ConversationMessage } from './conversations';
import type { ConversationRecord } from './conversation-frame';
import type { SessionMessage } from './engine.mjs';
import { agentEngine } from './engine/handle.mjs';
import { uuid } from './conversations';
import { logActionFailure } from './diagnostics.mjs';
import { teamChatTimes } from './conversation-list';
import { teamChatNews } from './team-chat-news.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;

// An Agent's team chat (#1027, ADR 0037): the Engine's Bot Chat of its profile, read through the module that owns it
// (lib/engine/bot-chat.mjs). gtmworks keeps no message of it. It keeps one row per message a person sends, the Engine's
// delivery id and the Member, so the name over a person's message is read through that row; a message whose row is
// missing is shown as a Member's with no name, never under another's.
//
// The Engine stores a person's message under the head gtmworks writes into the Run's input, in the shape the Engine uses
// for a message from another Agent (`Message from <name>: …`), and the screen never shows that head. Any other user turn
// is one this ticket does not draw yet (a Routine's result, another Agent's message, the Engine's own notice): it is a
// plain line of the chat, never hidden.
const personHead=/^Message from (?!🤖)([^:\n]{1,200}): ?/;
const deliveryLike=/^[a-z0-9]{16,80}$/;
// The Engine's own marker on a stored user message, from the Run that submitted it (api_server.py): the message a person
// sent names its delivery there as `bot:<delivery_id>`.
const deliveryOf=(message:SessionMessage)=>{
 const value=typeof message?.platform_message_id==='string'?/^bot:(.+)$/.exec(message.platform_message_id):null;
 return value&&deliveryLike.test(value[1])?value[1]:null;
};
const textOf=(content:unknown)=>{
 if(typeof content==='string') return content.toWellFormed();
 if(Array.isArray(content)) return content.flatMap(part=>part&&typeof part==='object'&&typeof (part as {text?:unknown}).text==='string'?[(part as {text:string}).text]:[]).join('');
 return '';
};
const clean=(text:string)=>text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]+/g,' ').trim();
const atOf=(message:{timestamp?:unknown})=>{
 const seconds=Number(message?.timestamp);
 return Number.isFinite(seconds)?new Date(seconds*1000).toISOString():new Date(0).toISOString();
};
// One stored message's own key, stable across reads and pages as the Conversation's is (lib/conversation-messages.ts).
const idOf=(message:{message_uid?:unknown,id?:unknown,role?:unknown,timestamp?:unknown,content?:unknown})=>{
 const key=message?.message_uid??message?.id??`${message?.role}:${Number(message?.timestamp)||0}:${textOf(message?.content)}`;
 return Number.parseInt(createHash('sha1').update(String(key)).digest('hex').slice(0,10),16);
};

// What a page draws: the Agent's frame, the chat's messages as the Conversation thread draws them, whether a turn is
// open (the last stored turn has no reply yet, so the Agent is writing it), and whether a page of older messages is
// still to be read (`more`, from `nextOffset`).
// `readAt`: when the read of the chat's messages began, the most an open can say the reader has seen (#1028).
export type TeamChatPage={state:'found',agent:{id:string,name:string},session:string,record:ConversationRecord,writing:boolean,failed:boolean,writer:boolean,more:boolean,nextOffset:number,readAt:string}
 |{state:'missing'}|{state:'unread',agent:{id:string,name:string}}|{state:'failed'};

/** The name over each person's message, by the Engine's delivery id: the row gtmworks keeps, read only for the messages
 * on this page (PostgREST answers 1,000 rows at most, and a chat may be longer). The name is read through the row
 * (team_chat_writer_names), so a Member who left the Company keeps it over what they wrote (#1028). @param {Database} db */
async function writerNames(db:Database,{company,agent,deliveries}:{company:string,agent:string,deliveries:string[]}) {
 if(!deliveries.length) return new Map<string,string>();
 const {data,error}=await db.rpc('team_chat_writer_names',{c:company,agent,deliveries});
 if(error||!Array.isArray(data)) return new Map<string,string>();
 return new Map((data as {delivery_id:unknown,name:unknown}[]).flatMap(row=>typeof row?.delivery_id==='string'&&typeof row?.name==='string'?[[row.delivery_id,row.name] as [string,string]]:[]));
}

// The messages as the thread draws them: the person's words with the Member's name over them, the Agent's own reply, and
// every other user turn as a plain line. Nothing is dropped.
/** @param {{messages:SessionMessage[],names:Map<string,string>,agentName:string}} read */
function drawn({messages,names,agentName}:{messages:SessionMessage[],names:Map<string,string>,agentName:string}):ConversationMessage[] {
 return messages.flatMap((message):ConversationMessage[]=>{
  if(message?.role==='user') {
   // What the Engine hides is its own bookkeeping (a compaction summary), never a turn: the Conversation's reader hides it
   // the same way.
   if(message.display_kind==='hidden') return [];
   const raw=textOf(message?.content).toWellFormed();
   const head=personHead.exec(raw);
   if(head) {
    const delivery=deliveryOf(message);
    return [{id:idOf(message),author:'person' as const,author_name:(delivery&&names.get(delivery))||'',body:clean(raw.slice(head[0].length)),created_at:atOf(message)}];
   }
   const body=clean(raw);
   return body?[{id:idOf(message),author:'engine' as const,author_name:'',body,created_at:atOf(message),kind:'plain' as const}]:[];
  }
  // An assistant message that made a call is no reply, even with narration: the turn's reply comes after its results.
  if(message?.role==='assistant'&&!(message.finish_reason==='tool_calls'||Array.isArray(message.tool_calls)&&message.tool_calls.length>0&&message.finish_reason!=='stop')) {
   const body=clean(textOf(message?.content));
   return body?[{id:idOf(message),author:'agent' as const,author_name:agentName,body,created_at:atOf(message)}]:[];
  }
  return [];
 });
}
// A Run whose last stored turn has no reply is open. The age bound keeps a failed or stopped turn from reading as
// "writing" for ever: a turn older than ten minutes is taken as ended.
// shortcut: ten minutes of age stands in for a Run the session route cannot name; upgrade if a chat turn is seen to run
// longer while a page opens onto it.
const openSeconds=10*60*1000;
const openTurn=(messages:ConversationMessage[])=>{
 const last=messages.at(-1);
 if(!last||last.author==='agent') return false;
 const at=Date.parse(last.created_at);
 return !Number.isFinite(at)||Date.now()-at<openSeconds;
};

/** The Agent's speciality as its row holds it: the places a Person sees it, never a Bot's description of its own. */
async function agentSpeciality(db:Database,agent:string) {
 const {data}=await db.from('hermes_agents').select('speciality').eq('id',agent).maybeSingle<{speciality:string|null}>();
 return typeof data?.speciality==='string'?data.speciality.trim():'';
}
/** When a Company's first team chat is made, its first profile is marked (#1027): the Company knowledge Skill is locked
 * on the Company's shared space itself then, as each Agent's profile already holds its copy. A lock that cannot be placed
 * leaves the chat open and is reported; the shared-skills pass places it for a space it makes itself. */
async function lockCompanyKnowledge(engine:{skills:{lockSpace:(asked:{space:string,skill:string})=>Promise<{state:string}>}},{company}:{company:string}) {
 const space=`cs-${company.replaceAll('-','')}`;
 const locked=await engine.skills.lockSpace({space,skill:'company-knowledge'}).catch(()=>null);
 // A space the Engine does not have yet is made and locked by the shared-skills pass; only a real failure is reported.
 if(locked?.state!=='locked'&&locked?.state!=='missing') logActionFailure('team-chat',new Error(`Company knowledge not locked on ${space}: ${locked?.state??'unreachable'}`));
}

/** The team chat of an Agent the reader may see, made when it is first needed: a Member opening it. An Agent that is not
 * found for them is `missing`; an Engine that cannot answer is `unread`.
 * @param {Database} db @param {{company:string,agent:string,make?:boolean,offset?:number,run?:string}} target @returns {Promise<TeamChatPage>} */
export async function teamChatPage(db:Database,{company,agent,make=true,offset=0,run}:{company:string,agent:string,make?:boolean,offset?:number,run?:string}):Promise<TeamChatPage> {
 if(!uuid.test(company)||!uuid.test(agent)||!Number.isSafeInteger(offset)||offset<0) return {state:'missing'};
 const target=await agentEngine(db,{company,agent});
 if(target.state!=='found'&&target.state!=='noEngine') return {state:target.state==='failed'?'failed':'missing'};
 const row={id:target.agent.agent,name:target.agent.name};
 const speciality=await agentSpeciality(db,agent);
 // A Member who may not write (a Viewer) reads the chat and has no composer.
 const writable=await db.rpc('conversation_can_write',{c:company});
 if(target.state==='noEngine') return {state:'unread',agent:row};
 // A page opened makes the chat the first time; a read while it is being written finds the one it has.
 const opened=make?await target.engine.botChat.open({name:row.name,speciality}):await target.engine.botChat.find();
 if(opened.state!=='found') return opened.state==='missing'?{state:'missing'}:{state:'unread',agent:row};
 if(opened.created) await lockCompanyKnowledge(target.engine,{company});
 const readAt=new Date().toISOString();
 const read=await target.engine.botChat.read(opened.session,{offset,limit:50});
 if(read.state!=='found') return {state:'unread',agent:row};
 const deliveries=[...new Set(read.messages.flatMap(message=>{ const delivery=deliveryOf(message); return delivery?[delivery]:[]; }))];
 const messages=drawn({messages:read.messages,names:await writerNames(db,{company,agent,deliveries}),agentName:row.name});
 // A page before the newest is history: the writing line belongs to the chat's newest turn only. A Run the sender names
 // says whether it is still open and whether it ended without a reply; without one (another Member's page), a turn whose
 // last stored message is not the Agent's and is under ten minutes old is taken as open.
 const held=offset===0&&typeof run==='string'?await target.engine.runs.read(run).catch(()=>null):null;
 const unanswered=!!held&&['failed','stopped','lost'].includes(held.state)&&messages.at(-1)?.author!=='agent';
 return {state:'found',agent:row,session:opened.session,writer:writable.data===true,more:read.more,nextOffset:offset+read.messages.length,readAt,
  writing:offset===0&&(held?held.state==='running':openTurn(messages)),failed:unanswered,
  record:{conversation:{id:row.id,agent_id:row.id,agent_name:row.name,face:row.id},messages,usage:null,pending:false,failed:false,working:null,canStop:false}};
}

/** One person's message as one Run in the chat. The server checks the send as a Conversation's is: an active Member, not a
 * Viewer, on an Agent they may see. The Engine's Run is what carries it, under the sender's name and the send key, so the
 * same send replays the same Run. Nothing of the words is kept here.
 * @param {Database} db @param {{company:string,agent:string,person:string,message:string,sendKey:string}} send
 * @returns {Promise<{state:'started',run:string,engine:any}|{state:'notFound'|'notAllowed'|'failed'}>} */
export async function sendTeamChat(db:Database,{company,agent,person,message,sendKey}:{company:string,agent:string,person:string,message:string,sendKey:string}) {
 if(!uuid.test(company)||!uuid.test(agent)) return {state:'notFound'};
 const target=await agentEngine(db,{company,agent});
 if(target.state==='invalid'||target.state==='missing') return {state:'notFound'};
 if(target.state!=='found') return {state:'failed'};
 const {data:writable,error}=await db.rpc('conversation_can_write',{c:company});
 if(error) return {state:'failed'};
 if(writable!==true) return {state:'notAllowed'};
 const {data:me}=await db.from('people').select('name').eq('id',person).maybeSingle<{name:string}>();
 // The head is the Engine's shape for another Agent's message: a name with a colon, a line break or a 🤖 could break it
 // or pose as an Agent's, so the head carries a clean one.
 const name=typeof me?.name==='string'?me.name.replace(/[\r\n:]/g,' ').replace(/^\s*🤖\s*/u,'').trim().slice(0,100)||'A Member':'A Member';
 const opened=await target.engine.botChat.open({name:target.agent.name,speciality:await agentSpeciality(db,agent)});
 if(opened.state!=='found') return {state:'failed'};
 if(opened.created) await lockCompanyKnowledge(target.engine,{company});
 const run=await target.engine.botChat.send({session:opened.session,input:`Message from ${name}: ${message}`,idempotencyKey:`team-chat:${sendKey}`});
 return typeof run==='string'?{state:'started',run,engine:target.engine}:{state:'failed'};
}

/** The writer's row for the Run just started, written once the Engine answers its delivery id. A Run queued behind another
 * turn has it only when its turn starts, so this waits for it, and stops when the Run ends or the wait does: a message
 * whose row is not written shows as a Member's, with no name.
 * @param {Database} db @param {{runs:{read:(run:string)=>Promise<{state:string,delivery?:string}>}}} engine
 * @param {{company:string,agent:string,run:string,waitMs?:number}} held */
export async function recordTeamChatWriter(db:Database,engine:{runs:{read:(run:string)=>Promise<{state:string,delivery?:string}>}},{company,agent,run,waitMs=4*60*1000}:{company:string,agent:string,run:string,waitMs?:number}) {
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
   if(Date.now()>end) return;
  }
  await new Promise(resolve=>setTimeout(resolve,attempt<20?500:5000));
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
 if(!uuid.test(company)) return null;
 const [chats,opens]=await Promise.all([teamChatTimes(db,company).catch(()=>null),db.rpc('team_chat_opened',{c:company})]);
 if(!chats||opens.error||!Array.isArray(opens.data)) return null;
 const opened=new Map((opens.data as {agent:unknown,opened_at:unknown}[]).flatMap(row=>typeof row?.agent==='string'&&typeof row?.opened_at==='string'?[[row.agent,row.opened_at] as [string,string]]:[]));
 return teamChatNews({chats,opened});
}
