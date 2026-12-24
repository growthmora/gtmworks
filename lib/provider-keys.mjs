import { companyEngine, readStats } from './engine/handle.mjs';
import { readCompanySignIns } from './company-sign-in.mjs';
import { keyAccount } from './provider-names.mjs';
import { forgetProviderOrder } from './provider-order.mjs';
import { envPaths } from './engine-read-plans.mjs';

// A Company's model-provider API key (#124, ADR 0016). The Owner gives it once; gtmworks passes it straight to the
// bundled Engine for the Company's shared space and each of its Agent profiles, and keeps it nowhere: it is in memory
// only for the calls to the Engine, and no answer, log line or database row holds it. `db` is the signed-in person's
// own session: the database says which Engine profiles are the Company's (company_key_profiles, members only) and
// whether the person is an active Owner (is_company_owner). `service` reads the install key of the Company's bundled
// Connection (the Engine handle, ADR 0008) and, once the Owner is checked, records that the Company's key is changing and
// how the change ended (#299): an Agent made from the change's start until a set gives its own profile key and model
// waits there, held from every Run, and never runs on Lead's profile. The Owner's read names the Agents whose profile
// lacks the key. A removed Agent's profile is gone from the Engine with it (#1099), so a key reaches, and the Owner's read
// names, only the Agents that exist.

const slug=/^[a-z0-9][a-z0-9._-]{0,63}$/;
const outcomes={
 unknownProvider:[400,'keyProviderUnknown'],invalid:[400,'keyInvalid'],noSpace:[409,'keyNoSpace'],notAllowed:[403,'keyNotAllowed'],
 refused:[502,'keyFailed'],failed:[502,'keyFailed'],unreachable:[503,'keyFailed'],
};
/** @param {string} state */
const refused=state=>{ const [status,error]=outcomes[/** @type {keyof typeof outcomes} */(state)]||outcomes.failed; return {status,body:{error}}; };

// The Company's Engine as the person sees it (the Engine handle) and its profiles in it, or null when the Company has no
// profile of its own in the bundled Engine or its shared space is not made yet. `keys` are the Engine's provider keys,
// which name every profile they reach; `agents` are the profiles a key is written to and removed from beside the space.
/** @param {any} db @param {string} company */
export async function keyTarget(db,company) {
 const target=await companyEngine(company,{reader:db});
 if(!target) return null;
 const {data,error}=await db.rpc('company_key_profiles',{c:company});
 if(error||!Array.isArray(data)) return null;
 const space=data.find(row=>row?.kind==='space'&&typeof row.profile==='string')?.profile;
 if(!space) return null;
 const listed=kinds=>profilesOf(data,kinds);
 const at=target.on(target.profile??'default');
 if(!at) return null;
 return {engine:target,at,keys:at.providers,space,agents:listed(['company','agent'])};
}
/** @param {any[]} rows @param {string[]} kinds */
const profilesOf=(rows,kinds)=>rows.filter(row=>kinds.includes(row?.kind)&&typeof row.profile==='string')
 .map(row=>({profile:row.profile,agent:typeof row.agent==='string'?row.agent:null,name:typeof row.name==='string'?row.name:null}));
/** @param {{profile:string,agent:string|null,name:string|null}[]} reached @param {Record<string,string>} states @param {string} field @param {string[]} done */
// The Company's own profile names no Agent once its keeper is gone; it is still listed, with agent and name null.
const agentsOf=(reached,states,field,done)=>reached
 .map(found=>({agent:found.agent,name:found.name,[field]:done.includes(states[found.profile])}));

// What a member sees: each provider the Engine takes a key for and whether the Company holds one. An active Owner also
// sees the Agents whose own profile lacks a key the Company holds ("Waiting on you"), and those still holding a key the Company removed, so the removal can be retried, and those the Engine could not read (unknown). waiting and leftover are null when what a change missed cannot be read; keys is null when unknown.
// Only an Agent that exists is named: a profile a change missed whose Agent was removed since went with it (#1099).
/** @param {any} db @param {any} service @param {{company:string}} request */
export async function readCompanyKeys(db,service,{company}) {
 const target=await keyTarget(db,company);
 if(!target) return {keys:null,waiting:null,leftover:null,unknown:null};
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 const isOwner=!error&&owner===true;
 // The space's variables and, for an Owner, each Agent's own, in one call to the Engine (#2478).
 await target.engine.prefetch(envPaths([target.space,...(isOwner?target.agents.map(found=>found.profile):[])]));
 const readKeys=()=>target.keys.keys({space:target.space,profiles:isOwner?target.agents.map(found=>found.profile):[]});
 // The Owner's read settles which keys the database counts as held (settle_provider_key_holds) to what the space holds,
 // but never while this process changes the Company's keys, so it never meets a change half done and never waits on one;
 // the database leaves alone one another process began within its window. A hold the log seeded wrong, or one the
 // previous app version changed, is right again from here.
 const settled=()=>{ const asked=performance.now(); return inKeyQueue(company,async()=>{
  // Its wait behind the Company's other key reads and changes is said on the read's own line (docs/production-logs.md).
  const spent=readStats(); if(spent) spent.queueMs+=performance.now()-asked;
  const found=await readKeys();
  // A read that took another read's answers (lib/engine/read-scope.mjs, #3216) settles nothing: that answer may be from
  // before a change another process finished since, and the database cannot tell. The next read of its own settles.
  if(found.state==='found'&&!readStats()?.landed) await settleCompanyHolds(service,company,target,found);
  return found;
 }); };
 const read=!isOwner||changing.has(queueKey(company))?await readKeys():await settled();
 if(read.state!=='found') return {keys:null,waiting:null,leftover:null,unknown:null};
 if(!isOwner) return {keys:read.keys,waiting:null,leftover:null,unknown:null};
 // A profile a change missed reads the same as one it reached when it kept an older key; the database remembers it.
 const named=list=>target.agents.filter(found=>list.has(found.profile)).map(found=>({agent:found.agent,name:found.name}));
 const {data:unfinishedAll,error:unread}=await db.rpc('company_key_unfinished_profiles',{c:company});
 // A tool's key keeps its own unfinished rows (lib/tool-keys.mjs): they name no Provider.
 const unfinished=Array.isArray(unfinishedAll)?unfinishedAll.filter(row=>!isToolHold(row?.provider)):unfinishedAll;
 const unknown=named(new Set(read.unread));
 if(unread||!Array.isArray(unfinished)) return {keys:read.keys,waiting:null,leftover:null,unknown};
 const live=provider=>read.keys.some(key=>key.provider===provider&&key.set);
 const waiting=new Set(read.lacking); const leftover=new Set(read.leftover);
 /** @type {Record<string,string[]>} */ const left={...read.left};
 for(const row of unfinished) {
  const held=live(row?.provider);
  for(const profile of Array.isArray(row?.profiles)?row.profiles:[]) {
   (held?waiting:leftover).add(profile);
   if(!held&&typeof row?.provider==='string') (left[profile]??=[]).push(row.provider);
  }
 }
 // Which removed keys each still holds, so the page can take them away: nothing else on it names a key the Company let go.
 const over=target.agents.filter(found=>leftover.has(found.profile)).map(found=>({agent:found.agent,name:found.name,providers:[...new Set(left[found.profile]??[])]}));
 return {keys:read.keys,waiting:named(waiting),leftover:over,unknown};
}

// Whether the Company has a model its Agents can answer with (#422): a provider key its shared space holds, or a
// subscription signed in on its Engine (lib/company-sign-in.mjs). The keys are read first, so a Company on a key never
// waits on the sign-ins. Null when that cannot be told (no Engine, a read refused or failed): nothing is claimed then.
/** @param {any} db @param {{company:string}} request */
export async function companyHasModel(db,{company}) {
 const target=await keyTarget(db,company);
 const keys=target?await target.keys.keys({space:target.space,profiles:[]}):null;
 if(keys?.state==='found'&&keys.keys.some(key=>key.set)) return true;
 const {signIns,unread}=await readCompanySignIns(db,{company});
 if(signIns&&Object.values(signIns).some(one=>one.state!=='notConnected')) return true;
 return keys?.state==='found'&&signIns&&!unread?false:null;
}

// A tool's key (#1132) is held, changed and missed in the same records as a Provider's, under its own hold name, so an
// Agent made while one changes waits for it as for a Provider's key, and is given it (giveProviders). No Provider's name
// starts with `tool.`, which the database's provider rule allows.
/** @param {string} name a tool's key's name, as the Engine lists it */
export const toolHold=name=>`tool.${name.toLowerCase()}`;
/** @param {unknown} hold */
export const isToolHold=hold=>typeof hold==='string'&&hold.startsWith('tool.');
// The database counts as held exactly the keys the Company's space holds (settle_provider_key_holds), through the service
// role: the Providers' keys and the tools' keys, read together, so a settle never clears the one it did not read. When the
// tools' keys cannot be read, nothing is settled. A name that does not read is never sent.
/** @param {any} service @param {string} company @param {{at:any,space:string}} target @param {{keys:{provider:string,set:boolean}[]}} found */
export async function settleCompanyHolds(service,company,target,found) {
 const tools=await target.at.toolKeys.read({space:target.space,profiles:[]}).catch(()=>null);
 if(tools?.state!=='found'||!Array.isArray(tools.keys)) return;
 const held=[...found.keys.filter(key=>key.set&&slug.test(key.provider)).map(key=>key.provider),
  ...tools.keys.filter((/** @type {{name:string,set:boolean}} */ key)=>key.set).map((/** @type {{name:string}} */ key)=>toolHold(key.name)).filter(hold=>slug.test(hold))];
 await rpcCall(service,'settle_provider_key_holds',{c:company,held},'Provider key holds not settled');
}

// Each set and removal the Engine applied is in the Company's log by its provider (record_provider_key_change, Owner
// only). The Engine already holds the change, so a failed write is not the change's failure: the answer says it was not
// logged, and the Owner's next change of that provider logs again.
/** @param {any} db @param {{c:string,provider:string,present:boolean}} change @returns {Promise<boolean>} */
async function logChange(db,change) {
 return !!await rpcCall(db,'record_provider_key_change',change,'Provider key change not logged');
}
// A database call a change or read records itself with, through the person's session or the service role. Its data, or
// undefined when it failed, logged by its code only: the request carries a key, so nothing else of it is logged.
/** @param {any} client @param {string} name @param {object} args @param {string} failed */
export async function rpcCall(client,name,args,failed) {
 try {
  const {data,error}=await client.rpc(name,args);
  if(!error) return {data};
  console.error(failed,error.code||'');
 } catch { console.error(failed); }
 return undefined;
}
const written=states=>Object.keys(states).filter(profile=>states[profile]==='written');
// The set ends the waits of the profiles it gave key and model. An Agent made while it wrote waits on a profile the set
// never named: finish answers each one still waiting, which gets the key the same way, a few rounds at most. Returns
// every profile's state, the late ones' included, so one a round could not write is kept as unfinished. A round that
// throws is one that failed: the set already took.
/** @param {(held:boolean|null,reached:string[])=>Promise<unknown>} finish @param {(profiles:string[])=>Promise<any>} write @param {Record<string,string>} states */
async function endWaits(finish,write,states) {
 const all={...states};
 let waiting=await finish(true,written(states));
 for(let round=0;round<3;round++) {
  const late=Array.isArray(waiting)?waiting.filter(profile=>typeof profile==='string'&&!Object.hasOwn(all,profile)):[];
  if(!late.length) break;
  const set=await write(late).catch(()=>({state:'failed',profiles:null}));
  Object.assign(all,set.state==='written'?set.profiles:Object.fromEntries(late.map(profile=>[profile,set.state])));
  if(set.state!=='written') break;
  waiting=await finish(true,written(set.profiles));
 }
 return all;
}
// What the answer says when the record of the change could not be written; the Engine holds the change either way.
export const unrecorded=(logged,kept)=>({...(logged?{}:{logged:false}),...(kept?{}:{unfinishedKept:false})});
// The profiles this change did not reach, kept until a later change reaches them (record_unfinished_provider_key).
/** @param {any} db @param {string} company @param {string} hold @param {Record<string,string>} states @param {string[]} done @returns {Promise<boolean>} */
async function keepMissed(db,company,hold,states,done) {
 const missed=Object.keys(states).filter(profile=>!done.includes(states[profile]));
 return !!await rpcCall(db,'record_unfinished_provider_key',{c:company,key_provider:hold,missed},'Unfinished provider key not kept');
}

// One change of a Company's keys at a time: two at once would interleave their writes to the space and the profiles,
// and each would clear what the other missed. The web server is one process (Dockerfile), so a queue here holds them.
// The queue is the Company's, whatever the letter case its UUID is spelled in (#634).
/** @type {Map<string,Promise<unknown>>} */
const changing=new Map();
/** @param {string} company */
const queueKey=company=>company.toLowerCase();
/** @template T @param {string} company @param {()=>Promise<T>} work @returns {Promise<T>} */
export function inKeyQueue(company,work) {
 const queue=queueKey(company);
 const run=(changing.get(queue)||Promise.resolve()).then(work,work);
 const tail=run.catch(()=>{});
 changing.set(queue,tail);
 tail.then(()=>{ if(changing.get(queue)===tail) changing.delete(queue); });
 return run;
}

// An Owner sets or removes the Company's key for one provider. Returns the answer and its HTTP status.
/** @param {any} db @param {any} service @param {{company:string,provider:unknown,intent:unknown,value?:unknown}} request */
export async function changeCompanyKey(db,service,request) {
 const {company,provider,intent,value}=request;
 if(typeof provider!=='string'||!slug.test(provider)||isToolHold(provider)||typeof intent!=='string'||!['set','remove'].includes(intent)||intent==='set'&&typeof value!=='string') return refused('invalid');
 return inKeyQueue(company,()=>changeOnce(db,service,{...request,provider,intent}));
}
/** @param {any} db @param {any} service @param {{company:string,provider:string,intent:string,value?:unknown}} request */
async function changeOnce(db,service,{company,provider,intent,value}) {
 const changed=await changeHeldKey(db,service,{company,hold:provider,intent,done:['written','noModel'],
  write:(target,at)=>target.keys.setKey({...at,provider,value:/** @type {string} */(value)}),
  remove:(target,at)=>target.keys.removeKey({...at,provider}),
  log:present=>logChange(db,{c:company,provider,present}),
  // The key's name, its place and its switch go with it, one row (#618, #619, #940), so the next key of this provider
  // reads under its own name and starts switched on at the end of the list; a row the database did not let go is said
  // (nameKept), and the next removal, which finds no key, forgets it again.
  afterRemove:()=>forgetProviderOrder(db,{company,provider,account:keyAccount})});
 if('refused' in changed) return refused(changed.refused);
 const recorded=unrecorded(changed.logged,changed.kept);
 if(changed.kind==='set') return {status:200,body:{provider,model:changed.result.model,agents:agentsOf(changed.agents,changed.states,'written',['written','noModel']),...recorded}};
 return {status:200,body:{provider,agents:agentsOf(changed.agents,changed.states,'removed',['removed','nothing']),...recorded,...(changed.after?{}:{nameKept:true})}};
}

// One change of a key the Company's space and Agent profiles hold, a Provider's or a tool's (#1132), recorded in the
// database under its hold name: begun, finished and the profiles it missed kept, so an Agent made while it runs waits for
// it and is written by a late round. `write` and `remove` are the Engine's, given the target and its profiles (`at`);
// `write` takes `profilesOnly` for a late round. `log` records an applied change (present: whether the key is now held),
// and `afterRemove` runs once a removal was applied. `done` are the profile states that count as reached by a set.
// Answers `refused` with the state, or what the change did: the Engine's answer, each profile's state and the Agents to
// name, the late ones included, with whether the log and the missed profiles were recorded.
/** @param {any} db @param {any} service @param {{company:string,hold:string,intent:string,done:string[],write:(target:any,at:{space:string,profiles:string[],profilesOnly?:boolean})=>Promise<any>,remove:(target:any,at:{space:string,profiles:string[]})=>Promise<any>,log:(present:boolean,result:any)=>Promise<boolean>,afterRemove?:()=>Promise<unknown>}} change */
export async function changeHeldKey(db,service,{company,hold,intent,done,write,remove,log,afterRemove}) {
 // Checked on the server for every change: a person who is not an active Owner of the Company changes nothing.
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return {refused:'notAllowed'};
 // Before the profiles to write are read, under the lock lead_create_agent takes: an Agent made from here on waits on
 // its own profile, and one made before is among the profiles. Without that record an Agent made during the change could
 // go on Lead's profile as the key reaches it, so a change the database did not begin asks the Engine nothing.
 if(!await rpcCall(service,'begin_provider_key_change',{c:company,key_provider:hold},'Provider key change not begun')) return {refused:'failed'};
 // How the change ends unless a finish already recorded it, so it never stays changing. A set the Engine did not answer,
 // or one that threw once its write was asked for, may already be in the space: it ends held and unanswered (answered
 // false), so later Agents wait until the hold is settled from the space. A change that wrote nothing, and a removal the
 // Engine did not answer, leave the hold and an earlier unanswered set's mark as they were (null): a removal never marks one.
 /** @type {{held:boolean|null,reached:string[],answered:boolean|null}} */
 const end={held:null,reached:[],answered:null};
 let finished=false;
 /** @param {boolean|null} held @param {string[]} reached @param {boolean|null} [answered] */
 const finish=async(held,reached,answered=true)=>{
  const ended=await rpcCall(service,'finish_provider_key_change',{c:company,key_provider:hold,now_held:held,reached,answered},'Provider key change not finished');
  if(ended) finished=true;
  return ended?.data;
 };
 /** @param {Record<string,string>} states */
 const keepUnfinished=(states,reached)=>keepMissed(db,company,hold,states,reached);
 try {
  const target=await keyTarget(db,company);
  if(!target) return {refused:'noSpace'};
  const at={space:target.space,profiles:target.agents.map(found=>found.profile)};
  if(intent==='set') {
   Object.assign(end,{held:true,answered:false});
   const set=await write(target,at);
   // 'failed' can come back after the space's write was sent, so the key may be there, as when the Engine never answered.
   if(set.state!=='written') { if(!['unreachable','failed'].includes(set.state)) Object.assign(end,{held:null,answered:null}); return {refused:set.state}; }
   Object.assign(end,{reached:written(set.profiles),answered:true});
   const logged=await log(true,set);
   // A late write's profiles join the final finish, which runs again when a later finish fails, so their waits end.
   /** @param {string[]} profiles */
   const writeLate=async profiles=>{
    const late=await write(target,{...at,profiles,profilesOnly:true});
    if(late.state==='written') { end.reached=[...end.reached,...written(late.profiles)]; finished=false; }
    return late;
   };
   const states=await endWaits(finish,writeLate,set.profiles);
   const kept=await keepUnfinished(states,done);
   // The Agents the late rounds reached were made during the set, so only a fresh read of the profiles names them.
   const late=Object.keys(states).filter(profile=>!Object.hasOwn(set.profiles,profile));
   const listed=late.length?(await rpcCall(db,'company_key_profiles',{c:company},'Provider key profiles not read'))?.data:null;
   const named=Array.isArray(listed)?profilesOf(listed,['agent']).filter(found=>late.includes(found.profile)):[];
   return {kind:'set',result:set,states,agents:[...target.agents,...named],logged,kept};
  }
  const removed=await remove(target,at);
  if(removed.state!=='removed'&&removed.state!=='nothing') return {refused:removed.state};
  Object.assign(end,{held:false,answered:true});
  const logged=removed.state!=='removed'||await log(false,removed);
  const after=afterRemove?await afterRemove():true;
  const kept=await keepUnfinished(removed.profiles,['removed','nothing']);
  return {kind:'removed',result:removed,states:removed.profiles,agents:target.agents,logged,kept,after};
 } finally { if(!finished) await finish(end.held,end.reached,end.answered); }
}
