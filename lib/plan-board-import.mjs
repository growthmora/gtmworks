import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { hostsOf, importSource, keyHostAllowed, largestFile, namedHost } from '../addons/plan-board/contract.mjs';
import { guardedLookup } from './link-card.mjs';
import { fileType, storeUpload } from './plan-board-files.mjs';

// An imported Plan board's attachment files (#1398, spec #1365 story 99): fetched by gtmworks's gate (lib/plan-board-gate.mjs)
// from the board's source, once, with the key and token the Company's Administrator typed on the import page, and stored
// in the Company's folder as a page's upload is (lib/plan-board-files.mjs). The key and token live in the one request
// that carries them: this file sends them to the source alone, in the header the source reads them from, and keeps,
// logs and answers nothing of them. Only an address the contract allows is fetched (contract.mjs importSource): https, a
// named host, the path the source keeps a card's uploaded file at. A redirect is followed to another https address of a
// named host at most three times, the key left behind once it leaves the source's own origin. Each connection resolves its
// host through link cards' guarded resolver (lib/link-card.mjs guardedLookup), so a name that points inside the install's
// own network is refused at the moment of connecting, every redirect included.
// The key goes only to a host the install lists in PLAN_BOARD_IMPORT_HOSTS, exactly (a name under a listed one is not it);
// with none listed, no file is fetched with a key, and the board's files stay links.
// PLAN_BOARD_IMPORT_FILES_ADDRESS names another origin to fetch the same paths from, for the browser suite's fake source.

/** The hosts this install lets an import send its key and token to (PLAN_BOARD_IMPORT_HOSTS). @param {NodeJS.ProcessEnv} [env] */
export const importHosts=(env=process.env)=>hostsOf(env.PLAN_BOARD_IMPORT_HOSTS);

/** A key or a token as the page sends it: letters, digits and `._~-`, 8 to 512 of them. @param {unknown} value */
export const credentialOf=value=>typeof value==='string'&&/^[A-Za-z0-9._~-]{8,512}$/.test(value)?value:null;
/** The origin a test's fake source answers at, on this machine alone; null on an install. */
function fakeSource(env=process.env) {
 const named=env.PLAN_BOARD_IMPORT_FILES_ADDRESS?.trim();
 if(!named) return null;
 try {
  const url=new URL(named);
  const loopback=url.hostname==='localhost'||url.hostname==='[::1]'||/^127(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(url.hostname);
  return url.protocol==='http:'&&loopback?url.origin:null;
 } catch { return null; }
}
/** Whether a redirect may be followed: https on a named host, as the source's own address is. @param {URL} url */
const followable=url=>url.protocol==='https:'&&!url.username&&!url.password&&namedHost(url.hostname);

/**
 * One GET that follows no redirect, through a resolver that refuses an address inside the install's network: the answer
 * as fetch's, its body unread.
 * @param {URL} url @param {{headers:Record<string,string>,signal:AbortSignal}} init @param {typeof dnsLookup} [resolve]
 * @returns {Promise<Response>}
 */
export function guardedGet(url,{headers,signal},resolve=dnsLookup) {
 return new Promise((done,failed)=>{
  const client=url.protocol==='https:'?https:http;
  const request=client.get(url,{headers,signal,lookup:guardedLookup(resolve)},answer=>{
   const status=answer.statusCode??0;
   const said=new Headers();
   for(const [name,value] of Object.entries(answer.headers)) if(value!==undefined) said.set(name,Array.isArray(value)?value.join(', '):value);
   try {
    done(new Response([204,205,304].includes(status)?(answer.resume(),null):/** @type {ReadableStream} */(Readable.toWeb(answer)),{status,headers:said}));
   } catch(error) { answer.destroy(); failed(error); }
  });
  request.on('error',failed);
 });
}

/**
 * An imported attachment's file fetched from its source with the Administrator's key and stored in the Company's
 * folder: the stored file, for the Add-on to take, or why it did not come in (contract.mjs importFailures).
 * @param {string} company @param {string} source the address the Add-on gave @param {{key:string,token:string}} credential
 * @param {{fetching?:(url:URL,init:{headers:Record<string,string>,redirect?:'manual',signal:AbortSignal})=>Promise<Response>,store?:typeof storeUpload,env?:NodeJS.ProcessEnv}} [options]
 * @returns {Promise<{stored:{id:string,size:number,type:string}}|{failed:string}|{notAllowed:true}>} `notAllowed`: the
 *  source's host is not one the install lists, and nothing was sent
 */
export async function importedFile(company,source,credential,{fetching,store=storeUpload,env=process.env}={}) {
 const at=importSource(source);
 if(!at) return {failed:'notSource'};
 if(!keyHostAllowed(at.hostname,importHosts(env))) return {notAllowed:true};
 const fake=fakeSource(env);
 // The browser suite's fake source answers on this machine's loopback, which the guarded resolver refuses.
 const get=fetching??(fake?fetch:guardedGet);
 let url=fake?new URL(`${at.pathname}`,fake):at;
 const own=url.origin;
 const authorization=`OAuth oauth_consumer_key="${credential.key}", oauth_token="${credential.token}"`;
 /** @type {Response|null} */
 let answer=null;
 for(let hops=0;;hops++) {
  answer=await get(url,{headers:{'accept-encoding':'identity',...url.origin===own?{authorization}:{}},redirect:'manual',signal:AbortSignal.timeout(60000)}).catch(()=>null);
  if(!answer) return {failed:'unavailable'};
  if(![301,302,303,307,308].includes(answer.status)) break;
  await answer.body?.cancel();
  let next;
  try { next=new URL(String(answer.headers.get('location')??''),url); } catch { return {failed:'unavailable'}; }
  if(hops>=3||!(followable(next)||(fake&&next.origin===fake))) return {failed:'unavailable'};
  url=next;
 }
 if(!answer.ok) {
  await answer.body?.cancel();
  return {failed:answer.status===404?'notFound':answer.status===401||answer.status===403?'refused':'unavailable'};
 }
 // The file is kept as its bytes arrive: one sent encoded (asked for as it is) would be kept encoded, so it does not come in.
 const encoding=(answer.headers.get('content-encoding')??'identity').trim().toLowerCase();
 if(encoding!=='identity'&&encoding!=='') { await answer.body?.cancel(); return {failed:'unavailable'}; }
 const declared=Number(answer.headers.get('content-length'));
 if(declared>largestFile) { await answer.body?.cancel(); return {failed:'tooLarge'}; }
 const kept=await store(company,answer.body,fileType(answer.headers.get('content-type'))).catch(()=>null);
 if(!kept) return {failed:'unavailable'};
 if('tooLarge' in kept) return {failed:'tooLarge'};
 return {stored:kept};
}
