import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { apps, appByKey, appConfig, appKey, appState, customApp, oauthConfig, offeredApp, tokenKeyName } from '../app-catalogue.mjs';
import { sandboxServer, sandboxCommandOf, sandboxKeyNameOf, sandboxKeyRefsOf, sandboxKeyRowsOk, sandboxSecretName, sandboxSecretOf } from '../sandbox-command.mjs';
import { EngineFailure, engineRequest, managementAddress } from './transport.mjs';
import { oneAtATime } from '../one-at-a-time.mjs';
import { keepCatalogue, keptCatalogue } from '../settings-part-kept.mjs';
import { askServerRestart } from './plugin.mjs';
import { pluginKnows } from './older-plugin.mjs';
import { leaveSignIn, unsignedApps } from './app-sign-ins.mjs';
import { agentName, manage, query, reachable, refusal, stepState } from './wire.mjs';

// The apps a Company's Agents use (#30, #458) are servers in the Company's profile or in one Agent's own profile, on for
// every Run of that profile or off. Hermes signs in to an OAuth app with its own flow; the vendor sends the person back to
// gtmworks (the redirect_uri written for the server), which hands the answer on to Hermes. Only states, the vendor's
// https sign-in link, a tested server's tool names and the Engine's own short reason a test failed leave the driver to be
// shown: never a token, a tool's description or schema, or Hermes's own page. Hermes's error text for a sign-in it could
// not start leaves only as `detail`, bounded, for the one log line its caller writes (#914).
const flowId=/^[\w-]{8,128}$/;
const companyScope=connection=>agentName.test(connection.profile)&&connection.profile!=='default';
const serverPath=(connection,key,step='')=>`/api/mcp/servers/${encodeURIComponent(key)}${step}${query(connection.profile)}`;

// A command server's keys (#1021, ADR 0061) live in the profile's own .env under a name gtmworks derives; the server entry
// holds only the `${…}` reference and the Engine renders it from that profile's value when it starts the server. Values are
// written straight into the Engine and never read back; each is base64 so a value with a line break or a non-ASCII
// character reaches the server unchanged (the Engine's .env route strips them otherwise, #1037).
/** @param {any} connection @param {string} key @param {string} token @param {{name:string,value:string}[]} keys */
async function writeCommandKeys(connection,key,token,keys) {
 for(const one of keys) {
  try {
   const saved=await manage(connection,`/api/env${query(connection.profile)}`,{method:'PUT',body:{key:sandboxSecretName(key,one.name,token),value:Buffer.from(one.value,'utf8').toString('base64')}});
   if(!saved.response.ok||saved.result?.ok!==true) return stepState(saved);
  } catch { return 'unreachable'; }
 }
 return null;
}
// The names one command server's keys are saved under, from the profile's own env rows (names only, never a value): its
// exact prefix, a generation and a key name tell them from every other name, another server whose name begins alike
// included; a leftover from an add that did not finish is one of them (#1037).
/** @param {any} connection @param {string} key @returns {Promise<string[]|string>} */
async function commandKeyNames(connection,key) {
 if(!appKey.test(key)) return 'failed';
 const held=await envNames(connection);
 return typeof held==='string'?held:held.filter(name=>sandboxSecretOf(key,name));
}
/** Every name the profile's .env holds, never a value. @param {any} connection @returns {Promise<string[]|string>} */
async function envNames(connection) {
 try {
  const read=await manage(connection,`/api/env${query(connection.profile)}`);
  if(!read.response.ok) return stepState(read);
  if(!read.result||typeof read.result!=='object'||Array.isArray(read.result)) return 'failed';
  return Object.keys(read.result);
 } catch { return 'unreachable'; }
}
// The names a server's token is kept under in the profile's own .env (#2850). Hermes's add route saves a token server's
// bearer token as MCP_<NAME>_API_KEY (v0.23.0 hermes_cli/mcp_config.py _save_bearer_auth_token, _env_key_for_server) and
// writes the entry's Authorization header as a reference to it, but its remove route deletes only the entry: the token
// would stay on the Engine's disk. The entry's own references name it, and the name Hermes derives covers an entry already
// gone; only names the profile holds are returned, never a value.
// Only a name of Hermes's bearer form: a catalogue App's header may read a key the Company's other tools read too.
const bearerName=/^MCP_[A-Z0-9_]+_API_KEY$/;
/** @param {unknown} entry @returns {string[]} */
const headerReferences=entry=>{
 const headers=entry&&typeof entry==='object'&&!Array.isArray(entry)?/** @type {any} */(entry).headers:null;
 if(!headers||typeof headers!=='object'||Array.isArray(headers)) return [];
 return Object.values(headers).flatMap(value=>typeof value==='string'?[...value.matchAll(/\$\{([A-Z_][A-Z0-9_]{0,127})\}/g)].map(found=>found[1]):[]);
};
// The client a catalogue App signs in with when it is the Company's own (Asana): Hermes writes its secret to the profile's
// .env as the App is installed and names it from the entry's oauth block (hermes_cli/mcp_catalog.py). Its remove route
// leaves it there, as it leaves a token.
/** @param {unknown} entry @returns {string[]} */
const clientReferences=entry=>{
 const oauth=entry&&typeof entry==='object'&&!Array.isArray(entry)?/** @type {any} */(entry).oauth:null;
 return oauth&&typeof oauth==='object'?[oauth.client_id,oauth.client_secret].flatMap(value=>typeof value==='string'?[...value.matchAll(/\$\{([A-Z_][A-Z0-9_]{0,127})\}/g)].map(found=>found[1]):[]):[];
};
/** The env names one server's token is saved under, of the names a profile holds; a name another server of the profile
 * still reads stays (#2908 review). @param {string} key @param {unknown} entry @param {string[]} held @param {Record<string,unknown>} servers */
const tokenKeyNames=(key,entry,held,servers)=>{
 const wanted=new Set([...headerReferences(entry),tokenKeyName(key)]);
 const read=new Set(Object.entries(servers).filter(([other])=>other!==key).flatMap(([,other])=>headerReferences(other)));
 return held.filter(name=>wanted.has(name)&&bearerName.test(name)&&!read.has(name));
};
// A token server's entry put back as it was, after a step that removed it failed (#2908 review): v0.23.0 cannot add a
// token server without its token, so the Engine's own whole-map route writes the old entry, whose header still reads the
// token kept under the same .env name. Read again right before the replace, so another server added meanwhile is carried.
/** @param {any} connection @param {string} key @param {Record<string,unknown>} entry */
async function putServerBack(connection,key,entry) {
 try {
  const config=await manage(connection,`/api/config${query(connection.profile)}&include_defaults=false`);
  if(!config.response.ok) return;
  const servers=config.result?.mcp_servers&&typeof config.result.mcp_servers==='object'?config.result.mcp_servers:{};
  if(Object.hasOwn(servers,key)) return;
  await manage(connection,`/api/mcp/servers${query(connection.profile)}`,{method:'PUT',body:{servers:{...servers,[key]:entry},profile:connection.profile}});
 } catch {}
}
/** @param {any} connection @param {string[]} names */
async function removeCommandKeys(connection,names) {
 for(const name of names) {
  try {
   const removed=await manage(connection,`/api/env${query(connection.profile)}`,{method:'DELETE',body:{key:name}});
   if(!removed.response.ok&&removed.response.status!==404) return stepState(removed);
  } catch { return 'unreachable'; }
 }
 return null;
}
// A Test stages a server under a key of its own (`_probe_<8 hex>`, lib/company-servers.mjs) and removes it again before
// any turn can use it: asking a reload for it would connect and disconnect a server every Test. Every other write asks
// the plugin to reload the profile (#2253).
const staged=key=>/_probe_[a-f0-9]{8}$/.test(key);
const reloadServer=(connection,key)=>staged(key)?Promise.resolve(null):askServerRestart(connection,key);
// An add or removal is the outcome gtmworks reports; the reload is a nudge the Engine's own housekeeping repeats, so a
// refused ask never turns a committed write into a failure whose caller skips its Activity line (#2253).
const reloadQuietly=async(connection,key)=>{ if(!staged(key)) await askServerRestart(connection,key).catch(()=>null); };
// A command server's save and its Remove change one entry and its keys over several Engine calls, and a failed save rolls
// back what it did: two of them for one server in one profile run one after the other, so a rollback never undoes the
// other's work (#1037).
const commandServerWrites=oneAtATime();
/** @param {any} connection @param {string} key */
const commandServerLock=(connection,key)=>JSON.stringify([String(connection?.address??''),String(connection?.profile??''),key]);
// One app's own test (#770), as its card reads it (#1025): connected when its server answers, waiting when the Engine holds
// no token for it yet (#1362), attention when the server answered and refused, unchecked when the Engine gave no answer or no verdict — a refused key, its own failure, an empty
// or unreadable answer, or a call that never reached it — so a working app is never painted as needing a new sign-in. A
// refusal keeps the Engine's own short reason, redacted there, so the attention view can say why (#947).
/** @param {any} connection @param {string} key @returns {Promise<{state:'connected'|'waiting'|'attention'|'unchecked',reason?:string}>} */
export async function testApp(connection,key) {
 const tested=await testServer(connection,key,{listed:true});
 const state=/** @type {'connected'|'waiting'|'attention'|'unchecked'} */ (appState(true,tested.state));
 return {state,...(state==='attention'&&tested.reason?{reason:tested.reason}:{})};
}
// The Engine's own reason a server did not answer, as it returns it: Hermes redacts the secrets from that text itself, and
// only this string is passed on, never the request, so a token or a header value cannot reach the browser (#947). It is
// one short line for the card, cut between words; a first word longer than the card is dropped whole, never cut to a
// prefix, which could be part of a token the caller still has to take out (#947).
// A reason that tells the person to run a command line is never passed on (#1362): nobody in gtmworks has the Engine's
// terminal, and gtmworks's own line for the state stands in its place. Nor is a vendor's raw JSON body (#4621): the words
// before it stay.
const reasonLimit=200;
const commandLine=/`hermes\s[^`]*`|\bhermes\s+(?:mcp|auth|login|setup|config|gateway|profile|model)\b/i;
const rawBody=/[\s:]*(?:\{\s*["}]|\[\s*[{"\]])[\s\S]*$/;
const reasonOf=(result,redact=text=>text)=>{
 const words=(typeof result?.error==='string'?redact(result.error):'').replace(rawBody,'').replace(/\s+/g,' ').trim();
 if(!words||commandLine.test(words)) return null;
 if(words.length<=reasonLimit) return words;
 return words.slice(0,reasonLimit).replace(/\s*\S*$/,'').trim()||null;
};
// Whether a command server stores keys in its entry's env, read from the saved config: a later test without the values
// has no way to redact a reason that echoes one, so its reason is left out (#1037).
/** @param {any} connection @param {string} key @returns {Promise<boolean>} */
async function storesCommandKeys(connection,key) {
 try {
  const config=await manage(connection,`/api/config${query(connection.profile)}&include_defaults=false`);
  if(!config.response.ok) return true;
  const entry=config.result?.mcp_servers?.[key];
  return Boolean(entry&&typeof entry==='object'&&!Array.isArray(entry)&&entry.env&&typeof entry.env==='object'&&Object.keys(entry.env).length>0);
 } catch { return true; }
}
// Whether an OAuth server was never signed in to (#1362). The pinned release says so only in the words of its test: with
// the probe done and no token on disk, "OAuth authentication required — no token found." (hermes_cli/web_routers/mcp.py,
// test_mcp_server); with the probe refused before it started, "…non-interactive environment and no cached tokens found…"
// (tools/mcp_oauth.py, build_oauth_auth). Neither its server summary nor its catalogue carries a token's presence, so the
// words are matched, as the last resort the ticket allows. Since #4621 gtmworks's plugin says it (app-sign-ins.mjs
// unsignedApps); the words are what is left for an earlier plugin, and for a test that itself tried to register the App
// and was refused, which only one with no sign-in does.
const noToken=/\bno token found\b|\bno cached tokens found\b/i;
// The Engine probes every server it tests on one event loop of its own, and one probe ending cancels another under way,
// so a working app tested beside a failing one gave no verdict (#1363). Its tests are therefore asked one after another,
// across all its profiles and whichever tab or person asked, in the order they came; the screens still ask each app as
// its own request, and another Company's Engine (ADR 0018) does not wait. Only the test's own call waits its turn: its
// bound (`answer`) starts when it is sent, so a waiting test is never failed for waiting.
// The Engine bounds its own probe at the server's connect_timeout (30 s unless set) plus 10 s (v0.23.0
// `_probe_single_server`), longer than a caller waits, and a call given up on does not stop the probe. A test that
// reached the Engine and got no answer therefore keeps its turn for that whole bound (`probe`) from when it failed,
// while its caller is answered at once: the probe began before then, after a wait for the listener this cannot see, so
// it has ended by that time. A call that never reached the Engine gives its turn up at once.
export const appTestTimes={answer:10_000,probe:40_000};
const engineTests=oneAtATime();
// An App whose server hangs is asked for one Agent, not for each in turn: every such test holds the others for its whole
// bound, so one App out of reach that five Agents have kept every App of the Company unchecked for four minutes (measured on
// the pinned release). Once one test of it got no answer, the lists' other tests of that App, waiting or asked while its
// turn is kept, are given the same no answer at once. A person's own press on it (`listed` absent) still waits its turn.
/** @type {Map<string,{failed:unknown,waiting:Set<(error:unknown)=>void>}>} */
const appsAsked=new Map();
/** @param {any} connection @param {string} key @param {boolean} listed */
const askTest=(connection,key,listed)=>new Promise((answer,fail)=>{
 const name=JSON.stringify([managementAddress(connection),key]);
 const app=appsAsked.get(name)??{failed:null,waiting:new Set()}; appsAsked.set(name,app);
 if(listed&&app.failed) { fail(app.failed); return; }
 if(listed) app.waiting.add(fail);
 void engineTests(managementAddress(connection),async()=>{
  // Answered while it waited.
  if(listed&&!app.waiting.delete(fail)) return;
  // Apart from the listener's places and health (#3266): the test is held to one at a time here, and its time is the app's.
  try { answer(await manage(connection,serverPath(connection,key,'/test'),{method:'POST',timeout:appTestTimes.answer,apart:true})); }
  catch(error) {
   fail(error);
   if(error instanceof EngineFailure&&error.sent) {
    app.failed=error; for(const other of app.waiting) other(error); app.waiting.clear();
    await sleep(appTestTimes.probe);
    app.failed=null;
   }
  }
  if(!app.waiting.size&&appsAsked.get(name)===app) appsAsked.delete(name);
 });
});
// One server's tools as the Engine lists them: names only, never its descriptions or a schema (#458's Test); when the
// Engine says the server did not answer, its own reason goes with the attention state (#947), and when it holds no token
// for the server yet, the server waits for its first sign-in (#1362).
// One nobody has signed in to is not tested at all (#4621). The pinned release's test of it begins a sign-in of its own,
// which takes the place of the one a person has open at the vendor, so their answer is refused; and after a first try that
// failed, its words are those of a sign-in that stopped working. A staged server is not asked about: its test tells of it.
/** @param {any} connection @param {string} key @param {{secrets?:string[],listed?:boolean}} [options] @returns {Promise<{state:'connected'|'waiting'|'attention'|'refused'|'failed'|'unreachable',tools:string[]|null,reason?:string}>} */
export async function testServer(connection,key,{secrets=[],listed=false}={}) {
 if(typeof key!=='string'||!appKey.test(key)||key==='own') return {state:'failed',tools:null};
 if(!reachable(connection)) return {state:'unreachable',tools:null};
 // A reason is redacted before it is cut, so a long value with spaces cannot leave a prefix of itself (#1037).
 // The longest value goes first, so a shorter one it contains never leaves the rest of it behind (#1037).
 const longestFirst=secrets.filter(value=>typeof value==='string'&&value).sort((a,b)=>b.length-a.length);
 const redact=text=>longestFirst.reduce((said,value)=>said.split(value).join('[redacted]'),text);
 try {
  if(!staged(key)&&(await unsignedApps(connection))?.includes(key)) return {state:'waiting',tools:[]};
  const tested=/** @type {{response:Response,result:any}} */ (await askTest(connection,key,listed));
  if([401,403].includes(tested.response.status)) return {state:'refused',tools:null};
  if(!tested.response.ok) return {state:stepState(tested),tools:null};
  // Only an explicit refusal is the server's: an empty or unreadable answer gave no verdict, so it is the Engine's failure.
  if(tested.result?.ok===false) {
   if(typeof tested.result.error==='string'&&(noToken.test(tested.result.error)||refusedRegistration.test(tested.result.error))) return {state:'waiting',tools:[]};
   const reason=reasonOf(tested.result,redact);
   // A keyed server tested without its values could name one in the reason; the state stays, the words do not.
   if(reason&&!secrets.length&&await storesCommandKeys(connection,key)) return {state:'attention',tools:[]};
   return {state:'attention',tools:[],...(reason?{reason}:{})};
  }
  if(tested.result?.ok!==true) return {state:'failed',tools:null};
  const tools=Array.isArray(tested.result.tools)?tested.result.tools.flatMap(tool=>{
   const name=typeof tool==='string'?tool:tool?.name;
   return typeof name==='string'&&name.length<=128?[name]:[];
  }).slice(0,500):[];
  return {state:'connected',tools};
 } catch { return {state:'unreachable',tools:null}; }
}
const noApps=state=>({state,apps:null});
// Whether a profile has a catalogue entry's server and has it on, as the Engine's catalogue says it for that profile
// (v0.23.0 hermes_cli/mcp_catalog.py is_installed: the name is in the profile's mcp_servers; is_enabled: its block is not
// empty and tools/mcp_tool_common.py mcp_server_enabled reads its `enabled` as on: absent, null or a word it does not
// know is on, a bool or a number is itself, true/1/yes/on and false/0/no/off in any case are words). The mcp_servers
// read is the profile's saved settings, which the catalogue's own read takes them from (mcp_config._get_mcp_servers); no
// managed or default setting holds a server.
/** @param {Record<string,unknown>} servers @param {unknown} name */
function catalogueState(servers,name) {
 const installed=typeof name==='string'&&Object.hasOwn(servers,name);
 const server=installed?servers[/** @type {string} */(name)]:null;
 if(!server||typeof server!=='object'||Array.isArray(server)||!Object.keys(server).length) return {installed,enabled:false};
 const value=/** @type {Record<string,unknown>} */(server).enabled;
 if(typeof value==='boolean'||typeof value==='number') return {installed,enabled:Boolean(value)};
 const word=typeof value==='string'?value.trim().toLowerCase():'';
 return {installed,enabled:!['false','0','no','off'].includes(word)};
}
// The registry's apps the Engine offers, each with its state, plus every server in the profile that the registry does not
// name (an Owner's own tool) and the card that adds one; an app the Engine does not offer is not listed. 'installed' tells
// an app turned off in the profile (#204: "Turned off for it") from one never added there. A catalogue entry's declared
// fields come from the Engine's own catalogue and hold names and prompts only, never a value.
// `catalogOf` names another profile of the same Engine whose catalogue is read instead of this one's (#2478): a catalogue is
// the same list for every profile but for whether the profile has each entry's server and has it on, which is this
// profile's own saved settings, read here either way (catalogueState). A Company's apps read one catalogue for all its
// Agents so: each is about 57 KB and the Engine's own work in its one Python process, 2.4 s for 18 Agents. A list read
// without tests takes the catalogue kept from an earlier read, while one is (keptCatalogue), and asks only for the settings.
/** @param {any} connection @param {{test?:boolean,catalogOf?:string}} [options] */
export async function readApps(connection,{test=true,catalogOf}={}) {
 if(!companyScope(connection)) return noApps('failed');
 if(!reachable(connection)) return noApps('unreachable');
 try {
  const catalogue=typeof catalogOf==='string'&&catalogOf&&catalogOf!==connection.profile?{...connection,profile:catalogOf}:connection;
  const kept=test?null:keptCatalogue(connection.address); const readAt=Date.now();
  const [listed,config]=await Promise.all([kept?null:manage(catalogue,`/api/mcp/catalog${query(catalogue.profile)}`),manage(connection,`/api/config${query(connection.profile)}&include_defaults=false`)]);
  for(const read of [listed,config]) if(read&&!read.response.ok) return noApps(refusal(read.response));
  const shared=kept!==null||catalogue!==connection;
  // Every App's state and the profile's own servers come from these settings, the main profile's included (#3111), so an
  // unreadable body is a failed read, never one with none on and its own servers missing.
  if(!config.result||typeof config.result!=='object'||Array.isArray(config.result)) return noApps('failed');
  const servers=config.result?.mcp_servers&&typeof config.result.mcp_servers==='object'?config.result.mcp_servers:{};
  let listedEntries=kept??listed?.result?.entries;
  if(!kept&&Array.isArray(listedEntries)) keepCatalogue(connection.address,listedEntries,readAt);
  // A `${NAME}` in a server's `enabled` is expanded by the Engine's load_config before its catalogue reads it, from values
  // this read never sees: such a profile's catalogue is read as its own.
  const ownRead=shared&&Object.values(servers).some(server=>typeof server?.enabled==='string'&&server.enabled.includes('${'));
  if(ownRead) {
   const own=await manage(connection,`/api/mcp/catalog${query(connection.profile)}`);
   if(!own.response.ok) return noApps(refusal(own.response));
   listedEntries=own.result?.entries;
  }
  if(!Array.isArray(listedEntries)) return noApps('failed');
  const entries=shared&&!ownRead?listedEntries.map(one=>one&&typeof one==='object'?{...one,...catalogueState(servers,one.name)}:one):listedEntries;
  const offered=apps.flatMap(entry=>{
   // A preset's card is the form until a server of its name is in the profile; that server is then its card (below).
   if(entry.source==='own') return entry.preset&&Object.hasOwn(servers,entry.key)?[]:[{entry,installed:false,on:false,fields:null}];
   if(entry.source==='remote') { const server=servers[entry.key]; return [{entry,installed:Boolean(server),on:Boolean(server)&&server.enabled!==false,fields:null}]; }
   const found=entries.find(one=>one?.name===entry.key);
   if(!found) return [];
   const installed=found.installed===true;
   const fields=Array.isArray(found.required_env)?found.required_env.flatMap(field=>typeof field?.name==='string'?[{name:field.name,prompt:typeof field.prompt==='string'?field.prompt:'',required:field.required!==false}]:[]):[];
   return [{entry,installed,on:installed&&found.enabled===true,fields:fields.length?fields:null}];
  });
  const knownKeys=new Set(apps.filter(entry=>!entry.preset).map(entry=>entry.key));
  const custom=Object.keys(servers).filter(key=>!knownKeys.has(key)&&appKey.test(key)).sort().map(key=>{
   const server=servers[key];
   // A command server gtmworks wrote runs in the work sandbox (#459); its card shows the command as the Owner typed it,
   // and the names of its keys, never a value (#1021).
   const command=sandboxCommandOf(server);
   if(command) return {entry:{...customApp(key,{command:true}),auth:'command',command:command.command,args:command.args,...(command.keys?{keys:command.keys}:{}),...(command.files?{files:command.files}:{})},installed:true,on:server?.enabled!==false,fields:null};
   const auth=server?.auth==='oauth'?'oauth':server?.headers&&typeof server.headers==='object'&&Object.keys(server.headers).some(name=>name.toLowerCase()==='authorization')?'header':'none';
   return {entry:{...customApp(key),auth,...(typeof server?.url==='string'?{url:server.url}:{})},installed:true,on:server?.enabled!==false,fields:null};
  });
  return {state:'found',apps:await Promise.all([...offered,...custom].map(async({entry,installed,on,fields})=>({key:entry.key,name:entry.name,mark:entry.mark,category:entry.category,source:entry.source,
   ...(entry.url?{url:entry.url}:{}),...(entry.command?{command:entry.command,args:entry.args,...(entry.keys?{keys:entry.keys}:{}),...(entry.files?{files:entry.files}:{})}:{}),...(entry.preset?{preset:entry.preset}:{}),...(entry.docs?{docs:entry.docs}:{}),...(entry.auth?{auth:entry.auth}:{}),...(entry.care?{care:entry.care}:{}),...(fields?{fields}:{}),installed,
   // Without `test` (#770) an app that is on reads `checking`: its own test is its own request (testApp), so one slow app
   // never holds the list.
   state:!test&&on?'checking':on?(await testApp(connection,entry.key)).state:'off'})))};
 } catch { return noApps('unreachable'); }
}
const noFlow=state=>({state,flow:null,url:null});
// A sign-in Hermes could not start (#914): the vendor's refusal, as Hermes reports it. `reason` names what gtmworks knows:
// `redirect`, a vendor that registers Apps but not with the way back it was given (#4621), `registration`, one that refuses
// OAuth dynamic client registration (Meta's Ads MCP), `silent`, one that could not be reached or gave no page in the time it
// had, and `other`, any other answer of the vendor's; `detail` is Hermes's text. Only an explicit refusal is one: a 4xx answer
// to the registration, the OAuth error for refused client metadata, or the vendor saying registration is not available. Of a
// vendor that answers 403, or names no address to register at (Asana's document has none), Hermes gives words of its own
// in place of the vendor's (tools/mcp_oauth.py humanize_oauth_registration_error, tools/mcp_oauth_manager.py
// _maybe_reject_fabricated_registration); of one that answered and asked for no sign-in, that no token was obtained (#4791),
// and no later press changes that. What names nothing of the vendor's, as the bare "CancelledError" of a connection the
// Engine ended itself, is the Engine's own fault.
// Too many registrations (429) and one it timed out on (408) are no refusal of the App: the same press works later.
const refusedRegistration=/registration failed:\s*4(?!08|29)\d\d|invalid_client_metadata|registration is not (available|allowed|supported)|does not support automatic client registration|only allows pre-approved OAuth clients|no OAuth token was obtained/i;
const gaveNoAnswer=/^timed out waiting for mcp authorization url|timed out after|connection attempts failed|connection (?:refused|reset|error)|name or service not known|name resolution|connect(?:ion)?timeout|readtimeout/i;
// The vendor's own document failed, and Hermes then asked a registration address it guessed, whose 404 refuses nothing.
const unreadDocument=/^could not read authorization-server metadata/i;
const vendorAnswered=/\bregist(?:er|ration)\b|authorization[- ]server|protected resource|\b[45]\d\d\b|access.denied|\binvalid_|did not include state/i;
const refusedWayBack=/\binvalid_redirect_uri\b|registration failed:\s*4\d\d[\s\S]*\bredirect(?:ion)?[ _-]?ur[il]/i;
// Hermes's words, bounded so a runaway answer stays small, are cut only between words, so no part of a secret-shaped
// value is left for the log to miss; the log line redacts them whole before its own, shorter bound.
const detailLimit=8000;
const bounded=text=>text.length<=detailLimit?text:text.slice(0,detailLimit).replace(/\S*$/,'');
/** @param {string} text */
const vendorRefused=text=>({state:'vendorRefused',reason:unreadDocument.test(text)?'other':refusedWayBack.test(text)?'redirect':refusedRegistration.test(text)?'registration':gaveNoAnswer.test(text)?'silent':'other',detail:bounded(text),flow:null,url:null});
// Hermes's error text from a start's answer: a flow that ended in error, or a refusal's `detail`.
const errorText=result=>{ const text=result?.status==='error'?result.error:result?.detail; return typeof text==='string'&&text.trim()?text.trim():null; };
const wayBack=redirectUri=>{ try { const url=new URL(redirectUri); return ['http:','https:'].includes(url.protocol)?url.href:null; } catch { return null; } };
// A server written by the version before #458 carries a tool whitelist. The Engine's config write deep-merges and cannot
// delete a key, so its whole-map replace is used for this one profile: every other server stays as it was, and the server
// loses only its `tools` filter. Returns null when there was nothing to clear, else the state it stopped in.
/** @param {any} connection @param {string} key */
async function clearToolFilter(connection,key) {
 try {
  // Read again right before the whole-map replace: another server may have been added since this step began, and the
  // replace must carry it unchanged.
  const config=await manage(connection,`/api/config${query(connection.profile)}&include_defaults=false`);
  if(!config.response.ok) return stepState(config);
  const servers=config.result?.mcp_servers&&typeof config.result.mcp_servers==='object'?config.result.mcp_servers:{};
  if(!Object.hasOwn(servers,key)) return null;
  const server=servers[key];
  if(!server||typeof server!=='object'||!('tools' in server)) return null;
  const cleaned={...servers,[key]:Object.fromEntries(Object.entries(server).filter(([name])=>name!=='tools'))};
  const replaced=await manage(connection,`/api/mcp/servers${query(connection.profile)}`,{method:'PUT',body:{servers:cleaned,profile:connection.profile}});
  return replaced.response.ok&&replaced.result?.ok===true?null:stepState(replaced);
 } catch { return 'unreachable'; }
}
// Before a sign-in or a turn-on the server is installed when it is not there, any old tool filter is cleared, and the way
// back to gtmworks (OAuth only) is written. A catalogue entry is installed off and turned on only in the config write, so
// a sign-in left on disk by an earlier connect never gives a Run every tool meanwhile. A remote entry is added through the
// Engine's own server route, with its address, sign-in kind and, for a token, the token itself. Returns null when ready,
// else the state it stopped in.
/** @param {any} connection @param {string} key @param {string|null} redirectUri
 *  @param {{fields?:Record<string,string>,token?:string,client?:import('../app-catalogue.mjs').OAuthClient|null}} [given] */
export async function prepareApp(connection,key,redirectUri,{fields={},token,client=null}={}) {
 const entry=appByKey(key); const back=redirectUri===null?null:wayBack(redirectUri);
 if(!entry||entry.source==='own'||!companyScope(connection)||(entry.auth==='oauth'&&!back)) return 'failed';
 if(entry.source==='remote') return prepareServer(connection,{key,url:entry.url,auth:entry.auth,token,redirectUri:back,client});
 if(!reachable(connection)) return 'unreachable';
 const scope=query(connection.profile);
 try {
  let installing=false;
  if(entry.source==='engine') {
   const listed=await manage(connection,`/api/mcp/catalog${scope}`);
   if(!listed.response.ok) return stepState(listed);
   const found=Array.isArray(listed.result?.entries)?listed.result.entries.find(one=>one?.name===key):undefined;
   if(!found) return 'failed';
   // Fields given for an installed entry are new values (a rotated secret, a corrected address): v0.23.0 writes them only
   // at install, so the entry is removed and installed again with them; its sign-in stays on disk.
   const replacing=found.installed===true&&Object.keys(fields).length>0;
   if(replacing) {
    const removed=await manage(connection,serverPath(connection,key),{method:'DELETE'});
    if(!removed.response.ok&&removed.response.status!==404) return stepState(removed);
   }
   installing=found.installed!==true||replacing;
   if(installing) {
    const installed=await manage(connection,`/api/mcp/catalog/install${scope}`,{method:'POST',body:{name:key,env:fields,enable:false,profile:connection.profile}});
    if(!installed.response.ok||installed.result?.ok!==true||installed.result.background!==false) return stepState(installed);
   }
  }
  const cleared=await clearToolFilter(connection,key);
  if(cleared) return cleared;
  const written=await manage(connection,`/api/config${scope}`,{method:'PUT',body:{config:appConfig(entry,back,client)}});
  if(written.response.ok&&written.result?.ok===true) {
   // An App added, turned on or installed again reaches the Agent's open Conversations on their next turn: the plugin
   // reloads the profile's MCP servers and refreshes its cached sessions (#2253).
   await reloadQuietly(connection,key);
   return null;
  }
  if(installing) await manage(connection,serverPath(connection,key),{method:'DELETE'}).catch(()=>{});
  return stepState(written);
 } catch { return 'unreachable'; }
}
// The same steps for a server the Owner adds by address (#458): it is created through the Engine's own server route when
// the profile lacks it, any old filter is cleared, and the server is turned on with the way back for OAuth. No command
// server is ever created here: a URL is required.
/** @param {any} connection @param {{key:string,url:string,auth?:string,token?:string,redirectUri:string|null,client?:import('../app-catalogue.mjs').OAuthClient|null}} server */
export async function prepareServer(connection,{key,url,auth='none',token,redirectUri,client=null}) {
 const back=redirectUri===null?null:wayBack(redirectUri);
 if(typeof key!=='string'||!appKey.test(key)||key==='own'||typeof url!=='string'||!['none','header','oauth'].includes(auth)||(auth==='oauth'&&!back)||(auth==='header'&&typeof token!=='string')) return 'failed';
 if(!companyScope(connection)) return 'failed';
 if(!reachable(connection)) return 'unreachable';
 const scope=query(connection.profile);
 try {
  const config=await manage(connection,`/api/config${scope}&include_defaults=false`);
  if(!config.response.ok) return stepState(config);
  const servers=config.result?.mcp_servers&&typeof config.result.mcp_servers==='object'?config.result.mcp_servers:{};
  const present=Object.hasOwn(servers,key);
  const current=present&&servers[key]&&typeof servers[key]==='object'?servers[key]:null;
  // v0.23.0 has no route that updates a server, so a new address, a different sign-in kind or a pasted token removes the
  // server and adds it again. The same OAuth server with the same address keeps its sign-in.
  const changed=present&&(current?.url!==url||(current?.auth||'none')!==auth||(auth==='header'&&typeof token==='string'));
  if(changed) {
   const removed=await manage(connection,serverPath(connection,key),{method:'DELETE'});
   if(!removed.response.ok&&removed.response.status!==404) return stepState(removed);
  }
  if(!present||changed) {
   const added=await manage(connection,`/api/mcp/servers${scope}`,{method:'POST',body:{name:key,url,auth,profile:connection.profile,...(auth==='header'?{bearer_token:token}:{})}});
   if(!added.response.ok) return stepState(added);
  }
  const cleared=await clearToolFilter(connection,key);
  if(cleared) return cleared;
  const written=await manage(connection,`/api/config${scope}`,{method:'PUT',body:{config:{mcp_servers:{[key]:{enabled:true,...(auth==='oauth'?oauthConfig(back,client):{})}}}}});
  if(!(written.response.ok&&written.result?.ok===true)) return stepState(written);
  // A server added, changed or turned on reaches the Agent's open Conversations on their next turn: the plugin reloads
  // the profile's MCP servers and refreshes its cached sessions (#2253).
  await reloadQuietly(connection,key);
  return null;
 } catch { return 'unreachable'; }
}
// A token server's new token (#2851), for one Agent that has it on: the entry is saved again with the same address and the
// new token, which Hermes keeps under the same .env name, so the old one is gone. A server an Administrator added, or a
// catalogue App that signs in with a token (Brevo, Similarweb: prepareApp adds it through the same route, at the
// catalogue's address). Only a server with a token, and only while it is on, read under the same lock an Off and a Remove
// take, so neither made meanwhile is undone: one off answers 'off' (turning it on asks for a token anyway), one not there
// 'absent'. v0.23.0 replaces a server by removing it and adding it again; an add that fails puts the old entry back, so a
// retry finds it. Returns null when ready, else the state it stopped in.
/** @param {any} connection @param {string} key @param {string} token */
export async function replaceServerToken(connection,key,token) {
 const offered=typeof key==='string'?offeredApp(key):null;
 if(typeof key!=='string'||!appKey.test(key)||key==='own'||offered&&!(offered.source==='remote'&&offered.auth==='header')||typeof token!=='string'||!token||!companyScope(connection)) return 'failed';
 if(!reachable(connection)) return 'unreachable';
 return commandServerWrites(commandServerLock(connection,key),async()=>{
  try {
   const config=await manage(connection,`/api/config${query(connection.profile)}&include_defaults=false`);
   if(!config.response.ok) return stepState(config);
   const entry=config.result?.mcp_servers?.[key];
   if(!entry||typeof entry!=='object'||Array.isArray(entry)) return 'absent';
   if(typeof entry.url!=='string'||!headerReferences(entry).length) return 'failed';
   if(entry.enabled===false) return 'off';
   const stopped=await prepareServer(connection,{key,url:offered?.url??entry.url,auth:'header',token,redirectUri:null});
   if(stopped) await putServerBack(connection,key,entry);
   return stopped;
  } catch { return 'unreachable'; }
 });
}
// A command server the Owner adds (#459, ADR 0024): the Engine gets ssh into the Company's work sandbox, never the
// Owner's command itself, so the server's process runs in the sandbox from the Agent's own work folder. Its keys (#1021)
// are saved in that Agent's profile's own secrets first, then the entry names them by reference. Like an address, it is
// added when the profile lacks it, removed and added again when the command or its keys changed (v0.23.0 has no route
// that updates a server), and turned on. Returns null when ready, else the state it stopped in.
/** @param {any} connection @param {{key:string,command:string,args:string[],keys?:{name:string,value:string,file?:boolean}[]}} server */
export async function prepareCommandServer(connection,server) {
 return commandServerWrites(commandServerLock(connection,server?.key),()=>saveCommandServer(connection,server));
}
// A rotated key (#1023): the Administrator types a new value for some of a keyed server's keys, and the profile's entry is
// saved again with the same command, each changed key under a new generation and every other key reading the value it
// already has, so a key not typed again is never lost. Only a key the server reads can be replaced, and only while the
// server is on, read under the same lock a turn-off takes: a server turned off meanwhile answers 'off' and is never turned
// back on. The old values are deleted once the new entry is in place. Returns null when ready, else the state it stopped in.
/** @param {any} connection @param {string} key @param {{name:string,value:string}[]} keys */
export async function replaceCommandKeys(connection,key,keys) {
 if(typeof key!=='string'||!appKey.test(key)||key==='own'||!companyScope(connection)||!sandboxKeyRowsOk(keys)||!keys.length) return 'failed';
 return commandServerWrites(commandServerLock(connection,key),async()=>{
  if(!reachable(connection)) return 'unreachable';
  try {
   const config=await manage(connection,`/api/config${query(connection.profile)}&include_defaults=false`);
   if(!config.response.ok) return stepState(config);
   const entry=config.result?.mcp_servers?.[key];
   const current=sandboxCommandOf(entry);
   const named=current?.keys??[];
   if(!current||!keys.every(one=>named.includes(one.name))) return 'failed';
   if(entry.enabled===false) return 'off';
   // A replaced key stays a value or a file as it was (#1022).
   const files=current.files??[];
   return saveCommandServer(connection,{key,command:current.command,args:current.args,keys:keys.map(one=>({name:one.name,value:one.value,...(files.includes(one.name)?{file:true}:{})})),kept:named.filter(name=>!keys.some(one=>one.name===name))});
  } catch { return 'unreachable'; }
 });
}
/** @param {any} connection @param {{key:string,command:string,args:string[],keys?:{name:string,value:string,file?:boolean}[],kept?:string[]}} server */
async function saveCommandServer(connection,{key,command,args,keys=[],kept=[]}) {
 if(typeof key!=='string'||!appKey.test(key)||key==='own'||!companyScope(connection)||!sandboxKeyRowsOk(keys)) return 'failed';
 if(!Array.isArray(kept)||kept.some(name=>typeof name!=='string'||keys.some(one=>one.name===name))) return 'failed';
 const token=randomBytes(4).toString('hex');
 if(!sandboxServer({profile:connection.profile,key,command,args,keys:[...kept,...keys.map(one=>one.name)],token})) return 'failed';
 if(!reachable(connection)) return 'unreachable';
 // The save ends with the plugin's reload: one the running plugin does not know is refused before a key is written (#4491).
 if(!staged(key)&&!await pluginKnows(connection,'POST','/server-restarts')) return 'older';
 const scope=query(connection.profile);
 let rollback=async()=>{};
 try {
  const config=await manage(connection,`/api/config${scope}&include_defaults=false`);
  if(!config.response.ok) return stepState(config);
  const servers=config.result?.mcp_servers&&typeof config.result.mcp_servers==='object'?config.result.mcp_servers:{};
  const present=Object.hasOwn(servers,key);
  const current=present?servers[key]:null;
  // A kept key reads the stored name the entry in place already reads, in the entry's own order; the rest follow.
  const refs=kept.length?sandboxKeyRefsOf(current):{};
  if(!refs||!kept.every(name=>Object.hasOwn(refs,name))) return 'failed';
  const order=[...Object.keys(refs).filter(name=>kept.includes(name)||keys.some(one=>one.name===name)),...keys.map(one=>one.name).filter(name=>!Object.hasOwn(refs,name))];
  // A kept key stays a file when the entry in place reads it as one (#1022); a typed key is one when its row says so.
  const keptFiles=kept.length?sandboxCommandOf(current)?.files??[]:[];
  const files=order.filter(name=>keys.some(one=>one.name===name&&one.file===true)||kept.includes(name)&&keptFiles.includes(name));
  const entry=sandboxServer({profile:connection.profile,key,command,args,keys:order,files,token,storedAs:Object.fromEntries(kept.map(name=>[name,refs[name]]))});
  if(!entry) return 'failed';
  const wanted=entry.env??{};
  const currentEnv=current?.env&&typeof current.env==='object'&&!Array.isArray(current.env)?current.env:{};
  const sameEnv=Object.keys(wanted).length===Object.keys(currentEnv).length&&Object.entries(wanted).every(([name,value])=>currentEnv[name]===value);
  const same=present&&current?.command===entry.command&&JSON.stringify(current?.args)===JSON.stringify(entry.args)&&!current?.url&&sameEnv;
  // Only the names this save creates are cleaned if it fails: a value the old entry already uses stays a valid value for
  // it, while a failed first Add leaves no key behind and a failed replacement puts the old entry back (#1037).
  const existing=await commandKeyNames(connection,key);
  if(typeof existing==='string') return existing;
  const wantedNames=Object.keys(entry.env??{});
  // A kept value the profile no longer holds (a copy turned off for its Agent) cannot be kept: its value is asked again.
  if(kept.some(name=>!existing.includes(refs[name]))) return 'failed';
  const created=wantedNames.filter(name=>!existing.includes(name));
  let added=false;
  // A refusal or a transport error may have left the old entry, removed it, or installed the new one: the saved config is
  // read again, the old entry is put back only when it is gone, and the staged generation is deleted unless the entry in
  // place reads it, so a failed save never keeps the values it was given (#1037). Best effort; the Engine may be
  // unreachable.
  rollback=async()=>{
   if(added) {
    const gone=await manage(connection,serverPath(connection,key),{method:'DELETE'}).catch(()=>null);
    if(!(gone?.response.ok||gone?.response.status===404)) return;
    added=false;
   }
   const now=await manage(connection,`/api/config${scope}&include_defaults=false`).catch(()=>null);
   // An answer that cannot be read says nothing about what is installed: the staged keys are kept.
   if(!now?.response.ok||!now.result||typeof now.result!=='object'||Array.isArray(now.result)) return;
   const listed=now.result.mcp_servers;
   if(listed!==undefined&&listed!==null&&(typeof listed!=='object'||Array.isArray(listed))) return;
   const nowServers=listed??{};
   let inPlace=Object.hasOwn(nowServers,key)?nowServers[key]:null;
   // An entry that reads this save's generation is this save's, even when the answer to its POST was lost: it goes too.
   const reads=entry=>entry?.env&&typeof entry.env==='object'&&!Array.isArray(entry.env)?Object.keys(entry.env):[];
   if(inPlace&&reads(inPlace).some(name=>created.includes(name))) {
    const gone=await manage(connection,serverPath(connection,key),{method:'DELETE'}).catch(()=>null);
    if(!(gone?.response.ok||gone?.response.status===404)) return;
    inPlace=null;
   }
   if(!inPlace&&current?.command) {
    const back=await manage(connection,`/api/mcp/servers${scope}`,{method:'POST',body:{name:key,command:current.command,args:Array.isArray(current.args)?current.args:[],...(current.env&&typeof current.env==='object'&&!Array.isArray(current.env)?{env:current.env}:{}),auth:'none',profile:connection.profile}}).catch(()=>null);
    if(!back?.response.ok) return;
    inPlace=current;
   }
   // An entry left as it was but turned on by this save (a re-enable) goes back off, so a refused reload never leaves an
   // App on that the caller reports as failed (#2253).
   if(inPlace&&current?.enabled===false) await manage(connection,`/api/config${scope}`,{method:'PUT',body:{config:{mcp_servers:{[key]:{enabled:false}}}}}).catch(()=>{});
   const read=reads(inPlace);
   await removeCommandKeys(connection,created.filter(name=>!read.includes(name))).catch(()=>{});
  };
  // The values go to the Engine before the entry that references them, so a server never starts on a reference its
  // profile does not hold.
  const saved=await writeCommandKeys(connection,key,token,keys);
  if(saved) { await removeCommandKeys(connection,created).catch(()=>{}); return saved; }
  if(present&&!same) {
   const removed=await manage(connection,serverPath(connection,key),{method:'DELETE'});
   if(!removed.response.ok&&removed.response.status!==404) { await rollback(); return stepState(removed); }
  }
  if(!same) {
   const posted=await manage(connection,`/api/mcp/servers${scope}`,{method:'POST',body:{name:key,command:entry.command,args:entry.args,...(entry.env?{env:entry.env}:{}),auth:'none',profile:connection.profile}});
   if(!posted.response.ok) { await rollback(); return stepState(posted); }
   added=true;
  }
  const cleared=await clearToolFilter(connection,key);
  if(cleared) { await rollback(); return cleared; }
  const turned=await manage(connection,`/api/config${scope}`,{method:'PUT',body:{config:{mcp_servers:{[key]:{enabled:true}}}}});
  if(!(turned.response.ok&&turned.result?.ok===true)) { await rollback(); return stepState(turned); }
  // A server added, saved again under its own name or turned back on reaches the Agent's open Conversations on their
  // next turn: the plugin reloads the profile's MCP servers and refreshes its cached sessions (#2253, #1108). A refused
  // ask fails the save, so the old entry is back with the values it reads.
  const restart=await reloadServer(connection,key);
  if(restart) { await rollback(); return restart; }
  // A key row the Owner took away leaves no value behind, but only once the new entry is installed and on: the old card
  // never loses a key it still reads. A failure here leaves the new server working and the old names for a later Remove.
  const stale=existing.filter(name=>!wantedNames.includes(name));
  if(stale.length) {
   const dropped=await removeCommandKeys(connection,stale);
   if(dropped) return dropped;
  }
  return null; } catch { await rollback(); return 'unreachable'; }
}
// Connecting prepares the app, then asks Hermes for the vendor's sign-in page. Only an OAuth entry gets here; a token or
// no-sign-in server is turned on by prepareApp alone. `prepared`: the App was written into the profile by a step before it.
/** @param {any} connection @param {string} key @param {string} redirectUri */
export async function startAppSignIn(connection,key,redirectUri,{fields={},token,url:serverAddress,auth,client=null,prepared=false}={}) {
 const stopped=prepared?null:offeredApp(key)?await prepareApp(connection,key,redirectUri,{fields,token,client}):await prepareServer(connection,{key,url:serverAddress,auth,token,redirectUri});
 if(stopped) return noFlow(stopped);
 try {
  // The plugin runs Hermes's own sign-in in a folder apart (gtmworks-plugin/app_sign_ins.py begin), so one that is left half way
  // takes no working sign-in from an Agent. An earlier plugin (#4491) has no such step: there Hermes's own route runs it in
  // the profile, as before. Either waits up to 30 seconds for the vendor's sign-in page before it answers.
  const apart=await manage(connection,'/api/plugins/gtmworks/app-sign-ins/start',{method:'POST',timeout:40000,body:{app:key,profile:connection.profile}});
  const started=!apart.response.ok&&stepState(apart)==='older'?await manage(connection,serverPath(connection,key,'/auth'),{method:'POST',timeout:40000}):apart;
  if(started.response.status===409) return noFlow('busy');
  // Hermes reports a sign-in it could not start as a flow in error. Its own failure is the vendor's only when its words
  // are the vendor's refusal of registration; any other is the Engine's, never blamed on the vendor.
  const said=errorText(started.result);
  const refused=said!==null&&(refusedRegistration.test(said)||refusedWayBack.test(said));
  if(said&&(started.response.ok?started.result?.status==='error'&&(refused||gaveNoAnswer.test(said)||vendorAnswered.test(said)):started.response.status>=500&&refused)) return vendorRefused(said);
  // Any other failure is the Engine's own: its state, with Hermes's words only for the log.
  if(!started.response.ok||started.result?.status==='error') return {...noFlow(stepState(started)),...(said?{detail:bounded(said)}:{})};
  const {flow_id:flow,status,authorization_url:link}=started.result||{};
  let url=null; try { url=new URL(link); } catch { url=null; }
  // A vendor signs in over https. A server the Owner added may be plain http on the Company's own network (ADR 0021), so
  // its sign-in page may be http only when its own address is http; an https server still needs an https page.
  const catalogue=Boolean(offeredApp(key));
  let serverUrl=null; try { serverUrl=typeof serverAddress==='string'?new URL(serverAddress):null; } catch { serverUrl=null; }
  const pageOk=Boolean(url)&&(url.protocol==='https:'||(!catalogue&&url.protocol==='http:'&&serverUrl?.protocol==='http:'))&&!url.username&&!url.password;
  if(typeof flow!=='string'||!flowId.test(flow)||status!=='authorization_required'||!pageOk) return noFlow('failed');
  return {state:'started',flow,url:url.href};
 } catch { return noFlow('unreachable'); }
}
// The way back a server's sign-in is saved with in one Agent's profile (#4621), or null when it has none or the profile
// cannot be read now: an App that needed the loopback one keeps it there, in the Engine, so its next sign-in begins with it.
/** @param {any} connection @param {string} key @returns {Promise<string|null>} */
export async function readWayBack(connection,key) {
 if(!reachable(connection)) return null;
 try {
  const config=await manage(connection,`/api/config${query(connection.profile)}&include_defaults=false`);
  const kept=config.response.ok?config.result?.mcp_servers?.[key]?.oauth?.redirect_uri:null;
  return typeof kept==='string'?kept:null;
 } catch { return null; }
}
/** Another way back for a server already there; everything else of its entry stays. Returns null when written, else the
 * state it stopped in. @param {any} connection @param {string} key @param {string} redirectUri */
export async function writeWayBack(connection,key,redirectUri) {
 const back=wayBack(redirectUri);
 if(!appKey.test(String(key))||key==='own'||!back||!companyScope(connection)) return 'failed';
 if(!reachable(connection)) return 'unreachable';
 try {
  const written=await manage(connection,`/api/config${query(connection.profile)}`,{method:'PUT',body:{config:{mcp_servers:{[key]:oauthConfig(back)}}}});
  return written.response.ok&&written.result?.ok===true?null:stepState(written);
 } catch { return 'unreachable'; }
}
/** @param {any} connection @param {string} flow */
export async function pollAppSignIn(connection,flow) {
 if(typeof flow!=='string'||!flowId.test(flow)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const polled=await manage(connection,`/api/mcp/oauth/flows/${encodeURIComponent(flow)}${query(connection.profile)}`);
  // A flow Hermes no longer knows (fifteen minutes old, or after a restart) can never finish.
  if(polled.response.status===404) return {state:'expired'};
  if(!polled.response.ok) return {state:stepState(polled)};
  const status=polled.result?.status;
  return {state:status==='approved'?'approved':['starting','authorization_required'].includes(status)?'waiting':'failed'};
 } catch { return {state:'unreachable'}; }
}
/** @param {any} connection @param {string} flow */
export async function cancelAppSignIn(connection,flow) {
 if(typeof flow!=='string'||!flowId.test(flow)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const cancelled=await manage(connection,`/api/mcp/oauth/flows/${encodeURIComponent(flow)}${query(connection.profile)}`,{method:'DELETE'});
  return {state:cancelled.response.ok?'cancelled':stepState(cancelled)};
 } catch { return {state:'unreachable'}; }
}
// The vendor sent the person back to gtmworks. Only the four values OAuth returns go on to Hermes's callback, whose page
// is never read; Hermes then trades the code for a token and connects, and the flow says when that is done. A key of a
// server the Owner added is handed on the same way: its open sign-in row is the only thing that says whose it is.
/** @param {any} connection @param {{key:string,flow:string,answer:Record<string,unknown>,settle?:number}} signIn */
export async function finishAppSignIn(connection,{key,flow,answer,settle=20}) {
 const entry=appByKey(key);
 if((!entry||entry.source==='own')&&!(appKey.test(String(key))&&key!=='own')||typeof flow!=='string'||!flowId.test(flow)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 const forwarded=new URLSearchParams();
 for(const name of ['code','state','error','iss']) { const value=answer?.[name]; if(typeof value==='string'&&value.length<=4096) forwarded.set(name,value); }
 try {
  const answered=await engineRequest(connection,{listener:'management',path:`/api/mcp/oauth/callback/${encodeURIComponent(key)}?${forwarded}`,key:null,deadline:10000});
  if(answered.status===404) return {state:'expired'};
  if(!answered.ok) return {state:'failed'};
  for(let round=0;round<settle;round++) {
   const polled=await pollAppSignIn(connection,flow);
   if(polled.state!=='waiting') return {state:polled.state==='approved'?'approved':polled.state==='unreachable'?'waiting':'failed'};
   await sleep(500);
  }
  return {state:'waiting'};
 } catch { return {state:'unreachable'}; }
}
// Off for the whole Company: a token server's token is deleted first (#2850), then the server leaves the profile's config,
// so no later Run gets it, and only then are a command server's keys deleted (#1021). A failed server DELETE leaves the
// server and its keys as they were (a token server without its token, which the next Remove finishes). If the server is
// gone but a key cleanup fails, the server entry is put back so its card stays and the Owner's next Remove retries the
// cleanup; the names are never unreachable. A browser sign-in's files, which Hermes v0.23.0 keeps on disk with no route to
// remove them, are taken from the profile through gtmworks's plugin, before the entry too; the other Agents that share the
// sign-in keep it, and the last one's removal removes it (#4449).
/** @param {any} connection @param {string} key */
export async function disconnectApp(connection,key) {
 return commandServerWrites(commandServerLock(connection,key),()=>removeApp(connection,key));
}
// An entry whose sign-in is made in a browser, as the plugin tells one (gtmworks-plugin/apps.py browser_sign_in).
/** @param {any} entry */
const browserSignIn=entry=>entry?.auth==='oauth'||Boolean(entry?.oauth&&typeof entry.oauth==='object');
/** @param {any} connection @param {string} key */
async function removeApp(connection,key) {
 const entry=appByKey(key);
 if((!entry||entry.source==='own')&&!(appKey.test(String(key))&&key!=='own')||!companyScope(connection)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  // The entry and the names are read (never a value) before the server leaves, so a removal that cannot read them
  // changes nothing and every failure below has what it needs to put the card back.
  const config=await manage(connection,`/api/config${query(connection.profile)}&include_defaults=false`);
  if(!config.response.ok) return {state:stepState(config)};
  const server=config.result?.mcp_servers?.[key];
  const current=server&&typeof server==='object'&&!Array.isArray(server)?server:null;
  const held=await envNames(connection);
  if(typeof held==='string') return {state:held};
  const names=held.filter(name=>sandboxSecretOf(key,name));
  // A token server's token (#2850): its .env name goes with it, and a leftover of an entry already gone too. It goes
  // before the entry, so whichever step fails, the card is still there and the Owner's next Remove finishes the rest
  // (#2908 review): v0.23.0 cannot add a token server again without its token, so an entry once gone is not put back.
  const servers=config.result?.mcp_servers&&typeof config.result.mcp_servers==='object'?config.result.mcp_servers:{};
  const tokens=current?.command?[]:tokenKeyNames(key,current,held,servers);
  const left=await removeCommandKeys(connection,tokens);
  if(left) return {state:left};
  if(browserSignIn(current)) {
   const signedOut=await leaveSignIn(connection,{app:key,profiles:[connection.profile]}); if(signedOut.state!=='done') return {state:signedOut.state};
   // The secret of the Company's own client goes after the sign-in: with the entry there and its secret gone, the Engine
   // takes the client for another one and writes that over the sign-in's own (tools/mcp_oauth.py _maybe_preregister_client).
   const others=new Set(Object.entries(servers).filter(([other])=>other!==key).flatMap(([,other])=>[...headerReferences(other),...clientReferences(other)]));
   const kept=await removeCommandKeys(connection,clientReferences(current).filter(name=>held.includes(name)&&!others.has(name)));
   if(kept) return {state:kept};
  }
  const removed=await manage(connection,serverPath(connection,key),{method:'DELETE'});
  if(!(removed.response.status===404||removed.response.ok&&removed.result?.ok===true)) return {state:stepState(removed)};
  // A profile that held no such server had nothing to remove (#2609): the caller writes no line for it.
  if(!current&&removed.response.status===404&&!names.length) return {state:'absent'};
  // What the profile held, for the Activity log line (#2609).
  const was=current?current.enabled===false?'off':'on':undefined;
  const cleaned=names.length?await removeCommandKeys(connection,names):null;
  if(cleaned) {
   // A cleanup that failed left keys behind; the card comes back so a later Remove can finish, and no live server is left
   // without them by the first step.
   if(current?.command) {
    const back=await manage(connection,`/api/mcp/servers${query(connection.profile)}`,{method:'POST',body:{name:key,command:current.command,args:Array.isArray(current.args)?current.args:[],...(current.env&&typeof current.env==='object'&&!Array.isArray(current.env)?{env:current.env}:{}),auth:'none',profile:connection.profile}}).catch(()=>null);
    if(back?.response.ok) await manage(connection,`/api/config${query(connection.profile)}`,{method:'PUT',body:{config:{mcp_servers:{[key]:{enabled:false}}}}}).catch(()=>{});
   }
   return {state:cleaned};
  }
  // The Agent's open Conversations lose its tools on their next turn, not at the Engine's next housekeeping: the plugin
  // reloads the profile's MCP servers and refreshes its cached sessions (#2253).
  await reloadQuietly(connection,key);
  return {state:'disconnected',...(was?{was}:{})};
 } catch { return {state:'unreachable'}; }
}
// Off for one Agent, kept in its profile: a server the Owner added is known only by its configuration, so switching it
// off for an Agent keeps that (address and sign-in kind) and only stops the Agent's Runs from getting it; Remove deletes.
// A keyed command server's values are deleted from that Agent's profile once it is off, and no other profile is asked
// (#1023): its card keeps the key names, and turning it on again asks for the values, as for any other Agent. The names
// removed are answered for the Activity log; a cleanup that fails leaves the server off and its names for a later Remove
// or turn-on, which delete every generation of this server's keys.
/** @param {any} connection @param {string} key @returns {Promise<{state:string,keys?:string[],was?:'on'|'off'}>} */
export async function turnOffApp(connection,key) {
 if(offeredApp(key)||!appKey.test(String(key))||key==='own'||!companyScope(connection)) return {state:'failed'};
 return commandServerWrites(commandServerLock(connection,key),async()=>{
  if(!reachable(connection)) return {state:'unreachable'};
  try {
   // What the profile holds first (#2609): a server it no longer has, or one already off with no key left, has nothing to
   // turn off, and the caller writes no line for it.
   const before=await manage(connection,`/api/config${query(connection.profile)}&include_defaults=false`);
   if(!before.response.ok) return {state:stepState(before)};
   const held=before.result?.mcp_servers?.[key];
   if(!held||typeof held!=='object') return {state:'absent'};
   if(held.enabled===false) {
    const left=await commandKeyNames(connection,key);
    if(typeof left==='string') return {state:left};
    if(!left.length) return {state:'already'};
   }
   // Its browser sign-in is taken from this profile only (#4449): the other Agents that share it keep it. It goes
   // first, so a step that fails leaves the App on and the next turn-off finishes.
   if(browserSignIn(held)) { const signedOut=await leaveSignIn(connection,{app:key,profiles:[connection.profile]}); if(signedOut.state!=='done') return {state:signedOut.state}; }
   const turned=await manage(connection,serverPath(connection,key,'/enabled'),{method:'PUT',body:{enabled:false,profile:connection.profile}});
   if(turned.response.status===404) return {state:'absent'};
   if(!(turned.response.ok&&turned.result?.ok===true)) return {state:stepState(turned)};
   const stored=await commandKeyNames(connection,key);
   if(typeof stored==='string') return {state:stored};
   if(!stored.length) {
    // The Agent's open Conversations lose its tools on their next turn: the plugin reloads the profile's MCP servers and
    // refreshes its cached sessions (#2253).
    await reloadQuietly(connection,key);
    return {state:'disconnected',was:'on'};
   }
   const config=await manage(connection,`/api/config${query(connection.profile)}&include_defaults=false`);
   const named=config.response.ok?sandboxCommandOf(config.result?.mcp_servers?.[key])?.keys??[]:[];
   const cleaned=await removeCommandKeys(connection,stored);
   if(cleaned) return {state:cleaned};
   await reloadQuietly(connection,key);
   // The names the entry reads; a leftover generation alone is named by the stored names it held.
   const keys=named.length?named:[...new Set(stored.map(name=>sandboxKeyNameOf(key,name)))];
   // What the profile held, for the Activity log line (#2609): a copy already off that only lost its keys was off.
   return {state:'disconnected',keys,was:held.enabled===false?'off':'on'};
  } catch { return {state:'unreachable'}; }
 });
}
