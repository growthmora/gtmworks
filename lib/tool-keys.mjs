import { envPaths } from './engine-read-plans.mjs';
import { changeHeldKey, inKeyQueue, isToolHold, keyTarget, rpcCall, settleCompanyHolds, toolHold, unrecorded } from './provider-keys.mjs';

// The keys a Company's tools use (#1132, spec #1126, vault decision 0099): web search, image and video generation and the
// Engine's other tools. The list is the Engine's own (lib/engine/tool-keys.mjs): each key's name, what it is for, where to
// get it and the tools that use it; gtmworks keeps no list of names. Only an Administrator (Owner) reads or changes them.
// A key travels as a Provider's API key does (lib/provider-keys.mjs, ADR 0016): gtmworks passes it straight to the
// Engine, into the Company's shared space and each Agent's profile, and keeps it nowhere; no answer, log line or database
// row holds it, and its value is never shown again. The change is recorded in the same records (begin, finish and
// unfinished, under the key's hold name, lib/provider-keys.mjs toolHold), so an Agent made while it runs waits for the key
// and is given it, as is an Agent made later (lib/engine/agents.mjs giveProviders). No table is added.
// Whether each tool can run now is not shown: no route of the pinned Engine answers it for a profile
// (docs/engine-probes/tool-keys.md, K3), so the screen says whether each key is set.

// Its hold name, `tool.` and the name, keeps within the database's 64 characters for a key's hold.
const keyName=/^[A-Z][A-Z0-9_]{2,58}$/;
const outcomes={
 unknownKey:[400,'toolKeyUnknown'],invalid:[400,'toolKeyInvalid'],noSpace:[409,'toolKeyNoSpace'],notAllowed:[403,'toolKeyNotAllowed'],
 refused:[502,'toolKeyFailed'],failed:[502,'toolKeyFailed'],unreachable:[503,'toolKeyFailed'],
};
/** @param {string} state */
const refused=state=>{ const [status,error]=outcomes[/** @type {keyof typeof outcomes} */(state)]||outcomes.failed; return {status,body:{error}}; };
/** @param {any} db @param {string} company */
const isOwner=async(db,company)=>{ const {data,error}=await db.rpc('is_company_owner',{c:company}); return !error&&data===true; };
/** @typedef {{agent:string|null,name:string|null}} Named */

// What an Administrator sees: each tool's key the Engine lists with its purpose, its link, its tools and whether the
// Company holds it, and for each key held the Agents whose profile lacks it (waiting, also one a change missed) and for
// each key not held those still holding it (leftover, a removal that stopped part way). `unknown` names the Agents the
// Engine could not read. keys is null when the Engine or the Company's profiles cannot be read.
/** @param {any} db @param {any} service @param {{company:string}} request */
export async function readToolKeys(db,service,{company}) {
 const unread={keys:null,unknown:null};
 if(!await isOwner(db,company)) return unread;
 const target=await keyTarget(db,company);
 if(!target) return unread;
 const profiles=target.agents.map(found=>found.profile);
 const read=await inKeyQueue(company,async()=>{
  // The shared space's keys and every profile's in the part's one call (#4405), as the Providers' keys are read.
  await target.engine.prefetch(envPaths([target.space,...profiles]));
  const found=await target.at.toolKeys.read({space:target.space,profiles});
  // The holds the database counts are settled from the space, with the Providers' keys read beside, as their read does.
  if(found.state==='found') {
   const providers=await target.keys.keys({space:target.space,profiles:[]}).catch(()=>null);
   if(providers?.state==='found') await settleCompanyHolds(service,company,target,providers);
  }
  return found;
 });
 if(read.state!=='found') return unread;
 const {data:unfinished}=await db.rpc('company_key_unfinished_profiles',{c:company});
 /** @type {Map<string,Set<string>>} */
 const missed=new Map();
 for(const row of Array.isArray(unfinished)?unfinished:[]) {
  if(!isToolHold(row?.provider)) continue;
  const key=read.keys.find((/** @type {{name:string}} */ one)=>toolHold(one.name)===row.provider);
  if(key) missed.set(key.name,new Set(Array.isArray(row.profiles)?row.profiles:[]));
 }
 /** @param {Iterable<string>} list @returns {Named[]} */
 const named=list=>{ const wanted=new Set(list); return target.agents.filter(found=>wanted.has(found.profile)).map(found=>({agent:found.agent,name:found.name})); };
 const keys=read.keys.map((/** @type {{name:string,description:string,url:string|null,tools:string[],set:boolean}} */ key)=>{
  const lacking=profiles.filter(profile=>read.lacking[profile]?.includes(key.name));
  const kept=profiles.filter(profile=>read.leftover[profile]?.includes(key.name));
  const other=[...(missed.get(key.name)||[])];
  return {...key,waiting:key.set?named([...lacking,...other]):[],leftover:key.set?[]:named([...kept,...other])};
 });
 return {keys,unknown:named(read.unread)};
}

// An Administrator enters, replaces or removes one tool's key. Returns the answer and its HTTP status.
/** @param {any} db @param {any} service @param {{company:string,name:unknown,intent:unknown,value?:unknown}} request */
export async function changeToolKey(db,service,request) {
 const {company,name,intent,value}=request;
 if(typeof name!=='string'||!keyName.test(name)||intent!=='set'&&intent!=='remove'||intent==='set'&&typeof value!=='string') return refused('invalid');
 const key=intent==='set'?/** @type {string} */(value).trim():undefined;
 return inKeyQueue(company,()=>changeOnce(db,service,{company,name,intent,value:key}));
}
/** @param {any} db @param {any} service @param {{company:string,name:string,intent:'set'|'remove',value:string|undefined}} change */
async function changeOnce(db,service,{company,name,intent,value}) {
 // The same steps and records as a Provider's key (lib/provider-keys.mjs changeHeldKey), under the key's hold name.
 const changed=await changeHeldKey(db,service,{company,hold:toolHold(name),intent,done:['written'],
  write:(target,at)=>target.at.toolKeys.set({...at,name,value}),
  remove:(target,at)=>target.at.toolKeys.remove({...at,name}),
  log:async(present,result)=>!!await rpcCall(db,'record_tool_key_change',{c:company,key_name:name,change:!present?'removed':result.was?'replaced':'entered'},'Tool key change not logged')});
 if('refused' in changed) return refused(changed.refused);
 const done=changed.kind==='set'?['written']:['removed','nothing'];
 /** @type {{profile:string,agent:string|null,name:string|null}[]} */
 const agents=changed.agents;
 return {status:200,body:{name,agents:agents.map(found=>({agent:found.agent,name:found.name,done:done.includes(changed.states[found.profile])})),...unrecorded(changed.logged,changed.kept)}};
}
