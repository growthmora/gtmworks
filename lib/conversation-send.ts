import 'server-only';
import type { supabase } from './supabase';
import { conversationMessagesPage } from './conversation-messages';
import { isAsked, unanswered } from './conversations';
import { linkedAgain, linkedChatLines } from './conversation-links.mjs';
import { startConversationRun, startConversationTurn, turnsOnSocket, type ConversationStart } from './conversation-start.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;
// What a send answers: the Run started (the reply follows on the Conversation's live read), `nothing` for a rerun the
// Conversation has moved past (the page reads the session again), or a refusal with nothing started.
export type EngineSend=ConversationStart|{state:'nothing'};

// A person's message in their Conversation: one Run on its Engine session, started by lib/conversation-start.mjs, which
// says how. The images the route checked go as their own bytes in the Run's input.
// `rerun`: Try again on the Conversation's unanswered last message (#980), or the one a stopped turn (#1330) or a cut one (#1408) follows. The words the page sends must be that message
// (checked here, on the Engine's own session, past any page of tool calls); the Run is started as any send with the same
// send key, and the page hides the Run's own copy of the words by the id the Engine stamps on its row.
export async function sendToEngine(db:Database,service:{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>},{company,person,conversation,agent,message,sendKey,images=[],links=[],chats=[],rerun=false,messageId,socket,project,idle=false,again=false}:{company:string,person:string,conversation:string,agent?:string,message:string,sendKey:string,images?:File[],links?:string[],chats?:string[],rerun?:boolean,messageId?:number,socket?:boolean,project?:string,idle?:boolean,again?:boolean}):Promise<EngineSend> {
 // The last message the Conversation draws must be the person's, with these words: another message, a reply or a fresh
 // read that moved on means this press no longer answers the unanswered message. The newest page may be tool calls and
 // results alone (a Turn that failed after more than a page of them), so read older pages until one message is drawn.
 let refs:string[]=[];
 if(rerun) {
  const {data:found}=await db.from('conversations').select('id,agent_id,hermes_session_id').eq('id',conversation).eq('company_id',company).eq('person_id',person).maybeSingle<{id:string,agent_id:string|null,hermes_session_id:string|null}>();
  if(!found?.agent_id||!found.hermes_session_id) return {state:'refused',error:'conversationNotFound',status:404};
  const target={id:conversation,agent_id:found.agent_id,agent_name:'',hermes_session_id:found.hermes_session_id};
  // A turn its person stopped (#1330), or one cut off before it replied (#1408), is drawn after the message it answered
  // and is no answer: Try again on it sends that message, the one before it.
  let said=null; let stoppedSeen=false;
  for(let offset=0;;) {
   const page=await conversationMessagesPage(db,company,target,{offset,limit:50});
   if(page.state==='agentMissing') return {state:'refused',error:'conversationAgentMissing',status:409};
   if(page.state!=='found') return {state:'refused',error:page.state==='notSeen'?'conversationNotFound':'conversationUnread',status:page.state==='notSeen'?404:503};
   // A question the Agent asked (#1328) is no message of the person's or reply of the Agent's.
   const drawn=page.messages.filter(message=>!isAsked(message));
   if(!stoppedSeen&&unanswered(drawn.at(-1))) { drawn.pop(); stoppedSeen=true; }
   said=drawn.at(-1)??null;
   if(said||!page.hasMore) break;
   offset=page.nextOffset;
  }
  if(said?.author!=='person'||said.id!==messageId||said.body!==message) return {state:'nothing'};
  // Its files and links (#1494) are the Engine's already: their references go again as they were, read from its row.
  refs=(said.files??[]).flatMap(file=>file.ref?[file.ref]:[]);
  if(!message.trim()&&!images.length&&!refs.length) return {state:'nothing'};
  // The Conversations it linked (#1505) are checked again, as a new link would be: one no longer the sender's to link
  // refuses the send.
  const again=await linkedAgain(db,{company,person,conversation,refs});
  if(again.state!=='ok') return {state:'refused',error:'conversationLinkRefused',status:403};
  refs=again.refs;
 }
 // A Company whose Conversations run their Turns on the Engine's socket (#1473): the message is the next Turn, its files
 // of any kind and its links with it (#1494), each file's own bytes, as the route checked them.
 if(socket??await turnsOnSocket(db,company)) {
  const files=await Promise.all(images.map(async file=>({name:file.name,type:file.type,body:new Uint8Array(await file.arrayBuffer())})));
  // The Conversations it links (#1505) head it as Hermes Desktop's `@session:` lines, each checked as the sender's own.
  const linked=await linkedChatLines(db,{company,person,conversation,chats});
  if(linked.state!=='ok') return {state:'refused',error:'conversationLinkRefused',status:403};
  return startConversationTurn(db,service,{company,person,conversation,agent,message,sendKey,files,links,refs:[...refs,...linked.lines],project,kept:rerun,...(idle?{idle:true}:{}),...(again?{again:true}:{})});
 }
 if(links.length||chats.length) return {state:'refused',error:'conversationFailed',status:400};
 // A project's folder is a session's working folder on the socket alone (#1497): a Run has none.
 if(project) return {state:'refused',error:'projectNotAllowed',status:403};
 const encoded=await Promise.all(images.map(async file=>({content_type:file.type,base64:Buffer.from(await file.arrayBuffer()).toString('base64')})));
 return startConversationRun(db,service,{company,person,conversation,agent,message,sendKey,images:encoded});
}
