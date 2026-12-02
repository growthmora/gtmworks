import { agentTarget } from './agent-gate.mjs';
import { engineOwnsSetting } from './engine-settings.mjs';
import { managedSettings } from './agent-toolsets.mjs';

// An Agent's Advanced settings (#1211, spec #1126, vault decision 0099): every setting the Engine publishes for the
// Agent's own profile, so nothing Hermes can do for an Agent is hidden from an Administrator. gtmworks keeps no list of
// these settings: each is drawn from the Engine's own description of the profile's settings (GET /api/config/schema,
// through the Engine driver) and the profile's values (GET /api/config), so a setting a later Hermes adds shows with no
// change here. What the description gives, and how the Engine orders its categories, was run on the pinned Engine
// (docs/engine-probes/settings-schema.md). Nothing is stored in gtmworks.
//
// Two rules are not this module's own, and are read from where they live:
// - the families the write path for an Engine setting refuses (where commands run, approvals, the gateway, security,
//   secrets, Apps' servers, sign-ins, Providers and any key that looks like a secret): engineOwnsSetting,
//   lib/engine-settings.mjs. They are not drawn, and their values never leave the server; only their count does.
// - the keys the managed configuration holds for every Agent: managedSettings, lib/agent-toolsets.mjs, the one place
//   scripts/engine-managed.yml is described. They are drawn as held, with the reason's message key.
//
// In this ticket the tab is read-only; the next ticket makes text, number, yes/no and choice settings editable. A list or
// a group is shown as it is, marked as one gtmworks cannot edit yet.

/** @typedef {{key:string,type:string,description:string,choices:string[]|null,value:unknown,shape:'list'|'group'|null,held:string|null}} AdvancedSetting */
/** @typedef {{name:string,settings:AdvancedSetting[]}} AdvancedCategory */

// A value by its dotted key. A part of a key may itself hold a dot (the pinned Engine's
// monitoring.gateway_health_export.resource_attributes.service.name, S1): at each level the longest run of parts the
// config holds is taken.
/** @param {unknown} config @param {string} key */
function valueAt(config,key) {
 const walk=(found,parts)=>{
  if(!parts.length) return found;
  if(!found||typeof found!=='object'||Array.isArray(found)) return undefined;
  for(let length=parts.length;length>0;length--) {
   const name=parts.slice(0,length).join('.');
   if(Object.hasOwn(found,name)) { const value=walk(found[name],parts.slice(length)); if(value!==undefined) return value; }
  }
  return undefined;
 };
 return walk(config,key.split('.'));
}

// A group as it is, without any of its own keys the write path refuses, so a key inside a group never leaves the server.
/** @param {unknown} value @param {string} key */
function withoutRefused(value,key) {
 if(!value||typeof value!=='object'||Array.isArray(value)) return value;
 return Object.fromEntries(Object.entries(value).filter(([name])=>!engineOwnsSetting(`${key}.${name}`)).map(([name,each])=>[name,withoutRefused(each,`${key}.${name}`)]));
}

// Held when the managed configuration names this key, a key under it, or a key it is under.
/** @param {string} key */
function heldReason(key) {
 for(const [managed,reason] of Object.entries(managedSettings)) {
  if(managed===key||managed.startsWith(`${key}.`)||key.startsWith(`${managed}.`)) return reason;
 }
 return null;
}

// The categories in the Engine's own order: those its description names, in that order, then every other one
// alphabetically, as its own dashboard draws them (config_env.py _CATEGORY_ORDER; probe S2).
/** @param {string[]} names @param {unknown} order */
function ordered(names,order) {
 const named=Array.isArray(order)?order.filter(name=>typeof name==='string'&&names.includes(name)):[];
 return [...new Set([...named,...names.filter(name=>!named.includes(name)).sort()])];
}

/** @param {{schema:{fields?:Record<string,any>,category_order?:unknown},config:Record<string,unknown>}} read
 * @returns {{categories:AdvancedCategory[],leftOut:number}} */
export function advancedSettings({schema,config}) {
 const fields=schema?.fields&&typeof schema.fields==='object'?schema.fields:{};
 /** @type {Map<string,AdvancedSetting[]>} */
 const byCategory=new Map();
 let leftOut=0;
 for(const [key,field] of Object.entries(fields)) {
  if(!field||typeof field!=='object') continue;
  if(engineOwnsSetting(key)) { leftOut++; continue; }
  const value=withoutRefused(valueAt(config,key),key);
  const category=typeof field.category==='string'&&field.category?field.category:'general';
  const choices=Array.isArray(field.options)?field.options.filter(choice=>typeof choice==='string'):null;
  const shape=field.type==='list'||Array.isArray(value)?'list':value&&typeof value==='object'?'group':null;
  if(!byCategory.has(category)) byCategory.set(category,[]);
  byCategory.get(category)?.push({key,type:String(field.type??''),description:typeof field.description==='string'?field.description:'',
   choices,value:value===undefined?null:value,shape,held:heldReason(key)});
 }
 return {categories:ordered([...byCategory.keys()],schema?.category_order).map(name=>({name,settings:byCategory.get(name)??[]})),leftOut};
}

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const unread=state=>({state,categories:null,leftOut:null});

// One Agent's Advanced settings, read on its own profile: the description and the values side by side. `db` is the
// reader's own session, so an Agent they are not shown is not found. States: found, invalid, noAgent, noEngine, or the
// Engine's own (missing, refused, unreachable, failed).
/** @param {any} db @param {{company:string,agent:unknown}} request
 * @returns {Promise<{state:string,categories:AdvancedCategory[]|null,leftOut:number|null}>} */
export async function readAdvancedSettings(db,{company,agent}) {
 if(typeof company!=='string'||!uuid.test(company)||typeof agent!=='string'||!uuid.test(agent)) return unread('invalid');
 const target=await agentTarget(db,company,agent);
 if(target.state!=='found') return unread(target.state);
 const [schema,config]=await Promise.all([target.engine.config.schema(),target.engine.config.read()]);
 if(schema.state!=='found') return unread(schema.state);
 if(config.state!=='found') return unread(config.state);
 return {state:'found',...advancedSettings({schema:schema.schema,config:config.config})};
}
