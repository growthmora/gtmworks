import 'server-only';
import { readAloudable } from '../conversations';
import { agentEngine } from '../engine/handle.mjs';
import { speechParts } from '../reply-speech.mjs';
import type { PageMessage } from '../conversation-steps';
import { heldBeside, pageMessages, type Database } from '../conversation-messages';
import { readableConversation } from '../conversation-access';

// A reply read aloud (#1482, #1753). Where each concern of the Conversation lives: docs/conversation-code.md.

// One part of an Agent's reply read aloud (#1482), spoken by the Engine's own speech route with the Agent's own voice
// (lib/engine/speech.mjs speakText; the profile's tts.* settings, as Listen plays them, #162). The page names the
// Conversation, the reply and the part; the words are read from the Engine's session each time, never taken from the
// browser, so a person can only hear what their own Agent said to them. The Conversation's owner or an Administrator of
// its Company asks (lib/conversation-access). gtmworks supplies no key and keeps no sound: the answer is the Engine's data
// URL, passed on once. `parts` is how many parts the reply has (lib/reply-speech.mjs), so the page asks
// for the next while one plays. `unavailable` is a profile with no voice engine it can use; `notNow` an Engine that
// cannot be reached now; `missing` a Conversation, a reply or a part that is not there.
export type SpokenPart={state:'spoken',dataUrl:string,mimeType:string|null,part:number,parts:number}|{state:'missing'|'unavailable'|'notNow'|'failed'};
// The thread's own page of messages (the page asks for 50), read the same way here.
export const replyPage=50;
export async function speakConversationReply(db:Database,{company,person,conversation,reply,part}:{company:string,person:string,conversation:string,reply:number,part:number}):Promise<SpokenPart> {
 if(!Number.isSafeInteger(reply)||reply<0||!Number.isSafeInteger(part)||part<0) return {state:'missing'};
 const guarded=await readableConversation<{agent_id:string|null,agent_name:string,hermes_session_id:string|null}>(db,{company,person,conversation,columns:'agent_id,agent_name,hermes_session_id'});
 if(guarded.state==='failed') return {state:'notNow'};
 if(guarded.state==='missing') return {state:'missing'};
 const found=guarded.row;
 if(!found.agent_id||!found.hermes_session_id) return {state:'missing'};
 const target=await agentEngine(db,{company,agent:found.agent_id});
 if(target.state==='missing'||target.state==='invalid'||target.state==='profileMissing') return {state:'missing'};
 if(target.state==='noEngine') return {state:'unavailable'};
 if(target.state!=='found') return {state:'notNow'};
 // The reply is found as the thread draws it, page by page from the newest back, each page with its turns' context: so
 // only a reply the thread offers Read aloud under is spoken (never an Agent's interim words in a turn, nor a stopped or
 // cut one), as far back as the thread reaches, and a recent reply costs one page.
 let shown:PageMessage|undefined;
 for(let offset=0;!shown;offset+=replyPage) {
  const read=await target.engine.sessions.messages(found.hermes_session_id,{offset,limit:replyPage});
  if(read.state!=='found') return {state:read.state==='missing'?'missing':'notNow'};
  const held=await heldBeside([...read.prefix,...read.messages,...read.suffix],target.engine,company);
  shown=pageMessages(read.messages,read.prefix,read.suffix,found.agent_name,{profile:target.engine.profile,held},offset===0).find(message=>message.id===reply);
  if(!shown&&!read.more) return {state:'missing'};
 }
 if(!readAloudable(shown)) return {state:'missing'};
 const parts=speechParts(shown.body);
 if(part>=parts.length) return {state:'missing'};
 const spoken=await target.engine.speech.speak({text:parts[part]});
 if(spoken.state==='spoken') return {state:'spoken',dataUrl:spoken.dataUrl,mimeType:spoken.mimeType,part,parts:parts.length};
 if(spoken.state==='unavailable') return {state:'unavailable'};
 return {state:spoken.state==='unreachable'?'notNow':'failed'};
}
