import 'server-only';
import type { supabase } from './supabase';
import { agentEngine } from './engine/handle.mjs';
import { emojiOf, rowReactions, type Reaction } from './message-reactions.mjs';
import { isReplyRow } from './conversation-messages';
import { conversationForAct } from './conversation-access';

type Database=Awaited<ReturnType<typeof supabase>>;
type SessionMessage=Parameters<typeof isReplyRow>[0];
type Refused={error:string,status:number};
// A person's reaction on their Agent's reply in their private Conversation (#1492; design-reference-conversation/NOTES.md,
// "Reactions"): one of the six, or none to take theirs off. The page names the Conversation, the Engine's row of the reply
// and the reaction; gtmworks checks the person may write in the Company (conversation_can_write: an active Member, not a
// Viewer), that the Conversation is theirs (its row is read with their session, which only its person reads) and that
// the row is its Agent's reply, then the socket holder writes it with the Engine's own `message.react` on the Conversation's session, which keeps it on that
// row (docs/engine-probes/message-reactions.md). The Engine refuses a row that is not that session's, so no page reacts
// on another person's messages. gtmworks stores nothing of it, and it starts no Turn: the Agent hears of it at the start
// of its next one. The session is opened on the Engine's socket, never
// made. The answer is the person's own reaction on the row now, as the Engine answered.
// One reaction at a time for a reply, read, compared and written as one: the Engine's own takes the same emoji off again,
// so two writes of one choice that both read the row before either wrote would leave none. In this server's process,
// which holds every socket of the install (ADR 0046).
const writing=new Map<string,Promise<unknown>>();
export function reactToReply(db:Database,asked:{company:string,conversation:string,row:number,reaction:Reaction|null,person?:string}):Promise<{mine:Reaction|null,agent:Reaction|null}|Refused> {
 const key=`${asked.conversation}:${asked.row}`;
 const done=(writing.get(key)??Promise.resolve()).catch(()=>undefined).then(()=>reactOnce(db,asked));
 writing.set(key,done);
 void done.finally(()=>{ if(writing.get(key)===done) writing.delete(key); }).catch(()=>undefined);
 return done;
}
async function reactOnce(db:Database,{company,conversation,row:drawn,reaction,person}:{company:string,conversation:string,row:number,reaction:Reaction|null,person?:string}):Promise<{mine:Reaction|null,agent:Reaction|null}|Refused> {
 const {data:writer}=await db.rpc('conversation_can_write',{c:company});
 if(!writer) return {error:'conversationNotAllowed',status:403};
 const read=await conversationForAct<{agent_id:string|null,hermes_session_id:string|null}>(db,{company,person:person??'',conversation,columns:'agent_id,hermes_session_id'});
 if(read.state==='failed') return {error:'conversationEngineNotReached',status:502};
 if(read.state==='missing') return {error:'conversationNotFound',status:404};
 const found=read.row;
 if(!found.agent_id||!found.hermes_session_id) return {error:'conversationNotFound',status:404};
 const target=await agentEngine(db,{company,agent:found.agent_id});
 if(target.state==='missing') return {error:'conversationNotFound',status:404};
 if(target.state!=='found') return {error:'conversationEngineNotReached',status:502};
 // The row is a reply the person reads: the Engine keeps a reaction on any row of the session, its person's own message
 // and a tool step too.
 const session=found.hermes_session_id;
 // The Engine may have written the reply on another row since the page drew it (#4477): the reaction goes on the row that
 // holds it now, or on the one drawn where the plugin cannot say.
 const moved=await target.engine.sessions.rowsNow(session,[drawn]);
 const row=(moved.state==='found'?moved.rows.get(drawn)?.row:null)??drawn;
 const reply=await target.engine.sessions.find(session,(each:SessionMessage)=>isReplyRow(each,row,target.engine.profile),{row});
 if(reply.state==='missing'||reply.state==='refused') return {error:'conversationNotFound',status:404};
 if(reply.state!=='found') return {error:'conversationEngineNotReached',status:502};
 // A choice is the reaction the person wants on the row, not a press: the Engine's own takes the same emoji off again
 // (Tapback), so a choice the row already holds, from another tab or a request sent twice, is not sent.
 const held=rowReactions(reply.message?.display_metadata)?.mine??null;
 if(held===reaction) return {mine:held,agent:null};
 const opened=await target.engine.turns.open({conversation,session,resumeOnly:true});
 if(opened.state==='missing') return {error:'conversationNotFound',status:404};
 if(opened.state!=='open') return {error:'conversationEngineNotReached',status:502};
 const react=async()=>{
  const done=await target.engine.turns.react({conversation,row,emoji:reaction?emojiOf(reaction):null});
  return done.state==='reacted'?{state:done.state,mine:rowReactions({reactions:done.reactions})?.mine??null}:{state:done.state,mine:null};
 };
 let done=await react();
 // A reaction written between the read and the write (another tab) is taken off by the same emoji: written once more.
 if(done.state==='reacted'&&reaction&&done.mine!==reaction) done=await react();
 if(done.state==='missing') return {error:'conversationNotFound',status:404};
 if(done.state!=='reacted') return {error:'conversationEngineNotReached',status:502};
 // An Agent reacts only to the person's message, so none is drawn under its reply (conversation-messages.ts, reactionOn).
 return {mine:done.mine,agent:null};
}
