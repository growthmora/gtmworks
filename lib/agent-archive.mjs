import { agentGate, agentTarget } from './agent-gate.mjs';
import { companyEngine, seenAgents } from './engine/handle.mjs';
import { engineSettings, settingAt, withCompanySettings, writeSettings } from './engine-settings.mjs';
import { logSettingChange } from './agent-setting-log.mjs';
import { isUuid } from './uuid.mjs';

// An Agent's stale Conversations archived after N days (#1470): the Engine's own sweep, two keys of the Agent's own
// profile. With `sessions.auto_archive` on, the Engine gives every session idle for `sessions.auto_archive_days` its own
// archived mark, pinned ones excepted, once per `sessions.min_interval_hours` (hermes_cli/config_defaults.py 2267-2282,
// gateway/run.py _housekeeping_state_db_maintenance, per served profile). That mark is the one a Conversation's Archive
// writes (#1098), so an archived Conversation reads and is restored as any other. gtmworks runs no archiving job and
// keeps no copy: it draws the keys and writes them straight into the profile (docs/engine-probes/session-auto-archive.md).
// #3912 sets the same sweep once for the Company, writing the interval an hour too so it is swept within the hour.
export const archiveKeys=Object.freeze({on:'sessions.auto_archive',days:'sessions.auto_archive_days'});
export const archiveIntervalKey='sessions.min_interval_hours';
// The smallest positive whole hour the Engine's integer interval takes: 0 removes its throttle and would sweep on every
// housekeeping tick; 1 makes the hourly sweep run within the hour (the gateway ticks every 60 seconds). The same interval
// also gates auto-prune in _housekeeping_state_db_maintenance, but pruning is off by default and its heavy VACUUM keeps
// its own 30-day throttle and freelist guard.
export const companyArchiveInterval=1;
// The Company control's choices (#3912): Off, 12 hours (0.5 day), 1 day, 3 days, 1 week and 1 month. The value is what
// the Activity log keeps for the archive field; Off writes one day beside its off switch so every profile holds all
// three keys.
export const companyArchiveOptions=Object.freeze(['off','0.5','1','3','7','30']);
const entryOf=key=>/** @type {import('./engine-settings.mjs').EngineSetting} */(engineSettings.find(entry=>entry.key===key));
const onEntry=entryOf(archiveKeys.on);
const daysEntry=entryOf(archiveKeys.days);
const dayLimits=/** @type {{min:number,max:number}} */(daysEntry.limits);

// What a profile's merged config says, with the list's defaults (the Engine's own) for a value it does not hold. A
// fraction the Engine holds reads as 0.5 day when that is the exact half-day control, else as the next whole day, within
// the list's limits.
function heldArchive(config) {
 const on=settingAt(config,archiveKeys.on);
 const raw=settingAt(config,archiveKeys.days);
 const days=typeof raw==='number'&&Number.isFinite(raw)?(raw===0.5?0.5:Math.min(dayLimits.max,Math.max(1,Math.ceil(raw)))):/** @type {number} */(daysEntry.default);
 return {on:typeof on==='boolean'?on:/** @type {boolean} */(onEntry.default),days};
}
// The log keeps the setting as one short value: off, or the days it archives after (0.5 for 12 hours). The days before
// may be any number the Engine held (it takes a fraction, and Advanced settings can write one), kept to six decimals.
const logValue=({on,days})=>on?String(Number(Number(days).toFixed(6))):'off';
// What the profile's effective config reads as for the log, with the fraction the Engine held before the control's
// whole-day reading (as #1470 logs Off over a fraction the Engine held).
const logValueOf=(config,held=heldArchive(config))=>{ const raw=settingAt(config,archiveKeys.days); return logValue({on:held.on,days:typeof raw==='number'?raw:held.days}); };
// Whether a day count is one the controls offer: 12 hours (0.5) or a whole number from 1 to the log's most.
const validDays=/** @param {unknown} days */ days=>typeof days==='number'&&(days===0.5||(Number.isSafeInteger(days)&&days>=1&&days<=dayLimits.max));

// Whether `archive` is a change this page may ask: {on, days}, either or both and nothing else, on a boolean and days a
// valid count. The route checks it before any field is written, so a bad one saves nothing (#1470).
/** @param {unknown} archive */
export function validArchive(archive) {
 if(!archive||typeof archive!=='object'||Array.isArray(archive)) return false;
 const asked=/** @type {Record<string,unknown>} */(archive);
 const keys=Object.keys(asked);
 if(!keys.length||keys.some(key=>key!=='on'&&key!=='days')) return false;
 const {on,days}=asked;
 return (!('on' in asked)||typeof on==='boolean')&&(!('days' in asked)||validDays(days));
}

// The sweep archives every idle session of the profile, so it is the Agent's alone only when no other Agent of the
// Company runs on that profile, seen by this person or not (the worker moving Agents off the main Agent's `co-`): until
// then it would hide that Agent's Conversations too, so it reads as shared and is refused. The database answers it for
// every Agent of the Company (company_agent_models `choosable`: its own profile, or keeps_profile_alone), as the model
// write asks it; null when it cannot be read.
/** @param {any} db @param {string} company @param {string} agent */
async function profileAlone(db,company,agent) {
 const {data,error}=await db.rpc('company_agent_models',{c:company});
 if(error||!Array.isArray(data)) return null;
 return data.some(row=>row?.agent===agent&&row.choosable===true);
}

// What the Agent's page shows: whether the sweep is on and its days, or null when the person does not see the Agent. An
// Engine that cannot be read is its state with no values.
/** @param {any} db @param {{company:string,agent:string}} request */
export async function readAgentArchive(db,{company,agent}) {
 if(!isUuid(company)||!isUuid(agent)) return null;
 const target=await agentTarget(db,company,agent);
 if(target.state!=='found') return null;
 const [read,alone]=await Promise.all([target.engine.config.read(),target.own?profileAlone(db,company,agent):false]);
 const own=target.own&&alone===true;
 if(read.state!=='found') return {state:read.state,own,on:null,days:null};
 return {state:'found',own,...heldArchive(read.config)};
}

// One save from the Agent's page: `archive` holds what the person changed, the switch, the days or both, so a draft
// read before someone else's save never sends back a value it did not change (the days saved from a stale draft do not
// turn the sweep on again). The rest is what the Engine holds now. The keys asked go in one config body, and only one
// that differs is sent (writeSettings); turning it on also writes the days the page showed when the Engine holds a
// value it does not count as valid. The Engine's read-back decides whether it was saved, and one Company log row names
// the change (Off, or the days) when the setting reads differently. States: written (with what the Engine holds),
// invalid, notOwn (an Agent on a profile another Agent runs on, or one not seen), notAllowed (below Manager,
// check_agent_setting), noEngine, or the Engine's refused / unreachable / failed / mismatch. It runs after the Company's
// setting writes before it have ended (#436), so an overlapping save never reads a value another is still changing
// (#1545).
/** @param {any} db @param {{company:string,agent:unknown,archive:unknown}} request */
export const changeAgentArchive=(db,request)=>withCompanySettings(request?.company,()=>changeArchive(db,request));
/** @param {any} db @param {{company:string,agent:unknown,archive:unknown}} request */
async function changeArchive(db,{company,agent,archive}) {
 const refused=state=>({state,archive:null});
 if(!isUuid(company)||!isUuid(agent)||!validArchive(archive)) return refused('invalid');
 const asked=/** @type {{on?:boolean,days?:number}} */(archive);
 const gate=await agentGate(db,{company,agent,check:'check_agent_setting'});
 if(gate.state!=='allowed') return refused(gate.state);
 const alone=await profileAlone(db,company,agent);
 if(alone===null) return refused('failed');
 if(!alone) return refused('notOwn');
 const read=await gate.target.engine.config.read();
 if(read.state!=='found') return refused(read.state==='refused'||read.state==='unreachable'?read.state:'failed');
 const held=heldArchive(read.config);
 const heldDays=settingAt(read.config,archiveKeys.days);
 const on=asked.on??held.on;
 const days=asked.days??held.days;
 /** @type {[string,unknown][]} */
 const pairs=[];
 if(asked.on!==undefined) pairs.push([archiveKeys.on,on]);
 if(asked.days!==undefined||(on&&typeof heldDays==='number'&&heldDays!==days)) pairs.push([archiveKeys.days,days]);
 const written=await writeSettings(gate.target.engine,{pairs});
 if(written.state==='invalid'||written.state==='owned'||written.state==='unknown'||written.state==='held') return refused('invalid');
 if(written.state!=='saved'&&written.state!=='unchanged') return refused(written.state);
 const before=logValue({on:held.on,days:typeof heldDays==='number'?heldDays:held.days});
 const after=logValue({on,days});
 // One row names the change (Off, or the days) when the setting reads differently from what was last logged. Saving a
 // day count while the sweep is off keeps Off and is no change the log keeps, as it never was; a save with nothing to
 // write completes the row a failed one missed, and a save that changed nothing writes none (#1470, #1545).
 if(written.state==='unchanged'||before!==after) {
  const logged=await logSettingChange(db,{company,agent,field:'archive',old:before,new:after,changed:before!==after});
  if(!logged) return refused('failed');
 }
 return {state:'written',archive:{on,days}};
}

// What the Company control reads (#3912): every Agent's archive choice, as its own profile holds it (off or the days it
// archives after). gtmworks keeps no copy; an Agent whose profile could not be read has value null.
/** @param {any} db @param {{company:string}} request */
export async function readCompanyArchive(db,{company}) {
 if(!isUuid(company)) return {state:'invalid',agents:null};
 const engine=await companyEngine(company,{reader:db});
 if(!engine) return {state:'noEngine',agents:null};
 const rows=await seenAgents(db,company);
 if(!rows) return {state:'failed',agents:null};
 const reads=new Map();
 const readAt=profile=>{
  if(!reads.has(profile)) reads.set(profile,engine.on(profile)?.config.read().catch(()=>({state:'unreachable'}))??Promise.resolve({state:'failed'}));
  return reads.get(profile);
 };
 const agents=await Promise.all(rows.map(async row=>{
  const read=await readAt(row.profile);
  return {agent:row.agent,name:row.name,value:read.state==='found'?logValue(heldArchive(read.config)):null};
 }));
 return {state:'found',agents};
}

// The Company control's choice as the three keys it writes: `on`, `days` (0.5 for 12 hours) and the interval (1).
function companyArchiveTarget(value) {
 /** @type {Record<string,{on:boolean,days:number}>} */
 const choices={off:{on:false,days:1},'0.5':{on:true,days:0.5},'1':{on:true,days:1},'3':{on:true,days:3},'7':{on:true,days:7},'30':{on:true,days:30}};
 return typeof value==='string'&&Object.hasOwn(choices,value)?choices[value]:null;
}

// Writes the three keys into one profile, only the keys its saved config lacks or holds differently, and reads them
// back. The saved config is compared so a profile with no saved key still gets all three (the Engine's defaults read as
// the same value in the merged config, #3912).
/** @param {any} on @param {{on:boolean,days:number}} target */
async function writeCompanyProfileArchive(on,target) {
 if(!on) return {outcome:'unreachable'};
 try {
  const [read,saved]=await Promise.all([on.config.read(),on.config.readSaved()]);
  if(read.state!=='found') return {outcome:read.state==='refused'?'refused':'unreachable'};
  if(saved.state!=='found') return {outcome:saved.state==='refused'?'refused':'unreachable'};
  const want={auto_archive:target.on,auto_archive_days:target.days,min_interval_hours:companyArchiveInterval};
  const holds=(config)=>Object.entries(want).every(([key,value])=>Object.is(settingAt(config,`sessions.${key}`),value));
  if(holds(saved.config)) return {outcome:'unchanged',old:logValueOf(read.config)};
  const written=await on.config.write({sessions:want});
  if(written.state!=='written') return {outcome:written.state==='refused'?'refused':'unreachable'};
  const after=await on.config.readSaved();
  if(after.state!=='found') return {outcome:after.state==='refused'?'refused':'unreachable'};
  if(!holds(after.config)) return {outcome:'refused'};
  return {outcome:'written',old:logValueOf(read.config)};
 } catch { return {outcome:'unreachable'}; }
}

// Saves the Company's auto-archive choice into every Agent's profile at once (#3912): all three keys, read back, and one
// existing `agent_setting_changed` row per Agent whose archive value changed (Off or the days). An Agent whose Engine
// does not answer or refuses is named with its outcome and the rest are written. An Administrator alone saves it.
/** @param {any} db @param {{company:string,value:unknown}} request */
export const applyCompanyArchive=(db,request)=>withCompanySettings(request?.company,()=>writeCompanyArchive(db,request));
/** @param {any} db @param {{company:string,value:unknown}} request */
async function writeCompanyArchive(db,{company,value}) {
 const target=companyArchiveTarget(value);
 if(!isUuid(company)||!target) return {state:'invalid'};
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return {state:'notAllowed'};
 const engine=await companyEngine(company,{reader:db});
 if(!engine) return {state:'noEngine'};
 const rows=await seenAgents(db,company);
 if(!rows) return {state:'failed'};
 const profiles=[...new Set(rows.map(row=>typeof row.profile==='string'&&row.profile?row.profile:null).filter(Boolean))];
 const results=new Map(await Promise.all(profiles.map(async profile=>/** @type {const} */([profile,await writeCompanyProfileArchive(engine.on(/** @type {string} */ (profile)),target)]))));
 const afterValue=logValue({on:target.on,days:target.days});
 const agents=[];
 for(const row of rows) {
  const result=typeof row.profile==='string'&&row.profile?results.get(row.profile):null;
  if(!result||result.outcome==='unreachable'||result.outcome==='refused') { agents.push({agent:row.agent,name:row.name,outcome:result?.outcome??'unreachable'}); continue; }
  const old=result.old??afterValue;
  const logged=await logSettingChange(db,{company,agent:row.agent,field:'archive',old,new:afterValue,changed:result.outcome==='written'&&old!==afterValue});
  agents.push({agent:row.agent,name:row.name,outcome:logged?result.outcome:'failed'});
 }
 return {state:'applied',value:typeof value==='string'?value:'off',agents};
}
