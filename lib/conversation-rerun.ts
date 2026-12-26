import 'server-only';
import type { supabase } from './supabase';
import { conversationMessagesPage } from './conversation-messages';
import { isAsked } from './conversations';
import { readConversationFile } from './conversation-messages/files';
import { stagedReferences } from './conversation-references.mjs';
import { editedWords } from './reference-text.mjs';
import { carriedRef } from './carried-boards.mjs';
import { startConversationTurn } from './conversation-start.mjs';
import { readableConversation } from './conversation-access';
import { linkedAgain } from './conversation-links.mjs';
import { agentEngine } from './engine/handle.mjs';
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
// references, and its images as their own bytes. The send is checked as any send is (start_engine_conversation: an active Member, not a Viewer, their own
// Conversation, its own Agent), with the send key the page chose, so a press whose answer was lost runs once.
// The Engine keeps no earlier version to go back to (part 11): nothing here offers one.
// The Engine may have written the message on another row since the page drew it (#4477): one no page of the session holds on
// `row` is looked for on the row that holds it now, and run again from there.
// `nothing`: the session no longer holds that message as the page drew it (another tab ran it again, or the page is
// behind); the page reads the session again.
export async function rerunConversation(db:Database,service:Service,{company,person,conversation,row,message,sendKey}:{company:string,person:string,conversation:string,row:number,message?:string,sendKey:string}):Promise<EngineSend> {
 const read=await readableConversation<{id:string,agent_id:string|null,hermes_session_id:string|null}>(db,{company,person,conversation,columns:'id,agent_id,hermes_session_id'});
 if(read.state==='failed') return {state:'refused',error:'conversationUnread',status:503};
 if(read.state==='missing') return {state:'refused',error:'conversationNotFound',status:404};
 const found=read.row;
 if(!found.agent_id||!found.hermes_session_id) return {state:'refused',error:'conversationNotFound',status:404};
 const target={id:conversation,agent_id:found.agent_id,agent_name:'',hermes_session_id:found.hermes_session_id,person_id:found.person_id};
 // The newest page first, then older ones until the message is found: whether a message of the person's comes after it
 // says whether it is still their last.
 let said=null; let later=false; let from=row;
 for(let offset=0;;) {
  const page=await conversationMessagesPage(db,company,target,{offset,limit:50});
  if(page.state==='agentMissing') return {state:'refused',error:'conversationAgentMissing',status:409};
  if(page.state!=='found') return {state:'refused',error:page.state==='notSeen'?'conversationNotFound':'conversationUnread',status:page.state==='notSeen'?404:503};
  const drawn=page.messages.filter(each=>!isAsked(each));
  const at=drawn.findIndex(each=>each.author==='person'&&each.row===from);
  if(at>=0) { said=drawn[at]; later||=drawn.slice(at+1).some(each=>each.author==='person'); break; }
  later||=drawn.some(each=>each.author==='person');
  if(page.hasMore) { offset=page.nextOffset; continue; }
  if(from!==row) break;
  const engine=await agentEngine(db,{company,agent:found.agent_id});
  const moved=engine.state==='found'?await engine.engine.sessions.rowsNow(found.hermes_session_id,[row]):null;
  const now=moved?.state==='found'?moved.rows.get(row)?.row:null;
  if(!now||now===row) break;
  from=now; later=false; offset=0;
 }
 if(!said||message===undefined&&later) return {state:'nothing'};
 // Its images go again as their own bytes, read from the Engine's session as the page opens them, and staged on the
 // session before the cut takes the row that held them.
 const files=[];
 for(const file of said.files??[]) {
  if(!file.image||!file.key) continue;
  const read=await readConversationFile(db,{company,person,conversation,file:file.key});
  if(read.state!=='found') return {state:'refused',error:'conversationRerunFailed',status:502};
  files.push({name:read.name,type:read.type,body:read.body});
 }
 const kept=(said.files??[]).flatMap(file=>file.ref?[file.ref]:[]); const paths=(said.files??[]).flatMap(file=>file.copy?[file.copy]:[]);
 // The Conversations and Team chats it linked are checked again as Try again checks them (CodeRabbit on #3726): one the
 // sender may no longer link refuses the run, and nothing goes to the Engine.
 const again=await linkedAgain(db,{company,person,conversation,refs:kept});
 if(again.state!=='ok') return {state:'refused',error:'conversationLinkRefused',status:403};
 const refs=again.refs;
 // The board and the Tasks and nodes it carried (#5173) go again with either, asked again as they are now.
 const carry=(said.carries??[]).map(carriedRef);
 // An edit changes the words only: the "@" references the message began with are the row's own, as the Engine staged
 // them, and go first as they were. Only the staged files the row named stay as they are (`kept`); any other reference
 // in the words is checked and staged as a new message's. The cites it carried (#5034) stay after its new words.
 const words=message===undefined?said.body:editedWords(said.body,message);
 if(!words.trim()&&!refs.length&&!files.length&&!carry.length) return {state:'refused',error:'conversationFailed',status:400};
 const sent=await startConversationTurn(db,service,{company,person,conversation,message:words,sendKey,refs,...(carry.length?{carry}:{}),...(paths.length?{paths}:{}),files,kept:message===undefined?true:stagedReferences(said.body),from,latest:message===undefined,...(message===undefined&&said.via?{mark:said.via}:{}),...(message===undefined&&said.pressed?{pressed:said.pressed}:{})});
 if(sent.state==='refused'&&sent.error==='conversationHermesFailed') return {...sent,error:'conversationRerunFailed'};
 if(sent.state==='refused'&&sent.error==='conversationEngineBusy') return {...sent,error:'conversationRerunBusy'};
 return sent;
}
