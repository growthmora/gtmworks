import { asHolder } from '../../holding.mjs';
import { chatOf } from './chats.mjs';
import { settle } from './requests.mjs';
import { call } from './socket.mjs';
import { attachedNow, callRoute, placed, teamChatUnsettled, unhold } from './watch.mjs';

// The box for a sign-in or a one-time code (#5402, ADR 0098): Hermes's own requests `vault.save_login` and `vault.code`, asked
// by its `browser_vault` while the Turn waits (the pinned Engine's tui_gateway/server_requests.py for a private Conversation,
// gateway/session_vault_prompt.py for a Team chat; docs/engine-probes/vault.md). Where each concern of the Conversation lives:
// docs/conversation-code.md.
//
// What a person types passes through here once, from the route to the Engine's socket, and is kept nowhere: not on the request,
// not in an event, not in an error. Who may answer is the caller's to check (lib/sign-in-box.ts).

/** The Engine's own requests this box answers. */
export const signInMethods=['vault.save_login','vault.code'];
/** How long the Engine has to say that a Team chat's box closed, in ms. */
const closedWait={ms:5000};

/** What a request asks for: `login`, a name and a password to save for the site's origin, or `code`, a one-time code. `site` is what
 * the person reads. Null for one that names no site. @param {string} method @param {any} params
 * @returns {{kind:'signIn',id:'',want:'login'|'code',site:string,origin:string}|null} */
export function signInAsked(method,params) {
 const site=typeof params?.origin==='string'&&params.origin?params.origin:params?.site;
 return typeof site==='string'&&site?{id:'',kind:'signIn',want:method==='vault.code'?'code':'login',site,origin:typeof params.origin==='string'?params.origin:''}:null;
}

/** @typedef {{state:'given'|'gone'|'taken'|'unreachable'|'declined'}} SignInGiven */
const settledAs=(/** @type {string} */ value)=>value?{given:/** @type {const} */(true)}:{declined:/** @type {const} */(true)};
/** The request as the Engine closed it: with what was given here, or without it (its time ended, the Turn was stopped).
 * @param {any} open @returns {SignInGiven} */
const closedAs=open=>({state:open.settled===open.delivering?'given':'gone'});

/**
 * What a person typed, given to the Engine for the request a private Conversation's Turn waits on; empty for "Not now". The
 * Engine answers no reply to a request, and says only of one that ended without it that it did: it is asked something after it,
 * on the same socket, so a box whose time ended a moment before is told as ended.
 * @param {{conversation:string,turn:string,request:string,value:string}} given @returns {Promise<SignInGiven>}
 */
export async function giveSignIn({conversation,turn,request,value}) {
 const chat=chatOf(conversation); const open=chat?.requests.get(request);
 if(!chat||!open||open.turn!==turn||open.ask.kind!=='signIn') return {state:'gone'};
 if(open.claimed) return {state:'taken'};
 const {link}=chat; const {socket}=link;
 if(!chat.attached||socket?.readyState!==1) return {state:'unreachable'};
 open.claimed=true; open.delivering=settledAs(value);
 try {
  asHolder(()=>socket.send(JSON.stringify({jsonrpc:'2.0',id:request,result:{value}})));
  await call(link,'session.events.since',{session_id:chat.live,last_seen:chat.seq});
 } catch { if(!open.settled) { open.claimed=false; return {state:'unreachable'}; } }
 settle(chat,request,open.delivering);
 return closedAs(open);
}

/**
 * The same in a Team chat, through the one watch this process holds on it: the plugin's route sends it to the Engine, which
 * tells every viewer that the box closed, and how. `declined`: which chat is the Agent's is not settled (#3156).
 * @param {string} agent @param {{request:string,value:string}} given @param {import('../handle.mjs').ProfileConnection} [connection]
 * @returns {Promise<SignInGiven>}
 */
export async function giveTeamSignIn(agent,{request,value},connection) {
 if(teamChatUnsettled(agent,connection)) return {state:'declined'};
 const watch=placed(agent,connection);
 if(!watch) return {state:'unreachable'};
 watch.holds++;
 try {
  if(!await attachedNow(watch)) return {state:watch.moved?'gone':'unreachable'};
  const open=watch.chat.requests.get(request);
  if(open?.ask.kind!=='signIn') return {state:'gone'};
  if(open.claimed) return {state:'taken'};
  open.claimed=true; open.delivering=settledAs(value);
  const sent=await callRoute(watch,'sign_in',{request_id:request,value});
  for(const until=Date.now()+closedWait.ms;!open.settled&&!sent.lost&&!sent.error&&Date.now()<until;) await new Promise(resolve=>setTimeout(resolve,25));
  if(open.settled) return closedAs(open);
  open.claimed=false;
  return {state:'unreachable'};
 } finally { unhold(watch); }
}

/** What the Turn of an Agent's Team chat waits on, when it is this box, on the chat the Agent has now; null otherwise.
 * @param {string} agent @param {string} request @param {import('../handle.mjs').ProfileConnection} [connection] */
export function teamSignIn(agent,request,connection) {
 const watch=teamChatUnsettled(agent,connection)?undefined:placed(agent,connection);
 const ask=watch?.chat.requests.get(request)?.ask;
 return watch&&ask?.kind==='signIn'?{ask,session:/** @type {string|null} */(watch.session)}:null;
}
