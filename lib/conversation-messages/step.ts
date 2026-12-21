import 'server-only';
import type { StepDetail } from '../step-detail.mjs';
import { agentEngine, heldSession } from '../engine/handle.mjs';
import type { PageMessage } from '../conversation-steps';
import { pageMessages, type Database } from '../conversation-messages';
import { readableConversation } from '../conversation-access';
import { replyPage } from './speak';

// One Step of a reply opened (#1475, #1753). Where each concern of the Conversation lives: docs/conversation-code.md.

// One Step of a reply opened (#1475): what it opens to (lib/step-detail.mjs), read from the Engine's session each time, as
// the thread draws the reply: found page by page from the newest back, with its turn's context, so its Steps are the ones
// the thread numbers, and only a Conversation's own person reads it, as only they read its replies. Nothing is kept.
export type OpenedStep={state:'found',detail:StepDetail}|{state:'missing'|'notNow'};
export async function conversationStep(db:Database,{company,person,conversation,reply,step}:{company:string,person:string,conversation:string,reply:number,step:number}):Promise<OpenedStep> {
 if(!Number.isSafeInteger(reply)||reply<0||!Number.isSafeInteger(step)||step<0) return {state:'missing'};
 const guarded=await readableConversation<{agent_id:string|null,agent_name:string,hermes_session_id:string|null}>(db,{company,person,conversation,columns:'agent_id,agent_name,hermes_session_id'});
 if(guarded.state==='failed') return {state:'notNow'};
 if(guarded.state==='missing') return {state:'missing'};
 const found=guarded.row;
 if(!found.agent_id||!found.hermes_session_id) return {state:'missing'};
 const target=await agentEngine(db,{company,agent:found.agent_id});
 if(target.state==='missing'||target.state==='invalid'||target.state==='profileMissing'||target.state==='noEngine') return {state:'missing'};
 if(target.state!=='found') return {state:'notNow'};
 const socket=heldSession(conversation);
 const session=socket&&'session' in socket?socket.session:found.hermes_session_id;
 const reader={profile:target.engine.profile};
 let shown:PageMessage|undefined;
 for(let offset=0;!shown;offset+=replyPage) {
  const read=await target.engine.sessions.messages(session,{offset,limit:replyPage});
  if(read.state!=='found') return {state:read.state==='missing'?'missing':'notNow'};
  // Each page is read for the reply alone; only the page that holds it is read again for what its Steps open to.
  const holds=(details:boolean)=>pageMessages(read.messages,read.prefix,read.suffix,found.agent_name,reader,offset===0,undefined,details).find(message=>message.id===reply&&message.author==='agent');
  shown=holds(false)&&holds(true);
  if(!shown&&!read.more) return {state:'missing'};
 }
 const detail=shown.steps?.list[step]?.detail;
 return detail?{state:'found',detail}:{state:'missing'};
}
