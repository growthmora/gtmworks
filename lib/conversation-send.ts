import 'server-only';
import type { supabase } from './supabase';
import { conversationMessagesPage } from './conversation-messages';
import { imageMarkerWords } from './attachments.mjs';
import { isAside, unanswered } from './conversations';
import { carriedRef, type CarriedRef } from './carried-boards.mjs';
import { linkedAgain, linkedChatLines } from './conversation-links.mjs';
import { startConversationTurn, type ConversationStart } from './conversation-start.mjs';
import { readableConversation } from './conversation-access';
import { sessionFor } from './conversation-list';

type Database=Awaited<ReturnType<typeof supabase>>;
// What a send answers: the Turn started (the reply follows on the Conversation's live read), `nothing` for a rerun the
// Conversation has moved past (the page reads the session again), or a refusal with nothing started.
export type EngineSend=ConversationStart|{state:'nothing'};

// A person's message in their Conversation: the next Turn on the Engine's socket, started by lib/conversation-start.mjs,
// which says how. The files the route checked go as their own bytes (#1494), with its links.
// `rerun`: Try again on the Conversation's unanswered last message (#980), or the one a stopped turn (#1330) or a cut one (#1408) follows. The words the page sends must be that message
// (checked here, on the Engine's own session, past any page of tool calls); the Turn is started as any send with the
// same send key (none is started while a Turn runs or waits, #5897: the page follows that one), and the page hides the Turn's own copy of the words by the id the Engine stamps on its row.
/** The files a form carried, each with its bytes, as the Engine is given them. @param chosen the route checked them */
export const turnFilesOf=(chosen:readonly File[])=>Promise.all(chosen.map(async file=>({name:file.name,type:file.type,body:new Uint8Array(await file.arrayBuffer())})));
export async function sendToEngine(db:Database,service:{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>},{company,person,conversation,agent,message,sendKey,images=[],links=[],chats=[],carry=[],rerun=false,messageId,project,idle=false,again=false,pinned=false,via,mark,pressed}:{company:string,person:string,conversation:string,agent?:string,message:string,sendKey:string,images?:File[],links?:string[],chats?:string[],carry?:readonly CarriedRef[],rerun?:boolean,messageId?:number,pinned?:boolean,project?:string,idle?:boolean,again?:boolean,via?:string,mark?:string,pressed?:string}):Promise<EngineSend> {
 // The last message the Conversation draws must be the person's, with these words: another message, a reply or a fresh
 // read that moved on means this press no longer answers the unanswered message. The newest page may be tool calls and
 // results alone (a Turn that failed after more than a page of them), so read older pages until one message is drawn.
 let refs:string[]=[]; let paths:string[]=[];
 // A new message whose last line would read back as an image the person attached is refused here, as the browser's route
 // refuses its own words (#1632): /mcp sends reach the same rule, so an assistant cannot forge an image marker and no new
 // caller can skip it. A row sent again, or a hand-off asked again, is the Engine's own words and keeps them.
 if(!rerun&&!again&&imageMarkerWords(message)) return {state:'refused',error:'imageMarker',status:400};
 // A message the assistant sent keeps its mark when the browser sends its words again (Try again): the same words, not a
 // new attribution, and no new Activity row (#2135).
 let provenance:string|undefined;
 // A press on a page of a chat that is closed, or whose Agent is gone, sends nothing (#4565): it neither makes the Conversation
 // again nor brings it back, as the person's own words do. One asked again under its key is answered by the Turn it started.
 if(pressed&&!rerun&&!again) {
  const read=await readableConversation<{id:string,agent_id:string|null,hermes_session_id:string|null}>(db,{company,person,conversation,columns:'id,agent_id,hermes_session_id'});
  if(read.state==='failed') return {state:'refused',error:'conversationUnread',status:503};
  if(read.state==='missing') return {state:'refused',error:'pagePressChatGone',status:404};
  if(!read.row.agent_id) return {state:'refused',error:'pagePressAgentGone',status:409};
  if((await sessionFor(db,company,read.row.agent_id,read.row.hermes_session_id).catch(()=>null))?.archived) return {state:'refused',error:'pagePressArchived',status:409};
 }
 if(rerun) {
  const read=await readableConversation<{id:string,agent_id:string|null,hermes_session_id:string|null}>(db,{company,person,conversation,columns:'id,agent_id,hermes_session_id'});
  if(read.state==='failed') return {state:'refused',error:'conversationUnread',status:503};
  if(read.state==='missing') return {state:'refused',error:'conversationNotFound',status:404};
  const found=read.row;
  if(!found.agent_id||!found.hermes_session_id) return {state:'refused',error:'conversationNotFound',status:404};
  const target={id:conversation,agent_id:found.agent_id,agent_name:'',hermes_session_id:found.hermes_session_id,person_id:found.person_id};
  // A turn its person stopped (#1330), or one cut off before it replied (#1408), is drawn after the message it answered
  // and is no answer: Try again on it sends that message, the one before it.
  let said=null; let stoppedSeen=false;
  for(let offset=0;;) {
   const page=await conversationMessagesPage(db,company,target,{offset,limit:50});
   if(page.state==='agentMissing') return {state:'refused',error:'conversationAgentMissing',status:409};
   if(page.state!=='found') return {state:'refused',error:page.state==='notSeen'?'conversationNotFound':'conversationUnread',status:page.state==='notSeen'?404:503};
   // A question the Agent asked (#1328), or a limit's line (#3028), is no message of the person's or reply of the Agent's.
   const drawn=page.messages.filter(message=>!isAside(message));
   if(!stoppedSeen&&unanswered(drawn.at(-1))) { drawn.pop(); stoppedSeen=true; }
   said=drawn.at(-1)??null;
   if(said||!page.hasMore) break;
   offset=page.nextOffset;
  }
  if(said?.author!=='person'||said.silent||said.id!==messageId||said.body!==message) return {state:'nothing'};
  provenance=said.via; pressed=said.pressed;
  // So does what it carried (#5173), each asked again as it is now.
  carry=(said.carries??[]).map(carriedRef);
  // Its files and links (#1494) are the Engine's already: their references go again as they were, read from its row.
  refs=(said.files??[]).flatMap(file=>file.ref?[file.ref]:[]); paths=(said.files??[]).flatMap(file=>file.copy?[file.copy]:[]);
  if(!message.trim()&&!images.length&&!refs.length&&!carry.length) return {state:'nothing'};
  // The Conversations it linked (#1505) are checked again, as a new link would be: one no longer the sender's to link
  // refuses the send.
  const again=await linkedAgain(db,{company,person,conversation,refs});
  if(again.state!=='ok') return {state:'refused',error:'conversationLinkRefused',status:403};
  refs=again.refs;
 }
 // The message is the next Turn (#1473), its files of any kind and its links with it (#1494), each file's own bytes, as
 // the route checked them.
 const files=await turnFilesOf(images);
 // The Conversations it links (#1505) head it as Hermes Desktop's `@session:` lines, each checked as the sender's own.
 const linked=await linkedChatLines(db,{company,person,conversation,chats});
 if(linked.state!=='ok') return {state:'refused',error:'conversationLinkRefused',status:403};
 const keep=mark??provenance;
 return startConversationTurn(db,service,{company,person,conversation,agent,message,sendKey,files,links,...(carry.length?{carry}:{}),refs:[...refs,...linked.lines],...(paths.length?{paths}:{}),project,kept:rerun,...(rerun?{rerun:true}:{}),...(idle?{idle:true}:{}),...(again?{again:true}:{}),...(pinned?{pinned:true}:{}),...(via?{via}:{}),...(keep?{mark:keep}:{}),...(pressed?{pressed}:{})});
}
