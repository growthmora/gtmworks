import { agentGate, agentTarget } from './agent-gate.mjs';
import { engineSettings, settingAt, withCompanySettings, writeSettings } from './engine-settings.mjs';
import { logSettingChange } from './agent-setting-log.mjs';
import { isUuid } from './uuid.mjs';

// An Agent's stale Conversations archived after N days (#1470): the Engine's own sweep, two keys of the Agent's own
// profile. With `sessions.auto_archive` on, the Engine gives every session idle for `sessions.auto_archive_days` its own
// archived mark, pinned ones excepted, once per `sessions.min_interval_hours` (hermes_cli/config_defaults.py 2267-2271,
// gateway/run.py _housekeeping_state_db_maintenance, per served profile). That mark is the one a Conversation's Archive
// writes (#1098), so an archived Conversation reads and is restored as any other. gtmworks runs no archiving job and
// keeps no copy: it draws the two keys for a Manager and up and writes them straight into the profile
// (docs/engine-probes/session-auto-archive.md).
export const archiveKeys=Object.freeze({on:'sessions.auto_archive',days:'sessions.auto_archive_days'});
const entryOf=key=>/** @type {import('./engine-settings.mjs').EngineSetting} */(engineSettings.find(entry=>entry.key===key));
const onEntry=entryOf(archiveKeys.on);
const daysEntry=entryOf(archiveKeys.days);

// What a profile's merged config says, with the list's defaults (the Engine's own) for a value it does not hold.
// The control counts whole days, so a fraction the Engine holds reads as the next whole day, within the list's limits.
function heldArchive(config) {
 const on=settingAt(config,archiveKeys.on);
 const days=settingAt(config,archiveKeys.days);
 return {on:typeof on==='boolean'?on:/** @type {boolean} */(onEntry.default),
  days:typeof days==='number'&&Number.isFinite(days)?Math.min(dayLimits.max,Math.max(dayLimits.min,Math.ceil(days))):/** @type {number} */(daysEntry.default)};
}
// The log keeps the setting as one short value: off, or the days it archives after. The days before may be any number
// the Engine held (it takes a fraction, and Advanced settings can write one), kept to six decimals.
const logValue=({on,days})=>on?String(Number(Number(days).toFixed(6))):'off';
const dayLimits=/** @type {{min:number,max:number}} */(daysEntry.limits);

// Whether `archive` is a change this page may ask: {on, days}, either or both and nothing else, on a boolean and days a
// whole number within the list's limits. The route checks it before any field is written, so a bad one saves nothing
// (#1470).
/** @param {unknown} archive */
export function validArchive(archive) {
 if(!archive||typeof archive!=='object'||Array.isArray(archive)) return false;
 const asked=/** @type {Record<string,unknown>} */(archive);
 const keys=Object.keys(asked);
 if(!keys.length||keys.some(key=>key!=='on'&&key!=='days')) return false;
 const {on,days}=asked;
 return (!('on' in asked)||typeof on==='boolean')
  &&(!('days' in asked)||(typeof days==='number'&&Number.isSafeInteger(days)&&days>=dayLimits.min&&days<=dayLimits.max));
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
// value it does not count as whole days. The Engine's read-back decides whether it was saved, and one Company log row
// names the change (Off, or the days) when the setting reads differently. States: written (with what the Engine holds),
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
