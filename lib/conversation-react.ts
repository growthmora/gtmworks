import 'server-only';
import type { supabase } from './supabase';
import { agentEngine } from './engine/handle.mjs';
import { turnsOnSocket } from './conversation-start.mjs';
import { emojiOf, rowReactions, type Reaction } from './message-reactions.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;
type Refused={error:string,status:number};
// A person's reaction on their Agent's reply in their private Conversation (#1492; design-reference-conversation/NOTES.md,
// "Reactions"): one of the six, or none to take theirs off. The page names the Conversation, the Engine's row of the reply
// and the reaction; gtmworks checks the person may write in the Company (conversation_can_write: an active Member, not a
// Viewer) and that the Conversation is theirs (its row is read with their session, which only its person reads), then
// the socket holder writes it with the Engine's own `message.react` on the Conversation's session, which keeps it on that
// row (docs/engine-probes/message-reactions.md). The Engine refuses a row that is not that session's, so no page reacts
// on another person's messages. gtmworks stores nothing of it, and it starts no Turn: the Agent hears of it at the start
// of its next one. Only a Company whose Turns run on the Engine's socket takes one; the session is opened there, never
// made. The answer is the person's own reaction on the row now, as the Engine answered.
export async function reactToReply(db:Database,{company,conversation,row,reaction}:{company:string,conversation:string,row:number,reaction:Reaction|null}):Promise<{mine:Reaction|null,agent:Reaction|null}|Refused> {
 const {data:writer}=await db.rpc('conversation_can_write',{c:company});
 if(!writer) return {error:'conversationNotAllowed',status:403};
 const {data:found}=await db.from('conversations').select('agent_id,hermes_session_id').eq('id',conversation).eq('company_id',company).maybeSingle<{agent_id:string|null,hermes_session_id:string|null}>();
 if(!found?.agent_id||!found.hermes_session_id) return {error:'conversationNotFound',status:404};
 if(!await turnsOnSocket(db,company)) return {error:'conversationFailed',status:409};
 const target=await agentEngine(db,{company,agent:found.agent_id});
 if(target.state==='missing') return {error:'conversationNotFound',status:404};
 if(target.state!=='found') return {error:'conversationEngineNotReached',status:502};
 const opened=await target.engine.turns.open({conversation,session:found.hermes_session_id,make:false});
 if(opened.state==='missing') return {error:'conversationNotFound',status:404};
 if(opened.state!=='open') return {error:'conversationEngineNotReached',status:502};
 const done=await target.engine.turns.react({conversation,row,emoji:reaction?emojiOf(reaction):null});
 if(done.state==='missing') return {error:'conversationNotFound',status:404};
 if(done.state!=='reacted') return {error:'conversationEngineNotReached',status:502};
 // An Agent reacts only to the person's message, so none is drawn under its reply (conversation-messages.ts, reactionOn).
 return {mine:rowReactions({reactions:done.reactions})?.mine??null,agent:null};
}
