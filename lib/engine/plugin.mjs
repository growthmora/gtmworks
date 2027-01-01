import { pluginRevision } from './plugin-package.mjs';
import { isOlder, loadedPlugin, ranEarlier, releasePlugin } from './older-plugin.mjs';
import { engineRequest, onProfile } from './transport.mjs';
import { mainAgentToolset } from '../agent-toolsets.mjs';
import { logActionFailure } from '../diagnostics.mjs';
import { boundedJson, manage, query, reachable, refusal, stepState } from './wire.mjs';

// gtmworks's plugin (#884, spec #865; #1056, spec #1054): its files are in ./gtmworks-plugin/, shipped with this release.
// An install writes their package (lib/engine/plugin-package.mjs, #3206) and mounts it read-only where the Engine scans its
// bundled plugins (scripts/engine-template.yml), and its plugin.yaml says it is a `backend`, a kind Hermes loads for every
// profile without a list naming it (#4564, scripts/engine-managed.yml), so the Engine loads it for every profile at its start: nothing is uploaded into a profile, no profile names it, and gtmworks never restarts a gateway for
// it. What remains here reads whether the Engine loaded this release's plugin (GET /v1/toolsets), takes a profile's own
// copy from before #1056 out once (lib/profile-cleanup.mjs), and serves the plugin's own route for the marks gtmworks
// tells it.

const pluginName='gtmworks';
// A route the running plugin lacks, being an earlier release's, is `older` on every call here (older-plugin.mjs, #4491).
export { releasePlugin };

// The plugin's revision is computed from its files (lib/engine/plugin-package.mjs, #3206): the source's plugin.yaml states
// none, and the package an install mounts states it in its description. The Engine reports that description beside the
// plugin's toolset to a profile's Runs (GET /v1/toolsets), so the revision there is the one the running Engine loaded.
export { pluginRevision };

/** Whether the Engine offers this release's plugin to the profile's Runs: its toolset on, with this release's revision.
 * @param {any} connection @returns {Promise<{state:'found',offered:boolean,current:boolean}|{state:'missing'|'refused'|'unreachable'}>} */
export async function readOfferedPlugin(connection) {
 try {
  const response=await engineRequest(connection,{path:onProfile(connection.profile,'/v1/toolsets')});
  const result=await boundedJson(response);
  if(response.status===404) return {state:'missing'};
  if(!response.ok||!Array.isArray(result?.data)) return {state:[401,403].includes(response.status)?'refused':'unreachable'};
  const toolset=result.data.find(one=>one?.name===mainAgentToolset&&one.enabled===true);
  const revision=pluginRevision(await releasePlugin());
  return {state:'found',offered:!!toolset,current:!!toolset&&typeof toolset.description==='string'&&toolset.description.includes(`Revision ${revision}.`)};
 } catch { return {state:'unreachable'}; }
}

/** Whether the running Engine's plugin is an earlier release's, and its revision (#4491).
 * @param {any} connection @returns {Promise<{older:boolean,version:string}|null>} */
export async function readRunningPlugin(connection) {
 const version=(await loadedPlugin(connection))?.revision;
 return version?{older:await ranEarlier(connection),version}:null;
}

// The profile's own folder, as the Engine lists it (GET /api/profiles `path`); the plugin's folder is in it.
/** @param {any} connection @returns {Promise<{state:'found',folder:string}|{state:'missing'|'refused'|'unreachable'}>} */
async function profileFolder(connection) {
 const listed=await manage(connection,'/api/profiles');
 if(!listed.response.ok) return {state:refusal(listed.response)};
 const found=Array.isArray(listed.result?.profiles)?listed.result.profiles.find(one=>one?.name===connection.profile):null;
 if(!found) return {state:'missing'};
 return typeof found.path==='string'&&found.path.startsWith('/')?{state:'found',folder:`${found.path.replace(/\/+$/,'')}/plugins/${pluginName}`}:{state:'unreachable'};
}

/** The profile's own copy of the plugin, in its `plugins/` folder (the place before #1056), and its path.
 * @param {any} connection
 * @returns {Promise<{state:'found',folder:string}|{state:'absent'|'refused'|'unreachable'}>} */
async function readProfilePlugin(connection) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const at=await profileFolder(connection);
  if(at.state==='missing') return {state:'absent'};
  if(at.state!=='found') return at;
  const listed=await manage(connection,`/api/files?path=${encodeURIComponent(at.folder)}`);
  if(listed.response.status===404) return {state:'absent'};
  if(!listed.response.ok) return {state:refusal(listed.response)};
  return {state:'found',folder:at.folder};
 } catch { return {state:'unreachable'}; }
}

/** The profile's own copy of the plugin removed (#1056), recursively, so that only the install's mounted one loads. A
 * profile that holds none, or that the Engine no longer has, is absent.
 * @param {any} connection @returns {Promise<{state:'removed'|'absent'|'refused'|'failed'|'unreachable'}>} */
export async function removeProfilePlugin(connection) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const at=await profileFolder(connection);
  if(at.state==='missing') return {state:'absent'};
  if(at.state!=='found') return at;
  const removed=await manage(connection,'/api/files',{method:'DELETE',body:{path:at.folder,recursive:true}});
  if(removed.response.status===404) return {state:'absent'};
  return removed.response.ok&&removed.result?.ok===true?{state:'removed'}:{state:stepState(removed)};
 } catch { return {state:'unreachable'}; }
}

/** gtmworks's own plugin taken out of the profile's own `plugins.enabled`, which named it before #1056: the Engine loads it for
 * every profile whatever a profile's list says. The list is the profile's own (#4564), so every other name in it, a plugin an
 * Administrator put on the Agent, stays. A list without that name is not written.
 * @param {any} connection @returns {Promise<{state:'removed'|'absent'|'refused'|'failed'|'unreachable'}>} */
export async function removeProfilePluginLine(connection) {
 if(!reachable(connection)) return {state:'unreachable'};
 const listed=async()=>{
  const read=await manage(connection,`/api/config${query(connection.profile)}&include_defaults=false`);
  const held=read.response.ok?read.result?.plugins?.enabled:null;
  return {read,names:Array.isArray(held)?held:[]};
 };
 try {
  const before=await listed();
  if(before.read.response.status===404) return {state:'missing'};
  if(!before.read.response.ok) return {state:refusal(before.read.response)};
  if(!before.names.includes(pluginName)) return {state:'absent'};
  const written=await manage(connection,`/api/config${query(connection.profile)}`,{method:'PUT',body:{config:{plugins:{enabled:before.names.filter((/** @type {unknown} */ name)=>name!==pluginName)}}}});
  if(!written.response.ok||written.result?.ok!==true) return {state:stepState(written)};
  const after=await listed();
  if(!after.read.response.ok) return {state:stepState(after.read)};
  return {state:after.names.includes(pluginName)?'failed':'removed'};
 } catch { return {state:'unreachable'}; }
}

// What a profile holds of the plugin after #1056's first start, as the install proof reads it: no copy in its own folder,
// no line enabling or disabling it, no section of gtmworks in its instructions, and its soul (for the text a person wrote).
// A config or soul read that fails is `unreadable`, never an empty answer that would pass as clean.
/** @param {any} connection
 * @returns {Promise<{state:'found'|'unreadable',copy:string,enabled:boolean,disabled:boolean,section:boolean,soul:string}>} */
export async function readProfilePluginState(connection) {
 const copy=(await readProfilePlugin(connection)).state;
 const [raw,soul]=await Promise.all([
  manage(connection,`/api/config${query(connection.profile)}&include_defaults=false`),
  manage(connection,`/api/profiles/${encodeURIComponent(connection.profile)}/soul`),
 ]);
 const readable=raw.response.ok&&raw.result&&typeof raw.result==='object'&&!Array.isArray(raw.result)
  &&soul.response.ok&&soul.result&&typeof soul.result.content==='string';
 const held=raw.response.ok&&raw.result&&typeof raw.result==='object'?raw.result.plugins:null;
 const content=readable?soul.result.content:'';
 return {state:readable?'found':'unreadable',copy,enabled:Array.isArray(held?.enabled)&&held.enabled.includes(pluginName),
  disabled:Array.isArray(held?.disabled)&&held.disabled.includes(pluginName),
  section:content.includes('<!-- gtmworks:rules -->'),soul:content};
}

// The plugin's own route (gtmworks-plugin/dashboard/plugin_api.py), on the main Agent's profile.
const route=(connection,path)=>`/api/plugins/${pluginName}${path}${query(connection.profile)}`;

/** A session marked as an Owner's for `seconds`, and for the tools named (`make` the main Agent's team tools;
 * none names every one, which a release before #1133 did), with the Company's offered
 * Provider and model list when gtmworks has one, so the settings tool refuses a choice outside it (#1134), and the
 * Company's Members with the Agents each may talk to, so the read tool says who reads an Agent (#3371), and the Company's
 * default thinking level, which the make tool writes into a new Agent's profile (#3986). The plugin keeps a mark a short
 * while; none names its own default.
 * @param {any} connection @param {{session:string,person:string,seconds?:number,tools?:string[],access?:{provider:string,models:string[]|null}[],unread?:boolean,members?:{name:string,role:string,agents:string[]}[],effort?:string,pending?:boolean}} mark
 * `pending`: the models offered come after the message (`settleOwnerSession`, #4510); the answer's `pending` names the mark
 * that waits for them, and a plugin of an earlier release, which waits for none, answers none.
 * @returns {Promise<{state:'marked',until:number,pending?:number}|{state:'refused'|'failed'|'unreachable'}>} */
export async function markOwnerSession(connection,{session,person,seconds,tools,access,unread,members,effort,pending,events}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const marked=await manage(connection,route(connection,'/owner-sessions'),{method:'POST',body:{session_id:session,person,...(seconds!==undefined?{seconds}:{}),...(tools?{tools}:{}),...(Array.isArray(access)?{access}:{}),...(unread===true?{unread:true}:{}),...(Array.isArray(members)?{members}:{}),...(typeof effort==='string'?{effort}:{}),...(pending===true?{pending:true}:{}),...(events?{events}:{})}});
  return marked.response.ok&&marked.result?.ok===true&&typeof marked.result.until==='number'?{state:'marked',until:marked.result.until,...(typeof marked.result.pending==='number'?{pending:marked.result.pending}:{})}:{state:stepState(marked)};
 } catch { return {state:'unreachable'}; }
}

/** The models offered, given to the mark that waits for them (#4510): `gone` when it is no longer that mark, as one taken
 * off since or written again for a later message. `access` null: they could not be read, which the tool says.
 * @param {any} connection @param {{session:string,marked:number,access:{provider:string,models:string[]|null}[]|null}} models
 * @returns {Promise<{state:'settled'|'gone'|'older'|'refused'|'failed'|'unreachable'}>} */
export async function settleOwnerSession(connection,{session,marked,access}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const settled=await manage(connection,route(connection,'/owner-sessions/offered'),{method:'POST',body:{session_id:session,marked,...(access?{access}:{unread:true})}});
  return settled.response.ok&&settled.result?.ok===true?{state:settled.result.settled===true?'settled':'gone'}:{state:stepState(settled)};
 } catch { return {state:'unreachable'}; }
}

/** The secret of a webhook the main Agent made in a chat (#5330, gtmworks-plugin/webhook_secrets.py), given once within the hour to
 * the Administrator who pressed (`person`); `gone` after that. With no person, only whether it still waits.
 * @param {any} connection @param {{copy:string,person?:string}} asked
 * @returns {Promise<{state:'waits'}|{state:'given',secret:string}|{state:'gone'|'older'|'refused'|'failed'|'unreachable'}>} */
export async function webhookSecret(connection,{copy,person}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const asked=await manage(connection,route(connection,'/webhook-secrets'),{method:'POST',body:{copy_id:copy,...(person?{person}:{})}});
  if(!asked.response.ok||asked.result?.ok!==true) return {state:asked.response.status===404&&isOlder(asked.response)?'older':[401,403].includes(asked.response.status)?'refused':'failed'};
  if(!person) return {state:asked.result.waits===true?'waits':'gone'};
  return typeof asked.result.secret==='string'?{state:'given',secret:asked.result.secret}:{state:'gone'};
 } catch { return {state:'unreachable'}; }
}

/** Every mark of a person taken off (#886), when they stop being an Owner, so their sessions' next call of the tool is
 * refused. @param {any} connection @param {{person:string}} who
 * @returns {Promise<{state:'forgotten',removed:number}|{state:'missing'|'refused'|'failed'|'unreachable'}>} */
export async function forgetOwnerSessions(connection,{person}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const forgotten=await manage(connection,`${route(connection,'/owner-sessions')}&person=${encodeURIComponent(person)}`,{method:'DELETE'});
  if(forgotten.response.status===404) return {state:isOlder(forgotten.response)?'older':'missing'};
  return forgotten.response.ok&&forgotten.result?.ok===true?{state:'forgotten',removed:Number(forgotten.result.removed)||0}:{state:stepState(forgotten)};
 } catch { return {state:'unreachable'}; }
}

/** One session's mark taken off before a non-Administrator's Turn (#3903), so the main Agent's team tools refuse it
 * while another Administrator's mark in another Conversation stays. @param {any} connection @param {{session:string}} one
 * @returns {Promise<{state:'forgotten',removed:number}|{state:'missing'|'refused'|'failed'|'unreachable'}>} */
export async function forgetOwnerSession(connection,{session}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const forgotten=await manage(connection,`${route(connection,'/owner-sessions')}&session_id=${encodeURIComponent(session)}`,{method:'DELETE'});
  if(forgotten.response.status===404) return {state:isOlder(forgotten.response)?'older':'missing'};
  return forgotten.response.ok&&forgotten.result?.ok===true?{state:'forgotten',removed:Number(forgotten.result.removed)||0}:{state:stepState(forgotten)};
 } catch { return {state:'unreachable'}; }
}

/** The sessions the plugin holds as an Owner's now. @param {any} connection
 * @returns {Promise<{state:'found',sessions:{session:string,person:string,until:number}[]}|{state:'refused'|'failed'|'unreachable'}>} */
export async function readOwnerSessions(connection) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const response=await engineRequest(connection,{listener:'management',path:route(connection,'/owner-sessions')});
  const result=await boundedJson(response);
  if(!response.ok||!Array.isArray(result?.sessions)) return {state:[401,403].includes(response.status)?'refused':'failed'};
  return {state:'found',sessions:result.sessions.map(one=>({session:one.session_id,person:one.person,until:one.until}))};
 } catch { return {state:'unreachable'}; }
}

/** A profile's MCP servers asked to reload from their saved entries (#2253, #1108): the Engine connects a server added
 * or removed only by name on its housekeeping tick, and a session keeps the tools it was built with, so an App added,
 * removed or saved again under its own name (a replaced key) would not reach an open Conversation until the gateway
 * restarts. The plugin reloads the profile once no Run of it is in progress and refreshes its cached sessions, so the
 * Agent's next turn uses the new entry (gtmworks-plugin/servers.py). Returns null when asked, else the state it stopped
 * in. @param {any} connection @param {string} server @returns {Promise<string|null>} */
export async function askServerRestart(connection,server) {
 if(!reachable(connection)) return 'unreachable';
 try {
  const asked=await manage(connection,route(connection,'/server-restarts'),{method:'POST',body:{server}});
  return asked.response.ok&&asked.result?.ok===true?null:stepState(asked);
 } catch { return 'unreachable'; }
}

// The Agents' profiles the Engine holds (#885), as its management listener lists them (GET /api/profiles): each profile
// named as an Agent's own (`ag-<32 hex>`, lib/agent-toolsets.mjs isAgentProfile) and given a name to show, which the
// plugin's tool always gives the profile it makes (set_profile_display_name). Its description is the Engine's About and
// is never copied into gtmworks (#2104): the legacy column keeps the name until it is dropped (#2317). A profile with no
// name shown is one gtmworks made itself and names in its own list already, or is still making.
const madeProfile=/^ag-[0-9a-f]{32}$/;
/** @param {any} connection
 * @returns {Promise<{state:'found',agents:{profile:string,name:string}[]}|{state:'refused'|'unreachable'}>} */
export async function readMadeAgents(connection) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const listed=await manage(connection,'/api/profiles');
  if(!listed.response.ok||!Array.isArray(listed.result?.profiles)) return {state:refusal(listed.response)};
  const agents=listed.result.profiles.flatMap((/** @type {any} */ one)=>{
   const name=typeof one?.display_name==='string'?one.display_name.trim():'';
   if(typeof one?.name!=='string'||!madeProfile.test(one.name)||!name) return [];
   return [{profile:one.name,name:name.slice(0,100)}];
  });
  return {state:'found',agents};
 } catch { return {state:'unreachable'}; }
}

/** What the team tools carried out (#1134), as the plugin kept it on the main Agent's profile (gtmworks-plugin/acts.py):
 * each act's tool, the session it was asked in, the person whose session that was, the Agent it touched and what
 * changed, newest first. Instructions keep only how long they were, never their text. A session's own acts when one is
 * named. With `after` (the last act's `seq`), the acts after it in the order they were kept, oldest first, so a reader
 * behind the newest page reads on. An Engine whose plugin does not answer them (one from before this release) is missing.
 * @param {any} connection @param {{session?:string,limit?:number,after?:number}} [options]
 * @returns {Promise<{state:'found',acts:{seq:number,id:string,tool:string,session:string,person:string,agent_profile:string,agent_name:string,setting:string,old:string|null,new:string|null,old_chars:number|null,new_chars:number|null,at:number}[]}|{state:'missing'|'refused'|'unreachable'|'failed'}>} */
export async function readAgentActs(connection,{session,limit=200,after}={}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const more=[`limit=${Math.max(1,Math.min(Number.isInteger(limit)?limit:200,500))}`,
   typeof session==='string'&&session?`session=${encodeURIComponent(session)}`:'',
   Number.isInteger(after)&&after>=0?`after=${after}`:''].filter(Boolean).join('&');
  const {response,result}=await manage(connection,`${route(connection,'/agent-acts')}&${more}`);
  if(response.status===404) return {state:isOlder(response)?'older':'missing'};
  if(!response.ok||!Array.isArray(result?.acts)) return {state:[401,403].includes(response.status)?'refused':'failed'};
  const text=value=>typeof value==='string'?value:null;
  const acts=result.acts.flatMap((/** @type {any} */ one)=>{
   if(typeof one?.id!=='string'||!one.id||typeof one?.tool!=='string'||typeof one?.session!=='string'
    ||typeof one?.person!=='string'||typeof one?.agent_profile!=='string'||typeof one?.setting!=='string') return [];
   return [{seq:Number.isInteger(one.seq)?one.seq:0,id:one.id,tool:one.tool,session:one.session,person:one.person,agent_profile:one.agent_profile,
    agent_name:typeof one.agent_name==='string'?one.agent_name:'',setting:one.setting,
    old:text(one.old),new:text(one.new),
    old_chars:Number.isInteger(one.old_chars)?one.old_chars:null,new_chars:Number.isInteger(one.new_chars)?one.new_chars:null,
    at:typeof one.at==='number'?one.at:0}];
  });
  return {state:'found',acts};
 } catch { return {state:'unreachable'}; }
}

// A page of 200 acts, each with 40 fields of 300 characters before and after, two bytes a character.
const outwardLimit=16*1024*1024;
const outwardStates=['started','done','failed','refused','unknown','missing'], outwardYes=['message','request','standing','nobody'], outwardPlaces=['chat','team','task','routine'];
/** @typedef {{name:string,after?:string,before?:string,chars?:number,hidden?:boolean}} OutwardField */
/** @typedef {{seq:number,at:number,agent:string,name:string,place:string,placeId:string,board:string,sessions:string[],app:string,tool:string,marked:boolean,message:boolean,target:string,fields:OutwardField[],amount:{name:string,value:string,currency?:string}|null,link:string,state:string,why:string,yes:string}} OutwardAct */
/** What the Company's Agents changed outside through Apps, and what was refused (#5939), as the plugin keeps it in the main
 * profile's own data (gtmworks-plugin/outward.py), newest first: the Agents named alone, by their profiles, in a period by its
 * two moments, below `before`; with how many match, how many there are of these Agents, and where the older ones start. An
 * Engine whose plugin is from before this release keeps none, and says `older`.
 * @param {any} connection @param {{agents?:string[],limit?:number,before?:number|null,since?:string,until?:string}} [options]
 * @returns {Promise<{state:'found',acts:OutwardAct[],count:number,total:number,next:number|null}|{state:'older'|'missing'|'refused'|'unreachable'|'failed'}>} */
export async function readOutwardActs(connection,{agents,limit=50,before,since,until}={}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const asked=new URLSearchParams({limit:String(limit)});
  if(agents) asked.set('agents',agents.join(','));
  if(Number.isInteger(before)) asked.set('before',String(before));
  if(since) asked.set('since',String(Date.parse(since)/1000));
  if(until) asked.set('until',String(Date.parse(until)/1000));
  const {response,result}=await manage(connection,`${route(connection,'/outward-acts')}&${asked}`,{limit:outwardLimit});
  if(response.status===404) return {state:isOlder(response)?'older':'missing'};
  if(!response.ok||!Array.isArray(result?.acts)||!Number.isInteger(result.count)||!Number.isInteger(result.total)) return {state:[401,403].includes(response.status)?'refused':'failed'};
  const text=(/** @type {unknown} */ value)=>typeof value==='string'?value:'';
  const acts=result.acts.flatMap((/** @type {any} */ one)=>{
   if(!Number.isInteger(one?.seq)||typeof one.at!=='number'||!text(one.agent)||!outwardStates.includes(one.state)) return [];
   const fields=(Array.isArray(one.fields)?one.fields:[]).filter((/** @type {any} */ field)=>text(field?.name)).map((/** @type {any} */ field)=>({name:field.name,
    ...(typeof field.after==='string'?{after:field.after}:{}),...(typeof field.before==='string'?{before:field.before}:{}),
    ...(Number.isInteger(field.chars)?{chars:field.chars}:{}),...(field.hidden===true?{hidden:true}:{})}));
   return [{seq:one.seq,at:one.at,agent:one.agent,name:text(one.agent_name),place:outwardPlaces.includes(one.place)?one.place:'',placeId:text(one.place_id),board:text(one.board),
    sessions:(Array.isArray(one.sessions)?one.sessions:[]).filter((/** @type {unknown} */ session)=>typeof session==='string'),
    app:text(one.app),tool:text(one.tool),marked:one.marked===true,message:one.message===true,target:text(one.target),fields,
    amount:text(one.amount?.value)?{name:text(one.amount.name),value:one.amount.value,...(text(one.amount.currency)?{currency:one.amount.currency}:{})}:null,
    link:/^https?:\/\//.test(text(one.link))?one.link:'',state:one.state,why:text(one.why),yes:outwardYes.includes(one.yes)?one.yes:'nobody'}];
  });
  return {state:'found',acts,count:result.count,total:result.total,next:Number.isInteger(result.next)?result.next:null};
 } catch { return {state:'unreachable'}; }
}

/** A Card's Business line changed by a person (#1156, spec #1050): the plugin sets the Card's tenant to the line's slug,
 * or to none for Whole Company, and in the same write leaves one comment in the fixed form, `Line changed: <old> -> <new>,
 * by <person>` under the author `gtmworks` (gtmworks-plugin/lines.py), so corrections are counted with a plain search.
 * Naming the line the Card already has changes nothing and leaves no comment. A Card the board does not hold is missing;
 * an archived one keeps its line.
 * @param {any} connection @param {{card:string,line:string|null,person:string,board?:string}} change
 * @returns {Promise<{state:'changed'|'unchanged',old:string|null,line:string|null}|{state:'missing'|'archived'|'refused'|'failed'|'unreachable'}>} */
export async function changeCardLine(connection,{card,line,person,board='default'}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const changed=await manage(connection,route(connection,'/card-lines'),{method:'POST',body:{card,line,person,board}});
  if(changed.response.status===404&&typeof changed.result?.detail==='string'&&changed.result.detail.startsWith('Card ')) return {state:'missing'};
  if(changed.response.status===409) return {state:'archived'};
  if(!changed.response.ok||changed.result?.ok!==true||typeof changed.result.changed!=='boolean') return {state:stepState(changed)};
  const slug=value=>typeof value==='string'&&value?value:null;
  return {state:changed.result.changed?'changed':'unchanged',old:slug(changed.result.old),line:slug(changed.result.new)};
 } catch { return {state:'unreachable'}; }
}

/** A Card's title or description edited by a person (#2977): the plugin sets the field over the text the person read
 * (`was`) and, in the same write, records the Engine's own `edited` event with the field's name and the person's name,
 * never the text (gtmworks-plugin/edits.py), so the Card window's Activity names who edited it. Exactly one of `title`
 * and `body`. A field changed since it was read is stale; a Card the board does not hold is missing.
 * @param {any} connection @param {{card:string,person:string,was:string,title?:string,body?:string,board?:string}} change
 * @returns {Promise<{state:'edited'|'stale'|'missing'|'invalid'|'refused'|'failed'|'unreachable'}>} */
export async function editCardText(connection,{card,person,was,title,body,board='default'}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const edited=await manage(connection,route(connection,'/card-edits'),{method:'POST',body:{card,person,was,board,...title!==undefined?{title}:{},...body!==undefined?{body}:{}}});
  if(edited.response.status===404&&typeof edited.result?.detail==='string'&&edited.result.detail.startsWith('Card ')) return {state:'missing'};
  if(edited.response.status===409) return {state:'stale'};
  if(edited.response.status===422&&!isOlder(edited.response)) return {state:'invalid'};
  if(!edited.response.ok||edited.result?.ok!==true) return {state:stepState(edited)};
  return {state:'edited'};
 } catch { return {state:'unreachable'}; }
}

/** A removed Business line's own Skill, `line-<slug>`, deleted from the Company's shared space `space` (#1160, spec
 * #1050) through the plugin (gtmworks-plugin/lines.py remove_skill): the Engine's own Skill routes make and rewrite a
 * Skill but delete none. A space without that Skill is absent, so a removal sent again answers the same; a space the
 * Engine does not have is missing.
 * @param {any} connection @param {{space:string,slug:string}} skill
 * @returns {Promise<{state:'removed'|'absent'|'missing'|'refused'|'failed'|'unreachable'}>} */
export async function removeLineSkill(connection,{space,slug}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const at=`${route(connection,'/line-skills')}&space=${encodeURIComponent(space)}&slug=${encodeURIComponent(slug)}`;
  const removed=await manage(connection,at,{method:'DELETE'});
  if(removed.response.status===404&&typeof removed.result?.detail==='string'&&removed.result.detail.startsWith('Profile ')) return {state:'missing'};
  if(!removed.response.ok||removed.result?.ok!==true||typeof removed.result.removed!=='boolean') return {state:stepState(removed)};
  return {state:removed.result.removed?'removed':'absent'};
 } catch { return {state:'unreachable'}; }
}

/** How long before each next ask of a stop's mark (ms), once more each time: a test shortens it. */
export const markAgain={ms:200};

/** A Turn its person stopped, marked as theirs in the Engine's own session (#3194): the pinned Engine closes a Turn stopped
 * before it wrote anything, and one it could not finish (a restart, a session closed under it), with the same bare
 * failed-turn boundary. Asked once a Turn this process stopped has ended: the plugin puts the stop's mark on that
 * boundary when it is the session's newest row (gtmworks-plugin/stops.py), so every later read draws the Turn stopped.
 * `after`: the Engine's row of the message the stopped Turn answered, when known, so only that Turn's closing row is marked.
 * The mark is the one record that a person stopped the Turn, and a write cut on its way is sent again by nothing under it
 * (lib/fetch-retry.mjs), so an ask with no answer, or one the Engine failed, is made again a few times: a repeated ask changes
 * nothing (stops.py). One that could not be made at all is logged, as who stopped is (lib/team-chat-kept.mjs): the page draws
 * the Engine's line with nobody named beside it, and nothing else would say why (#5280).
 * `still`: whether `after` is still known to be the stopped Turn's, asked before each next ask; once it is not, none is made.
 * @param {any} connection @param {{profile:string,session:string,after?:number}} stopped @param {()=>boolean} [still]
 * @returns {Promise<{state:'marked'|'unchanged'}|{state:'missing'|'refused'|'failed'|'unreachable'}>} */
export async function markStop(connection,stopped,still=()=>true) {
 let asked=await askMark(connection,stopped);
 for(let again=1;again<3&&(asked.state==='unreachable'||asked.state==='failed');again++) {
  await new Promise(resolve=>setTimeout(resolve,markAgain.ms*again));
  if(!still()) break;
  asked=await askMark(connection,stopped);
 }
 if(asked.state!=='marked'&&asked.state!=='unchanged') logActionFailure('conversation',new Error(`a stop's mark not kept: ${asked.state}`));
 return asked;
}

/** One ask of it. @param {any} connection @param {{profile:string,session:string,after?:number}} stopped
 * @returns {Promise<{state:'marked'|'unchanged'}|{state:'missing'|'refused'|'failed'|'unreachable'}>} */
async function askMark(connection,{profile,session,after}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const asked=await manage(connection,`/api/plugins/${pluginName}/turn-stops`,{method:'POST',body:{profile,session_id:session,...(Number.isSafeInteger(after)?{after}:{})}});
  if(asked.response.status===404) return {state:isOlder(asked.response)?'older':'missing'};
  if(!asked.response.ok||asked.result?.ok!==true) return {state:stepState(asked)};
  return {state:asked.result.marked===true?'marked':'unchanged'};
 } catch { return {state:'unreachable'}; }
}

/** Every Agent profile's open sessions asked to rebuild their stored system prompt once, on their next turn (#1923):
 * the Engine replays a session's prompt, the auto-loaded Company knowledge in it, on every turn, so an edit of the
 * knowledge reaches an open Conversation only once its prompt is rebuilt. The plugin records the Engine's own profile-wide
 * refresh epoch in each Agent profile (gtmworks-plugin/prompts.py), which every session adopts at its next turn.
 * @param {any} connection
 * @returns {Promise<{state:'refreshed',profiles:string[]}|{state:'missing'|'refused'|'failed'|'unreachable'}>} */
export async function refreshPrompts(connection) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const asked=await manage(connection,route(connection,'/prompt-refreshes'),{method:'POST',body:{}});
  if(asked.response.status===404) return {state:isOlder(asked.response)?'older':'missing'};
  if(!asked.response.ok||asked.result?.ok!==true||!Array.isArray(asked.result.profiles)) return {state:stepState(asked)};
  return {state:'refreshed',profiles:asked.result.profiles.map((/** @type {any} */ one)=>String(one?.profile))};
 } catch { return {state:'unreachable'}; }
}

/** A Plan card Run's grant handed to the plugin (#1384, gtmworks-plugin/plan.py): the session the Run of an Agent a Member
 * mentioned on a Plan card works in, and the grant its three tools carry to gtmworks for that board and that card. Only
 * a session the plugin holds a grant for is offered the tools' work; any other session's call is refused. The grant is
 * given again for the same session in place of the last.
 * @param {any} connection @param {{session:string,grant:string,board:string,card:string,mention:string}} grant
 * @returns {Promise<{state:'granted'}|{state:'refused'|'failed'|'unreachable'}>} */
export async function grantPlanRun(connection,{session,grant,board,card,mention}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const granted=await manage(connection,route(connection,'/plan-grants'),{method:'POST',body:{session_id:session,grant,board,card,mention}});
  return granted.response.ok&&granted.result?.ok===true?{state:'granted'}:{state:stepState(granted)};
 } catch { return {state:'unreachable'}; }
}

/** A Plan card Run's grant taken back from the plugin once its Run ended (#1384): its tools are refused from then on in
 * that session, as gtmworks refuses the grant itself. A session the plugin holds no grant for is ended too.
 * @param {any} connection @param {{session:string}} run
 * @returns {Promise<{state:'ended'}|{state:'refused'|'failed'|'unreachable'}>} */
export async function endPlanRun(connection,{session}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const ended=await manage(connection,`${route(connection,'/plan-grants')}&session_id=${encodeURIComponent(session)}`,{method:'DELETE'});
  return ended.response.ok&&ended.result?.ok===true?{state:'ended'}:{state:stepState(ended)};
 } catch { return {state:'unreachable'}; }
}

/** An Agent's profile given a new name to show (#1569) through the plugin (gtmworks-plugin/names.py), which calls Hermes's
 * own set_profile_display_name: the profile's id, which gtmworks maps the Agent by, is never changed. The plugin checks the
 * name as its make tool does: `invalid` (empty, too long, or like a secret), `missing` (no such profile); whether another
 * Agent of the Company has it is the database's to say. Answers the name the profile showed before, null when it showed none.
 * @param {any} connection @param {{profile:string,name:string}} change
 * @returns {Promise<{state:'renamed',old:string|null,name:string}|{state:'invalid'|'missing'|'refused'|'failed'|'unreachable'}>} */
export async function renameAgentProfile(connection,change) {
 return nameThrough(connection,'/agent-names',change);
}

/** A profile that shows no name given one (#2391), as the install's pass over Agents names a profile gtmworks made without
 * one; a profile that shows a name keeps it. Its own route, so an Engine whose plugin predates it answers 404 and no
 * unconditional rename is ever mistaken for this one. Answers as a rename does.
 * @param {any} connection @param {{profile:string,name:string}} change
 * @returns {Promise<{state:'renamed',old:string|null,name:string}|{state:'invalid'|'missing'|'refused'|'failed'|'unreachable'}>} */
export async function nameUnnamedAgentProfile(connection,change) {
 return nameThrough(connection,'/agent-names/if-empty',change);
}

/** @param {any} connection @param {string} path @param {{profile:string,name:string}} change */
async function nameThrough(connection,path,{profile,name}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const renamed=await manage(connection,route(connection,path),{method:'POST',body:{target:profile,name}});
  const code=renamed.result?.detail?.code;
  if(renamed.response.status===422&&typeof code==='string') return {state:'invalid'};
  if(renamed.response.status===404&&code==='missing') return {state:'missing'};
  if(!renamed.response.ok||renamed.result?.ok!==true||typeof renamed.result.name!=='string') return {state:stepState(renamed)};
  return {state:'renamed',old:typeof renamed.result.old==='string'?renamed.result.old:null,name:renamed.result.name};
 } catch { return {state:'unreachable'}; }
}
