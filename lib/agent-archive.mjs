import { agentGate, agentTarget } from './agent-gate.mjs';
import { engineSettings, settingAt, writeSettings } from './engine-settings.mjs';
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

// Whether `archive` is a change this page may ask: {on, days} and nothing else, on a boolean and days a whole number
// within the list's limits. The route checks it before any field is written, so a bad one saves nothing (#1470).
/** @param {unknown} archive */
export function validArchive(archive) {
 if(!archive||typeof archive!=='object'||Array.isArray(archive)) return false;
 const asked=/** @type {Record<string,unknown>} */(archive);
 if(Object.keys(asked).some(key=>key!=='on'&&key!=='days')) return false;
 const {on,days}=asked;
 return typeof on==='boolean'&&typeof days==='number'&&Number.isSafeInteger(days)&&days>=dayLimits.min&&days<=dayLimits.max;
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

// One save from the Agent's page: `archive` is {on, days}, days a whole number of one or more. Both keys go in one config
// body, and only the one that changed is sent (writeSettings), so turning it off leaves the days the Engine holds as they
// were. The Engine's read-back decides whether it was saved, and one Company log row names the change (Off, or the
// days). States: written (with what the Engine holds), invalid, notOwn (an Agent on another Agent's profile, or one not
// seen), notAllowed (below Manager, check_agent_setting), noEngine, or the Engine's refused / unreachable / failed /
// mismatch.
/** @param {any} db @param {{company:string,agent:unknown,archive:unknown}} request */
export async function changeAgentArchive(db,{company,agent,archive}) {
 const refused=state=>({state,archive:null});
 if(!isUuid(company)||!isUuid(agent)||!validArchive(archive)) return refused('invalid');
 const {on,days}=/** @type {{on:boolean,days:number}} */(archive);
 const gate=await agentGate(db,{company,agent,check:'check_agent_setting'});
 if(gate.state!=='allowed') return refused(gate.state);
 const alone=await profileAlone(db,company,agent);
 if(alone===null) return refused('failed');
 if(!alone) return refused('notOwn');
 const written=await writeSettings(gate.target.engine,{pairs:[[archiveKeys.on,on],[archiveKeys.days,days]]});
 if(written.state==='invalid'||written.state==='owned'||written.state==='unknown'||written.state==='held') return refused('invalid');
 if(written.state!=='saved'&&written.state!=='unchanged') return refused(written.state);
 const [onValue,daysValue]=/** @type {{old:any,new?:any}[]} */(written.values);
 if(written.state==='saved') {
  const {error}=await db.rpc('log_agent_setting',{c:company,agent,field:'archive',
   old_value:logValue({on:onValue.old===true,days:daysValue.old}),new_value:logValue({on,days})});
  if(error) return refused('failed');
 }
 return {state:'written',archive:{on,days}};
}
