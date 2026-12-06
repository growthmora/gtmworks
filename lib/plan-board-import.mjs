import { importSource, largestFile } from '../addons/plan-board/contract.mjs';
import { fileType, storeUpload } from './plan-board-files.mjs';

// An imported Plan board's attachment files (#1398, spec #1365 story 99): fetched by gtmworks's gate (lib/plan-board-gate.mjs)
// from the board's source, once, with the key and token the Company's Administrator typed on the import page, and stored
// in the Company's folder as a page's upload is (lib/plan-board-files.mjs). The key and token live in the one request
// that carries them: this file sends them to the source alone, in the header the source reads them from, and keeps,
// logs and answers nothing of them. Only an address the contract allows is fetched (contract.mjs importSource): https, a
// named host, the path the source keeps a card's uploaded file at. A redirect is followed to another https address of a
// named host at most three times, the key left behind once it leaves the source's own origin.
// PLAN_BOARD_IMPORT_FILES_ADDRESS names another origin to fetch the same paths from, for the browser suite's fake source.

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
const followable=url=>url.protocol==='https:'&&!url.username&&!url.password&&/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)&&!/^[0-9.]+$/.test(url.hostname)
 &&!/\.(local|internal|localhost)$/i.test(url.hostname);

/**
 * An imported attachment's file fetched from its source with the Administrator's key and stored in the Company's
 * folder: the stored file, for the Add-on to take, or why it did not come in (contract.mjs importFailures).
 * @param {string} company @param {string} source the address the Add-on gave @param {{key:string,token:string}} credential
 * @param {{fetching?:typeof fetch,store?:typeof storeUpload,env?:NodeJS.ProcessEnv}} [options]
 * @returns {Promise<{stored:{id:string,size:number,type:string}}|{failed:string}>}
 */
export async function importedFile(company,source,credential,{fetching=fetch,store=storeUpload,env=process.env}={}) {
 const at=importSource(source);
 if(!at) return {failed:'notSource'};
 const fake=fakeSource(env);
 let url=fake?new URL(`${at.pathname}`,fake):at;
 const own=url.origin;
 const authorization=`OAuth oauth_consumer_key="${credential.key}", oauth_token="${credential.token}"`;
 /** @type {Response|null} */
 let answer=null;
 for(let hops=0;;hops++) {
  answer=await fetching(url,{headers:url.origin===own?{authorization}:{},redirect:'manual',signal:AbortSignal.timeout(60000)}).catch(()=>null);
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
 const declared=Number(answer.headers.get('content-length'));
 if(declared>largestFile) { await answer.body?.cancel(); return {failed:'tooLarge'}; }
 const kept=await store(company,answer.body,fileType(answer.headers.get('content-type'))).catch(()=>null);
 if(!kept) return {failed:'unavailable'};
 if('tooLarge' in kept) return {failed:'tooLarge'};
 return {stored:kept};
}
