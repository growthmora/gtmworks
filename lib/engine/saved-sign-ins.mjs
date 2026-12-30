import { socketTalk } from './socket-talk.mjs';

// The Company's saved sign-ins (#5403, ADR 0098), in the pinned Engine's own vault: `vault.list`, `vault.add`, `vault.update` and
// `vault.remove` of its management listener (tui_gateway/methods_vault.py; docs/engine-probes/vault.md), asked of the root profile,
// whose vault every profile of the Company has. A sign-in is a `login` of that vault itself: a card, or an item a password
// manager holds, is not listed and cannot be changed here.
//
// A password goes one way, to the Engine. The Engine lists none, and neither its words for a refusal nor what was sent is passed
// on or logged. Every write reads the list first over the same socket: a vault that cannot be opened is `unopened` and nothing
// is written to it, and a sign-in is told apart from what is not one, and its site told, by the Engine and never by the page.
const answerTime=10000;
const notOpened=5095; const revisionPassed=5195;

/** @typedef {{id:string,site:string,name:string,label:string,savedAt:string|null,revision:number}} SavedSignIn */
/** @typedef {{state:'unopened'|'unreachable'}} NotRead */
/** @typedef {import('./socket-talk.mjs').SocketAsk} Ask */

const host=(/** @type {string} */ site)=>site.replace(/^https?:\/\//,'');
/** @param {any} item @returns {SavedSignIn} */
function signInOf(item) {
 const site=String(item.origin??''); const label=String(item.label??''); const saved=new Date(item.created_at);
 // Hermes gives a sign-in saved in the chat its site's host for a label: that is no label a person gave.
 return {id:item.id,site,name:String(item.identifier??''),label:label===host(site)?'':label,
  savedAt:Number.isNaN(saved.getTime())?null:saved.toISOString(),revision:Number.isInteger(item.revision)?item.revision:0};
}
/** @param {Ask} ask @param {string} profile @returns {Promise<{state:'found',signIns:SavedSignIn[]}|NotRead>} */
async function listed(ask,profile) {
 const answer=await ask('vault.list',{profile});
 if(answer&&'error' in answer&&answer.error.code===notOpened) return {state:'unopened'};
 if(!answer||'error' in answer||!Array.isArray(answer.result.items)) return {state:'unreachable'};
 return {state:'found',signIns:answer.result.items.filter((/** @type {any} */ item)=>item?.kind==='login'&&item.backend==='local'&&typeof item.id==='string').map(signInOf)};
}
/** @param {any} connection */
export const readSignIns=async connection=>await socketTalk(connection,answerTime,ask=>listed(ask,connection.profile))??{state:/** @type {const} */('unreachable')};

/** @typedef {'refused'|'changedSince'|'unsure'} NotWritten `refused`: the Engine did not take it. `unsure`: its answer was lost, and the list does not show it done. */
/** A write over the list as it stands. `plan` names the call, or says why there is none; `done` finds the write in a list read
 * after its answer was lost.
 * @template {string} T @template {string} N @param {any} connection
 * @param {(signIns:SavedSignIn[])=>{state:N}|{done:T,site:string,method:string,params:Record<string,unknown>,shown:(signIns:SavedSignIn[])=>boolean}} plan
 * @returns {Promise<{state:T,site:string}|{state:N|NotWritten}|NotRead>} */
async function write(connection,plan) {
 const {profile}=connection;
 const said=await socketTalk(connection,answerTime,async ask=>{
  const now=await listed(ask,profile);
  if(now.state!=='found') return now;
  const planned=plan(now.signIns);
  if('state' in planned) return planned;
  return {planned,answer:await ask(planned.method,{profile,...planned.params})};
 });
 if(!said) return {state:'unreachable'};
 if('state' in said) return said;
 const {planned:{done,site,shown},answer}=said;
 if(!answer) {
  const after=await readSignIns(connection);
  return after.state==='found'&&shown(after.signIns)?{state:done,site}:{state:'unsure'};
 }
 if('error' in answer) return {state:answer.error.code===revisionPassed?'changedSince':'refused'};
 return {state:done,site};
}
// What kind of name it is, as Hermes tells one typed in its own box (tools/browser_vault_tool.py `_looks_like_phone`): an Agent's
// fill looks for the page's field by it.
const isPhone=(/** @type {string} */ name)=>/^(?:\(\s*)?\+?[\d\s().-]+$/.test(name)&&name.replace(/\D/g,'').length>=7;
const kindOf=(/** @type {string} */ name)=>name.includes('@')?'email':isPhone(name)?'phone':'username';
const secretOf=(/** @type {string|undefined} */ name,/** @type {string|undefined} */ password)=>({...(name?{identifier_type:kindOf(name),identifier:name}:{}),...(password?{password}:{})});

const isFor=(/** @type {string} */ site,/** @type {string} */ name)=>(/** @type {SavedSignIn} */ one)=>one.site===site&&one.name===name;

/** Adds one. An Agent is shown a sign-in's site and name alone, so a second of the same two is `same`: the one there is changed instead.
 * @param {any} connection @param {{site:string,name:string,password:string,label?:string}} signIn */
export function addSignIn(connection,{site,name,password,label}) {
 const same=isFor(site,name);
 return write(connection,signIns=>signIns.some(same)?{state:/** @type {const} */('same')}
  :{done:/** @type {const} */('added'),site,method:'vault.add',params:{kind:'login',label:label||host(site),origin:site,secret:secretOf(name,password)},shown:now=>now.some(same)});
}
/** Changes one, over the sign-in as the page read it (`revision`): a field not given keeps what is there.
 * @param {any} connection @param {{id:string,revision:number,name?:string,password?:string,label?:string}} change */
export function changeSignIn(connection,{id,revision,name,password,label}) {
 return write(connection,signIns=>{
  const old=signIns.find(one=>one.id===id);
  if(!old) return {state:/** @type {const} */('gone')};
  if(name&&signIns.filter(one=>one.id!==id).some(isFor(old.site,name))) return {state:/** @type {const} */('same')};
  const secret=secretOf(name,password);
  return {done:/** @type {const} */('changed'),site:old.site,method:'vault.update',
   params:{id,expected_revision:revision,...(label?{label}:{}),...(Object.keys(secret).length?{secret}:{})},shown:now=>now.some(one=>one.id===id&&one.revision===revision+1&&(!name||one.name===name)&&(!label||[label,''].includes(one.label)))};
 });
}
/** Removes one. @param {any} connection @param {{id:string}} gone */
export function removeSignIn(connection,{id}) {
 return write(connection,signIns=>{
  const old=signIns.find(one=>one.id===id);
  return old?{done:/** @type {const} */('removed'),site:old.site,method:'vault.remove',params:{id},shown:now=>now.every(one=>one.id!==id)}:{state:/** @type {const} */('gone')};
 });
}
