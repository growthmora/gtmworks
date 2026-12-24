import { isOlder, markOlder } from './older-plugin.mjs';
import { engineRequest } from './transport.mjs';
import { boundedJson, manage, query, reachable, refusal } from './wire.mjs';

// An Agent's plugins from Hermes's own catalogue (#4564, ADR 0087, docs/engine-probes/agent-plugins.md), through gtmworks's
// plugin (gtmworks-plugin/agent_plugins.py), which makes Hermes's own install, switch and removal on the one profile. gtmworks
// keeps no list of them: which an Agent has, and whether each runs, is read from its Engine every time.
//
// Two processes of the Engine run an Agent's Turns and each loads its plugins by itself: the management process, asked on its
// listener, and the gateway, asked on the Run API's. A change is written once and then both are asked to run what the profile
// names now. A plugin is proved before it stays: both must answer, and both must run it, then and again a moment later. One
// that is not is switched off again, and the other plugins and Agents never waited for it. Until it is proved the Engine has it
// on trial: nobody saying so in time (this process stopped, an answer was lost), the Engine switches it off by itself.

/** A plugin's name in Hermes's catalogue. */
export const catalogPluginName=/^[a-z0-9_-]{1,64}$/;
export const pluginCommit=/^[0-9a-f]{40}$/;
/** The name of a key a plugin declares. */
export const pluginKeyName=/^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
/** A profile a plugin may be on: a Company's main Agent or an Agent. */
const pluginProfile=/^(co|ag)-[0-9a-f]{32}$/;
/** Why the Engine refused one (agent_plugins.py). */
const reasons=new Set(['unknown','incompatible','dangerous','moved','keys','failed','desktop','platform','terminal','pays']);
// The download, the scan and any Python packages a plugin names; and a plugin's own start, 10 s at most in the Engine, which
// the first read after the Engine's waits for too (since v1.1.0 each profile's plugins start as they are first asked about).
const installTime=170000, settleTime=60000, readTime=30000;
// How long after its start a plugin is looked at once more, and how long an Engine that stopped answering is waited for.
const again=1500, back=60000;
const text=(value,most)=>typeof value==='string'?value.slice(0,most):'';
const tiers=new Set(['official','verified','community']);

/** One plugin an Agent has. `why`: what the Engine says of one that is on and does not run. `trying`: on, and not proved yet. `missing`: the keys it needs and has not.
 * @typedef {{name:string,key:string,title:string,description:string,version:string,tier:'official'|'verified'|'community',maintainer:string,on:boolean,why:string,trying:boolean,missing:string[]}} AgentPlugin */
/** @param {any} row @returns {AgentPlugin} */
const pluginOf=row=>({name:row.name,key:text(row.key,128),title:text(row.title,80)||row.name,description:text(row.description,300),version:text(row.version,40),
 tier:tiers.has(row.tier)?row.tier:'community',maintainer:text(row.maintainer,80),on:row.on===true,why:text(row.why,300),trying:row.on===true&&row.trying===true,
 missing:(Array.isArray(row.missing)?row.missing:[]).filter((/** @type {unknown} */ one)=>typeof one==='string'&&pluginKeyName.test(one)).slice(0,20)});

/** One act of the management process. `state`: done, refused by the Engine with `why`, or that it did not answer.
 * @param {any} connection @param {Record<string,unknown>|null} body null for the list, a read @param {number} timeout @returns {Promise<{state:string,result?:any,why?:string,said?:string}>} */
async function act(connection,body,timeout) {
 try {
  const {response,result}=await manage(connection,`/api/plugins/gtmworks/agent-plugins${query(connection.profile)}`,body?{method:'POST',body,timeout,apart:true}:{timeout});
  if(response.ok&&result&&typeof result==='object') return {state:'done',result};
  if(response.status===409&&reasons.has(result?.detail?.why)) return {state:'kept',why:result.detail.why,said:text(result.detail.said,300)};
  return {state:refusal(response)};
 } catch { return {state:'unreachable'}; }
}
/** The same asked of the gateway, which has the one act. @param {any} connection @param {'settle'|'standing'} what @param {string} [anew] */
async function gateway(connection,what,anew) {
 const path='/gtmworks/agent-plugins';
 try {
  const response=await engineRequest(connection,{path,method:'POST',body:{profile:connection.profile,act:what,...(anew?{again:anew}:{})},deadline:settleTime,apart:true});
  const result=await boundedJson(response);
  await markOlder(connection,path,response,result);
  return response.ok&&result&&typeof result==='object'?{state:'done',result}:{state:isOlder(response)?'older':refusal(response)};
 } catch { return {state:'unreachable'}; }
}
/** Both processes asked at once: why each does not run the plugin `key` ('' when both do), or the state of one that did not answer.
 * @param {any} connection @param {'settle'|'standing'} what @param {string} key @param {string} [anew] @returns {Promise<{state:string,why:string}>} */
async function both(connection,what,key,anew) {
 const asked=await Promise.all([act(connection,{act:what,...(anew?{again:anew}:{})},settleTime),gateway(connection,what,anew)]);
 const silent=asked.find(one=>one.state!=='done');
 if(silent) return {state:silent.state,why:''};
 return {state:'done',why:asked.map(one=>one.result.runs?.[key]).map(why=>why===undefined?'It did not load.':text(why,300)).find(Boolean)??''};
}
const sleep=(/** @type {number} */ ms)=>new Promise(resolve=>setTimeout(resolve,ms));
/** Whether the plugin runs and the Engine still answers: asked as it starts and once more a moment later. Then its trial ends.
 * @param {any} connection @param {string} name @param {string} key @param {string} [anew] @returns {Promise<{state:string,why:string}>} */
async function proved(connection,name,key,anew) {
 const first=await both(connection,'settle',key,anew);
 if(first.state!=='done'||first.why) return first;
 await sleep(again);
 const then=await both(connection,'standing',key);
 if(then.state!=='done'||then.why) return then;
 const kept=await act(connection,{act:'keep',name},settleTime);
 return {state:kept.state,why:kept.state==='done'&&kept.result.kept!==true?'It took too long to start.':''};
}
/** Both processes rid of what the profile no longer names, asked until one that did not answer is back: '' once they are, or the state of the one that is not.
 * @param {any} connection @returns {Promise<string>} */
async function cleared(connection) {
 const until=Date.now()+back;
 for(;;) {
  const {state}=await both(connection,'settle','');
  if(state==='done') return '';
  if(state!=='unreachable'||Date.now()>until) return state;
  await sleep(1000);
 }
}
/** The plugin switched off again, asked until an Engine that stopped answering is back. One that never is switches it off by itself
 * once its trial is over. @param {any} connection @param {string} name @returns {Promise<boolean>} */
async function givenUp(connection,name) {
 const until=Date.now()+back;
 for(;;) {
  const off=await act(connection,{act:'switch',name,on:false},settleTime);
  if(off.state==='done') { await cleared(connection); return true; }
  if(off.state==='older'||off.state==='kept'||Date.now()>until) return false;
  await sleep(1000);
 }
}

/** Changes on one Engine, one after another. @type {Map<string,Promise<unknown>>} */
const queues=new Map();
/** @template T @param {any} connection @param {()=>Promise<T>} work @returns {Promise<T>} */
function inTurn(connection,work) {
 const key=String(connection.managementAddress||connection.address);
 const mine=(queues.get(key)??Promise.resolve()).then(work,work);
 const tail=mine.then(()=>{},()=>{});
 queues.set(key,tail);
 void tail.then(()=>{ if(queues.get(key)===tail) queues.delete(key); });
 return mine;
}
/** What stops an act before the Engine is asked. @param {any} connection @param {unknown} name */
const barred=(connection,name)=>!pluginProfile.test(connection.profile)||typeof name!=='string'||!catalogPluginName.test(name)?{state:'failed'}
 :!reachable(connection)?{state:'unreachable'}:null;

/** The plugins the Agent has, by the Engine's own records. One that is on says why when either process does not run it; a gateway
 * that does not answer says nothing of them. @param {any} connection @returns {Promise<{state:string,plugins:AgentPlugin[]|null}>} */
export async function readAgentPlugins(connection) {
 if(!pluginProfile.test(connection.profile)) return {state:'failed',plugins:null};
 if(!reachable(connection)) return {state:'unreachable',plugins:null};
 const [read,there]=await Promise.all([act(connection,null,readTime),gateway(connection,'standing')]);
 const said=there.state==='done'?there.result.runs??{}:{};
 if(read.state!=='done'||!Array.isArray(read.result.plugins)) return {state:read.state==='done'?'failed':read.state,plugins:null};
 return {state:'found',plugins:read.result.plugins.filter((/** @type {any} */ row)=>typeof row?.name==='string'&&catalogPluginName.test(row.name)).map(pluginOf)
  .map((/** @type {AgentPlugin} */ one)=>one.on&&!one.why?{...one,why:text(said[one.key],300)}:one)};
}

/** A switch turned on, and what came of it. @param {any} connection @param {string} name @param {string} key @param {string} [anew] */
async function started(connection,name,key,anew) {
 const ran=await proved(connection,name,key,anew);
 if(ran.state==='done'&&!ran.why) return {state:'on'};
 const off=await givenUp(connection,name);
 return {state:off?'off':'unreachable',why:ran.why||(ran.state==='unreachable'?'The Engine stopped answering.':'')};
}

/**
 * A plugin of the catalogue installed on the Agent's profile at the commit its box showed, with the keys typed there, and
 * proved. States: `on`; `off`, installed and switched off again because it did not run, with `why`; `exists`, there and running;
 * `heldOff`, there and not running; `kept`, not installed, with the Engine's reason; or the Engine's own (older, refused,
 * unreachable, failed). `made` is called once it is installed, before it is proved.
 * @param {any} connection @param {{name:string,commit:string,keys?:Record<string,string>,made?:()=>unknown}} plugin @returns {Promise<{state:string,why?:string,said?:string}>}
 */
export function installAgentPlugin(connection,{name,commit,keys={},made:confirmed}) {
 const stopped=barred(connection,name); if(stopped) return Promise.resolve(stopped);
 if(typeof commit!=='string'||!pluginCommit.test(commit)) return Promise.resolve({state:'failed'});
 return inTurn(connection,async()=>{
  const before=await readAgentPlugins(connection);
  if(!before.plugins) return {state:before.state};
  const there=before.plugins.find(one=>one.name===name);
  // One a press left half way is proved now; it was installed then.
  if(there) return there.trying?started(connection,name,there.key):{state:there.on&&!there.why?'exists':'heldOff'};
  const made=await act(connection,{act:'install',name,sha:commit,keys},installTime);
  let key=made.state==='done'?text(made.result.key,128):'';
  if(!key) {
   if(made.state!=='unreachable') return made;
   // Its answer was lost: the Engine's own record says whether it was installed.
   key=(await readAgentPlugins(connection)).plugins?.find(one=>one.name===name&&one.on)?.key??'';
   if(!key) return made;
  }
  await confirmed?.();
  return started(connection,name,key);
 });
}

/** An installed plugin switched on, and proved as an install is, or off. States: on, off (with `why` when it was asked on), kept, or the Engine's own.
 * `made` as the install's. @param {any} connection @param {{name:string,on:boolean,made?:()=>unknown}} plugin @returns {Promise<{state:string,why?:string,said?:string}>} */
export function switchAgentPlugin(connection,{name,on,made:confirmed}) {
 const stopped=barred(connection,name); if(stopped) return Promise.resolve(stopped);
 return inTurn(connection,async()=>{
  const made=await act(connection,{act:'switch',name,on:on===true},settleTime);
  if(made.state!=='done') return made;
  await confirmed?.();
  const key=text(made.result.key,128);
  if(on===true) return started(connection,name,key,key);
  // It is off in the profile whatever comes: a process that is away does not start with it.
  return {state:await cleared(connection)||'off'};
 });
}

/** An installed plugin taken off the profile with its files. `made` as the install's. @param {any} connection @param {{name:string,made?:()=>unknown}} plugin @returns {Promise<{state:string,why?:string,said?:string}>} */
export function removeAgentPlugin(connection,{name,made:confirmed}) {
 const stopped=barred(connection,name); if(stopped) return Promise.resolve(stopped);
 return inTurn(connection,async()=>{
  const made=await act(connection,{act:'remove',name},settleTime);
  if(made.state!=='done') return made;
  await confirmed?.();
  return {state:await cleared(connection)||'removed'};
 });
}
