import { catalogPluginName, pluginCommit, pluginKeyName } from './engine/handle.mjs';
import { agentTarget } from './agent-gate.mjs';
import { isUuid } from './uuid.mjs';

// An Agent's plugins from Hermes's own catalogue (#4564, ADR 0087): which it has, for every Member who sees the Agent, and an
// Administrator's install, switch and removal, from the box an Agent put in a chat and from the Agent's settings. Everything is
// the Engine's (lib/engine/agent-plugins.mjs): gtmworks keeps no list of them (ADR 0033). Each act the Engine confirms is one row
// of the Company's Activity log (log_agent_plugin), written as it is confirmed, whatever comes of the plugin after it; a plugin
// that did not run and was switched off again is another.
//
// `db` is the signed-in person's own session, so the person checked is the one who pressed: the database says whether they are an
// Administrator (is_company_owner) before the Engine is asked anything, and nothing a message or an Agent says is read here. The
// profile never leaves this module. An Agent still sharing the Company's profile would give a plugin to every Agent on it, so it
// is offered none.
//
// The keys typed in the box go from the request to the Engine and nowhere else: they are not logged, answered or kept here.

/** The longest key a box may send. */
const mostKey=8000;
/** @param {unknown} keys @returns {keys is Record<string,string>} */
const keysFit=keys=>!!keys&&typeof keys==='object'&&!Array.isArray(keys)&&Object.keys(keys).length<=20
 &&Object.entries(keys).every(([name,value])=>pluginKeyName.test(name)&&typeof value==='string'&&value.length<=mostKey&&![...value].some(one=>one.charCodeAt(0)<32));

/** The plugins an Agent has. `state`: found, missing (an Agent this person does not see), or the Engine's own (older, refused, unreachable, failed).
 * @param {any} db @param {{company:string,agent:unknown}} request
 * @returns {Promise<{state:string,own:boolean,plugins:import('./engine/agent-plugins.mjs').AgentPlugin[]|null}>} */
export async function readAgentPluginsOf(db,{company,agent}) {
 if(!isUuid(company)||typeof agent!=='string'||!isUuid(agent)) return {state:'invalid',own:false,plugins:null};
 const target=await agentTarget(db,company,agent);
 if(target.state!=='found'||!target.engine) return {state:target.state==='noAgent'?'missing':target.state,own:false,plugins:null};
 if(!target.own) return {state:'found',own:false,plugins:[]};
 const read=await target.engine.plugins.read();
 return {state:read.state,own:true,plugins:read.plugins};
}

/** The Agent's Engine for an Administrator's act on one plugin, or why there is none. @param {any} db @param {string} company @param {unknown} agent @param {unknown} plugin */
async function allowed(db,company,agent,plugin) {
 if(!isUuid(company)||typeof agent!=='string'||!isUuid(agent)||typeof plugin!=='string'||!catalogPluginName.test(plugin)) return {state:'invalid'};
 const {data,error}=await db.rpc('is_company_owner',{c:company});
 if(error) return {state:'failed'};
 if(data!==true) return {state:'notAllowed'};
 const target=await agentTarget(db,company,agent);
 if(target.state!=='found'||!target.engine) return {state:target.state==='noAgent'?'missing':target.state};
 return target.own?{state:'allowed',plugins:target.engine.plugins,name:plugin,agent}:{state:'notOwn'};
}
/** Whether the log took the act's row. The change stands either way, and the answer says when its row is missing.
 * @param {any} db @param {string} company @param {string} agent @param {'installed'|'on'|'off'|'removed'|'stopped'} act @param {string} plugin */
async function logged(db,company,agent,act,plugin) {
 try {
  const {error}=await db.rpc('log_agent_plugin',{c:company,agent,act,plugin});
  if(!error) return true;
  console.error('agent plugin change not logged',error.code||'');
 } catch { console.error('agent plugin change not logged'); }
 return false;
}
/** One act with its rows: what the person did, once the Engine confirms it, and that the plugin was switched off again if it was to
 * run and did not. @param {any} db @param {string} company @param {string} agent @param {'installed'|'on'|'off'|'removed'} act @param {string} plugin
 * @param {(made:()=>Promise<void>)=>Promise<{state:string,why?:string,said?:string}>} doing @returns {Promise<{state:string,why?:string,said?:string,logged?:boolean}>} */
async function withRows(db,company,agent,act,plugin,doing) {
 /** @type {boolean[]} */ const rows=[];
 const came=await doing(async()=>{ rows.push(await logged(db,company,agent,act,plugin)); });
 if(came.state==='off'&&act!=='off') rows.push(await logged(db,company,agent,'stopped',plugin));
 return rows.length?{...came,logged:rows.every(Boolean)}:came;
}

/**
 * A plugin installed on one Agent, as its box showed it (`commit`), with the keys typed there. States: `on`; `off`, installed and
 * switched off again because it did not run, with `why` in the Engine's words; `exists`; `heldOff`, there already and not running; `kept`, not installed, with the Engine's
 * reason (`why`) and its own sentence (`said`); invalid, notAllowed (not an Administrator), missing, notOwn, noEngine, or the Engine's.
 * @param {any} db @param {{company:string,agent:unknown,plugin:unknown,commit:unknown,keys?:unknown}} request @returns {Promise<{state:string,why?:string,said?:string,logged?:boolean}>}
 */
export async function installCompanyAgentPlugin(db,{company,agent,plugin,commit,keys={}}) {
 if(typeof commit!=='string'||!pluginCommit.test(commit)||!keysFit(keys)) return {state:'invalid'};
 const may=await allowed(db,company,agent,plugin);
 if(may.state!=='allowed'||!may.plugins) return {state:may.state};
 const {plugins,name}=may;
 return withRows(db,company,may.agent,'installed',name,made=>plugins.install({name,commit,keys,made}));
}

/** An installed plugin switched on or off. States as the install's; `off` with no `why` is what was asked for.
 * @param {any} db @param {{company:string,agent:unknown,plugin:unknown,on:unknown}} request @returns {Promise<{state:string,why?:string,said?:string,logged?:boolean}>} */
export async function switchCompanyAgentPlugin(db,{company,agent,plugin,on}) {
 if(typeof on!=='boolean') return {state:'invalid'};
 const may=await allowed(db,company,agent,plugin);
 if(may.state!=='allowed'||!may.plugins) return {state:may.state};
 const {plugins,name}=may;
 return withRows(db,company,may.agent,on?'on':'off',name,made=>plugins.switch({name,on,made}));
}

/** An installed plugin taken off the Agent with its files. @param {any} db @param {{company:string,agent:unknown,plugin:unknown}} request
 * @returns {Promise<{state:string,why?:string,said?:string,logged?:boolean}>} */
export async function removeCompanyAgentPlugin(db,{company,agent,plugin}) {
 const may=await allowed(db,company,agent,plugin);
 if(may.state!=='allowed'||!may.plugins) return {state:may.state};
 const {plugins,name}=may;
 return withRows(db,company,may.agent,'removed',name,made=>plugins.remove({name,made}));
}
