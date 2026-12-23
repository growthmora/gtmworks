import { companyEngine, inReadScope, readPath } from './engine/handle.mjs';
import { agentsAnswering } from './agents-answering.mjs';
import { envPaths, savedConfigPaths, spaceOfCompany } from './engine-read-plans.mjs';
import { heldFallbackModel } from './fallback-model.mjs';
import { keyAccount, nameKey } from './provider-names.mjs';
import { providerOn } from './provider-order.mjs';
import { accountName } from './provider-switches.mjs';
import { subscriptionIds } from './subscription-providers.mjs';

// The AI accounts that stopped Agents of a Company, as its Engine says now (#4438): one fault for each provider an Agent's
// model is on whose every account switched on is out of quota or signed out, while that Agent's Fallback model cannot
// answer either. An account that fails while another of its provider, or the Fallback model, takes the work stops nobody
// and is no fault. Settings › Providers says the same by the same judgement (lib/agents-answering.mjs), which is asked here
// for one Agent at a time, from that Agent's own profile: what a Run of it would find.
//
// Whether an account works is the Engine's (its credential pools, read through gtmworks's plugin, account_states.py) and is
// read here each time and kept nowhere. Only a provider, an account's name as Settings shows it and one of three reasons
// leave this module: never a key, a token or a provider's error.

/** @typedef {{subject:string,reason:'quota'|'signed_out'|'key_refused',names:string[]}} Fault */
/** @typedef {{faults:Fault[],held:string[],unread?:string[]}} Faults `held`: subjects that cannot be judged now, whose open alert stays;
 * `unread`: those of them whose state the Engine did not say, when there are any, not ones a person switched off. */
/** @typedef {{company_id:string,ai_on:boolean,agents:{id:string,name:string,profile:string}[],accounts:{provider:string,account:string,enabled:boolean,name:string|null}[],alerts:{kind:string,subject:string}[]}} Work */
/** @typedef {import('./engine/providers.mjs').AccountStateRow} Row */

const root='default';
const refused=new Set(['signed_out','key_refused']);
/** @param {Row} row */
const outOf=row=>row.state==='unknown'?null:row.state!=='working';

// Each model every usable account of its provider is cooled for, as an Agent's model reads (`provider/model`): the
// provider still works for another model (#3430).
/** @param {Row[]} rows @returns {Record<string,string|null>} */
function cooledModels(rows) {
 const usable=rows.filter(row=>row.state==='working');
 return Object.fromEntries(usable.flatMap(row=>row.cooled.map(model=>({provider:row.provider,model})))
  .filter(({provider,model})=>usable.every(row=>row.provider!==provider||row.cooled.includes(model)))
  .map(({provider,model})=>[`${provider}/${model}`,null]));
}

/** @param {Row[]} rows @returns {Fault['reason']} */
const reasonOf=rows=>!rows.every(row=>refused.has(row.state))?'quota':rows.every(row=>row.state==='key_refused')?'key_refused':'signed_out';

/** The Company's faults now, or null when its Engine did not say. @param {Work} work @returns {Promise<Faults|null>} */
export async function aiAccountFaults({company_id:company,ai_on,agents,accounts:kept,alerts}) {
 if(!agents.length) return {faults:[],held:[]};
 return inReadScope(async()=>{
  const at=await companyEngine(company);
  const main=at?.on(root);
  if(!at||!main) return null;
  const profiles=[...new Set(agents.map(agent=>agent.profile))];
  const space=spaceOfCompany(company);
  await at.prefetch([readPath.profiles,...envPaths([space]),...savedConfigPaths(profiles),...profiles.map(profile=>readPath.accountStates(profile))]);
  const [models,table,reads]=await Promise.all([main.models.ofProfiles(profiles),main.providers.keys({space,profiles:[]}),
   Promise.all(profiles.map(async profile=>{ const on=at.on(profile);
    return /** @type {const} */([profile,{fallback:await heldFallbackModel(on),states:await on?.providers.accountStates()??null}]); }))]);
  if(models.state!=='found'||!models.models) return null;
  const ofProfile=new Map(reads);
  const order=Object.fromEntries(kept.map(row=>[nameKey(row.provider,row.account),{place:null,enabled:row.enabled!==false}]));
  const names=Object.fromEntries(kept.flatMap(row=>row.name?[[nameKey(row.provider,row.account),row.name]]:[]));
  // A Company whose shared space is not made (`failed`, providers.mjs spaceState) holds no key. A key table that is there and unread says nothing of whether a key
  // could take the work, so nothing is said here either.
  const keys=table.state==='found'?table.keys:table.state==='failed'?[]:null;
  if(!keys) return null;
  // An account an open alert names may have left the Engine since (a refused one is dropped a day later): an Agent still on
  // its provider then has no account left, never a provider gtmworks knows nothing of.
  const known=[...subscriptionIds,...keys.map(row=>row.provider),...alerts.map(row=>row.subject)];
  // A sign-in the Engine took out of its pool comes with no id: it is the one account the Company named, ordered or switched
  // that the pool lacks, when there is one such.
  const idOf=(/** @type {Row} */ row,/** @type {Row[]} */ rows)=>{
   if(row.kind==='key'||row.account) return row.kind==='key'?keyAccount:row.account;
   const gone=kept.filter(one=>one.provider===row.provider&&one.account!==keyAccount&&!rows.some(found=>found.provider===row.provider&&found.account===one.account));
   return gone.length===1?gone[0].account:null;
  };
  const isOn=(/** @type {Row} */ row,/** @type {Row[]} */ rows)=>providerOn(order,{provider:row.provider,account:idOf(row,rows)});
  const nameOf=(/** @type {Row} */ row,/** @type {Row[]} */ rows)=>row.kind==='key'
   ?names[nameKey(row.provider,keyAccount)]??keys.find(found=>found.provider===row.provider)?.label??row.provider
   :accountName(rows.flatMap(one=>one.kind==='subscription'&&one.account?[{provider:one.provider,account:one.account}]:[]),names,row.provider,idOf(row,rows)??'');

  /** @type {Map<string,{rows:Row[],names:Set<string>}>} */
  const stopped=new Map();
  const unsure=new Set(), unread=new Set();
  for(const agent of agents) {
   const own=ofProfile.get(agent.profile);
   const rows=own?.states?.state==='found'?own.states.accounts:null;
   const mine=rows?.filter(row=>isOn(row,rows));
   const chosen=models.models[agent.profile];
   // The Engine lists a key in a profile's pool once a Run of it reached for the key: one it says nothing of never failed.
   const quiet=keys.filter(key=>key.set&&!rows?.some(row=>row.provider===key.provider&&(row.kind==='key'||row.state==='unknown')));
   const answer=agentsAnswering({known,limits:null,options:null,
    agents:[{id:agent.id,name:agent.name,model:chosen?`${chosen.provider}/${chosen.model}`:null,
     fallback:own?.fallback.state==='found'?{model:own.fallback.value??null}:null,...mine?{keysOut:cooledModels(mine)}:{}}],
    accounts:rows&&[...rows.map(row=>({provider:row.provider,on:isOn(row,rows),out:outOf(row),...refused.has(row.state)?{dead:true}:{}})),
     ...quiet.map(key=>({provider:key.provider,on:providerOn(order,{provider:key.provider,account:keyAccount}),out:false}))]});
   const provider=chosen?.provider;
   if(!provider||answer.state==='all'||answer.state==='fallback') continue;
   // Stopped with no account left, or every one switched off, is something a person did, or an alert's account gone: it
   // raises nothing and ends nothing.
   if(answer.state!=='stopped'||answer.reason!=='limit'&&answer.reason!=='signedOut'||!rows||!mine) { unsure.add(provider); if(!rows||rows.some(row=>row.provider===provider&&row.state==='unknown')) unread.add(provider); continue; }
   const out=mine.filter(row=>row.provider===provider);
   const found=stopped.get(provider)??{rows:[],names:new Set()};
   found.rows.push(...out); for(const row of out) found.names.add(nameOf(row,rows));
   stopped.set(provider,found);
  }
  // With the Company's AI off no Agent is asked to work, so an account that fails then stops nobody; one that failed before
  // is still out, and its alert stays.
  return {faults:[...stopped].filter(([subject])=>ai_on||alerts.some(row=>row.subject===subject)).map(([subject,found])=>({subject,reason:reasonOf(found.rows),names:[...found.names]})),
   held:[...unsure].filter(provider=>!stopped.has(provider)),...unread.size?{unread:[...unread]}:{}};
 });
}
