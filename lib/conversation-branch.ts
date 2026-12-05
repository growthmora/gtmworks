import 'server-only';
import { createHash } from 'node:crypto';
import type { supabase } from './supabase';
import type { SessionMessage } from './engine.mjs';
import { agentEngine, heldSession, type ProfileEngine } from './engine/handle.mjs';
import { idOf, pageMessages, textOf } from './conversation-messages';
import { listedSessions } from './conversation-list';
import { turnsOnSocket } from './conversation-start.mjs';
import { isAsked } from './conversations';
import { conversationTitle } from './conversation-title.mjs';
import { getI18n } from './i18n-server';
import conversationEn from './messages/conversation.en.json';
import conversationAr from './messages/conversation.ar.json';

type Database=Awaited<ReturnType<typeof supabase>>;
// The server's own client, the only one branch_conversation answers: the session it keeps is the Engine's answer here.
type Service={rpc:(name:string,args:object)=>PromiseLike<{data:unknown,error:{code?:string}|null}>};
type Row={id:string,agent_id:string|null,agent_name:string,hermes_session_id:string|null};

// Branch a new Conversation from a reply (#1491, spec #1460 story 62; design-reference-conversation/
// 6-acting-on-a-message.html, "Branch into a new Conversation"). The person's own private Conversation goes on, in a new
// Conversation of theirs with the same Agent, from one of its Agent's replies: the Engine's own branch (session.branch,
// docs/engine-probes/conversation-socket.md section 10) copies the session's messages up to that reply into a new
// session, and leaves the original as it was. gtmworks keeps only the new row: whose it is, its Agent and its session
// (branch_conversation). Where the two part is the Engine's: the new session's row names its parent, and its last carried
// message is the reply, under the same id as in the original (`branches` below reads both back).

// The rows the Engine copies (tui_gateway/methods_session_branch.py _visible_branch_history): a person's or an Agent's
// message with words. Counted in the session as its messages route gives them, as the probe counted them (line 10.1).
const carried=(message:SessionMessage)=>(message.role==='user'||message.role==='assistant')&&!!textOf(message.content).trim();
// Every message of a session is read from its newest page back, at most this many (lib/engine/sessions.mjs readSessionAll):
// a session that long may hold older ones, so it is not counted from its start.
// shortcut: a Conversation past 1,000 messages cannot be branched; upgrade with the Engine's own row boundary
// (session.branch's through_message_id) once the pinned Engine takes it.
const readMost=1000;
// A title the Engine refuses when another session of the profile holds it (hermes_state_titles.py), so the branch's own
// name is one no session of the profile holds: "<title> · branch", then "… 2", "… 3".
const titleMost=100, nameTries=50, listPages=10, listPage=100;

const once=(messages:SessionMessage[])=>{ const seen=new Set<number>(); return messages.filter(message=>{ const id=idOf(message); if(seen.has(id)) return false; seen.add(id); return true; }); };

export type BranchAnswer={state:'branched',conversation:string}|{state:'refused',error:string,status:number}|{state:'refused',code:string};

async function freeName(engine:ProfileEngine,base:string):Promise<string|null> {
 const titles=new Set<string>();
 for(let page=0;;page++) {
  if(page>=listPages) return null;
  const read=await engine.sessions.list({offset:page*listPage,limit:listPage});
  if(read.state!=='found') return null;
  for(const session of read.sessions) if(session.title) titles.add(session.title);
  if(read.sessions.length<listPage) break;
 }
 for(let n=1;n<=nameTries;n++) { const name=n===1?base:`${base} ${n}`; if(!titles.has(name)) return name; }
 return null;
}

/**
 * The person's own Conversation `conversation` branched from its Agent's reply `reply` (the id the thread draws it by)
 * into the new Conversation `branch` (an id the page chose, which names the branch: the same press asked again makes no
 * second one). Only on a Company whose Conversations run on the Engine's socket, where the branch is the Engine's.
 */
export async function branchConversation(db:Database,service:Service,{company,person,conversation,reply,branch}:{company:string,person:string,conversation:string,reply:number,branch:string}):Promise<BranchAnswer> {
 const refused=(error:string,status:number):BranchAnswer=>({state:'refused',error,status});
 if(!await turnsOnSocket(db,company)) return refused('conversationFailed',409);
 const {data:found,error}=await db.from('conversations').select('id,agent_id,agent_name,hermes_session_id').eq('id',conversation).eq('company_id',company).eq('person_id',person).maybeSingle<Row>();
 if(error) return refused('conversationFailed',503);
 if(!found?.agent_id||!found.hermes_session_id) return refused('conversationNotFound',404);
 const target=await agentEngine(db,{company,agent:found.agent_id});
 if(target.state==='profileMissing') return refused('conversationAgentMissing',409);
 if(target.state!=='found') return refused(target.state==='missing'?'conversationNotFound':'conversationHermesFailed',target.state==='missing'?404:502);
 const {engine}=target;
 const held=heldSession(found.id);
 const session=held&&'session' in held?held.session:found.hermes_session_id;
 // The reply is one the thread draws as a reply: an Agent's answer with words, neither stopped nor cut off nor a question.
 const read=await engine.sessions.all(session);
 if(read.state!=='found') return refused(read.state==='missing'?'conversationNotFound':'conversationHermesFailed',read.state==='missing'?404:502);
 if(read.messages.length>=readMost) return refused('conversationBranchFailed',409);
 // A message the pages read twice (one that came in between two page reads) is counted once.
 const messages=once(read.messages);
 const shown=pageMessages(messages,[],[],found.agent_name,engine.profile,true).find(message=>message.id===reply);
 if(!shown||shown.author!=='agent'||shown.kind||shown.stopped||shown.cut||!shown.body.trim()||isAsked(shown)) return refused('conversationNotFound',404);
 const at=messages.findLastIndex((message:SessionMessage)=>message.role==='assistant'&&idOf(message)===reply);
 const count=messages.slice(0,at+1).filter(carried).length;
 if(at<0||!count) return refused('conversationNotFound',404);
 // Named after the original as the lists name it, in its person's language; with no name free, the Engine names it.
 const {language}=await getI18n();
 const listed=(await listedSessions(db,company,found.agent_id,[found.hermes_session_id]).catch(()=>null))?.get(found.hermes_session_id);
 const title=(listed?.title||listed?.preview||conversationTitle({agent:found.agent_name})).slice(0,titleMost-24);
 const name=await freeName(engine,(language==='ar'?conversationAr:conversationEn).conversationBranchName.replace('{0}',title)).catch(()=>null);
 const opened=await engine.turns.open({conversation:found.id,session});
 if(opened.state==='missing') return refused('conversationAgentMissing',409);
 if(opened.state!=='open') return refused('conversationHermesFailed',502);
 // The Engine's idempotency key is named by the original, its person and the page's branch id together, so the same
 // press asked again gets the same branch back, while an id the page chose can never answer another person's branch or a
 // branch of another Conversation, whatever the Engine keys its branches by.
 const key=`gtmworks-branch:${createHash('sha256').update(`${found.id}:${person}:${branch}`).digest('hex')}`;
 const made=await engine.turns.branch({conversation:found.id,count,...(name?{name}:{}),key});
 if(made.state!=='branched') return refused('conversationBranchFailed',made.state==='empty'?409:502);
 const {data:kept,error:keptError}=await service.rpc('branch_conversation',{c:company,person,original:found.id,conversation:branch,session:made.session});
 if(keptError) return {state:'refused',code:keptError.code??''};
 if(kept!==true) return refused('conversationBranchFailed',409);
 return {state:'branched',conversation:branch};
}

/** Where a Conversation parts from another of its person's (#1491): `from`, the Conversation it was branched from, by
 * its title as the lists name it, and the reply it goes on from (the id the thread draws it by, and its time); and
 * `branches`, the Conversations branched from it, each with the reply it was branched at. Read from the Engine each time
 * and kept nowhere: a branch's session names its parent, and its last carried message is the reply, under the same id.
 * Only the person's own Conversations with the same Agent are named. `may`: its replies can be branched, as the
 * Conversation is its person's own, with an Agent, on a Company whose Conversations run on the Engine's socket.
 * `complete`: false when part of it could not be read yet (the Engine, the rows, a branch the Engine does not list yet),
 * so the page asks again. */
export type ConversationBranches={may:boolean,complete:boolean,from:{conversation:string,title:string,reply:number,at:string}|null,branches:{conversation:string,reply:number}[]};
// shortcut: at most this many branches of one Conversation are read for where they part; upgrade if people branch more.
const branchesMost=10;
const rowPage=1000;

// The carried reply of a branch: its last message from before it started.
// shortcut: read in the newest 1,000 messages of the branch, so a branch that has grown past them shows no line; upgrade
// with the Engine's own row boundary once the pinned Engine names a branch's parting message.
async function partedAt(engine:ProfileEngine,session:string,started:string|null|undefined):Promise<{reply:number,at:string}|null> {
 const start=started?Date.parse(started):Number.NaN;
 if(!Number.isFinite(start)) return null;
 const read=await engine.sessions.all(session);
 if(read.state!=='found') return null;
 const last=read.messages.findLast((message:SessionMessage)=>carried(message)&&Number(message.timestamp)*1000<=start);
 return last?.role==='assistant'?{reply:idOf(last),at:new Date(Number(last.timestamp)*1000).toISOString()}:null;
}

export async function conversationBranches(db:Database,{company,person,conversation}:{company:string,person:string,conversation:string}):Promise<ConversationBranches|null> {
 const [{data:found,error},socket]=await Promise.all([
  db.from('conversations').select('id,agent_id,agent_name,hermes_session_id').eq('id',conversation).eq('company_id',company).eq('person_id',person).maybeSingle<Row>(),
  turnsOnSocket(db,company)]);
 if(error) return null;
 const may=socket&&!!found?.agent_id;
 if(!found?.agent_id||!found.hermes_session_id) return {may,complete:true,from:null,branches:[]};
 // Every row of theirs with this Agent, a page at a time past the database API's cap (as lib/conversation-list.ts rowsOf).
 const rows:Row[]=[]; let rowsError=false;
 for(let from=0;;from+=rowPage) {
  const {data,error:pageError}=await db.from('conversations').select('id,agent_id,agent_name,hermes_session_id').eq('company_id',company).eq('person_id',person).eq('agent_id',found.agent_id).not('hermes_session_id','is',null)
   .order('created_at',{ascending:false}).order('id',{ascending:false}).range(from,from+rowPage-1).returns<Row[]>();
  if(pageError) { rowsError=true; break; }
  rows.push(...data??[]);
  if(!data||data.length<rowPage) break;
 }
 // The lines are left out while the Engine or the rows cannot be read; the replies can still be branched.
 const unread:ConversationBranches={may,complete:false,from:null,branches:[]};
 if(rowsError) return unread;
 const listed=await listedSessions(db,company,found.agent_id,rows.map(row=>row.hermes_session_id!)).catch(()=>null);
 if(!listed) return unread;
 const target=await agentEngine(db,{company,agent:found.agent_id});
 if(target.state!=='found') return unread;
 const own=listed.get(found.hermes_session_id);
 const original=own?.parent?rows.find(row=>row.hermes_session_id===own.parent&&row.id!==found.id):undefined;
 const parted=original?await partedAt(target.engine,found.hermes_session_id,own?.started).catch(()=>null):null;
 const parent=original?listed.get(original.hermes_session_id!):undefined;
 const from=original&&parted?{conversation:original.id,title:parent?.title||parent?.preview||conversationTitle({agent:original.agent_name}),...parted}:null;
 const children=rows.filter(row=>row.id!==found.id&&listed.get(row.hermes_session_id!)?.parent===found.hermes_session_id).slice(0,branchesMost);
 const parts=await Promise.all(children.map(async row=>({conversation:row.id,at:await partedAt(target.engine,row.hermes_session_id!,listed.get(row.hermes_session_id!)?.started).catch(()=>null)})));
 const branches=parts.flatMap(({conversation,at})=>at?[{conversation,reply:at.reply}]:[]);
 // Read whole: this session and every row's are listed, and where each branch parts was found.
 const complete=rows.every(row=>listed.has(row.hermes_session_id!))&&(!original||!!parted)&&parts.every(part=>!!part.at);
 return {may,complete,from,branches};
}
