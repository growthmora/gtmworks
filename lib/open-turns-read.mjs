import { follows, holderAddress } from './holding.mjs';
import { holdsState } from './web-role.mjs';
import { openTurnsOf, teamRunsOf, teamWaitsOf } from './open-turns.mjs';

// The Turns open now, read from the process that holds them, wherever a render runs (#3532). The owner holds every Turn on
// the Engine's socket (lib/open-turns.mjs); a page process (GTMWORKS_WEB_ROLE=page, lib/web-role.mjs, #3523) holds none,
// so its own map is always empty and an Agent mid-Turn would draw as idle, with no start time and no teammate label. A
// page process asks the owner instead, through the gateway, which keeps every `/api/` route on the owner: one request to
// the owner-only route `app/api/open-turns`, which answers the Company's open Turns as the owner's map holds them.
//
// The route answers the web processes of this install alone: the request carries a key both derive from the service key
// they already hold (never the service key itself), so a browser, a Member's included, reads no other person's
// Conversation ids from it. The key is made with Web Crypto, not node:crypto: the face's module (lib/agent-face-states.ts)
// is also in the browser's bundle for its words, so this one must load there, though only a server calls it. A page
// process reaches the gateway by its name on the install network (GTMWORKS_GATEWAY, the one docker-compose.install.yml
// sets) and port; an answer the owner does not give in time, or gives malformed, is no
// Turn: the sidebar's poll, routed to the owner, puts a face right on its next read.
//   GTMWORKS_GATEWAY   the gateway's name on the install network (gateway); unset, a page process reads no owner

export const openTurnsPath='/api/open-turns';
export const ownerKeyHeader='x-gtmworks-owner-key';
/** The same key, on a request of the host's private check of a new version (lib/pages-check.mjs): a process that does not hold
 * yet answers it itself instead of passing it to the one that does (lib/holding-door.mjs). */
export const privateHeader='x-gtmworks-private';
// The render an owner read is made for (#3591): the id the gateway gave the page request it draws, which the pair handoff
// proof's routing passes on as `X-Pair-Request` (scripts/check-install-pair-handoff.mjs). The read sends it as
// `x-gtmworks-render`, the gateway logs it, and the proof matches that render with its own owner read, never another's.
// Only an id of nginx's form (32 hex digits) is passed on; anything else a client sent under that name is dropped.
const renderRequestHeader='x-pair-request';
export const renderHeader='x-gtmworks-render';

/** The id of the render a server caller draws, from its request's headers, or null.
 * @param {{get(name:string):string|null}|null|undefined} headers */
export function renderOf(headers) {
 const id=headers?.get(renderRequestHeader)??null;
 return id&&/^[0-9a-f]{32}$/.test(id)?id:null;
}
const gatewayPort=8080;
// A page draws within this budget even when the owner is overloaded; the sidebar's poll corrects a face on its next read.
const waitMs=200;

/** The key a web process of this install proves itself to the owner with (hex), or null without the service key.
 * @param {Record<string,string|undefined>} [env] @returns {Promise<string|null>} */
const keys=new Map();
export async function ownerKey(env=process.env) {
 const secret=env.SUPABASE_SERVICE_ROLE_KEY;
 if(!secret) return null;
 const kept=keys.get(secret);
 if(kept) return kept;
 const text=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',text.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const mac=new Uint8Array(await crypto.subtle.sign('HMAC',key,text.encode('gtmworks: a page process reads the owner\'s open Turns (#3532)')));
 const hex=[...mac].map(byte=>byte.toString(16).padStart(2,'0')).join('');
 keys.set(secret,hex);
 return hex;
}

/** Where a page process reaches the owner's `/api/`: the gateway on the install network, or null.
 * @param {Record<string,string|undefined>} [env] */
const ownerOrigin=(env=process.env)=>env.GTMWORKS_GATEWAY?`http://${env.GTMWORKS_GATEWAY}:${gatewayPort}`:null;

/** Whether a request carries this install's owner key, compared in time that does not depend on where they differ.
 * @param {string|null} given @param {Record<string,string|undefined>} [env] */
export async function ownerKeyMatches(given,env=process.env) {
 const key=await ownerKey(env);
 if(!key||typeof given!=='string'||given.length!==key.length) return false;
 let differ=0;
 for(let at=0;at<key.length;at++) differ|=key.charCodeAt(at)^given.charCodeAt(at);
 return differ===0;
}

/** Whether this process's own map is the answer: which process holds can change while it runs (#4494). @param {Record<string,string|undefined>} env */
const holdsHere=env=>env===process.env?follows()&&!holderAddress():holdsState(env);

/** @typedef {{conversation:string,agent:string,since:number|null,team:boolean}} OpenTurn */
/** @returns {value is OpenTurn} */
const isOpenTurn=(/** @type {any} */ value)=>!!value&&typeof value==='object'&&typeof value.conversation==='string'&&typeof value.agent==='string'
 &&(value.since===null||Number.isFinite(value.since))&&typeof value.team==='boolean';

/** The Company's open Turns, as `openWorkRead` reads them. @param {string} company @param {Parameters<typeof openWorkRead>[1]} [options]
 * @returns {Promise<OpenTurn[]>} */
export const openTurnsRead=async(company,options)=>(await openWorkRead(company,options)).turns;

/** The Company's open Turns, the Agents whose Team chat asks a person now (`waits`) and those whose Team chat runs a message
 * sent from here (`works`), as the owner holds them: this
 * process's own maps in the owner, one request to the owner in a page process, carrying the id of the render it is made for (`render`, renderOf), when there is one. @param {string} company
 * @param {{env?:Record<string,string|undefined>,fetcher?:typeof fetch,origin?:string|null,render?:string|null}} [options]
 * @returns {Promise<{turns:OpenTurn[],waits:string[],works:string[]}>} */
export async function openWorkRead(company,{env=process.env,fetcher=fetch,origin=ownerOrigin(env),render=null}={}) {
 if(holdsHere(env)) return {turns:openTurnsOf(company),waits:teamWaitsOf(company),works:teamRunsOf(company)};
 // A process that gave what it holds to another asks that one (#4494, lib/holding.mjs).
 const holder=env===process.env?holderAddress():null;
 const key=await ownerKey(env);
 if(!(holder??origin)||!key) { console.error('open Turns: a page process has no owner to ask (GTMWORKS_GATEWAY and the service key)'); return {turns:[],waits:[],works:[]}; }
 try {
  const answer=await fetcher(`${holder??origin}${openTurnsPath}?company=${encodeURIComponent(company)}`,{headers:{[ownerKeyHeader]:key,...(render?{[renderHeader]:render}:{})},cache:'no-store',signal:AbortSignal.timeout(waitMs)});
  if(!answer.ok) throw new Error(`the owner answered ${answer.status}`);
  const body=await answer.json();
  if(!Array.isArray(body?.turns)||!body.turns.every(isOpenTurn)) throw new Error('the owner\'s answer is malformed');
  // An owner of a release from before says no `waits` and no `works`.
  const agents=(/** @type {unknown} */ list)=>Array.isArray(list)?list.filter(agent=>typeof agent==='string'):[];
  return {turns:body.turns.map(({conversation,agent,since,team})=>({conversation,agent,since,team})),waits:agents(body.waits),works:agents(body.works)};
 } catch(error) {
  console.error(`open Turns: the owner's read failed: ${error instanceof Error?error.message:'unknown'}`);
  return {turns:[],waits:[],works:[]};
 }
}

/** What the process that holds the Turns answers another of the install (lib/takeover.mjs), or null when it does not.
 * @param {string} holder @param {object} asked @returns {Promise<any>} */
export async function askHolder(holder,asked) {
 try {
  const answer=await fetch(`${holder}/api/holding`,{method:'POST',headers:{'content-type':'application/json',[ownerKeyHeader]:await ownerKey()??''},body:JSON.stringify(asked),signal:AbortSignal.timeout(15000)});
  return answer.ok?(await answer.json()).answer:null;
 } catch { return null; }
}

/** The owner's answer to a page process's read: the Company's open Turns, for this install's web processes alone.
 * @param {{key:string|null,company:string|null}} asked @param {Record<string,string|undefined>} [env]
 * @returns {Promise<{status:number,body:{turns?:OpenTurn[],waits?:string[],works?:string[],error?:string}}>} */
export async function openTurnsAnswer({key,company},env=process.env) {
 if(!await ownerKeyMatches(key,env)) return {status:403,body:{error:'Not allowed'}};
 // Only the owner holds Turns: a page process asked (a gateway routed it wrong) says so rather than answering none.
 if(!holdsHere(env)) return {status:421,body:{error:'Not the owner'}};
 if(!company) return {status:400,body:{error:'Invalid request'}};
 const waits=teamWaitsOf(company), works=teamRunsOf(company);
 return {status:200,body:{turns:openTurnsOf(company),...(waits.length?{waits}:{}),...(works.length?{works}:{})}};
}
