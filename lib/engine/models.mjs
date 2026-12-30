import { levelsOf } from '../engine-effort.mjs';
import { keepServed } from '../served-models.mjs';
import { readSavedConfig, writeConfig } from './config.mjs';
import { servedModels } from './providers.mjs';
import { subscriptionIds } from '../subscription-providers.mjs';
import { agentName, manage, query, reachable, refusal, stepState } from './wire.mjs';

// The models a Run on this profile may choose (#158): each model of each provider the Engine lists for it, but a provider
// that lost its sign-in (authenticated:false), and the profile's own provider and model, from the same read canAnswer
// makes. found, refused or unreachable; the list is empty unless found. An embedding model answers no chat, so none is
// listed (#2698). `levels`: the thinking levels the Engine says the model takes (#5604), left out when it says nothing. `unread` names each provider whose own list of served models could not be read now (#2698): its rows
// are the Engine's whole list, which may hold ids the provider refuses, so Settings reads them as unread.
/** @typedef {{provider:string,providerName:string,model:string,levels:string[]}} OfferedModel */
/** Keeps the models the Company's switched-on Providers offer; null when that could not be read.
 * @typedef {(rows:any[])=>any[]|null|Promise<any[]|null>} Offered */
// An embedding model's id says so (text-embedding-3-large, qwen3-embedding-8b, nomic-embed-text).
const embedding=/embed/i;
// The thinking levels each model takes, by its provider and model, as the newest list read here said (#5604): a Conversation is
// opened without reading a list, and its control then names no level for a model known to have none. Not kept past the process.
/** @type {Map<string,string[]>} */ const levelsSeen=new Map();
// Each profile's own: two Engines may declare one name differently.
const seenAs=(/** @type {any} */ connection,/** @type {string|null|undefined} */ provider,/** @type {string|null} */ model)=>`${connection.address} ${connection.profile} ${provider}/${model}`;
/** @param {any} connection @param {string|null|undefined} provider @param {string|null} model @returns {string[]|undefined} */
export const seenLevels=(connection,provider,model)=>levelsSeen.get(seenAs(connection,provider,model));
/** @param {any} connection @returns {Promise<import('../engine.mjs').AgentModels>} */
export async function readModels(connection) {
 const none=state=>({state,current:null,models:[]});
 if(!reachable(connection)) return none('unreachable');
 try {
  const read=await manage(connection,`/api/model/options${query(connection.profile)}`,{timeout:20000});
  if(!read.response.ok) return none(refusal(read.response));
  const {model,provider,providers}=read.result||{};
  if(!Array.isArray(providers)) return none('unreachable');
  const text=value=>typeof value==='string'&&value.trim()&&value.length<=200;
  const rows=providers.filter(row=>text(row?.slug)&&row.authenticated!==false&&Array.isArray(row.models));
  const served=await Promise.all(rows.map(row=>servedModels(connection,connection.profile,row.slug)));
  // served: the provider itself said it serves the model to this profile's key (#643).
  const models=rows.flatMap((row,at)=>keepServed(row.models.filter(name=>text(name)&&!embedding.test(name)),served[at])
   .map(name=>{
    const said=row.capabilities?.[name]; const levels=said&&typeof said==='object'?levelsOf(said):undefined;
    if(levels) levelsSeen.set(seenAs(connection,row.slug,name),levels);
    return {provider:row.slug,providerName:text(row.name)?row.name:row.slug,model:name,...served[at]?{served:/** @type {true} */(true)}:{},...levels?{levels}:{}};
   }));
  const unread=rows.filter((_,at)=>served[at]===undefined).map(row=>row.slug);
  return {state:'found',current:text(provider)&&text(model)?{provider,model}:null,models,...(unread.length?{unread}:{})};
 } catch { return none('unreachable'); }
}

/** The models a Conversation of this profile may be moved to (#5604): the Engine's list as the Company offers it, each with the
 * thinking levels it takes. Null when either could not be read. @param {any} connection @param {Offered} offered @returns {Promise<OfferedModel[]|null>} */
export async function readOffered(connection,offered) {
 const listed=await readModels(connection);
 if(listed.state!=='found') return null;
 const rows=await Promise.resolve(offered(listed.models)).catch(()=>null);
 return rows?.map(({provider,providerName,model,levels})=>({provider,providerName,model,levels:levels??levelsOf(null)}))??null;
}

// When each provider whose every account is out is back (#2705): the Engine's own model list says it on the provider's
// row, `limit: {scope: "account", resets_at}`, once every live entry of its credential pool is benched credential-wide,
// at the earliest entry's reset (v0.23.0 hermes_cli/inventory.py _apply_limits, agent/credential_pool_model_cooldowns.py
// limit_state); a provider that lost its sign-in has none. Only the provider's id and that time leave the driver.
// Null when the list could not be read.
/** @param {any} connection @returns {Promise<Record<string,string>|null>} */
export async function readLimits(connection) {
 return (await readPoolLimits(connection))?.accounts??null;
}
// The same provider limits, keeping one whose Engine names no reset time: each provider whose accounts are all benched,
// with its reset time or null when the Engine gave none. Null when the list could not be read.
/** @param {any} connection @returns {Promise<Record<string,string|null>|null>} */
export async function readAccountLimits(connection) {
 if(!reachable(connection)) return null;
 try {
  const read=await manage(connection,`/api/model/options${query(connection.profile)}`,{timeout:20000});
  const providers=read.response.ok?read.result?.providers:null;
  if(!Array.isArray(providers)) return null;
  /** @type {Record<string,string|null>} */ const accounts={};
  const time=(/** @type {unknown} */ value)=>{ const at=typeof value==='string'?Date.parse(value):NaN; return Number.isFinite(at)?new Date(at).toISOString():null; };
  for(const row of providers) {
   const slug=row?.slug;
   if(typeof slug!=='string'||!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(slug)||row.authenticated===false) continue;
   if(row.limit?.scope==='account') accounts[slug]=time(row.limit.resets_at);
  }
  return accounts;
 } catch { return null; }
}

// The same rows' limits with the models cooled on their own (#3430): when the account is not benched but no usable entry
// may serve a model until its cooldown ends, the row says `limit: {scope: "models", models: {<model>: <reset>}}` (the same
// limit_state). `models` names each such model as `provider/model`, with its reset; an expired cooldown is not listed.
// Null when the list could not be read.
/** @param {any} connection @returns {Promise<{accounts:Record<string,string>,models:Record<string,string>}|null>} */
export async function readPoolLimits(connection) {
 if(!reachable(connection)) return null;
 try {
  const read=await manage(connection,`/api/model/options${query(connection.profile)}`,{timeout:20000});
  const providers=read.response.ok?read.result?.providers:null;
  if(!Array.isArray(providers)) return null;
  /** @type {Record<string,string>} */
  const accounts={}; /** @type {Record<string,string>} */ const models={};
  const time=(/** @type {unknown} */ value)=>{ const at=typeof value==='string'?Date.parse(value):NaN; return Number.isFinite(at)?new Date(at).toISOString():null; };
  for(const row of providers) {
   const slug=row?.slug;
   if(typeof slug!=='string'||!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(slug)||row.authenticated===false) continue;
   const limit=row.limit;
   if(limit?.scope==='account') { const at=time(limit.resets_at); if(at) accounts[slug]=at; }
   if(limit?.scope==='models'&&limit.models&&typeof limit.models==='object') for(const [model,reset] of Object.entries(limit.models)) {
    const at=time(reset);
    if(model.trim()&&model.length<=200&&at) models[`${slug}/${model}`]=at;
   }
  }
  return {accounts,models};
 } catch { return null; }
}

// How much of each subscription's usage is spent and when it resets (#3707, the Models slice; docs/engine-probes/models.md
// M5): the `usage` the Engine puts on its model list from its own cache (hermes_cli/inventory.py _apply_usage, v0.23.0),
// stale or unread usage left off by the Engine itself. A provider with one account says it as `usage.windows`, read here
// as the provider's; one with several says it per account (`usage.accounts`), each named by the Engine's account label,
// which is the label of its pool entry: the root's entry of that label is the account (the root holds the Company's
// subscriptions, lib/engine/providers.mjs, and a profile's pool lists them where it holds none of their provider), and a
// label no entry or several entries hold names none. A single-account provider's one slot is only shown for the account
// the plugin says it was read for (#4163); another account's slot is `reading` until the new account's own usage lands.
// An account the Engine could not read now is known to be unknown (null). The label (an email) never leaves the driver;
// each window keeps the Engine's own name (Session, Weekly), its spent share clamped to 0-100 and whether spending it
// stops the whole account (`account`) or one family of models only. Null when the list or the pool cannot be read.
/** @typedef {{label:string,used:number,resets:string|null,account:boolean}} UsageWindow */
/** @typedef {{providers:Record<string,UsageWindow[]|'reading'>,accounts:Record<string,UsageWindow[]|null>}} ProvidersUsageRead */
/** @param {any} connection @returns {Promise<ProvidersUsageRead|null>} */
export async function readUsage(connection) {
 if(!reachable(connection)) return null;
 try {
  const [list,pool,owners]=await Promise.all([manage(connection,`/api/model/options${query(connection.profile)}`,{timeout:20000}),
   manage(connection,`/api/credentials/pool${query('default')}`),
   manage(connection,`/api/plugins/gtmworks/subscription-accounts${query(connection.profile)}`)]);
  const providers=list.response.ok?list.result?.providers:null;
  const pooled=pool.response.ok?pool.result?.providers:null;
  if(!Array.isArray(providers)||!Array.isArray(pooled)) return null;
  const ownerRows=owners.response.ok&&Array.isArray(owners.result?.accounts)?owners.result.accounts.filter(row=>
   typeof row?.provider==='string'&&typeof row?.account==='string'&&(row.usage===true||row.usage===false||row.usage===null)):null;
  const time=(/** @type {unknown} */ value)=>{ const at=typeof value==='string'?Date.parse(value):NaN; return Number.isFinite(at)?new Date(at).toISOString():null; };
  /** @param {unknown} windows @returns {UsageWindow[]} */
  const windowsOf=windows=>(Array.isArray(windows)?windows:[]).flatMap(window=>{
   const used=Number(window?.used_percent); const label=typeof window?.label==='string'?window.label.trim():'';
   return typeof window?.used_percent==='number'&&Number.isFinite(used)&&label&&label.length<=60
    ?[{label,used:Math.round(Math.max(0,Math.min(100,used))),resets:time(window.resets_at),account:window.scope!=='model'}]:[];
  });
  /** @type {Record<string,UsageWindow[]|'reading'>} */ const byProvider={};
  /** @type {Record<string,UsageWindow[]|null>} */ const byAccount={};
  for(const row of providers) {
   const slug=row?.slug; const usage=row?.usage;
   if(typeof slug!=='string'||!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(slug)||row.authenticated===false||!usage||typeof usage!=='object') continue;
   if(Array.isArray(usage.windows)) {
    const windows=windowsOf(usage.windows);
    if(windows.length) {
     if(subscriptionIds.includes(/** @type {any} */ (slug))) {
      const of=ownerRows?.filter(account=>account.provider===slug)??[];
      const own=of.length===1?of[0].usage:undefined;
      if(own===true) byProvider[slug]=windows;
      else if(own===false) byProvider[slug]='reading';
     } else byProvider[slug]=windows;
    }
   }
   const entries=pooled.find(listed=>listed?.provider===slug)?.entries;
   if(!Array.isArray(usage.accounts)||!Array.isArray(entries)) continue;
   for(const account of usage.accounts) {
    const label=typeof account?.label==='string'?account.label:'';
    const held=label?entries.filter(entry=>entry?.label===label&&typeof entry.id==='string'&&entry.id):[];
    if(held.length!==1) continue;
    const windows=windowsOf(account.windows);
    byAccount[held[0].id]=windows.length?windows:null;
   }
  }
  return {providers:byProvider,accounts:byAccount};
 } catch { return null; }
}

// Which sub-agent backend the Engine runs and every backend it knows (#3707 closing slice; GET /api/delegation/routing,
// v0.23.0 hermes_cli/web_routers/delegation.py, docs/engine-probes/models.md M6): the configured backend, whether it is
// blocked and why, and each backend's name, label, description and availability. A route list is read-only; gtmworks
// changes none of it. Null when the Engine cannot be asked.
/** @param {any} connection @returns {Promise<{state:'found',configured:string,blockedReason:string|null,backends:{name:string,label:string,description:string,available:boolean,reason:string}[]}|{state:'refused'|'unreachable'|'failed',configured:null,blockedReason:null,backends:null}>} */
export async function readDelegationRouting(connection) {
 const none=state=>({state,configured:null,blockedReason:null,backends:null});
 if(!reachable(connection)) return none('unreachable');
 try {
  const {response,result}=await manage(connection,`/api/delegation/routing${query(connection.profile)}`);
  if(!response.ok) return none(refusal(response));
  if(!result||typeof result!=='object'||!Array.isArray(result.backends)) return none('failed');
  const text=value=>typeof value==='string'&&value.trim()?value.trim().slice(0,400):'';
  const backends=result.backends.flatMap(row=>{
   const name=text(row?.name); if(!name) return [];
   return [{name,label:text(row?.label)||name,description:text(row?.description),available:row?.available!==false,reason:text(row?.reason)}];
  });
  return {state:'found',configured:text(result.configured)||'default',blockedReason:text(result.blocked_reason)||null,backends};
 } catch { return none('unreachable'); }
}

// Each named profile's own model, as the Engine's profile list reports it (#29, ADR 0016): provider and model, or null for
// a profile the Engine lists with none. The config route's `model` is not this read: its value is a dict there
// (hermes_cli/web_routers/config_env.py 81-92, web_server_config.py 587-599), and PUT /api/profiles/<name>/model is the
// only route that sets it (profiles.py 1056-1068).
/** `held`, when given, takes the name of every profile the list holds. @param {any} connection @param {string[]} profiles @param {Set<string>} [held] */
export async function readProfileModels(connection,profiles,held) {
 const none=state=>({state,models:null});
 if(!Array.isArray(profiles)||!profiles.every(name=>typeof name==='string'&&agentName.test(name))) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const read=await manage(connection,'/api/profiles');
  if(!read.response.ok) return none(refusal(read.response));
  if(!Array.isArray(read.result?.profiles)) return none('failed');
  /** @type {Record<string,{provider:string,model:string}|null>} */
  const models={};
  if(held) for(const row of read.result.profiles) if(typeof row?.name==='string') held.add(row.name);
  for(const name of profiles) {
   const row=read.result.profiles.find(found=>found?.name===name);
   const provider=typeof row?.provider==='string'?row.provider:''; const model=typeof row?.model==='string'?row.model:'';
   models[name]=row&&provider&&model?{provider,model}:null;
  }
  return {state:'found',models};
 } catch { return none('unreachable'); }
}
/** @typedef {{state:string,held:boolean|null,current:{provider:string,model:string}|null,at:number}} OwnProfile */
/** The connection's own profile in that list, for a message on its way (#4510): whether the Engine holds it, its model, and
 * when it was asked. @param {any} connection @returns {Promise<OwnProfile>} */
export async function readOwnProfile(connection) {
 const at=performance.now();
 const names=/** @type {Set<string>} */(new Set());
 const read=await readProfileModels(connection,[connection.profile],names);
 return read.state==='found'?{state:'found',held:names.has(connection.profile),current:read.models?.[connection.profile]??null,at}:{state:read.state,held:null,current:null,at};
}
// One profile's model written through the Engine's own route and read back from the profile list before it counts as
// saved. A profile the Engine does not serve, a refused key and an answer that keeps another model are states, never
// thrown.
/** @param {any} connection @param {{profile:string,provider:string,model:string}} change */
export async function writeProfileModel(connection,{profile,provider,model}) {
 const none=state=>({state,provider:null,model:null});
 if(!agentName.test(profile)||typeof provider!=='string'||!provider.trim()||typeof model!=='string'||!model.trim()) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const written=await manage(connection,`/api/profiles/${encodeURIComponent(profile)}/model`,{method:'PUT',body:{provider,model}});
  if(!written.response.ok||written.result?.ok!==true) return none(stepState(written));
  const after=await readProfileModels(connection,[profile]);
  if(after.state!=='found') return none(after.state);
  const saved=after.models?.[profile];
  return saved&&saved.provider===provider&&saved.model===model?{state:'saved',provider,model}:{state:'mismatch',provider:null,model:null};
 } catch { return none('unreachable'); }
}

// A profile's fallback chain (#622, GLOSSARY: Fallback model): the providers its Runs move to once the credential pool
// of the chosen model's provider cannot recover (v0.23.0 agent/turn_recovery.py; the Run API loads the chain from the
// profile's own config.yaml for every Run, gateway/platforms/api_server.py 2245). The Engine takes the chain from
// `fallback_providers` and the older `fallback_model` together (hermes_cli/fallback_config.py get_fallback_chain), so
// both are read; an entry is provider and model, and anything else in it is not one gtmworks wrote. The write replaces
// `fallback_providers` whole (a config write replaces a list, config.py 1373-1388), and clears an older `fallback_model`
// that still holds an entry, with a list, as a value of None over a dict section is ignored there.
/** @param {unknown} raw @returns {{provider:string,model:string}[]} */
const chainEntries=raw=>(Array.isArray(raw)?raw:raw&&typeof raw==='object'?[raw]:[]).flatMap(entry=>{
 const provider=typeof entry?.provider==='string'?entry.provider.trim():''; const model=typeof entry?.model==='string'?entry.model.trim():'';
 return provider&&model?[{provider,model}]:[];
});
/** @param {any} connection @returns {Promise<{state:'found',chain:{provider:string,model:string}[],legacy:boolean}|{state:'refused'|'unreachable'|'failed',chain:null,legacy:false}>} */
export async function readFallbackChain(connection) {
 const read=await readSavedConfig(connection);
 if(read.state!=='found') return {state:/** @type {'refused'|'unreachable'|'failed'} */(read.state),chain:null,legacy:false};
 return {state:'found',...fallbackChainOf(read.config)};
}
// The chain one profile's saved config holds, both keys together.
/** @param {any} config */
export function fallbackChainOf(config) {
 const legacy=chainEntries(config?.fallback_model);
 return {chain:[...chainEntries(config?.fallback_providers),...legacy],legacy:legacy.length>0};
}
/** @param {any} connection @param {{chain:{provider:string,model:string}[],legacy?:boolean}} change */
export async function writeFallbackChain(connection,{chain,legacy=false}) {
 if(!Array.isArray(chain)||chain.some(entry=>typeof entry?.provider!=='string'||typeof entry?.model!=='string')) return {state:'failed'};
 const written=await writeConfig(connection,{fallback_providers:chain.map(({provider,model})=>({provider,model})),...(legacy?{fallback_model:[]}:{})});
 if(written.state!=='written') return written;
 const after=await readFallbackChain(connection);
 if(after.state!=='found') return {state:after.state};
 return {state:sameChain(after.chain,chain)?'saved':'mismatch'};
}
/** @param {{provider:string,model:string}[]} one @param {{provider:string,model:string}[]} other */
export const sameChain=(one,other)=>one.length===other.length&&one.every((entry,at)=>entry.provider===other[at].provider&&entry.model===other[at].model);
// Whether a Run on this profile can answer: the Engine lists the model providers this profile has a sign-in for, marks
// the profile's own provider is_current, and lists a current provider that lost its sign-in with authenticated:false
// (v0.23.0 GET /api/model/options, hermes_cli/web_routers/models.py 138-170 and inventory.py 731-746). A profile answers
// when its model is set and its current provider is listed without authenticated:false. The read may wait on the
// Engine's model catalogue (up to 15 s).
/** @param {any} connection @param {string} name @returns {Promise<'answers'|'noModel'|'refused'|'unreachable'>} */
export async function canAnswer(connection,name) {
 try {
  const read=await manage(connection,`/api/model/options${query(name)}`,{timeout:20000});
  if(!read.response.ok) return [401,403].includes(read.response.status)?'refused':read.response.status===404?'noModel':'unreachable';
  const {model,providers}=read.result||{};
  const current=Array.isArray(providers)?providers.find(row=>row?.is_current===true):undefined;
  return typeof model==='string'&&model.trim()&&current&&current.authenticated!==false?'answers':'noModel';
 } catch { return 'unreachable'; }
}

// The side jobs whose chosen model its Provider refused while another did the work (#5481), by the side job's name with the
// model that did it, as gtmworks's plugin keeps them from the Engine's own calls (gtmworks-plugin/side_job_refusals.py): only
// for the choice the profile still holds. A row of any other shape is left out.
/** @param {any} connection @returns {Promise<{state:'found',refusals:Record<string,string>}|{state:string,refusals:null}>} */
export async function readSideJobRefusals(connection) {
 if(!agentName.test(connection.profile)) return {state:'failed',refusals:null};
 if(!reachable(connection)) return {state:'unreachable',refusals:null};
 try {
  const {response,result}=await manage(connection,`/api/plugins/gtmworks/side-job-refusals${query(connection.profile)}`);
  if(!response.ok) return {state:refusal(response),refusals:null};
  if(!Array.isArray(result?.refusals)) return {state:'failed',refusals:null};
  return {state:'found',refusals:Object.fromEntries(result.refusals.filter((/** @type {any} */ row)=>typeof row?.job==='string'&&typeof row.served==='string'&&row.served).map((/** @type {any} */ row)=>[row.job,row.served]))};
 } catch { return {state:'unreachable',refusals:null}; }
}
