import 'server-only';
import type { StepDetail } from '../step-detail.mjs';
import { openedChanges, type FileChange } from '../file-changes.mjs';
import { agentEngine, heldSession } from '../engine/handle.mjs';
import type { PageMessage } from '../conversation-steps';
import { pageMessages, type Database } from '../conversation-messages';
import { readableConversation } from '../conversation-access';
import { replyPage } from './speak';

// One Step of a reply opened (#1475, #1753), or one file its Turn changed (#5485). Where each concern of the Conversation lives: docs/conversation-code.md.

// One Step of a reply opened (#1475): what it opens to (lib/step-detail.mjs), read from the Engine's session each time, as
// the thread draws the reply: found page by page from the newest back, with its turn's context, so its Steps are the ones
// the thread numbers, and whoever reads the Conversation reads it (lib/conversation-access), nobody else. Nothing is kept.
export type OpenedStep={state:'found',detail:StepDetail}|{state:'missing'|'notNow'};
type Asked={company:string,person:string,conversation:string,reply:number};
export async function conversationStep(db:Database,{step,...asked}:Asked&{step:number}):Promise<OpenedStep> {
 const read=await openedReply(db,asked,'steps');
 if(read.state!=='found') return read;
 const detail=read.message.steps?.list[step]?.detail;
 return detail?{state:'found',detail}:{state:'missing'};
}
// What a Turn changed in one file (#5485), by the row and place of its newest change (`at`), which stay its own
// whatever earlier rows a read reaches, so another file's lines never answer for it: every edit of it in order, less what a
// Step leaves out. Read as a Step is, and no path is in it.
export type OpenedChange={state:'found',changes:FileChange[]}|{state:'missing'|'notNow'};
export async function conversationChange(db:Database,{file,...asked}:Asked&{file:string}):Promise<OpenedChange> {
 const read=await openedReply(db,asked,'changes');
 if(read.state!=='found') return read;
 const changes=read.message.changed?.find(each=>each.at===file)?.changes;
 return changes&&changes.some(change=>change.kind!=='gone')?{state:'found',changes:openedChanges(changes)}:{state:'missing'};
}
// A reply as the thread draws it, with the details asked for.
async function openedReply(db:Database,{company,person,conversation,reply}:Asked,details:'steps'|'changes'):Promise<{state:'found',message:PageMessage}|{state:'missing'|'notNow'}> {
 if(!Number.isSafeInteger(reply)||reply<0) return {state:'missing'};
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
  // Each page is read for the reply alone; only the page that holds it is read again for the details.
  const holds=(wanted?:typeof details)=>pageMessages(read.messages,read.prefix,read.suffix,found.agent_name,reader,offset===0,undefined,wanted).find(message=>message.id===reply&&message.author==='agent');
  shown=holds()&&holds(details);
  if(!shown&&!read.more) return {state:'missing'};
 }
 return {state:'found',message:shown};
}
