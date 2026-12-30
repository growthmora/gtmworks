import { companyEngine, seenAgents } from './engine/handle.mjs';
import { checkSetting, engineOwnsSetting, refusedWriteStates, settingAt, settingDefault, withCompanySettings, writeSetting } from './engine-settings.mjs';
import { heldSetting } from './agent-toolsets.mjs';
import { fallbackModelSetting } from './fallback-model.mjs';
import { defaultModelSetting } from './default-model.mjs';
import { imageProviderSetting } from './image-provider.mjs';
import { videoProviderSetting } from './video-provider.mjs';
import { moaSetting } from './moa-preset.mjs';
import { webSearchSetting } from './web-search.mjs';
import { sideJobSetting } from './side-jobs.mjs';

// A Company-wide setting is applied, not stored (spec #935, ADR 0036 item 8; GLOSSARY: Fallback model). The Engine has no
// Company level: each Agent is a profile that holds its own value. So an Administrator applies a value to every Agent at
// one moment: it is written into every Agent profile of the Company through the Engine handle (ADR 0031) and read back,
// and the answer names each Agent's outcome:
//  - written: the profile held another value and now holds this one;
//  - unchanged: it already held it, so nothing was sent;
//  - refused: the Engine answered and would not keep it (its key refused, a read-back that kept another value);
//  - missing: the Engine does not offer the value to that profile now (a key or a sign-in it lacks), so nothing was sent;
//  - unreachable: the Engine did not answer for that profile.
// Each Agent written is one row in the Company's Activity log, as a setting change is logged (log_engine_setting). Nothing
// else is written to the database, and nothing retries: a person applies again, and only what differs is written. An
// Agent changed alone in the Engine stays changed until the next apply writes over it.
//
// Each setting the module applies says how to read its value from one profile and write it there, as text or null:
// `parse` takes what a person sent (undefined: not a value of it), `allowed` checks it against the Company before any
// write, `read(on)` answers {state:'found',value,...} or the Engine's state, `ready(read,value)` says whether that profile
// can use the value now (a setting whose Engine route also answers which values a profile can use), and
// `write(on,value,read)` answers the Engine's state ('saved' once read back). `log` names the Activity log's setting, or,
// for a value that is several Engine
// keys, answers one [setting,old,new] row for each key the write changed. The Fallback model is the first
// (lib/fallback-model.mjs); the default model (lib/default-model.mjs), the image backend (lib/image-provider.mjs, #1131) and
// the web search (lib/web-search.mjs, #3707) follow. The learning mode was one until every Agent learned by itself (#1483): no apply names it, and its two write
// approvals are held by the managed configuration, so an apply of either is refused as held (describedSetting). Any setting an Agent's Advanced settings tab may change is
// applied the same way (#1213, describedSetting below): `allowed` may then also answer the refusal itself. So is the model of
// one of Hermes's side jobs, by the side job's name (#1262, lib/side-jobs.mjs).
/** @typedef {{state:string,value?:unknown,options?:string[],ready?:boolean,[key:string]:unknown}} SettingRead */
/** @typedef {{log:string|((read:SettingRead,value:any)=>[string,unknown,unknown][]),parse:(value:unknown)=>any,allowed:(db:any,target:{company:string,engine:any},value:any)=>Promise<'yes'|'no'|'unknown'|{state:string,problem?:string}>,read:(on:any)=>Promise<SettingRead>,ready?:(read:SettingRead,value:any)=>boolean,write:(on:any,value:any,read:SettingRead)=>Promise<{state:string}>}} CompanySetting */
/** @type {Record<string,CompanySetting>} */
const companySettings=Object.freeze({fallbackModel:fallbackModelSetting,defaultModel:defaultModelSetting,imageProvider:imageProviderSetting,videoProvider:videoProviderSetting,webSearch:webSearchSetting,moa:moaSetting});

// A setting of an Agent's Advanced settings, by the Engine's own key (#1213, ADR 0036 item 8): an Administrator who has
// just changed it for one Agent applies that value to every Agent of the Company. It is the one write path's setting
// (lib/engine-settings.mjs): the value is checked once against the Engine's description before any profile is written
// (checkSetting, on the main Agent's profile), each profile is read and written with writeSetting, and each Agent written
// is one Activity log row under the key, with the value before and after. A refused family and a key the managed
// configuration holds are refused before the Engine is asked. Nothing about the value is kept in gtmworks; an Agent made
// afterwards takes it from the main Agent's profile, but what deletes by itself (lib/agent-toolsets.mjs newAgentRule).
/** @param {unknown} key @returns {CompanySetting|{state:string}} */
function describedSetting(key) {
 if(typeof key!=='string'||!key||key.length>120) return {state:'unknown'};
 if(engineOwnsSetting(key)) return {state:'notAllowed'};
 if(heldSetting(key)) return {state:'held'};
 return {
  log:key,
  parse:value=>['string','number','boolean'].includes(typeof value)?value:undefined,
  // Checked once, on the main Agent's profile, before any profile is written; a refusal is the apply's own answer.
  allowed:async(_db,{engine},value)=>{
   const on=engine?.profile?engine.on(engine.profile):null;
   if(!on) return 'unknown';
   const checked=await checkSetting(on,{setting:key,value});
   if(checked.state==='ok') return 'yes';
   if(checked.state==='invalid') return {state:'invalid',problem:/** @type {any} */(checked).problem};
   return refusedWriteStates.has(checked.state)?{state:refusalOf[checked.state]??'unknown'}:'unknown';
  },
  read:async on=>{
   const read=await on.config.read();
   if(read.state!=='found') return {state:read.state};
   return {state:'found',value:settingAt(read.config,key)??settingDefault(key)};
  },
  write:async(on,value)=>{
   const written=await writeSetting(on,{setting:key,value});
   return {state:refusedWriteStates.has(written.state)?'refused':written.state};
  },
 };
}
// The same refusals asked of the whole Company before any write: the route's answer for each (the others are unknown).
/** @type {Record<string,string>} */
const refusalOf={owned:'notAllowed',held:'held'};

/** @typedef {'written'|'unchanged'|'refused'|'missing'|'unreachable'|'changed'} ApplyOutcome */
const refusedStates=new Set(['refused','mismatch','failed']);
/** @param {string} state @returns {ApplyOutcome} */
const outcomeOf=state=>state==='saved'?'written':refusedStates.has(state)?'refused':'unreachable';

/** @typedef {{outcome:ApplyOutcome,rows:[string,unknown,unknown][]}} Applied */
/** One profile: read, written only when it holds another value, and its outcome with the log rows a write makes. An
 * Undo names the value the profile should hold now (`holds`, the one its apply wrote): a profile holding another one was
 * changed since, and keeps it (`changed`, #3204).
 * @param {CompanySetting} entry @param {any} on @param {string|null} value @param {{holds:unknown}|null} [undo] @returns {Promise<Applied>} */
async function applyOne(entry,on,value,undo=null) {
 if(!on) return {outcome:'unreachable',rows:[]};
 try {
  const read=await entry.read(on);
  if(read.state!=='found') return {outcome:read.state==='refused'?'refused':'unreachable',rows:[]};
  if(undo&&read.value!==undo.holds) return {outcome:read.value===value?'unchanged':'changed',rows:[]};
  // A target the Engine says cannot use the value now is named, never written and never counted as holding it.
  if(entry.ready&&!entry.ready(read,value)) return {outcome:'missing',rows:[]};
  if(read.value===value) return {outcome:'unchanged',rows:[]};
  const written=await entry.write(on,value,read);
  if(written.state==='unchanged') return {outcome:'unchanged',rows:[]};
  const outcome=outcomeOf(written.state);
  const rows=outcome!=='written'?[]:typeof entry.log==='string'?[/** @type {[string,unknown,unknown]} */([entry.log,read.value??null,value])]:entry.log(read,value);
  return {outcome,rows};
 } catch { return {outcome:'unreachable',rows:[]}; }
}

// The most Agents an Undo names, and so the request body an apply route takes: room for every Agent id an Undo sends.
const undoAgents=500;
export const applyBodyLimit=undoAgents*70;

/** What an Undo names (#3204): the Agents its apply wrote and the value it wrote them, read as the setting reads a value;
 * false when it is not of that shape. @param {CompanySetting} entry @param {unknown} undo
 * @returns {{agents:string[],holds:unknown}|false} */
function undoOf(entry,undo) {
 const {agents,holds}=/** @type {{agents?:unknown,holds?:unknown}} */(undo&&typeof undo==='object'?undo:{});
 if(!Array.isArray(agents)||agents.length>undoAgents||!agents.every(agent=>typeof agent==='string'&&agent.length>0&&agent.length<=64)) return false;
 const parsed=entry.parse(holds);
 return parsed===undefined?false:{agents,holds:parsed};
}

/** @param {any} db @param {string} company @param {string} agent @param {[string,unknown,unknown]} row */
async function logWritten(db,company,agent,[setting,before,after]) {
 try {
  const {error}=await db.rpc('log_engine_setting',{c:company,agent,setting,old_value:before,new_value:after});
  if(error) console.error('Company-wide setting not logged',error.code||'');
 } catch { console.error('Company-wide setting not logged'); }
}

/**
 * An Administrator applies `value` of `setting` to every Agent of the Company. `db` is their own session: the database
 * says whether they are an Administrator (is_company_owner) and which Agents the Company has, each with its profile.
 * Answers {state:'applied',value,agents:[{agent,name,outcome}]}, or, writing nothing: unknown (no such setting), invalid,
 * notAllowed, notEnabled (a value the Company cannot use), noEngine, failed (the Agents could not be read), and for a
 * setting of the Advanced settings (`setting` 'advanced' and its Engine `key`, #1213) held, or invalid with its problem.
 * A side job's model is `setting` 'sideJob' with the side job's name as `key` (#1262).
 * `access` reads which models the Company's Providers offer (lib/provider-models.mjs; a test gives its own).
 * An Undo (#3204) is the apply of the value held before, sent with `undo`: the Agents the apply it undoes wrote (`agents`)
 * and the value it wrote (`holds`). Only those Agents are written, and only where each profile still holds that value; one
 * changed alone since keeps its value and is answered as `changed`, and an Agent made since is not reached.
 * @param {any} db @param {{company:string,setting:unknown,key?:unknown,value:unknown,access?:any,undo?:unknown}} request
 */
export const applyCompanySetting=(db,{company,setting,key,value,access,undo})=>withCompanySettings(company,async()=>{
 const found=setting==='advanced'?describedSetting(key):setting==='sideJob'?sideJobSetting(key)
  :typeof setting==='string'&&Object.hasOwn(companySettings,setting)?companySettings[setting]:{state:'unknown'};
 if('state' in found) return {state:found.state};
 const entry=found;
 const parsed=entry.parse(value);
 if(parsed===undefined) return {state:'invalid'};
 const undoing=undo===undefined?null:undoOf(entry,undo);
 if(undoing===false) return {state:'invalid'};
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return {state:'notAllowed'};
 const engine=await companyEngine(company,{reader:db});
 if(!engine) return {state:'noEngine'};
 const allowed=await entry.allowed(db,{company,engine,...(access?{access}:{})},parsed).catch(()=>'unknown');
 if(typeof allowed==='object') return allowed;
 if(allowed==='no') return {state:'notEnabled'};
 if(allowed!=='yes') return {state:'failed'};
 const listed=await seenAgents(db,company);
 if(!listed) return {state:'failed'};
 // An Agent with no profile the Engine could be asked about is named as unreachable, never left out. An Undo reaches only
 // the Agents its apply wrote.
 const agents=undoing?listed.filter(row=>undoing.agents.includes(row.agent)):listed;
 // Each profile is its own on the Engine, so they are written side by side; two Agents on one profile (one the worker is
 // still moving) share its one write.
 const profiles=[...new Set(agents.map(row=>row.profile).filter(profile=>typeof profile==='string'&&profile))];
 // An Undo never writes a profile an Agent outside its list shares (one made since on the Company's or another Agent's
 // profile): that write would undo it too. Its listed Agents keep the value, answered as changed.
 const shared=new Set(undoing?listed.filter(row=>!undoing.agents.includes(row.agent)).map(row=>row.profile):[]);
 const results=new Map(await Promise.all(profiles.map(async profile=>/** @type {const} */([profile,shared.has(profile)?{outcome:/** @type {ApplyOutcome} */('changed'),rows:[]}
  :await applyOne(entry,engine.on(profile),parsed,undoing)]))));
 const answered=[];
 for(const row of agents) {
  const result=results.get(row.profile)??{outcome:/** @type {ApplyOutcome} */('unreachable'),rows:[]};
  for(const logRow of result.rows) await logWritten(db,company,row.agent,logRow);
  answered.push({agent:row.agent,name:row.name,outcome:result.outcome});
 }
 return {state:'applied',value:parsed,agents:answered};
});
