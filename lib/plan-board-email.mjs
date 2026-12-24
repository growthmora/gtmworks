import { createHash, timingSafeEqual } from 'node:crypto';
import { request as send } from 'node:http';
import { emailInPath, gateHeaders, isGateKey, largestFile, largestMessage, mailDomain } from '../addons/plan-board/contract.mjs';
import { filesOf } from '../addons/plan-board/mail-in.mjs';
import { planBoardAddress } from './web-place.mjs';
import { sameContract, updatingRefusal } from './plan-board-contract.mjs';
import { fileType, forgetFiles, storeUpload } from './plan-board-files.mjs';
import { isUuid } from './uuid.mjs';

// Email into the Plan board (#1396, spec #1365 stories 97 and 98): a Plan card emailed into a board, or a comment into a
// card, at its own address. Receiving is an install-wide setting of the install owner, off until set: the domain the
// install receives email at (PLAN_BOARD_RECEIVING_DOMAIN, whose mail goes to the install's mail service) and a secret
// that service hands each message over with (PLAN_BOARD_RECEIVING_SECRET), both in .env.install
// (docs/plan-board-email.md). Only gtmworks's web server reads them: the secret never reaches the Add-on, a browser, a
// log or the database, and no screen shows it. Until both are set, no address is offered and every message is refused.
//
// The mail service posts each message whole (RFC 5322) to /api/plan-board-email, with the secret as a bearer token or as
// the password of the address's basic sign-in, and the addresses it delivered it to in `?to=` when it knows them. The
// gate passes it on to the Add-on (addons/plan-board/contract.mjs emailInPath) with the gate key and the receiving
// domain, and answers with the Add-on's answer: 201 taken, 202 dropped (a sender the address does not take), 404 an address
// that is nobody's, which the mail service bounces to its sender.
//
// A message with files (#1834) is first handed over as its head alone with `mailAsk` for the Company it would be written
// in: the gate stores each of its files there, as an upload is (plan-board-files.mjs), and then hands the whole message
// over with `mailFiles` naming them. A message the Add-on refuses below 500 has its stored files deleted at once; on a
// 5xx or no answer they are left on the upload list, which the worker clears if no row took them (as an upload's are).

/** The longest secret the gate takes, and the shortest: 32 characters, as a key the owner makes is. */
const shortestSecret=32, longestSecret=512;
/** The install's receiving domain and the secret its mail service hands messages over with; null while either is not set. */
export function emailReceiving(env=process.env) {
 const domain=env.PLAN_BOARD_RECEIVING_DOMAIN?.trim().toLowerCase(), secret=env.PLAN_BOARD_RECEIVING_SECRET?.trim();
 if(!domain||!mailDomain.test(domain)||!secret||secret.length<shortestSecret||secret.length>longestSecret||/[^\x21-\x7e]/.test(secret)) return null;
 return {domain,secret};
}
/** @param {string} a @param {string} b */
const same=(a,b)=>timingSafeEqual(createHash('sha256').update(a).digest(),createHash('sha256').update(b).digest());
/** The secret a request carries: its bearer token, or its basic sign-in's password. @param {Headers} headers */
function secretOf(headers) {
 const said=headers.get('authorization')??'';
 const bearer=/^Bearer\s+(\S+)$/i.exec(said);
 if(bearer) return bearer[1];
 const basic=/^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(said);
 if(!basic) return '';
 const pair=Buffer.from(basic[1],'base64').toString('utf8');
 return pair.slice(pair.indexOf(':')+1);
}
const answered=(/** @type {number} */ status,/** @type {string} */ error)=>Response.json({error},{status,headers:{'Cache-Control':'no-store'}});

/**
 * A message's head: its headers and the empty line after them, as the gate first hands it over to learn its Company.
 * @param {Buffer} body
 */
function headOf(body) {
 const crlf=body.indexOf('\r\n\r\n'), lf=body.indexOf('\n\n');
 const end=crlf>=0&&(lf<0||crlf<lf)?crlf+4:lf>=0?lf+2:body.length;
 return body.subarray(0,end);
}

/**
 * A message the install's mail service hands over, passed on to the Add-on with its answer; the missing page while the
 * install receives no email or runs no Add-on, or for a request without the secret.
 * @param {Request} request @param {{to?:string,env?:NodeJS.ProcessEnv,store?:typeof storeUpload,forget?:typeof forgetFiles,fetching?:typeof fetch}} [options]
 * `to`: the addresses it was delivered to, as `?to=` named them; `store` and `forget`: the file storage, and `fetching` the
 * ask of the Add-on's contract, for the tests.
 */
export async function planBoardEmailIn(request,{to:named='',env=process.env,store=storeUpload,forget=forgetFiles,fetching=fetch}={}) {
 const receiving=emailReceiving(env);
 const address=planBoardAddress(env), key=env.PLAN_BOARD_KEY?.trim();
 if(!receiving||!address||!isGateKey(key)||!same(secretOf(request.headers),receiving.secret)) return answered(404,'notFound');
 // An Add-on built with another contract, one an update left running, is handed nothing: the mail service is answered
 // 503, and the message is sent again later (#3429, docs/plan-board-email.md).
 const origin=(()=>{ try { return new URL(/** @type {string} */(address)).origin; } catch { return null; } })();
 if(origin&&await sameContract({origin,key:/** @type {string} */(key)},{fetching})===false) return updatingRefusal();
 const declared=Number(request.headers.get('content-length'));
 if(declared>largestMessage) return answered(413,'messageTooLarge');
 // Read whole, at most the largest message, before the Add-on is asked.
 const parts=[];
 let size=0;
 if(request.body) for await (const part of /** @type {AsyncIterable<Uint8Array>} */(request.body)) {
  size+=part.length;
  if(size>largestMessage) return answered(413,'messageTooLarge');
  parts.push(part);
 }
 const body=Buffer.concat(parts);
 const to=named.split(',').map(one=>one.trim().toLowerCase()).filter(one=>/^[^\s@,<>]+@[^\s@,<>]+$/.test(one)).slice(0,50);
 /** Hand `body` to the Add-on, with these headers, as its answer's status and words. @param {Buffer} body @param {Record<string,string>} extra */
 const handOver=(/** @type {Buffer} */ body,/** @type {Record<string,string>} */ extra)=>new Promise((resolve,reject)=>{
  const outgoing=send(new URL(emailInPath,address),{method:'POST',headers:{[gateHeaders.key]:/** @type {string} */(key),[gateHeaders.receiving]:receiving.domain,
   [gateHeaders.mailTo]:to.join(','),'content-type':'message/rfc822','content-length':String(body.length),...extra}},answer=>{
   /** @type {Buffer[]} */
   const back=[];
   answer.on('data',chunk=>back.push(chunk));
   answer.on('end',()=>{
    const text=Buffer.concat(back).toString('utf8');
    let said;
    try { said=JSON.parse(text); } catch { said={error:'unavailable'}; }
    resolve({status:answer.statusCode??502,said});
   });
   answer.on('error',reject);
  });
  outgoing.setTimeout(30000,()=>outgoing.destroy(new Error('timed out')));
  outgoing.on('error',reject);
  outgoing.end(body);
 });
 try {
  const files=filesOf(body);
  /** @type {Array<{part:number,id:string,size:number,type:string}>} */
  const stored=[];
  let company='';
  /** @type {unknown} */
  let accepted=null;
  if(files.length) {
   const ask=await handOver(headOf(body),{[gateHeaders.mailAsk]:'company'});
   if(ask.status!==200) return Response.json(ask.said,{status:ask.status,headers:{'Cache-Control':'no-store'}});
   company=isUuid(ask.said?.company)?ask.said.company.toLowerCase():'';
   // The one address the Add-on accepted, which takes the files with the message (#1834).
   accepted=company&&ask.said?.to&&typeof ask.said.to==='object'?ask.said.to:null;
   // Each file the storage takes, named by its place among the message's files; one over `largestFile` is left out.
   for(const [part,file] of files.entries()) {
    if(!accepted||file.bytes.length>largestFile) continue;
    const kept=await store(company,new Blob([file.bytes]).stream(),fileType(file.type)).catch(()=>null);
    if(kept&&!('tooLarge' in kept)) stored.push({part,id:kept.id,size:kept.size,type:kept.type});
   }
  }
  const pinned=stored.length&&accepted?{[gateHeaders.mailFiles]:JSON.stringify(stored),[gateHeaders.mailAt]:JSON.stringify(accepted)}:{};
  const answer=await handOver(body,pinned);
  if(company&&accepted&&stored.length&&answer.status!==201&&answer.status<500) await forget(company,stored.map(one=>one.id)).catch(()=>{});
  return Response.json(answer.said,{status:answer.status,headers:{'Cache-Control':'no-store'}});
 } catch {
  // The Add-on did not answer: the mail service tries again later.
  return answered(503,'unavailable');
 }
}
