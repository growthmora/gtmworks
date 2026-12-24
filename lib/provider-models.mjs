import { readCompanySignIns } from './company-sign-in.mjs';
import { keyTarget } from './provider-keys.mjs';
import { entryId } from './provider-entry.mjs';
import { readProviderOrder, providerOn } from './provider-order.mjs';
import { keyAccount } from './provider-names.mjs';
import { serviceDb } from './company-engine.mjs';
import { logActionFailure } from './diagnostics.mjs';
import { companyEngine, inReadScope, readScope, signInProviders } from './engine/handle.mjs';
import { envPaths, modelOptionPaths, profilesOf, servedKeyPaths, signInPlan, spaceOfCompany } from './engine-read-plans.mjs';

// The models a Company's Providers offer (#620, spec #611; GLOSSARY: Provider). A Provider is one row of the Providers
// list: a subscription the Company signed in to, or an API key it holds, each named by its kind and the Engine's provider
// id (`sub-anthropic`, `key-openrouter`). A model choice, in the chat's "+" menu, on an Agent or for the Fallback model, is
// offered once while at least one eligible Provider of its provider that is switched on lists it, and is gone when none
// does (#735). A model has no switch of its own (#939, spec #935): the Engine keeps none, so gtmworks keeps none either.
// A choice is provider/model, as the Engine lists and takes it: an Agent keeps that, never a Provider or a secret.

// An entry's `models` is null when it is the only eligible Provider of its provider: then the choice's own list says what
// it serves, and its Provider's list is not read (#661).
/** @typedef {{entries:{id:string,provider:string,models:string[]|null}[]}} ModelAccess */
/** Whether an eligible Provider of this provider lists the model. @param {ModelAccess} access @param {{provider:string,model:string}} choice */
export const modelOffered=(access,{provider,model})=>access.entries.some(entry=>entry.provider===provider&&(entry.models===null||entry.models.includes(model)));
/** The choices to offer, each once, in the Engine's order. @template {{provider:string,model:string}} T @param {T[]} options @param {ModelAccess|null} access @returns {T[]} */
export function offeredModels(options,access) {
 if(!access) return [];
 const seen=new Set();
 return options.filter(option=>{
  const key=`${option.provider}/${option.model}`;
  if(seen.has(key)||!modelOffered(access,option)) return false;
  seen.add(key); return true;
 });
}

// The Company's eligible Providers: each subscription signed in for any of its Agents, and each key its shared space
// holds. Null when the Engine could not say, so nothing is offered rather than a choice no Provider serves. `listedAt`
// reads one profile's model list once per request. Two Providers share a provider only where a key's provider has a
// subscription too, so with a subscription signed in, the lists its models come from are started here: the space's and
// a partly connected one's first profile, and beside a key of its provider every profile it is signed in on, together.
// The keys are read beside the sign-ins, so knowing each Provider's models adds no Engine round trip in series (#735,
// #661, #799). `every`: each Provider's list is wanted (the Providers list); without it, for which models are offered, no
// list is asked unless a key and a subscription do share a provider (#4379): a provider that does not answer holds its list
// for as long as the Engine waits on it, and with it a message to the main Agent, which is sent with what is offered.
/** @param {any} db @param {string} company @param {{engine?:any,every?:boolean}} [how] `engine`: the Company's Engine handle the caller holds */
async function eligible(db,company,{engine,every=false}={}) {
 // What the reads below ask of the Engine, in one call (#2478): the sign-ins of the root and of each profile, the shared
 // space's keys and, for the lists, its models. They are answered from it, so no read waits on another's answer. A
 // profile's own models are asked only once the sign-ins say a subscription is read on it (below): each is the Engine's
 // own work in its one Python process, and 19 of them asked for every Company held the Providers list seconds (#2478).
 const found=await companyEngine(company,{reader:db});
 const space=spaceOfCompany(company);
 const prefetch=(engine??found)?.prefetch;
 const spaceLists=[...modelOptionPaths([space]),...servedKeyPaths([space])];
 await prefetch?.([...signInPlan(found),...envPaths([space]),...every?spaceLists:[]]);
 const targetRead=keyTarget(db,company);
 const heldKeys=found=>found?found.keys.keys({space:found.space,profiles:[]}):null;
 const [signIns,target,keys]=await Promise.all([readCompanySignIns(db,{company}),targetRead,targetRead.then(heldKeys)]);
 const at=engine??target?.engine;
 if(!signIns.signIns||!target) return null;
 if(keys?.state!=='found'||!Array.isArray(keys.keys)) return null;
 /** @type {Map<string,Promise<import('./engine.mjs').AgentModels>>} */
 const reads=new Map();
 /** @param {string} profile @returns {Promise<import('./engine.mjs').AgentModels>} */
 const listedAt=profile=>{
  if(!reads.has(profile)) reads.set(profile,(at.on(profile)?.models.read()??Promise.resolve({state:'failed',current:null,models:[]})).catch(()=>({state:'unreachable',current:null,models:[]})));
  return /** @type {Promise<import('./engine.mjs').AgentModels>} */(reads.get(profile));
 };
 const subscribed=signInProviders.filter(provider=>signIns.signIns[provider]?.state&&signIns.signIns[provider].state!=='notConnected');
 const held=keys.keys.filter(row=>row.set).map(row=>row.provider);
 const besideKey=new Set(subscribed.filter(provider=>held.includes(provider)));
 // Where a partly connected subscription's models are also read, beside the shared space's: a sign-in an older version
 // left on the Company's profile ("main Agent only") is read there, one left on Agents' own profiles on each of them, in
 // the database's order of the Company's profiles.
 const own=typeof signIns.profile==='string'?signIns.profile:null;
 const others=(signIns.profiles??[]).filter(name=>name!==own);
 const signedOn=provider=>signIns.signIns[provider].state==='mainAgentOnly'?(own?[own]:[]):signIns.signIns[provider].state==='someAgentsOnly'?others:[];
 // The profiles a partly connected subscription's models may be read on, asked of the Engine in one call before any is
 // read: beside a key every one of them is read together, alone they are read one after another until one lists any
 // (providerLists), so none waits on another's call. Nothing is asked when no subscription is read on a profile.
 const onProfiles=profilesOf(subscribed.flatMap(signedOn));
 const wanted=every||besideKey.size>0;
 const more=wanted?[...every?[]:spaceLists,...modelOptionPaths(onProfiles),...servedKeyPaths(onProfiles)]:[];
 if(more.length) await prefetch?.(more);
 if(wanted&&subscribed.length) listedAt(target.space);
 if(wanted) for(const provider of subscribed) for(const profile of besideKey.has(provider)?signedOn(provider):signedOn(provider).slice(0,1)) listedAt(profile);
 return {space:target.space,listedAt,accounts:signIns.accounts??null,entries:[
  ...subscribed.map(provider=>({id:entryId('subscription',provider),provider,from:signedOn(provider),besideKey:besideKey.has(provider)})),
  ...held.map(provider=>({id:entryId('key',provider),provider,from:[],besideKey:false}))]};
}
// The models each eligible Provider lists, by its id: the Company's shared space's list for its provider and, for a
// partly connected subscription, its profiles' lists, even when the space lists models of its provider: those may be
// only what a key of the same provider reaches (#638). Beside a key of its provider, where the pickers need it, that is
// every profile in its `from`, read together (#799); alone, the first that lists any, since its own choices already say
// what it serves. The space's come first, each model once, marked served where the provider itself said it serves the
// key (#643). A profile that cannot be read adds nothing. The Providers list and the pickers both read it, so they
// cannot disagree (#735). Null when the space's list is unread.
// `shown`: the lists are drawn in Settings, where a provider whose served list could not be read lists only the Engine's
// ids, some it may refuse (#2698), so its lists are unread. The access check (readModelAccess) takes the Engine's list
// then, as before: it keeps checking which Providers are switched on, and the Engine's own write answers the rest (#2965).
/** @param {NonNullable<Awaited<ReturnType<typeof eligible>>>} found @param {{shown?:boolean}} [how] @returns {Promise<Map<string,{model:string,served:boolean}[]>|null>} */
async function providerLists(found,{shown=false}={}) {
 const space=await found.listedAt(found.space);
 if(space.state!=='found'||shown&&space.unread?.length) return null;
 /** @param {import('./engine.mjs').AgentModels} listed @param {string} provider */
 const modelsOf=(listed,provider)=>{
  if(listed.state!=='found'||shown&&listed.unread?.includes(provider)) return [];
  const rows=new Map();
  for(const option of listed.models) if(option.provider===provider&&!rows.has(option.model)) rows.set(option.model,option.served===true);
  return [...rows].map(([model,served])=>({model,served}));
 };
 /** @param {{model:string,served:boolean}[]} rows */
 const once=rows=>rows.filter((row,at)=>rows.findIndex(other=>other.model===row.model)===at);
 /** @param {{provider:string,from:string[],besideKey:boolean}} entry */
 const offeredBy=async entry=>{
  const atSpace=modelsOf(space,entry.provider);
  if(entry.besideKey) return once([atSpace,...(await Promise.all(entry.from.map(found.listedAt))).map(listed=>modelsOf(listed,entry.provider))].flat());
  for(const profile of entry.from) { const there=modelsOf(await found.listedAt(profile),entry.provider); if(there.length) return once([...atSpace,...there]); }
  return atSpace;
 };
 return new Map(await Promise.all(found.entries.map(async entry=>/** @type {[string,{model:string,served:boolean}[]]} */([entry.id,await offeredBy(entry)]))));
}

// What the pickers filter by: the Company's eligible Providers that are switched on, and the models each lists. Null
// when unread, a Provider's list included.
// A Provider the Owner switched off (#619) offers nothing: a key switched off, or a subscription whose every account the
// Engine lists is switched off. Its sign-in or key stays in the Engine; only the offer goes. An order that could not be
// read offers nothing, as an unread Engine does; a subscription whose accounts the Engine did not list is offered only
// while no account of its kind is switched off, since which of them it holds is unknown.
// It is always read in a read's scope, its caller's or its own (#4403): outside one its reads are not asked in one call,
// and a model chosen, a Routine's form opened and every message to the main Agent asked three calls for each Agent, one
// Agent after another.
/** @param {any} db @param {{company:string,engine?:any}} request @returns {Promise<ModelAccess|null>} */
export const readModelAccess=(db,request)=>readScope()?accessOf(db,request):inReadScope(()=>accessOf(db,request));
/** @param {any} db @param {{company:string,engine?:any}} request @returns {Promise<ModelAccess|null>} */
async function accessOf(db,{company,engine}) {
 const [found,order]=await Promise.all([eligible(db,company,{engine}),readProviderOrder(db,company)]);
 if(!found||!order) return null;
 const accounts=found.accounts;
 const on=entry=>{
  if(entry.id===entryId('key',entry.provider)) return providerOn(order,{provider:entry.provider,account:keyAccount});
  if(!accounts) return !Object.entries(order).some(([key,placed])=>key.startsWith(`${entry.provider}:`)&&key!==`${entry.provider}:${keyAccount}`&&!placed.enabled);
  const held=accounts.filter(row=>row.provider===entry.provider);
  return !held.length||held.some(row=>providerOn(order,{provider:entry.provider,account:row.account}));
 };
 const kept=found.entries.filter(on);
 // Only where two of them share a provider does one need its own list (#735). They are counted before the switched-off
 // ones go: a key left alone beside a subscription switched off serves only what it lists, not what the profile's list
 // holds through the subscription (#939). A provider with none switched on needs no list: it offers nothing either way.
 const shared=new Set(found.entries.filter((entry,at)=>found.entries.findIndex(other=>other.provider===entry.provider)!==at&&kept.some(other=>other.provider===entry.provider)).map(entry=>entry.provider));
 const lists=shared.size?await providerLists(found):null;
 if(shared.size&&!lists) return null;
 return {entries:kept.map(entry=>({id:entry.id,provider:entry.provider,models:lists&&shared.has(entry.provider)?(lists.get(entry.id)??[]).map(row=>row.model):null}))};
}

// The same read for the server itself, with no person's session: a rate limit's retry is sent hours after its writer's
// session may have ended (#4988). What readModelAccess asks of the database (the Company's profiles, its shared space and the
// Providers' switches) is a signed-in Member's alone, so the database answers all of it to the server at once
// (company_model_access), and this reader gives readModelAccess each part where it asks for it. Null when it did not answer.
/** @param {string} company none when the Conversation's is not known @returns {Promise<any>} */
export async function serverAccessReader(company) {
 const db=company?serviceDb():null;
 if(!db) return null;
 const {data,error}=await Promise.resolve(db.rpc('company_model_access',{c:company})).catch(failure=>({data:null,error:failure}));
 if(error) logActionFailure('conversation',new Error(`What the Company's Providers offer not read for a retry: ${error.code||error.message||'unknown error'}`));
 if(error||!data) return null;
 /** @type {Record<string,object[]>} */
 const answers={company_engine_target:[{profile:data.profile,profiles:data.profiles}],company_key_profiles:data.space?[{profile:data.space,kind:'space'}]:[]};
 return {rpc:async(/** @type {string} */ name)=>({data:answers[name]??null,error:null}),from:()=>({select:()=>({eq:async()=>({data:data.order,error:null})})})};
}

/** Whether an Administrator switched off everything the Company holds of a provider, read by the server itself (#4988). With no
 * switch of it off, as nearly always, the database alone says so, and a custom endpoint, which is no Provider, is never off.
 * Null when unread. @param {string} company @param {string} provider @returns {Promise<boolean|null>} */
export async function providerOff(company,provider) {
 const reader=await serverAccessReader(company);
 const order=reader&&await readProviderOrder(reader,company);
 if(!order) return null;
 if(!Object.entries(order).some(([key,placed])=>key.startsWith(`${provider}:`)&&!placed.enabled)) return false;
 const access=await readModelAccess(reader,{company}).catch(()=>null);
 return access&&!access.entries.some(entry=>entry.provider===provider);
}

// What the Providers list draws for every Member: each eligible Provider's models, as the Company's shared space lists
// them for its provider (and, for a subscription signed in elsewhere, the profile that holds it). Null when unread.
/** @param {any} db @param {{company:string}} request
 * @returns {Promise<Record<string,{model:string,served?:true}[]>|null>} */
export async function readProviderModels(db,{company}) {
 const found=await eligible(db,company,{every:true});
 if(!found) return null;
 const lists=await providerLists(found,{shown:true});
 if(!lists) return null;
 return Object.fromEntries(found.entries.map(entry=>[entry.id,(lists.get(entry.id)??[]).map(({model,served})=>({model,...served?{served:true}:{}}))]));
}
