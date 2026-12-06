import { createHash } from 'node:crypto';
import { chatOf } from './chats.mjs';
import { call, callTime, NotSent, Refused, TimedOut } from './socket.mjs';

// References (#1501, #1753): a file or an image a person referenced with "@", staged on the Engine for the next Turn,
// and the toolsets "@" offers.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// How long an image staged with no answer in time is waited for after it, to be let go (attachReference).
const lateWait=60000;
// An image staged on the Engine (image.attach_bytes, or image.attach by its path): an answer late on an open socket names
// an image the Engine staged all the same, so it is waited for and let go before the failure is told; a call that failed
// otherwise lets go of the path it named, if any. @param {any} link @param {string} live @param {string} method
// @param {object} params @param {number} wait @param {string} [known]
export async function stageImage(link,live,method,params,wait,known) {
 /** @type {(answer:any)=>void} */
 let take=()=>{}; const arrived=new Promise(resolve=>{ take=resolve; });
 return call(link,method,{session_id:live,...params},wait,{wait:lateWait,take}).catch(async error=>{
  const late=error instanceof TimedOut?await arrived:null;
  const path=typeof late?.path==='string'&&late.path?late.path:known;
  if(path&&!(error instanceof NotSent)) await call(link,'image.detach',{session_id:live,path}).catch(()=>{});
  throw error;
 });
}
/**
 * A file a person referenced with "@" (#1501), staged on the Engine for the Conversation's next Turn with Hermes's own
 * attach methods (tui_gateway/methods_prompt.py, read in the pinned Engine's code): a file with `file.attach`, its bytes
 * given as a data URL and never a path, so the Engine reads nothing of its own disk for it, and answering the `@file:`
 * reference the Engine expands (`ref`); an image with `image.attach_bytes`, which the next submit hands the model, and
 * which answers no reference. lib/conversation-references.mjs reads the bytes inside the Work sandbox first.
 * @param {{conversation:string,name:string,type:string,body:Uint8Array,image:boolean,wait?:number}} staged
 * @returns {Promise<{state:'attached',ref:string|null}|{state:'notOpen'|'refused'|'unreachable'}>}
 */
export async function attachReference({conversation,name,type,body,image,wait=callTime}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 const base64=Buffer.from(body).toString('base64');
 try {
  if(image) {
   // An answer late on an open socket names an image the Engine staged all the same: it is waited for (the send it was
   // staged for holds its Conversation meanwhile, lib/conversation-references.mjs) and let go, so no other send takes it.
   const answer=await stageImage(chat.link,chat.live,'image.attach_bytes',{content_base64:base64,filename:name},wait);
   // The image's path on the Engine names it for `image.detach`, should the send it was staged for not go.
   if(answer?.attached!==true||typeof answer.path!=='string'||!answer.path) return {state:'refused'};
   chat.staged.push(answer.path);
   return {state:'attached',ref:answer.path};
  }
  // The pinned Engine cannot take back a file it wrote (no file.detach): one staged for a send that then did not go is
  // named again when the same file is staged again on that session, not written a second time (#1494, #1696 review).
  const key=createHash('sha256').update(`${name}\0${type}\0${base64}`).digest('hex');
  const kept=chat.unsentFiles.get(key);
  if(kept?.live===chat.live) return {state:'attached',ref:kept.ref};
  const answer=await call(chat.link,'file.attach',{session_id:chat.live,data_url:`data:${/^[\w.+-]+\/[\w.+-]+$/.test(type)?type:'application/octet-stream'};base64,${base64}`,name});
  const ref=typeof answer?.ref_text==='string'&&answer.ref_text.startsWith('@file:')&&!/\s/.test(answer.ref_text.replace(/^@file:(`[^`]*`|"[^"]*"|'[^']*')$/,''))?answer.ref_text:null;
  if(ref) chat.unsentFiles.set(key,{live:chat.live,ref});
  return ref?{state:'attached',ref}:{state:'refused'};
 } catch(error) { return {state:error instanceof Refused?'refused':'unreachable'}; }
}

/** An image staged for a send that did not go, let go (`image.detach {session_id, path}`, tui_gateway/methods_prompt.py):
 * the Engine hands every staged image to the session's next Turn. @param {{conversation:string,path:string}} image
 * @returns {Promise<{state:'detached'|'notOpen'|'unreachable'}>} */
export async function detachImage({conversation,path}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 chat.staged=chat.staged.filter(each=>each!==path);
 try { await call(chat.link,'image.detach',{session_id:chat.live,path}); return {state:'detached'}; }
 catch { return {state:'unreachable'}; }
}

/** The Agent's toolsets as its Conversation's session has them (#1501, `toolsets.list`), for the tools "@" offers; a
 * Conversation whose session this process does not hold has none. @param {{conversation:string}} read
 * @returns {Promise<{state:'read',rows:unknown}|{state:'notOpen'|'unreachable'}>} */
export async function readToolsets({conversation}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 try { return {state:'read',rows:(await call(chat.link,'toolsets.list',{session_id:chat.live}))?.toolsets}; }
 catch { return {state:'unreachable'}; }
}
