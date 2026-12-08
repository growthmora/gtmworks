import { createHash } from 'node:crypto';
import { listSocketUploads } from '../files.mjs';
import { chatOf } from './chats.mjs';
import { call, callTime, NotSent, Refused, TimedOut } from './socket.mjs';

// References (#1501, #1753): a file or an image a person referenced with "@", staged on the Engine for the next Turn,
// and the toolsets "@" offers; an image staged with no path known here, let go before the next submit (#1761).
// Where each concern of the Conversation lives: docs/conversation-code.md.

// How long an image staged with no answer in time is waited for after it, to be let go (attachReference).
const lateWait=60000;
// An image staged on the Engine (image.attach_bytes, or image.attach by its path): an answer late on an open socket names
// an image the Engine staged all the same, so it is waited for and let go before the failure is told; a call that failed
// otherwise lets go of the path it named, if any. One that may have staged an image whose path is never known (no answer
// by the end of `late`, or a socket that closed on the call) leaves the session uncertain (#1761).
// @param {any} chat @param {string} method @param {object} params @param {number} wait @param {string} [known]
// @param {number} [late]
export async function stageImage(chat,method,params,wait,known,late=lateWait) {
 const {link,live}=chat; const began=Date.now();
 /** @type {(answer:any)=>void} */
 let take=()=>{}; const arrived=new Promise(resolve=>{ take=resolve; });
 return call(link,method,{session_id:live,...params},wait,{wait:late,take}).catch(async error=>{
  if(error instanceof NotSent) throw error;
  const answer=error instanceof TimedOut?await arrived:null;
  const path=typeof answer?.path==='string'&&answer.path?answer.path:known;
  if(path) await letImageGo(chat,path,{live,since:began});
  else if(!(error instanceof Refused)) doubt(chat,{live,since:began});
  throw error;
 });
}

// A session that may hold an image staged with no message of its own (#1761): the Engine hands every staged image to the
// session's next prompt.submit (tui_gateway/methods_prompt.py), and has no call that lists them. Held on the chat as the
// live session it is about, when the uncertain staging began (epoch milliseconds) and the paths known; a fresh object each
// time, so a doubt raised while one is cleared is not lost with it.
/** @param {any} chat @param {{live:string,since:number,path?:string}} doubted */
function doubt(chat,{live,since,path}) {
 const held=chat.uncertain?.live===live?chat.uncertain:null;
 chat.uncertain={live,since:Math.min(since,held?.since??since),paths:new Set([...(held?.paths??[]),...(path?[path]:[])])};
}
/** An image staged on the session let go by its path (`image.detach`); one whose detach fails leaves the session
 * uncertain (#1761). @param {any} chat @param {string} path @param {{live?:string,since?:number}} [at] */
export async function letImageGo(chat,path,{live=chat.live,since=Date.now()}={}) {
 try { await call(chat.link,'image.detach',{session_id:live,path}); }
 catch { doubt(chat,{live,since,path}); }
}
// How far before the uncertain staging began an image in the profile's folder is taken as possibly its: the Engine's clock
// may not be this process's.
const clockSlack=10*60*1000;
// A path no image is staged under: `image.detach` of it lets nothing go and answers the staged count (line 18.20).
const noImage='gtmworks-no-image';
/**
 * Before the next submit on a session held as uncertain (#1761): every image it can name is let go with `image.detach`
 * (the paths known, and each `upload_*` file the Engine wrote in the profile's images folder since the uncertain staging
 * began), but the submit's own (`own`), and the session is sure again only once the Engine's `count` says nothing else
 * stays staged. Should the count stay above, every `upload_*` file of the folder is let go, whatever its time: the
 * Engine's clock may be far from this process's. False when it cannot get there (the Engine not reached, or the count
 * still above the submit's own): the submit must not go then. A session the Engine made again since (its restart)
 * holds nothing of the old one's.
 * @param {any} chat @param {string[]} own @returns {Promise<boolean>}
 */
export async function clearStrayImages(chat,own) {
 const held=chat.uncertain;
 if(!held) return true;
 if(held.live!==chat.live) { chat.uncertain=null; return true; }
 for(const since of [held.since-clockSlack,-Infinity]) {
  const listed=await listSocketUploads({...chat.link.connection,profile:chat.profile},since);
  if(listed.state!=='found') return false;
  const named=[...new Set([...held.paths,...listed.paths])].filter(path=>!own.includes(path));
  let count=NaN;
  try { for(const path of named.length?named:[noImage]) count=Number((await call(chat.link,'image.detach',{session_id:held.live,path}))?.count); }
  catch { return false; }
  if(count===own.length) { if(chat.uncertain===held) chat.uncertain=null; return true; }
 }
 return false;
}
/**
 * A file a person referenced with "@" (#1501), staged on the Engine for the Conversation's next Turn with Hermes's own
 * attach methods (tui_gateway/methods_prompt.py, read in the pinned Engine's code): a file with `file.attach`, its bytes
 * given as a data URL and never a path, so the Engine reads nothing of its own disk for it, and answering the `@file:`
 * reference the Engine expands (`ref`); an image with `image.attach_bytes`, which the next submit hands the model, and
 * which answers no reference. lib/conversation-references.mjs reads the bytes inside the Work sandbox first.
 * `wait` and `late` (tests): how long its answer is waited for, and how long more a late one is.
 * @param {{conversation:string,name:string,type:string,body:Uint8Array,image:boolean,wait?:number,late?:number}} staged
 * @returns {Promise<{state:'attached',ref:string|null}|{state:'notOpen'|'refused'|'unreachable'}>}
 */
export async function attachReference({conversation,name,type,body,image,wait=callTime,late=lateWait}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 const base64=Buffer.from(body).toString('base64');
 try {
  if(image) {
   // An answer late on an open socket names an image the Engine staged all the same: it is waited for (the send it was
   // staged for holds its Conversation meanwhile, lib/conversation-references.mjs) and let go, so no other send takes it.
   const answer=await stageImage(chat,'image.attach_bytes',{content_base64:base64,filename:name},wait,undefined,late);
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
 // One the Engine could not let go leaves the session uncertain, cleared before its next submit (#1761).
 try { await call(chat.link,'image.detach',{session_id:chat.live,path}); return {state:'detached'}; }
 catch { doubt(chat,{live:chat.live,since:Date.now(),path}); return {state:'unreachable'}; }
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
