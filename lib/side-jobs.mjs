import { checkSetting, settingAt, writeSettings } from './engine-settings.mjs';
import { modelOffered, readModelAccess } from './provider-models.mjs';
import { fallbackPair } from './fallback-model.mjs';

// The models of Hermes's side jobs (#1262, spec #1126 part 3 item 5; vault decisions 0099 and 0101): a Conversation's
// title, a summary when a Conversation is compressed, reading a picture, and the others the Engine has. Each is a block
// `auxiliary.<job>` of an Agent's profile, whose `provider` and `model` say where its calls go; a provider of `auto` with
// no model is the Engine's own choice, the main model (docs/engine-probes/settings-schema.md, section 5).
//
// gtmworks keeps no list of side jobs: they are the blocks the Engine's own description of settings publishes with both a
// provider and a model, named as that description names them, so a side job a later Hermes adds shows with no change
// here. A side job's address and key are never written from gtmworks (engineOwnsSetting, lib/engine-settings.mjs).
//
// A choice is a Company-wide setting, so it is an action (ADR 0036 item 8): an Administrator applies it to every Agent's
// profile at one moment through the Company-wide apply (lib/company-apply.mjs), each profile written by the one write
// path for an Engine setting (writeSettings: the provider and the model in one body, read back), and each Agent written
// is one Activity log row per key changed, with the value before and after. Nothing is kept in gtmworks; a new Agent
// starts with the main Agent's (lib/engine/agents.mjs provideProfile, and the plugin's tool).

const job=/^[a-z0-9][a-z0-9_]{0,63}$/;
const modelKey=name=>`auxiliary.${name}.model`;
const providerKey=name=>`auxiliary.${name}.provider`;
// The Engine's own "leave it to me": the value its dashboard and its reset write when no route is chosen
// (agent/auxiliary_task_config.py _layer_over_inherited), and every side job's default on the pinned Engine.
const engineChooses={provider:'auto',model:''};

/** The side jobs the Engine's description publishes, in its order, each named by its description's middle part
 * ("Auxiliary → Title Generation → Model" names Title Generation) or else by its key.
 * @param {unknown} schema @returns {{job:string,name:string}[]} */
export function sideJobsOf(schema) {
 const fields=/** @type {any} */(schema)?.fields;
 if(!fields||typeof fields!=='object') return [];
 const found=[];
 for(const [key,field] of Object.entries(fields)) {
  const named=/^auxiliary\.([^.]+)\.model$/.exec(key)?.[1];
  if(!named||!job.test(named)||!fields[providerKey(named)]) continue;
  const parts=typeof field?.description==='string'?field.description.split('→').map(part=>part.trim()).filter(Boolean):[];
  found.push({job:named,name:parts.length>=3?parts.slice(1,-1).join(' → '):named});
 }
 return found;
}

/** A side job's value in a profile's config: provider/model, or null when the Engine chooses.
 * @param {unknown} config @param {string} name @returns {string|null} */
export function sideJobValue(config,name) {
 const provider=settingAt(config,providerKey(name)); const model=settingAt(config,modelKey(name));
 const set=typeof provider==='string'&&provider.trim()&&provider.trim().toLowerCase()!=='auto'?provider.trim():null;
 const chosen=typeof model==='string'&&model.trim()?model.trim():null;
 return set||chosen?`${set??'auto'}/${chosen??''}`:null;
}

// The route a value writes: a model the Company can use, or the Engine's own choice.
/** @param {string|null} value */
const routeOf=value=>{ const pair=fallbackPair(value); return pair?{provider:pair.provider,model:pair.model}:engineChooses; };
// What the one write path answers for a profile that would not take the value: the apply names that Agent as refused.
const refusedWrites=new Set(['invalid','unknown','owned','held','installOnly','profileOnly']);
/** @type {Record<string,string>} */
const refusalOf={owned:'notAllowed',held:'held',invalid:'invalid',unknown:'unknown'};

/** One side job as a setting of the Company-wide apply (lib/company-apply.mjs), or {state:'unknown'} for a name that is
 * no side job's.
 * @param {unknown} name @returns {import('./company-apply.mjs').CompanySetting|{state:string}} */
export function sideJobSetting(name) {
 if(typeof name!=='string'||!job.test(name)) return {state:'unknown'};
 const keys=[providerKey(name),modelKey(name)];
 return {
  log:(read,value)=>{
   const route=routeOf(value);
   const before=[read.provider??null,read.model??null];
   return /** @type {[string,unknown,unknown][]} */([[keys[0],before[0],route.provider],[keys[1],before[1],route.model]].filter(([,old,next])=>old!==next));
  },
  parse:value=>value===null?null:fallbackPair(value)?/** @type {string} */(value):undefined,
  // Checked once, on the main Agent's profile, before any profile is written: the Engine describes the side job, each key
  // may be written, and a model is one some switched-on Provider of the Company offers (#620), as the pickers offer.
  allowed:async(db,{company,engine,access=readModelAccess},value)=>{
   const on=engine?.profile?engine.on(engine.profile):null;
   if(!on) return 'unknown';
   const schema=await on.config.schema();
   if(schema.state!=='found') return 'unknown';
   if(!sideJobsOf(schema.schema).some(found=>found.job===name)) return {state:'unknown'};
   const route=routeOf(value);
   for(const [setting,each] of [[keys[0],route.provider],[keys[1],route.model]]) {
    const checked=await checkSetting(on,{setting,value:each});
    if(checked.state==='ok') continue;
    return refusalOf[checked.state]?{state:refusalOf[checked.state],...('problem' in checked?{problem:checked.problem}:{})}:'unknown';
   }
   const pair=fallbackPair(value);
   if(!pair) return 'yes';
   const found=await access(db,{company,engine}).catch(()=>null);
   return !found?'unknown':modelOffered(found,pair)?'yes':'no';
  },
  read:async on=>{
   const read=await on.config.read();
   if(read.state!=='found') return {state:read.state};
   return {state:'found',value:sideJobValue(read.config,name),provider:settingAt(read.config,keys[0])??null,model:settingAt(read.config,keys[1])??null};
  },
  write:async(on,value)=>{
   const route=routeOf(value);
   const written=await writeSettings(on,{pairs:[[keys[0],route.provider],[keys[1],route.model]]});
   return {state:refusedWrites.has(written.state)?'refused':written.state};
  },
 };
}
