// Can the Agents answer? (#2705) What Settings › Providers says first, from the Engine's own state as #2909 made it
// true, and nothing gtmworks keeps: each Agent's model and Fallback model as its profile holds them, each account's
// switch and whether the credential pool found it out of usage (`out`, null when the pool could not be read), and when a
// provider whose every account is out is back (its model list's `limit`, lib/engine/models.mjs readLimits).
//
// A provider works while one of its accounts is switched on and not out. With none it is out: every account hit its
// limit, every one is switched off, or the Company has no account of a provider it connects (`known`) any more. A model on
// a provider gtmworks does not connect (one the Engine reaches some other way) is taken to work: nothing here says it
// does not. An Agent on a provider that is out answers on its Fallback model when that model's provider works, and is
// stopped otherwise; an Agent with no model yet is stopped for want of one; what could not be read is "not sure", never
// answering or stopped.

/** @typedef {{id:string,name:string,model:string|null,fallback:{model:string|null}|null}} Agent */
/** @typedef {{provider:string,on:boolean,out:boolean|null}} Account */
/** @typedef {{provider:string,providerName:string,model:string}} Option */
/** @typedef {'working'|'limit'|'off'|'removed'|'unknown'|'none'} ProviderState */

const providerOf=(/** @type {string|null|undefined} */ model)=>{ const at=typeof model==='string'?model.indexOf('/'):-1; return at>0?model.slice(0,at):null; };
// A Fallback chain reads "a, b" (lib/fallback-model.mjs chainText), the entries in the order the Engine tries them.
const entriesOf=(/** @type {string|null} */ chain)=>chain?chain.split(', ').filter(Boolean):[];
const rank={stopped:0,unsure:1,fallback:2,answering:3};

/**
 * @param {{agents:Agent[],accounts:Account[]|null,known:string[],limits:Record<string,string>|null,options:Option[]|null}} read
 */
export function agentsAnswering({agents,accounts,known,limits,options}) {
 /** @type {Map<string,ProviderState>} */
 const states=new Map();
 /** @param {string|null} provider @returns {ProviderState} */
 const stateOf=provider=>{
  if(!provider) return 'unknown';
  const kept=states.get(provider); if(kept) return kept;
  const found=judge(provider); states.set(provider,found); return found;
 };
 /** @param {string} provider @returns {ProviderState} */
 const judge=provider=>{
  if(!accounts) return 'unknown';
  if(limits?.[provider]) return 'limit';
  const rows=accounts.filter(row=>row.provider===provider);
  if(!rows.length) return known.includes(provider)?'removed':'working';
  const on=rows.filter(row=>row.on);
  if(!on.length) return 'off';
  if(on.some(row=>row.out===false)) return 'working';
  return on.some(row=>row.out===null)?'unknown':'limit';
 };
 const until=(/** @type {string|null} */ provider)=>provider&&limits?.[provider]||null;
 const rows=agents.map(agent=>{
  const provider=providerOf(agent.model);
  // No model yet: nothing to answer with, once the accounts are read (a fresh install before its first account).
  if(!agent.model) return {id:agent.id,name:agent.name,state:/** @type {const} */(accounts?'stopped':'unsure'),model:null,provider:null,until:null};
  const state=stateOf(provider);
  if(state==='working') return {id:agent.id,name:agent.name,state:/** @type {const} */('answering'),model:agent.model,provider,until:null};
  if(state==='unknown') return {id:agent.id,name:agent.name,state:/** @type {const} */('unsure'),model:agent.model,provider,until:null};
  // Its own provider is out: its Fallback, when that works, keeps it answering for now.
  if(!agent.fallback) return {id:agent.id,name:agent.name,state:/** @type {const} */('unsure'),model:agent.model,provider,until:null};
  // The Engine walks the chain in order, past an entry whose provider is out: the first that works is where it answers.
  const chain=entriesOf(agent.fallback.model);
  const fallback=chain.find(entry=>stateOf(providerOf(entry))==='working');
  if(fallback) return {id:agent.id,name:agent.name,state:/** @type {const} */('fallback'),model:fallback,provider,until:until(provider)};
  if(chain.some(entry=>stateOf(providerOf(entry))==='unknown')) return {id:agent.id,name:agent.name,state:/** @type {const} */('unsure'),model:agent.model,provider,until:null};
  return {id:agent.id,name:agent.name,state:/** @type {const} */('stopped'),model:agent.model,provider,until:until(provider)};
 }).map((row,at)=>({row,at})).sort((one,other)=>rank[one.row.state]-rank[other.row.state]||one.at-other.at).map(({row})=>row);
 const of=(/** @type {string} */ state)=>rows.filter(row=>row.state===state);
 // The provider most of them wait on, the first among equals, and the earliest time it is back.
 const mostOf=(/** @type {typeof rows} */ list)=>{
  const counts=new Map(); for(const row of list) counts.set(row.provider,(counts.get(row.provider)??0)+1);
  return [...counts].reduce((best,next)=>next[1]>best[1]?next:best,[null,0])[0];
 };
 const stopped=of('stopped'); const unsure=of('unsure'); const moved=of('fallback');
 const base={agents:rows,count:0,provider:/** @type {string|null} */(null),reason:/** @type {ProviderState|null} */(null),until:/** @type {string|null} */(null),
  fallback:/** @type {string|null} */(null),suggestion:/** @type {Option|null} */(null),unsure:unsure.map(row=>row.name),noFallback:false};
 if(stopped.length) {
  const provider=mostOf(stopped);
  // The model to continue on: one of an account that works, the one a working Agent already runs on first.
  const working=(options??[]).filter(option=>option.provider!==provider&&stateOf(option.provider)==='working');
  const running=new Set(of('answering').map(row=>row.model));
  const suggestion=working.find(option=>running.has(`${option.provider}/${option.model}`))??working[0]??null;
  // "No fallback model to continue on" only when none of them has one: a Fallback model on an account that is also out is not "none".
  const fallbackOf=new Map(agents.map(agent=>[agent.id,agent.fallback?.model??null]));
  const noFallback=stopped.every(row=>!fallbackOf.get(row.id));
  return {...base,state:/** @type {const} */('stopped'),count:stopped.length,provider,reason:provider?stateOf(provider):'none',until:until(provider),suggestion,noFallback};
 }
 if(unsure.length) return {...base,state:/** @type {const} */('unknown'),count:unsure.length};
 if(moved.length) {
  // The line names one model: the one most of them answer on, counting only those (each row names its own).
  const models=new Map(); for(const row of moved) models.set(row.model,(models.get(row.model)??0)+1);
  const fallback=[...models].reduce((best,next)=>next[1]>best[1]?next:best)[0];
  const on=moved.filter(row=>row.model===fallback);
  const provider=mostOf(on);
  return {...base,state:/** @type {const} */('fallback'),count:on.length,provider,reason:stateOf(provider),until:until(provider),fallback};
 }
 return {...base,state:/** @type {const} */('all')};
}
