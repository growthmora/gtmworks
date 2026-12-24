// Can the Agents answer? (#2705) What Settings › Providers says first, from the Engine's own state as #2909 made it
// true, and nothing gtmworks keeps: each Agent's model and Fallback model as its profile holds them, each account's
// switch and whether the credential pool found it out of usage (`out`, null when the pool could not be read), and when a
// provider whose every account is out is back (its model list's `limit`, lib/engine/models.mjs readLimits).
//
// A provider works while one of its accounts is switched on and not out. With none it is out: every account hit its
// limit, every one is switched off, the sign-in of each one switched on has ended (`dead`), or the Company has no account of a provider it connects (`known`) any more. A model on
// a provider gtmworks does not connect (one the Engine reaches some other way) is taken to work: nothing here says it
// does not. An Agent on a provider that is out answers on its Fallback model when that model's provider works, and is
// stopped otherwise; an Agent with no model yet is stopped for want of one; what could not be read is "not sure", never
// answering or stopped. What is still on its first read (`reading`, a key's quota, #4660) is neither: an Agent whose answer
// waits on it is being checked, and what does not wait on it is said at once.
//
// A key is held by each Agent's profile as its own copy, and the Engine marks it out only in the pool of the profile whose
// run hit the limit (#3406). So an Agent given `keysOut`, what its own profile's pool found out (each provider with its
// reset time, or null for none known; `keysOut` null when that pool could not be read), is judged on its key accounts
// (`key`) from it alone: Lead is stopped while an Agent whose pool was never hit still answers. Without it, each key
// account's own `out` is read, as for a subscription, which the Company's root profile holds for every Agent.
// The same pool can cool one model only, on every usable entry of its provider (#3430: the profile's model list's
// `limit: {scope: "models"}`, credential_pool_model_cooldowns.py limit_state): `keysOut` then names that model as
// `provider/model`, with its reset. An Agent on it, or a Fallback entry on it, is out as on an account's limit, while
// another model of the same key still works.

/** @typedef {{id:string,name:string,model:string|null,fallback:{model:string|null}|null,keysOut?:Record<string,string|null>|null}} Agent */
/** @typedef {{provider:string,on:boolean,out:boolean|null,dead?:boolean,key?:boolean,reading?:boolean}} Account */
/** @typedef {{provider:string,providerName:string,model:string}} Option */
/** @typedef {'working'|'limit'|'off'|'signedOut'|'removed'|'reading'|'unknown'|'none'} ProviderState */

const providerOf=(/** @type {string|null|undefined} */ model)=>{ const at=typeof model==='string'?model.indexOf('/'):-1; return at>0?model.slice(0,at):null; };
// A Fallback chain reads "a, b" (lib/fallback-model.mjs chainText), the entries in the order the Engine tries them.
const entriesOf=(/** @type {string|null} */ chain)=>chain?chain.split(', ').filter(Boolean):[];
// An option's model as an Agent's model reads: `provider/model`.
const modelOf=(/** @type {Option} */ option)=>`${option.provider}/${option.model}`;
const rank={stopped:0,unsure:1,reading:2,fallback:3,answering:4};

/**
 * @param {{agents:Agent[],accounts:Account[]|null,known:string[],limits:Record<string,string>|null,options:Option[]|null}} read
 */
export function agentsAnswering({agents,accounts,known,limits,options}) {
 /** @type {Map<string,ProviderState>} */
 const states=new Map();
 // A provider's state for one Agent: its own pool's answer when it has one, else the Company's, each judged once.
 /** @param {string|null} provider @param {Agent} [agent] @returns {ProviderState} */
 const stateOf=(provider,agent)=>{
  if(!provider) return 'unknown';
  const own=agent?.keysOut!==undefined?agent:undefined;
  const at=own?`${own.id}\n${provider}`:provider;
  const kept=states.get(at); if(kept) return kept;
  const found=judge(provider,own); states.set(at,found); return found;
 };
 /** @param {string} provider @param {Agent} [own] @returns {ProviderState} */
 const judge=(provider,own)=>{
  if(!accounts) return 'unknown';
  if(limits?.[provider]) return 'limit';
  const rows=accounts.filter(row=>row.provider===provider)
   .map(row=>row.key&&own?{...row,reading:false,out:own.keysOut==null?null:Object.hasOwn(own.keysOut,provider)}:row);
  if(!rows.length) return known.includes(provider)?'removed':'working';
  const on=rows.filter(row=>row.on);
  if(!on.length) return 'off';
  if(on.some(row=>row.out===false)) return 'working';
  if(on.some(row=>row.reading)) return 'reading';
  return on.some(row=>row.out===null)?'unknown':on.every(row=>row.dead)?'signedOut':'limit';
 };
 // A model's state for one Agent: its provider's, but a model its own pool cooled is out though the provider works.
 const cooled=(/** @type {string|null} */ model,/** @type {Agent} */ agent)=>!!model&&!!agent.keysOut&&Object.hasOwn(agent.keysOut,model);
 /** @param {string|null} model @param {Agent} agent @returns {ProviderState} */
 const modelState=(model,agent)=>{ const state=stateOf(providerOf(model),agent); return state==='working'&&cooled(model,agent)?'limit':state; };
 // When the model is back for this Agent: its own cooldown's reset, else its provider's, else the Company's model list's.
 const until=(/** @type {string|null} */ model,/** @type {Agent} */ agent)=>{
  const provider=providerOf(model);
  return provider&&((model&&cooled(model,agent)?agent.keysOut?.[model]:null)??agent.keysOut?.[provider]??limits?.[provider])||null;
 };
 const rows=agents.map(agent=>{
  const provider=providerOf(agent.model);
  // No model yet: nothing to answer with, once the accounts are read (a fresh install before its first account).
  if(!agent.model) return {id:agent.id,name:agent.name,state:/** @type {const} */(accounts?'stopped':'unsure'),model:null,provider:null,until:null};
  const state=modelState(agent.model,agent);
  if(state==='working') return {id:agent.id,name:agent.name,state:/** @type {const} */('answering'),model:agent.model,provider,until:null};
  if(state==='unknown') return {id:agent.id,name:agent.name,state:/** @type {const} */('unsure'),model:agent.model,provider,until:null};
  if(state==='reading') return {id:agent.id,name:agent.name,state:/** @type {const} */('reading'),model:agent.model,provider,until:null};
  // Its own provider is out: its Fallback, when that works, keeps it answering for now.
  if(!agent.fallback) return {id:agent.id,name:agent.name,state:/** @type {const} */('unsure'),model:agent.model,provider,until:null};
  // The Engine walks the chain in order, past an entry whose provider is out: the first that works is where it answers.
  const chain=entriesOf(agent.fallback.model);
  const fallback=chain.find(entry=>modelState(entry,agent)==='working');
  if(fallback) return {id:agent.id,name:agent.name,state:/** @type {const} */('fallback'),model:fallback,provider,until:until(agent.model,agent)};
  if(chain.some(entry=>modelState(entry,agent)==='reading')) return {id:agent.id,name:agent.name,state:/** @type {const} */('reading'),model:agent.model,provider,until:null};
  if(chain.some(entry=>modelState(entry,agent)==='unknown')) return {id:agent.id,name:agent.name,state:/** @type {const} */('unsure'),model:agent.model,provider,until:null};
  return {id:agent.id,name:agent.name,state:/** @type {const} */('stopped'),model:agent.model,provider,until:until(agent.model,agent)};
 }).map((row,at)=>({row,at})).sort((one,other)=>rank[one.row.state]-rank[other.row.state]||one.at-other.at).map(({row})=>row);
 const of=(/** @type {string} */ state)=>rows.filter(row=>row.state===state);
 // The provider most of them wait on, the first among equals, and the earliest time it is back.
 const mostOf=(/** @type {typeof rows} */ list)=>{
  const counts=new Map(); for(const row of list) counts.set(row.provider,(counts.get(row.provider)??0)+1);
  return [...counts].reduce((best,next)=>next[1]>best[1]?next:best,[null,0])[0];
 };
 const stopped=of('stopped'); const unsure=of('unsure'); const moved=of('fallback');
 const byId=new Map(agents.map(agent=>[agent.id,agent]));
 // Why the provider is out, as the first of these Agents found it on its own model, and the earliest time it is back for any of them.
 const reasonOf=(/** @type {string|null} */ provider,/** @type {typeof rows} */ list)=>{
  if(!provider) return 'none';
  const first=list.find(row=>row.provider===provider); const agent=first&&byId.get(first.id);
  return agent?modelState(agent.model,agent):stateOf(provider);
 };
 const soonest=(/** @type {string|null} */ provider,/** @type {typeof rows} */ list)=>list.filter(row=>row.provider===provider&&row.until).map(row=>/** @type {string} */(row.until))
  .sort((one,other)=>Date.parse(one)-Date.parse(other))[0]??null;
 const base={agents:rows,count:0,provider:/** @type {string|null} */(null),reason:/** @type {ProviderState|null} */(null),until:/** @type {string|null} */(null),
  fallback:/** @type {string|null} */(null),suggestion:/** @type {Option|null} */(null),unsure:unsure.map(row=>row.name),noFallback:false};
 if(stopped.length) {
  const provider=mostOf(stopped);
  // The model to continue on (#3431, #3435, #3442): Continue writes it to every Agent, each judged by its own pool, not by
  // a key another Agent's pool found out. It works for every Agent that needs it now (stopped, or answering on its
  // Fallback). Any other Agent's Fallback it replaces is no loss: an Agent for which it is known out (its own pool cooled
  // it, or its key is at its limit, off or removed there) and whose Fallback holds a model not known out keeps the line
  // back, as Continue would trade a backup it can use for one it cannot. A model of the stopped Agents' own key is judged
  // as any other, as only one of its models may be cooled. The one a working Agent already runs on first.
  const needs=new Set([...stopped,...moved].map(row=>row.id));
  const knownOut=new Set(/** @type {ProviderState[]} */(['limit','off','signedOut','removed']));
  const usable=(/** @type {string} */ model,/** @type {Agent} */ agent)=>!knownOut.has(modelState(model,agent));
  const working=(options??[]).filter(option=>agents.every(agent=>needs.has(agent.id)?modelState(modelOf(option),agent)==='working'
   :usable(modelOf(option),agent)||!entriesOf(agent.fallback?.model??null).some(entry=>usable(entry,agent))));
  const running=new Set(of('answering').map(row=>row.model));
  const suggestion=working.find(option=>running.has(modelOf(option)))??working[0]??null;
  // "No fallback model to continue on" only when none of them has one: a Fallback model on an account that is also out is not "none".
  const fallbackOf=new Map(agents.map(agent=>[agent.id,agent.fallback?.model??null]));
  const noFallback=stopped.every(row=>!fallbackOf.get(row.id));
  return {...base,state:/** @type {const} */('stopped'),count:stopped.length,provider,reason:reasonOf(provider,stopped),until:soonest(provider,stopped),suggestion,noFallback};
 }
 if(unsure.length) return {...base,state:/** @type {const} */('unknown'),count:unsure.length};
 // "All agents are answering", on a Fallback or not, waits for the ones still being checked.
 const reading=of('reading');
 if(reading.length) return {...base,state:/** @type {const} */('reading'),count:reading.length};
 if(moved.length) {
  // The line names one model: the one most of them answer on, counting only those (each row names its own).
  const models=new Map(); for(const row of moved) models.set(row.model,(models.get(row.model)??0)+1);
  const fallback=[...models].reduce((best,next)=>next[1]>best[1]?next:best)[0];
  const on=moved.filter(row=>row.model===fallback);
  const provider=mostOf(on);
  return {...base,state:/** @type {const} */('fallback'),count:on.length,provider,reason:reasonOf(provider,on),until:soonest(provider,on),fallback};
 }
 return {...base,state:/** @type {const} */('all')};
}
