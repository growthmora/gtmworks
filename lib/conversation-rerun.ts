import 'server-only';
import type { supabase } from './supabase';
import { conversationMessagesPage } from './conversation-messages';
import { isAsked } from './conversations';
import { startConversationTurn, turnsOnSocket } from './conversation-start.mjs';
import type { EngineSend } from './conversation-send';

type Database=Awaited<ReturnType<typeof supabase>>;
type Service={rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>};

// Regenerate and edit (#1504; design-reference-conversation/NOTES.md, "Regenerate" and "Editing a sent message"): the
// person's own private Conversation run again from one of their messages, named by the Engine's row of it. Regenerate
// sends that message's own words again and is the latest reply's alone: it names the person's last message. An edit
// sends new words for any message of theirs. The Engine cuts the session before that row and goes on from the words, and
// what came after is no longer in the Agent's view (lib/engine/turns/rerun.mjs; docs/engine-probes/conversation-socket.md,
// part 11). gtmworks stores none of it. The message is read from the Engine's session, past any page of tool calls, as
// Try again reads it (lib/conversation-send.ts): its files and links go again as the Engine keeps them, by their own
// references. The send is checked as any send is (start_engine_conversation: an active Member, not a Viewer, their own
// Conversation, its own Agent), with the send key the page chose, so a press whose answer was lost runs once.
// The Engine keeps no earlier version to go back to (part 11): nothing here offers one.
// `nothing`: the session no longer holds that message as the page drew it (another tab ran it again, or the page is
// behind); the page reads the session again.
export async function rerunConversation(db:Database,service:Service,{company,person,conversation,row,message,sendKey}:{company:string,person:string,conversation:string,row:number,message?:string,sendKey:string}):Promise<EngineSend> {
 if(!await turnsOnSocket(db,company)) return {state:'refused',error:'conversationFailed',status:409};
 const {data:found}=await db.from('conversations').select('id,agent_id,hermes_session_id').eq('id',conversation).eq('company_id',company).eq('person_id',person).maybeSingle<{id:string,agent_id:string|null,hermes_session_id:string|null}>();
 if(!found?.agent_id||!found.hermes_session_id) return {state:'refused',error:'conversationNotFound',status:404};
 const target={id:conversation,agent_id:found.agent_id,agent_name:'',hermes_session_id:found.hermes_session_id};
 // The newest page first, then older ones until the message is found: whether a message of the person's comes after it
 // says whether it is still their last.
 let said=null; let later=false;
 for(let offset=0;;) {
  const page=await conversationMessagesPage(db,company,target,{offset,limit:50});
  if(page.state==='agentMissing') return {state:'refused',error:'conversationAgentMissing',status:409};
  if(page.state!=='found') return {state:'refused',error:page.state==='notSeen'?'conversationNotFound':'conversationUnread',status:page.state==='notSeen'?404:503};
  const drawn=page.messages.filter(each=>!isAsked(each));
  const at=drawn.findIndex(each=>each.author==='person'&&each.row===row);
  if(at>=0) { said=drawn[at]; later||=drawn.slice(at+1).some(each=>each.author==='person'); break; }
  later||=drawn.some(each=>each.author==='person');
  if(!page.hasMore) break;
  offset=page.nextOffset;
 }
 if(!said||message===undefined&&later) return {state:'nothing'};
 const words=message??said.body;
 const refs=(said.files??[]).flatMap(file=>file.ref?[file.ref]:[]);
 if(!words.trim()&&!refs.length) return {state:'refused',error:'conversationFailed',status:400};
 // Regenerate's words are the message's own, whose "@" references were staged when it was sent (`kept`); an edit's are
 // new, and are checked as a send's.
 const sent=await startConversationTurn(db,service,{company,person,conversation,message:words,sendKey,refs,kept:message===undefined,from:row});
 if(sent.state==='refused'&&sent.error==='conversationHermesFailed') return {...sent,error:'conversationRerunFailed'};
 if(sent.state==='refused'&&sent.error==='conversationEngineBusy') return {...sent,error:'conversationRerunBusy'};
 return sent;
}
