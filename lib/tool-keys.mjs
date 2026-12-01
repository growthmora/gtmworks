import { endWaits, inKeyQueue, isToolHold, keyTarget, rpcCall, settleCompanyHolds, toolHold, written } from './provider-keys.mjs';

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

const keyName=/^[A-Z][A-Z0-9_]{2,63}$/;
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
 // Checked on the server for every change: a person who is not an active Administrator of the Company changes nothing.
 if(!await isOwner(db,company)) return refused('notAllowed');
 const hold=toolHold(name);
 // Begun under the lock an Agent's making takes, so an Agent made from here on waits on its own profile and one made
 // before is among the profiles below (lib/provider-keys.mjs changeOnce). A change the database did not begin asks the
 // Engine nothing.
 if(!await rpcCall(service,'begin_provider_key_change',{c:company,key_provider:hold},'Tool key change not begun')) return refused('failed');
 /** @type {{held:boolean|null,reached:string[],answered:boolean|null}} */
 const end={held:null,reached:[],answered:null};
 let finished=false;
 /** @param {boolean|null} held @param {string[]} reached @param {boolean|null} [answered] */
 const finish=async(held,reached,answered=true)=>{
  const done=await rpcCall(service,'finish_provider_key_change',{c:company,key_provider:hold,now_held:held,reached,answered},'Tool key change not finished');
  if(done) finished=true;
  return done?.data;
 };
 /** @param {'entered'|'replaced'|'removed'} change */
 const log=async change=>!!await rpcCall(db,'record_tool_key_change',{c:company,key_name:name,change},'Tool key change not logged');
 /** @param {Record<string,string>} states @param {string[]} done */
 const keepUnfinished=async(states,done)=>!!await rpcCall(db,'record_unfinished_provider_key',
  {c:company,key_provider:hold,missed:Object.keys(states).filter(profile=>!done.includes(states[profile]))},'Unfinished tool key not kept');
 const unrecorded=(logged,kept)=>({...(logged?{}:{logged:false}),...(kept?{}:{unfinishedKept:false})});
 try {
  const target=await keyTarget(db,company);
  if(!target) return refused('noSpace');
  const at={space:target.space,profiles:target.agents.map(found=>found.profile),name};
  /** @param {{profile:string,agent:string|null,name:string|null}[]} reached @param {Record<string,string>} states @param {string[]} done */
  const agentsOf=(reached,states,done)=>reached.map(found=>({agent:found.agent,name:found.name,done:done.includes(states[found.profile])}));
  if(intent==='set') {
   if(typeof value!=='string') return refused('invalid');
   Object.assign(end,{held:true,answered:false});
   const set=await target.at.toolKeys.set({...at,value});
   // 'failed' can come back after the space's write was sent, so the key may be there, as when the Engine never answered.
   if(set.state!=='written') { if(!['unreachable','failed'].includes(set.state)) Object.assign(end,{held:null,answered:null}); return refused(set.state); }
   Object.assign(end,{reached:written(set.profiles),answered:true});
   const logged=await log(set.was?'replaced':'entered');
   /** @param {string[]} profiles */
   const writeLate=async profiles=>{
    const late=await target.at.toolKeys.set({...at,profiles,value,profilesOnly:true});
    if(late.state==='written') { end.reached=[...end.reached,...written(late.profiles)]; finished=false; }
    return late;
   };
   const states=await endWaits(finish,writeLate,set.profiles);
   const kept=await keepUnfinished(states,['written']);
   return {status:200,body:{name,agents:agentsOf(target.agents,states,['written']),...unrecorded(logged,kept)}};
  }
  const removed=await target.at.toolKeys.remove(at);
  if(removed.state!=='removed'&&removed.state!=='nothing') return refused(removed.state);
  Object.assign(end,{held:false,answered:true});
  const logged=removed.state!=='removed'||await log('removed');
  const kept=await keepUnfinished(removed.profiles,['removed','nothing']);
  return {status:200,body:{name,agents:agentsOf(target.agents,removed.profiles,['removed','nothing']),...unrecorded(logged,kept)}};
 } finally { if(!finished) await finish(end.held,end.reached,end.answered); }
}
