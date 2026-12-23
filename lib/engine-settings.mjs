import { companyEngine, seenAgents } from './engine/handle.mjs';
import { readModelAccess, offeredModels, modelOffered } from './provider-models.mjs';
import { settingLabels } from './engine-setting-labels.mjs';
import { effortDefault, effortLevels, knownEffort } from './engine-effort.mjs';
import { logSettingChange } from './agent-setting-log.mjs';
import { oneAtATime } from './one-at-a-time.mjs';
import { heldFallbackModel } from './fallback-model.mjs';
import { modelsPlan, spaceOfCompany } from './engine-read-plans.mjs';
import { heldSetting } from './agent-toolsets.mjs';
import { sideJobsOf, sideJobValue } from './side-jobs.mjs';
import { personalityNames } from './personalities.mjs';

// The Engine settings gtmworks shows and changes (#125, ADR 0016): only the ones on this list, each with the key the
// Engine keeps it under, whether the Engine holds it per profile or for the whole install, the type and choices its own
// schema gives, and the limits its schema does not carry (with the source line that enforces them). The Engine is
// reached only through the Engine handle (lib/engine/, ADR 0008); a Company's settings live in its Agent profiles and its shared space,
// because the Engine has no Company level. Keys gtmworks itself owns are never here and a write naming one is refused
// before any call.
// A `list` is a list of text, each item matching `items.pattern`, at most `items.length` long, none twice, at most
// `items.max` of them; it is written whole. A `string` with choices takes only one of them.
/** @typedef {{key:string,where:'profile'|'install',type:'string'|'number'|'boolean'|'select'|'list',label:string,source?:string,choices?:string[],default?:unknown,limits?:{min?:number,max?:number,integer?:boolean,source:string},items?:{max:number,length:number,pattern:string}}} EngineSetting */
/** @type {Readonly<EngineSetting[]>} */
export const engineSettings=Object.freeze([
 {key:'model',where:'profile',type:'string',label:settingLabels.model,source:'hermes_cli/web_routers/profiles.py 1056-1068'},
 {key:'delegation.model',where:'profile',type:'string',label:settingLabels['delegation.model'],source:'hermes_cli/config_defaults.py 1316'},
 {key:'delegation.provider',where:'profile',type:'string',label:settingLabels['delegation.provider'],source:'hermes_cli/config_defaults.py 1317'},
 {key:'delegation.max_concurrent_children',where:'profile',type:'number',label:settingLabels['delegation.max_concurrent_children'],source:'hermes_cli/config_defaults.py 1359',
  limits:{min:1,integer:true,source:'tools/delegate_tool_config.py 104-117'}},
 {key:'delegation.reasoning_effort',where:'profile',type:'select',label:settingLabels['delegation.reasoning_effort'],source:'hermes_cli/config_defaults.py 1357'},
 {key:'delegation.max_spawn_depth',where:'profile',type:'number',label:settingLabels['delegation.max_spawn_depth'],source:'hermes_cli/config_defaults.py 1366',
  limits:{min:1,integer:true,source:'tools/delegate_tool_config.py 204-217'}},
 {key:'memory.memory_enabled',where:'profile',type:'boolean',label:settingLabels['memory.memory_enabled'],source:'hermes_cli/config_defaults.py 1296-1311'},
 {key:'memory.memory_char_limit',where:'profile',type:'number',label:settingLabels['memory.memory_char_limit'],source:'hermes_cli/config_defaults.py 1296-1311',
  limits:{integer:true,source:'tools/memory_tool.py 56'}},
 // How its memory works (#3707), on the Agent's Memory tab: what it notes about people, that store's size, and how often it
 // reminds itself to save what it learned (0 never: agent/agent_init.py 1244, agent/turn_finalizer.py 864).
 {key:'memory.user_profile_enabled',where:'profile',type:'boolean',label:settingLabels['memory.user_profile_enabled'],source:'hermes_cli/config_defaults.py 1298'},
 {key:'memory.user_char_limit',where:'profile',type:'number',label:settingLabels['memory.user_char_limit'],source:'hermes_cli/config_defaults.py 1305',
  limits:{integer:true,source:'tools/memory_tool.py 54'}},
 {key:'memory.nudge_interval',where:'profile',type:'number',label:settingLabels['memory.nudge_interval'],source:'hermes_cli/config_defaults.py 1307',
  limits:{min:0,integer:true,source:'agent/agent_init.py 1244'}},
 // Its personality (#3707, the Agent's Settings tab): none, a built-in name, or one the profile defines itself, checked
 // against the profile's config when it is written (lib/personalities.mjs personalityNames).
 {key:'display.personality',where:'profile',type:'string',label:settingLabels['display.personality'],source:'hermes_cli/config_defaults.py 805',
  default:''},
 {key:'timezone',where:'profile',type:'select',label:settingLabels.timezone,source:'hermes_cli/config_defaults.py 1512'},
 // The Engine reads these two but its schema does not carry them (#125, #162, #179): the source line beside each decides
 // its choices and how an absent value reads, so the list never invents a setting.
 {key:'agent.reasoning_effort',where:'profile',type:'select',label:settingLabels['agent.reasoning_effort'],source:'hermes_constants.py 1073',
  choices:[...effortLevels],default:effortDefault},
 // How it keeps a long chat and a long job going (#3707, the Agent's Settings tab, Context and cost). Compression folds a
 // chat's older turns into a summary once the context is this full; the Engine floors the ratio at 0.75 for a model under
 // 512K tokens (agent/context_compressor.py 2752), so a ratio under a half only wastes the window and one over 0.95
 // leaves no room to write the summary in: those are refused here. Prompt caching reuses the start of a prompt on
 // Anthropic models for five minutes, an hour (twice the write price), by the kind of session (`auto`), or not at all;
 // other values the Engine ignores (agent/agent_init.py 581-607). The longest tool output it reads is in bytes, a whole
 // number of at least one, as the Engine coerces it. The loop stop ends a job that repeats a failing step in a chat as
 // well; a Routine or a board worker has it on already (tool_loop_guardrails.non_interactive_hard_stop_enabled).
 {key:'compression.enabled',where:'profile',type:'boolean',label:settingLabels['compression.enabled'],source:'hermes_cli/config_defaults.py 565',default:true},
 {key:'compression.threshold',where:'profile',type:'number',label:settingLabels['compression.threshold'],source:'hermes_cli/config_defaults.py 576',default:0.5,
  limits:{min:0.5,max:0.95,source:'agent/context_compressor.py 2752 (the floor), hermes_cli/config_defaults.py 572-575'}},
 {key:'prompt_caching.cache_ttl',where:'profile',type:'string',label:settingLabels['prompt_caching.cache_ttl'],source:'hermes_cli/config_defaults.py 689',
  choices:['5m','1h','auto','off'],default:'5m'},
 {key:'tool_output.max_bytes',where:'profile',type:'number',label:settingLabels['tool_output.max_bytes'],source:'hermes_cli/config_defaults.py 542',default:50000,
  limits:{min:1,integer:true,source:'tools/tool_output_limits.py 30'}},
 {key:'tool_loop_guardrails.hard_stop_enabled',where:'profile',type:'boolean',label:settingLabels['tool_loop_guardrails.hard_stop_enabled'],source:'hermes_cli/config_defaults.py 547',default:false},
 {key:'tts.speed',where:'profile',type:'number',label:settingLabels['tts.speed'],source:'tools/tts_tool_providers.py 199',default:1},
 {key:'stt.language',where:'profile',type:'string',label:settingLabels['stt.language'],source:'hermes_cli/config_defaults.py 1148'},
 // The Engine's own sweep of stale sessions (#1470, docs/engine-probes/session-auto-archive.md): with auto_archive on, a
 // session idle for auto_archive_days gets the archived mark, once per sessions.min_interval_hours (#3912 makes the
 // interval an hour for every Company Agent and lets 12 hours be 0.5 days). The Engine takes any number of zero or more
 // (hermes_state_maintenance.py archive_stale_sessions), and zero would archive every session at the next sweep; the
 // controls take half a day or whole days of one or more, and the most is the most the Company log keeps
 // (log_agent_setting, #1470), so a save the Engine takes is always logged.
 {key:'sessions.auto_archive',where:'profile',type:'boolean',label:settingLabels['sessions.auto_archive'],source:'hermes_cli/config_defaults.py 2269',default:false},
 {key:'sessions.auto_archive_days',where:'profile',type:'number',label:settingLabels['sessions.auto_archive_days'],source:'hermes_cli/config_defaults.py 2271',default:3,
  limits:{min:0.5,max:999999,source:'hermes_state_maintenance.py archive_stale_sessions'}},
 // The interval the Engine gates its housekeeping sweeps by (gateway/run.py _housekeeping_state_db_maintenance): both
 // the archive sweep and auto-prune/VACUUM, whose expensive VACUUM keeps its own 30-day throttle. Default 24 hours; the
 // Company archive control writes 1.
 {key:'sessions.min_interval_hours',where:'profile',type:'number',label:settingLabels['sessions.min_interval_hours'],source:'hermes_cli/config_defaults.py 2282',default:24,
  limits:{min:1,integer:true,source:'gateway/run.py _housekeeping_state_db_maintenance'}},
 // An Agent's approval policy and safety (#3707, its Tools tab: app/agent-safety.tsx), the only keys of the Engine's
 // `approvals` and `security` families gtmworks writes (designedSafety below); the rest of both stay its own. The
 // guardian (`mode`) asks in a chat; a Routine's run reads `cron_mode`, which the Engine takes as approve or deny
 // (tools/approval.py); a Run and a board worker are held to approve by the managed configuration either way.
 {key:'approvals.mode',where:'profile',type:'select',label:settingLabels['approvals.mode'],source:'hermes_cli/config_defaults.py 1661',default:'smart'},
 {key:'approvals.deny',where:'profile',type:'list',label:settingLabels['approvals.deny'],source:'hermes_cli/config_defaults.py 1677',default:[],
  items:{max:100,length:200,pattern:'^[^\\u0000-\\u001f]+$'}},
 {key:'approvals.cron_mode',where:'profile',type:'string',label:settingLabels['approvals.cron_mode'],source:'hermes_cli/config_defaults.py 1664',
  choices:['deny','approve'],default:'deny'},
 {key:'approvals.denial_breaker_threshold',where:'profile',type:'number',label:settingLabels['approvals.denial_breaker_threshold'],source:'hermes_cli/config_defaults.py 1673',
  default:3,limits:{min:0,max:100,integer:true,source:'tools/approval_smart.py (0 turns the breaker off)'}},
 {key:'security.redact_secrets',where:'profile',type:'boolean',label:settingLabels['security.redact_secrets'],source:'hermes_cli/config_defaults.py 1758',default:true},
 {key:'security.website_blocklist.enabled',where:'profile',type:'boolean',label:settingLabels['security.website_blocklist.enabled'],source:'hermes_cli/config_defaults.py 1771',default:false},
 // A site as tools/website_policy.py matches it: a host, or `*.` and a host for it and every host under it.
 {key:'security.website_blocklist.domains',where:'profile',type:'list',label:settingLabels['security.website_blocklist.domains'],source:'hermes_cli/config_defaults.py 1771',default:[],
  items:{max:200,length:253,pattern:'^(?=.*\\.)(\\*\\.)?([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\\.)*[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$'}},
]);

// What gtmworks keeps itself, so a value the Engine would take is never a gtmworks setting: the tool lists, the apps, the
// shared Skills folder, and every key, sign-in, approval, terminal and gateway key. The Engine's two write approvals
// (`memory.write_approval`, `skills.write_approval`) are not on this list: the managed configuration holds both off, so
// every Agent learns by itself (#1483, lib/agent-toolsets.mjs managedSettings). The Engine dashboard's own
// sign-ins (its password, its hash and its tokens) are sign-ins too (#1211), and so are a side job's key and address
// (#1262). This is also the rule an Agent's Advanced settings leave out by (lib/agent-advanced-settings.mjs): one rule for
// what is never drawn and never written.
const ownedPrefixes=['agent.disabled_toolsets','platform_toolsets','toolsets','skills.external_dirs','skills.create_dir','skills.auto_load',
 'mcp_servers','mcp','providers','credential_pool_strategies','auth','approvals','terminal','gateway','security','secrets','vault',
 'delegation.api_key','delegation.base_url','delegation.backends','delegation.api_mode',
 'dashboard.basic_auth','dashboard.oauth','dashboard.session_token_auth','dashboard.drain_auth'];
// The keys of the families above that an Agent's Tools tab draws (#3707), each on the list with its type: an
// Administrator sets how it asks first and what it keeps from its pages. Every other key of `approvals` and `security`
// stays gtmworks's own: whether a Run or a board worker needs a person (#393), the guardian's own words, where approvals
// are shown, private addresses, files the blocklist reads from the Engine's disk, and packages it installs by itself.
const designedSafety=new Set(['approvals.mode','approvals.deny','approvals.cron_mode','approvals.denial_breaker_threshold',
 'security.redact_secrets','security.website_blocklist.enabled','security.website_blocklist.domains']);
const ownedLeaf=/(^|\.)(api_key|token|secret|password|password_hash|passwd|credential|credentials)(\.|$)/i;
// A side job's address (#1262): the Engine sends a side job's calls, with the key it reads, to `auxiliary.<job>.base_url`
// when one is set, as it does a sub-agent's to `delegation.base_url`; whichever side job, one a later Engine adds too.
const sideJobAddress=/^auxiliary\.[^.]+\.base_url$/i;
/** @param {unknown} key */
export function engineOwnsSetting(key) {
 if(typeof key!=='string'||!key) return false;
 const lower=key.toLowerCase();
 if(designedSafety.has(key)) return false;
 if(ownedLeaf.test(key)||sideJobAddress.test(key)||/(?:^|_)api_key$|(?:^|_)token$|(?:^|_)secret$/i.test(key)) return true;
 return ownedPrefixes.some(prefix=>lower===prefix||lower.startsWith(`${prefix}.`));
}

/** @param {unknown} key @param {EngineSetting[]} list */
const settingEntry=(key,list=engineSettings)=>typeof key==='string'?list.find(entry=>entry.key===key):undefined;
const at=(object,key)=>key.split('.').reduce((found,part)=>found&&typeof found==='object'?found[part]:undefined,object);
// The Engine normalises a dict-form model to its string form on the way out (web_server_config.py 587-599).
const valueAt=(config,key)=>key==='model'&&config?.model&&typeof config.model==='object'?(config.model.default??config.model.name??''):at(config,key);
// Where a dotted key sits in a config: at each level the longest run of its parts the config holds, since a part of a
// key may itself hold a dot (monitoring.gateway_health_export.resource_attributes.service.name,
// docs/engine-probes/settings-schema.md S1); a part the config does not hold yet is one part per dot.
/** @param {unknown} config @param {string} key @returns {string[]} */
export function settingPath(config,key) {
 const parts=key.split('.');
 /** @type {string[]} */
 const path=[];
 let found=config;
 for(let start=0;start<parts.length;) {
  let length=1;
  if(found&&typeof found==='object'&&!Array.isArray(found)) {
   for(let each=parts.length-start;each>1;each--) if(Object.hasOwn(found,parts.slice(start,start+each).join('.'))) { length=each; break; }
  }
  const name=parts.slice(start,start+length).join('.');
  path.push(name);
  found=found&&typeof found==='object'&&!Array.isArray(found)?found[name]:undefined;
  start+=length;
 }
 return path;
}
// A setting's value in a config, found where the write path finds it, and the value a profile that holds none reads as
// (a listed setting's own default, else none): the Company-wide apply reads each profile with them (#1213).
/** @param {unknown} config @param {string} key */
export const settingAt=(config,key)=>atPath(config,settingPath(config,key));
/** @param {string} key */
export const settingDefault=key=>settingEntry(key)?.default??null;
const atPath=(object,path)=>path.reduce((found,part)=>found&&typeof found==='object'&&!Array.isArray(found)?found[part]:undefined,object);

// Type, choices and limits are checked before a write; `choices` is the Engine's schema's when the list does not state
// its own. Empty string means the value is usable.
/** @param {EngineSetting} entry @param {unknown} value @param {string[]|null} [choices] */
function settingProblem(entry,value,choices=entry.choices??null) {
 if(entry.type==='string') return typeof value!=='string'?'type':entry.choices&&!entry.choices.includes(value)?'choice':'';
 if(entry.type==='list') {
  const items=entry.items;
  if(!items||!Array.isArray(value)) return 'type';
  const pattern=new RegExp(items.pattern);
  if(value.some(item=>typeof item!=='string'||!item.trim()||item.length>items.length||!pattern.test(item))||new Set(value).size!==value.length) return 'type';
  return value.length>items.max?'limit':'';
 }
 if(entry.type==='boolean') return typeof value==='boolean'?'':'type';
 if(entry.type==='number') {
  if(typeof value!=='number'||!Number.isFinite(value)) return 'type';
  if(entry.limits?.integer&&!Number.isInteger(value)) return 'type';
  if(entry.limits?.min!==undefined&&value<entry.limits.min) return 'limit';
  if(entry.limits?.max!==undefined&&value>entry.limits.max) return 'limit';
  return '';
 }
 if(entry.type==='select') return Array.isArray(choices)&&choices.includes(/** @type {string} */(value))?'':'choice';
 return 'type';
}

// What the list says the pinned Engine has, checked against a schema and defaults it serves (tests/engine-schema.json
// holds the release's own; the install check reads the running one). Empty means every listed setting is there with the
// type and default the list names; an entry the schema lacks must carry its source line and its own choices.
/** @param {EngineSetting[]} list @param {{fields?:Record<string,any>}} schema @param {Record<string,unknown>} defaults */
export function settingsSchemaProblems(list,schema,defaults) {
 const problems=[];
 for(const entry of list) {
  const field=schema?.fields?.[entry.key];
  if(field) {
   if(field.type!==entry.type) problems.push(`${entry.key}: Engine type ${String(field.type)} is not ${entry.type}`);
   if(entry.default!==undefined&&!sameValue(at(defaults,entry.key),entry.default)) problems.push(`${entry.key}: Engine default is not the list's`);
   continue;
  }
  if(typeof entry.source!=='string'||!entry.source) problems.push(`${entry.key}: missing from the Engine schema and names no source`);
  if(entry.type==='select'&&!Array.isArray(entry.choices)) problems.push(`${entry.key}: missing from the Engine schema and states no choices`);
 }
 return problems;
}

const readFailure=state=>({state,settings:null});
const writeState=state=>({state});

// Every listed setting as this profile holds it: the Engine's schema, its defaults and the profile's merged config,
// reduced to the list. A setting held for the whole install is read from the root profile and marked; a value whose key
// ends api_key is never returned, as the Engine returns those unredacted.
// `engine` is the profile's handle; `root` the Engine's root profile, read only for a setting held for the whole install.
// `described` is the profile whose description is read, when the caller reads many profiles' settings: the Engine's
// description of its settings is its own, the same for every profile, and 118 KB each (#2997), so it is read once.
/** @param {any} engine @param {{list?:EngineSetting[],installProfile?:string,root?:any,described?:any}} [request] */
export async function readSettings(engine,{list=engineSettings,installProfile='default',root:rootEngine=null,described=null}={}) {
 if(!engine||typeof engine.profile!=='string') return readFailure('failed');
 const [schema,defaults,config]=await Promise.all([(described??engine).config.schema(),engine.config.defaults(),engine.config.read()]);
 for(const read of [schema,defaults,config]) if(read.state!=='found') return readFailure(read.state);
 // The model is not read from the config (its value there is a dict): it is the profile's own model, as the profile list
 // answers it, so the reader returns provider/model exactly as the write takes it (profiles.py 1056-1068).
 let profileModel=null;
 if(list.some(entry=>entry.key==='model'&&entry.where==='profile')) {
  const read=await engine.models.ofProfiles([engine.profile]);
  const found=read.state==='found'?read.models?.[engine.profile]:null;
  profileModel=found?`${found.provider}/${found.model}`:null;
 }
 let root=config;
 if(list.some(entry=>entry.where==='install')&&engine.profile!==installProfile) {
  root=rootEngine?await rootEngine.config.read():readFailure('failed');
  if(root.state!=='found') return readFailure(root.state);
 }
 /** @type {any[]} */
 const settings=[];
 for(const entry of list) {
  if(/api_key$/i.test(entry.key)) continue;
  const field=schema.schema?.fields?.[entry.key];
  const choices=entry.choices??(field&&Array.isArray(field.options)?field.options.filter(choice=>typeof choice==='string'):null);
  const fallback=entry.default!==undefined?entry.default:valueAt(defaults.config,entry.key);
  const current=entry.key==='model'&&entry.where==='profile'?profileModel:valueAt(entry.where==='install'?root.config:config.config,entry.key);
  settings.push({key:entry.key,where:entry.where,type:entry.type,choices,default:fallback===undefined?null:fallback,
   value:current===undefined?fallback??null:current,limits:entry.limits??null,label:entry.label});
 }
 return {state:'found',settings};
}

// The types of the Engine's description a person can set a value of (#1212): a list, or a value that reads as a group,
// stays read-only.
const editableTypes=new Set(['string','number','boolean','select']);
const choicesOf=field=>Array.isArray(field?.options)?field.options.filter(choice=>typeof choice==='string'):null;

// Whether one value may be written to a profile, before anything is read of its values: {state:'ok',entry} with the
// setting's entry (its list entry, or one built from the Engine's description, #1212), or the state that refuses it
// (owned, held, unknown, installOnly, profileOnly, or invalid with its problem). A Company-wide apply checks the value
// once with it before any profile is written (lib/company-apply.mjs, #1213); writeSetting checks it again per profile.
/** @param {any} engine the profile's handle @param {{setting:unknown,value:unknown,list?:EngineSetting[]}} request
 * @returns {Promise<{state:'ok',entry:EngineSetting&{described?:boolean}}|{state:string,problem?:string}>} */
export async function checkSetting(engine,{setting,value,list=engineSettings}) {
 if(engineOwnsSetting(setting)) return writeState('owned');
 if(heldSetting(setting)) return writeState('held');
 if(typeof setting!=='string') return writeState('unknown');
 /** @type {any} */
 let entry=settingEntry(setting,list);
 let choices=entry?.choices??null;
 if(!entry||entry.type==='select'&&!choices) {
  const schema=await engine.config.schema();
  if(schema.state!=='found') return writeState(schema.state);
  const field=schema.schema?.fields?.[setting];
  if(!entry) {
   if(!field||typeof field!=='object') return writeState('unknown');
   if(!editableTypes.has(field.type)) return {state:'invalid',problem:'shape'};
   entry={key:setting,where:'profile',type:field.type,label:'settingUnknown',described:true};
  }
  choices=choicesOf(field);
 }
 if(entry.where!=='profile') return writeState('installOnly');
 // A profile's model has its own route; a config write would hold a dict the Engine does not apply (profiles.py 1056).
 if(entry.key==='model') return writeState('profileOnly');
 const problem=settingProblem(entry,value,choices);
 if(problem) return {state:'invalid',problem};
 return {state:'ok',entry};
}

// What the write path answers for a profile that would not take a value, before any write: a Company-wide apply names
// that Agent as refused (lib/company-apply.mjs, lib/side-jobs.mjs).
export const refusedWriteStates=Object.freeze(new Set(['invalid','unknown','owned','held','installOnly','profileOnly']));

// One value written into one profile's config and read back before it counts as saved. The setting is one on the list,
// or any other the Engine's own description publishes for the profile (#1212, the Advanced settings tab), checked
// against the type and choices that description gives, since the Engine itself keeps any value it is sent
// (docs/engine-probes/settings-schema.md W2). A key gtmworks owns, one the managed configuration holds (the Engine answers
// a write of one as saved and keeps the managed value, W3), one the description does not name, one held for the whole
// install, a list or a group, and a bad type, choice or limit are refused before any write. Only the changed key is
// sent, and the read-back is the saved values alone (include_defaults=false): a value that does not read back is not kept.
/** @param {any} engine the profile's handle @param {{setting:unknown,value:unknown,list?:EngineSetting[]}} request */
export async function writeSetting(engine,{setting,value,list=engineSettings}) {
 const written=await writeSettings(engine,{pairs:[[setting,value]],list});
 const [one]=written.values??[];
 if(written.state==='saved'||written.state==='unchanged') return {state:written.state,old:one.old,new:one.new};
 const refusal={state:written.state,...(written.problem?{problem:written.problem}:{})};
 return one?{...refusal,old:one.old}:refusal;
}

// Several keys of one profile written as one: the same checks as one key, every value checked before any write, the
// changed keys sent in ONE config body (the Engine merges it under its lock, so a pair such as a model and the provider
// it runs on is never half applied) and each read back before the write counts. The sub-agent model (#1055) and a side
// job's model (#1262, lib/side-jobs.mjs) are two keys each. Answers {state:'saved'|'unchanged',values:[{key,old,new}]}
// with every key's value before and after, or the state that refused it; a failure after the read names the values
// before (`values`, with no `new`).
/** @param {any} engine the profile's handle @param {{pairs:[unknown,unknown][],list?:EngineSetting[]}} request
 * @returns {Promise<{state:string,problem?:string,values?:{key:string,old:unknown,new?:unknown}[]}>} */
export async function writeSettings(engine,{pairs,was={},list=engineSettings}) {
 if(!Array.isArray(pairs)||!pairs.length) return writeState('invalid');
 /** @type {[any,unknown][]} */
 const entries=[];
 for(const [setting,value] of pairs) {
  const checked=await checkSetting(engine,{setting,value,list});
  if(checked.state!=='ok') return checked;
  entries.push([/** @type {any} */(checked).entry,value]);
 }
 const before=await engine.config.read();
 if(before.state!=='found') return writeState(before.state);
 const keys=[];
 for(const [entry,value] of entries) {
  const path=settingPath(before.config,entry.key);
  // A described key is written where the profile's values hold it. When the group it sits in is not among them, its
  // dotted parts could be nested groups or one literal key (S1), so it is refused rather than written where the Engine
  // may not read it.
  if(entry.described&&path.length>1) {
   const group=atPath(before.config,path.slice(0,-1));
   if(!group||typeof group!=='object'||Array.isArray(group)) return writeState('unknown');
  }
  // A personality is a name the Engine resolves in this profile: one it does not know, it refuses (personality.py
  // resolve_personality), so it is refused here before the write.
  if(entry.key==='display.personality'&&!personalityNames(before.config).has(/** @type {string} */(value))) return {state:'invalid',problem:'choice',values:[{key:entry.key,old:atPath(before.config,path)??entry.default??null}]};
  const current=atPath(before.config,path);
  // A setting whose value reads as a list or a group is not one value to set, whatever its description says, unless
  // the list names it a list.
  if(current&&typeof current==='object'&&!(entry.type==='list'&&Array.isArray(current))) return {state:'invalid',problem:'shape'};
  const old=current??entry.default??null;
  // A list changed on a page that read it before (`was`, #4246): what the person added and took away goes onto the list as it is
  // now, so a line another Administrator put in meanwhile stays.
  const read=was[entry.key]; let next=value;
  if(Array.isArray(read)&&Array.isArray(value)&&Array.isArray(old)) {
   next=[...old.filter(item=>value.includes(item)||!read.includes(item)),...value.filter(item=>!read.includes(item)&&!old.includes(item))];
   const checked=await checkSetting(engine,{setting:entry.key,value:next,list});
   if(checked.state!=='ok') return checked;
  }
  keys.push({key:entry.key,path,old,value:next});
 }
 // The blocklist is on while it holds a site, the list as it is written.
 const sites=keys.find(({key})=>key==='security.website_blocklist.domains'), blocking=keys.find(({key})=>key==='security.website_blocklist.enabled');
 if(sites&&blocking&&was[sites.key]) blocking.value=/** @type {unknown[]} */(sites.value).length>0;
 const olds=keys.map(({key,old})=>({key,old}));
 const changed=keys.filter(({old,value})=>!sameValue(old,value));
 if(!changed.length) return {state:'unchanged',values:keys.map(({key,old})=>({key,old,new:old}))};
 const body={};
 for(const {path,value} of changed) { let into=body; path.forEach((part,index)=>{ if(index===path.length-1) into[part]=value; else { into[part]=into[part]&&typeof into[part]==='object'?into[part]:{}; into=into[part]; } }); }
 const written=await engine.config.write(body);
 if(written.state!=='written') return {state:written.state,values:olds};
 const after=await engine.config.readSaved();
 if(after.state!=='found') return {state:after.state,values:olds};
 if(changed.some(({path,value})=>!sameValue(atPath(after.config,path),value))) return {state:'mismatch',values:olds};
 return {state:'saved',values:keys.map(({key,old,value})=>({key,old,new:value}))};
}

// Whether two values a setting holds are the same: one value, or a list with the same items in the same order.
const sameValue=(one,other)=>Array.isArray(one)||Array.isArray(other)
 ?Array.isArray(one)&&Array.isArray(other)&&one.length===other.length&&one.every((item,index)=>item===other[index]):one===other;

// A Company's Agents in the database: each with its own profile, and whether that profile is its own (an Agent still
// sharing the Company's profile changes it for every Agent on it).
/** @param {any} db @param {string} company */
async function companyAgents(db,company) {
 const data=await seenAgents(db,company);
 return data?data.map(row=>({agent:row.agent,name:row.name,profile:row.profile,own:row.own===true})):null;
}
const written=state=>state==='saved'||state==='unchanged';
// The Engine's outcomes keep their own name; the route decides the status.
const failureOf=state=>({state});

// What a member reads: one Agent's listed settings, or every Agent's when no Agent is named. A profile that cannot be
// read now has null settings, never an empty list; a Company with no profile of its own in the Engine has null agents.
/** @param {any} db @param {{company:string,agent?:string|null,list?:EngineSetting[]}} request */
export async function readAgentSettings(db,{company,agent=null,list=engineSettings}) {
 const target=await companyEngine(company,{reader:db});
 if(!target) return {agents:null};
 const rows=await companyAgents(db,company);
 if(!rows) return {agents:null};
 const wanted=typeof agent==='string'&&agent?rows.filter(row=>row.agent===agent):rows;
 const reads=new Map();
 const readFor=profile=>{ if(!reads.has(profile)) reads.set(profile,readSettings(target.on(profile),{list,root:target.on('default')})); return reads.get(profile); };
 const agents=await Promise.all(wanted.map(async row=>{
  const read=await readFor(row.profile);
  return {id:row.agent,name:row.name,own:row.own,settings:read.state==='found'?read.settings:null};
 }));
 return {agents};
}

// The Company's shared space in the Engine, named from its id as the Company's profiles are (ADR 0016): the Engine lists
// there the models the Company's Providers give, which the Company's default model picker offers. It holds no model for
// an Agent to follow (#938): each Agent's model is its own profile's.
// A model travels as "provider/model", as the Engine's profile list and its Run API take it; none is a slash-less value.
const modelPair=/^([a-z0-9][a-z0-9._-]{0,63})\/([^\s/][^\s]{0,199})$/;
const pairOf=value=>{ const found=typeof value==='string'?modelPair.exec(value):null; return found?{provider:found[1],model:found[2]}:null; };
const modelText=found=>found?`${found.provider}/${found.model}`:null;
/** @param {any} db @param {string} company */
async function modelRows(db,company) {
 const {data,error}=await db.rpc('company_agent_models',{c:company});
 return error||!Array.isArray(data)?null:data.map(row=>({agent:row.agent,name:row.name,profile:row.profile,own:row.own===true,
  choosable:row.choosable===true}));
}
// Another Agent still runs on this Agent's profile (the worker is moving it off the main Agent's `co-`): a write for one
// would change both, so every per-Agent write refuses it until the move finishes.
const sharesProfile=(rows,row)=>rows.some(found=>found.agent!==row.agent&&found.profile===row.profile);

// What the "Subscription and models" section reads (#29, #179, #938): each Agent's own model as its profile holds it, its
// thinking level, its sub-agent settings and its Fallback; on the Company's screen its image backend and side jobs' models,
// and for the Owner the choices of the Company's default model, which its shared space lists, applied to every Agent
// (lib/default-model.mjs). One Agent's page (`agent`) reads, for the Owner, the choices its own profile lists: the
// Company's screen reads none of them (#2997), as each is the Engine's own work in its one Python process, and each Agent's
// picker there reads its own Agent's when it is reached for (app/settings-models.tsx). No Agent follows a Company model
// and no stored choice is read. Every Agent has sub-agents (#1055).
// Choices that could not be read are null, each where it is offered, and hide nothing a profile holds (#3020): only the
// part whose profiles' models are unread is unread (`models` null).
/** @param {any} db @param {{company:string,agent?:string|null,owner?:boolean}} request */
export async function readCompanyModels(db,{company,agent=null,owner=false}) {
 const target=await companyEngine(company,{reader:db});
 if(!target) return {models:null};
 const rows=await modelRows(db,company);
 if(!rows) return {models:null};
 const companyWide=!(typeof agent==='string'&&agent);
 const wanted=companyWide?rows:rows.filter(row=>row.agent===agent);
 const space=spaceOfCompany(company);
 const root=target.on('default');
 // The profile whose description is read for every Agent's settings and the side jobs: the main Agent's.
 const described=target.on(target.profile??'default');
 // Every Engine read this part makes, for every wanted Agent, asked in one call (#2478): the reads below are then answered
 // from it, so a Company of 20 Agents is one call to the Engine, not one per Agent and route.
 await target.prefetch(modelsPlan({company,main:target.profile,profiles:[...new Set(wanted.map(row=>row.profile))],
  signedOn:target,choosable:wanted.filter(row=>row.choosable).map(row=>row.profile),owner,companyWide}));
 const read=root?await root.models.ofProfiles([...new Set(wanted.map(row=>row.profile))]):{state:'failed',models:null};
 if(read.state!=='found') return {models:null};
 // The Owner's choices are the Engine's list for that profile, offered only where a Provider lists the model and has it
 // on (#620, #735). The access check reads each Provider's list through the same once-per-profile read, so a profile's
 // list is asked of the Engine at most once per request.
 /** @type {Promise<import('./provider-models.mjs').ModelAccess|null>|null} */
 let access=null;
 const accessOnce=()=>access??=readModelAccess(db,{company,engine:target}).catch(()=>null);
 /** @param {string} profile */
 const optionsOf=profile=>target.on(profile)?.models.read()??Promise.resolve({state:'failed',current:null,models:[]});
 // A list holding a provider whose own served list could not be read is unread (#2698): null, so no choice the provider
 // may refuse is offered as the Default, the Fallback or an Agent's model. So is an Owner's list whose Providers could not
 // be read (#2965): which of them are switched on is unknown, which is no Provider offering nothing.
 const optionsAt=async profile=>{ if(!owner) return []; const [found,offered]=await Promise.all([optionsOf(profile),accessOnce()]); return found.state!=='found'?[]:found.unread?.length||!offered?null:offeredModels(found.models,offered); };
 const delegationSettings=engineSettings.filter(entry=>entry.key.startsWith('delegation.'));
 // Each Agent's thinking level and its sub-agent settings, read in the one settings read of its profile.
 const effortSettings=engineSettings.filter(entry=>entry.key==='agent.reasoning_effort');
 const reads=new Map();
 const settingsAt=profile=>{
  if(!reads.has(profile)) reads.set(profile,readSettings(target.on(profile),{list:[...effortSettings,...delegationSettings],root:target.on('default'),described}));
  return reads.get(profile);
 };
 // The Fallback model each profile holds (#937): it is the Agent's own, read from the Engine, never a stored Company
 // value; null when the profile could not be read now.
 const fallbacks=new Map();
 const fallbackAt=profile=>{ if(!fallbacks.has(profile)) fallbacks.set(profile,heldFallbackModel(target.on(profile)).catch(()=>({state:'unreachable'}))); return fallbacks.get(profile); };
 // What each profile makes images with (#1131): the Engine's own answer, read from its image backend route; null when
 // the profile could not be read now. The Company-wide options are the main Agent's, which holds every key the Company's
 // sign-in lends to the other profiles; a single Agent's page draws no image row, so it asks nothing.
 // Each side job's model each profile holds (#1262, lib/side-jobs.mjs), read from its config; the side jobs themselves
 // are the ones the main Agent's description publishes. Asked only for the Company's screen; null when unread.
 const jobs=companyWide?(described?.config.schema()??Promise.resolve({state:'failed'})).then(read=>read.state==='found'?sideJobsOf(read.schema):null,()=>null):null;
 const configs=new Map();
 const sideJobsAt=async profile=>{
  if(!configs.has(profile)) configs.set(profile,target.on(profile)?.config.read().catch(()=>({state:'unreachable'}))??Promise.resolve({state:'failed'}));
  const [listed,read]=await Promise.all([jobs,configs.get(profile)]);
  return listed&&read.state==='found'?Object.fromEntries(listed.map(found=>[found.job,sideJobValue(read.config,found.job)])):null;
 };
 const images=new Map();
 const imagesAt=profile=>{ if(!images.has(profile)) images.set(profile, target.on(profile)?.images.read().catch(()=>({state:'unreachable',active:null,options:null}))??Promise.resolve({state:'failed',active:null,options:null})); return images.get(profile); };
 const agents=await Promise.all(wanted.map(async row=>{
  const [settings,fallback,image,sideJobs]=await Promise.all([settingsAt(row.profile),fallbackAt(row.profile),companyWide?imagesAt(row.profile):null,companyWide?sideJobsAt(row.profile):null]);
  const held=settings.state==='found'?settings.settings:[];
  const effort=held.find(setting=>setting.key==='agent.reasoning_effort')?.value;
  return {id:row.agent,name:row.name,own:row.own,choosable:row.choosable,model:modelText(read.models?.[row.profile]),
   // The choices its own profile lists, on its own page: null when unread.
   ...(companyWide?{}:{options:row.choosable?await optionsAt(row.profile):[]}),
   // An absent level reads as the reference's medium; an Engine that could not be read leaves it unknown (null).
   effort:settings.state==='found'?knownEffort(effort)??effortDefault:null,
   settings:held.filter(setting=>setting.key.startsWith('delegation.')),
   fallback:fallback.state==='found'?{model:fallback.value??null}:null,
   // The backend its profile makes images with (#1131), a fact on the Company's models screen; null when unread.
   ...(companyWide?{image:image?.state==='found'?{name:image.active}:null,sideJobs}:{})};
 }));
 // One Agent's page draws only its own rows, so the shared space's choices are asked for only on a Company-wide read
 // (#661): each is one more Engine read of the model list. The image choices are the main Agent's own rows, read once
 // for the Company; a Company whose Engine does not answer leaves them unknown rather than none.
 const mainImage=companyWide?await imagesAt(target.profile??'default'):null;
 const [options,limits,usage]=await Promise.all([companyWide?optionsAt(space):[],
  // When each provider whose accounts are all out is back (#2705): the shared space's model list says it, for every Role,
  // so the Providers screen says when a stopped Agent answers again. Null when unread.
  companyWide?(target.on(space)?.models.limits()??Promise.resolve(null)).catch(()=>null):null,
  // How much of each subscription is spent (#3707): the same list, whose pool lists the root's subscription accounts
  // where the space holds none of their provider (read_credential_pool), so each is named as the Providers screen names
  // it. The batch asks the list once for all three. Null when unread.
  companyWide?(target.on(space)?.models.usage()??Promise.resolve(null)).catch(()=>null):null]);
 return {models:{default:{options},agents,
  ...(companyWide?{limits,usage}:{}),
  ...(companyWide?{images:mainImage?.state==='found'?{options:mainImage.options}:null}:{}),
  ...(companyWide?{sideJobs:await jobs.then(listed=>listed?{jobs:listed}:null)}:{})}};
}

// An Owner changes one Agent's model (#29): written to that Agent's own profile through the Engine's profile route, read
// back from the profile list and logged. Nothing is remembered here: the profile's model is the Agent's model, and it
// stays as set until an Administrator applies the Company's default model again (#938, lib/default-model.mjs). An Agent
// that keeps the Company profile has no model of its own to change.
/** @param {any} db @param {{company:string,agent?:string|null,value:unknown,timing?:SaveTiming}} request */
async function changeAgentModel(db,{company,agent=null,value,timing}) {
 const pair=pairOf(value);
 if(!pair||typeof agent!=='string'||!agent) return {state:'invalid',problem:'type'};
 const target=await companyEngine(company,{reader:db});
 const root=target?.on('default');
 if(!target||!root) return {state:'noEngine'};
 // A model no switched-on Provider of the Company lists is never written (#620, #939): the pickers do not offer it. Providers
 // that cannot be read now leave the answer to the Engine's own write below, which then cannot be made either.
 // The Providers' access, the Agents and the Engine's profile list are read side by side (#661): none needs another.
 const [access,rows,current]=await (async()=>{
  const accessRead=readModelAccess(db,{company,engine:target}).catch(()=>null);
  const rowsRead=modelRows(db,company);
  const currentRead=rowsRead.then(found=>found?root.models.ofProfiles([...new Set(found.map(row=>row.profile))]):null);
  return Promise.all([accessRead,rowsRead,currentRead]);
 })();
 timing?.mark('reads');
 if(access&&!modelOffered(access,pair)) return {state:'notEnabled'};
 if(!rows||!current) return {state:'failed'};
 if(current.state!=='found') return failureOf(current.state);
 const row=rows.find(found=>found.agent===agent);
 if(!row) return {state:'agentUnknown'};
 if(!row.choosable||!row.own||sharesProfile(rows,row)) return {state:'shared'};
 const before=modelText(current.models?.[row.profile]);
 const writtenState=await root.models.write({profile:row.profile,...pair});
 timing?.mark('engineWrite');
 if(writtenState.state!=='saved') return failureOf(writtenState.state);
 const after=modelText(pair);
 // One row names the model before and after; a save tried again after a lost row completes it, and one that changed
 // nothing writes none (#1545).
 const logged=await logSettingChange(db,{company,agent:row.agent,setting:'model',old:before,new:after,changed:before!==after});
 timing?.mark('record');
 // `running` is the model the profile now holds, so the page can show it without reading itself again (#661).
 return {state:'written',setting:'model',agent:row.agent,model:after,running:after,value:after,...(logged?{}:{logged:false})};
}

// Every write of a Company's Engine settings runs after the one before it for that Company has ended (#436): a Company-wide
// apply (lib/company-apply.mjs) reads every Agent's profile and then writes those that differ, and one Agent's own change
// made between that read and those writes would be lost. Each writer
// below (one setting, or several) takes this
// queue for its whole run: the Owner check, the database reads, the Engine writes and the record of the choice.
const companyWrites=oneAtATime();
// A Company id is a UUID the database reads in either letter case, so the queue's key is its lowercase form: one Company
// is always one queue.
/** @param {unknown} company @param {()=>Promise<any>} work */
const inCompanyQueue=(company,work)=>companyWrites(String(company).toLowerCase(),work);
// Where one save spent its time (#661: the agent_setting_saved line, docs/production-logs.md): each writer marks the
// queue it waited in, the Owner check and its Engine steps on it. No value is ever a mark.
/** @typedef {{mark:(step:string)=>void}} SaveTiming */
/** @param {unknown} company @param {SaveTiming|undefined} timing @param {()=>Promise<any>} work */
const timedQueue=(company,timing,work)=>inCompanyQueue(company,()=>{ timing?.mark('queue'); return work(); });
// Other work that changes an Agent profile's settings (a Company-wide apply, lib/company-apply.mjs) takes the same queue.
export const withCompanySettings=inCompanyQueue;

// An Owner changes one setting for one Agent, or for the whole Company: the same value written to each Agent profile and
// the Company's shared space, because the Engine has no Company level. The answer names each Agent and whether the value
// reached it; a change the Engine holds is one row in the Company log per Agent it changed. No other Company's profile is
// ever named. A model goes through its own Engine route; the sub-agent settings are one Agent's own profile's (#1055).
/** @param {any} db @param {{company:string,agent?:string|null,setting:unknown,value:unknown,list?:EngineSetting[],timing?:SaveTiming}} request */
export const changeCompanySetting=(db,request)=>timedQueue(request.company,request.timing,()=>settingChange(db,request));
/** @param {any} db @param {{company:string,agent?:string|null,setting:unknown,value:unknown,list?:EngineSetting[],timing?:SaveTiming}} request */
async function settingChange(db,{company,agent=null,setting,value,list=engineSettings,timing}) {
 if(engineOwnsSetting(setting)) return {state:'notAllowed'};
 if(heldSetting(setting)) return {state:'held'};
 const entry=settingEntry(setting,list);
 const oneAgent=typeof agent==='string'&&agent!=='';
 // A setting not on the list is one the Engine's description publishes, written to one Agent's own profile alone
 // (#1212); writeSetting reads the description and checks the value. Only a listed setting is written Company-wide.
 if(!entry&&(!oneAgent||typeof setting!=='string')) return {state:'unknown'};
 if(entry&&entry.where!=='profile') return {state:'installOnly'};
 // Checked on the server for every write: a person who is not an active Owner of the Company changes nothing.
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 timing?.mark('owner');
 if(error||owner!==true) return {state:'notAllowed'};
 if(entry?.key==='model') return changeAgentModel(db,{company,agent,value,timing});
 if(entry?.key.startsWith('delegation.')&&!oneAgent) return {state:'invalid',problem:'type'};
 const target=await companyEngine(company,{reader:db});
 if(!target) return {state:'noEngine'};
 const rows=await companyAgents(db,company);
 if(!rows) return {state:'failed'};
 const write=(profile)=>{ const on=target.on(profile); return on?writeSetting(on,{setting,value,list}):Promise.resolve(writeState('failed')); };
 if(oneAgent) {
  const row=rows.find(found=>found.agent===agent);
  if(!row) return {state:'agentUnknown'};
  if(sharesProfile(rows,row)) return {state:'shared'};
  const result=await write(row.profile);
  if(result.state==='invalid') return {state:'invalid',problem:result.problem};
  if(!written(result.state)) return failureOf(result.state==='owned'?'notAllowed':result.state);
  // One row per Agent it changed; a save tried again after a lost row completes it, and one that changed nothing writes
  // none (#1545).
  const logged=await logSettingChange(db,{company,agent:row.agent,setting:/** @type {string} */(setting),old:result.old,new:result.new,changed:result.state==='saved'});
  // `value` is the value the Engine reports after the write, read back from the profile's saved settings (#1212).
  return {state:'written',setting,value:result.new,agents:[{agent:row.agent,name:row.name,written:true}],...(logged?{}:{logged:false})};
 }
 const agents=rows;
 const profiles=[...new Set(agents.map(row=>row.profile))];
 const space=`cs-${company.replaceAll('-','')}`;
 /** @type {Map<string,any>} */
 const states=new Map();
 // Each profile is its own config on the Engine, so the Agents' profiles and the shared space are written at the same
 // time: written one after another, a Company-wide change waited on every profile in turn (#417).
 for(const [profile,result] of await Promise.all([...profiles,space].map(async profile=>[profile,await write(profile)]))) states.set(profile,result);
 let logged=true;
 for(const row of agents) {
  const result=states.get(row.profile);
  if(written(result?.state)) logged=(await logSettingChange(db,{company,agent:row.agent,setting:/** @type {string} */(setting),old:result.old,new:result.new,changed:result.state==='saved'}))&&logged;
 }
 const spaceState=states.get(space);
 return {state:'written',setting,value,agents:agents.map(row=>({agent:row.agent,name:row.name,written:written(states.get(row.profile)?.state)})),
  space:written(spaceState?.state),...(logged?{}:{logged:false})};
}

// Several of one Agent's settings saved together, as the sub-agent model is: its model id and the provider it runs on are
// two keys the Engine reads apart (hermes_cli/config_defaults.py 1316-1317), so one choice of provider/model is one save
// of both. Every value is checked before the Engine is called, the changed keys go in ONE config update (the Engine merges
// the body under its lock), and both are read back before the save counts; one log row follows per key that changed. The
// first refusal, from the database or the Engine, stops the save before anything is written.
/** @param {any} db @param {{company:string,agent?:string|null,settings:Record<string,unknown>,was?:Record<string,string[]>,list?:EngineSetting[]}} request */
export const changeCompanySettings=(db,request)=>timedQueue(request?.company,request?.timing,()=>settingsChange(db,request));
/** @param {any} db @param {{company:string,agent?:string|null,settings:Record<string,unknown>,was?:Record<string,string[]>,list?:EngineSetting[]}} request */
async function settingsChange(db,{company,agent=null,settings,was,list=engineSettings}) {
 if(!settings||typeof settings!=='object'||Array.isArray(settings)||!Object.keys(settings).length) return {state:'invalid'};
 const keys=Object.keys(settings);
 // Every value is valid for its listed setting before any call that writes, so a bad second value never follows a good
 // first one into the Engine.
 for(const key of keys) {
  if(engineOwnsSetting(key)) return {state:'notAllowed'};
  const entry=settingEntry(key,list);
  if(!entry) return {state:'unknown'};
  if(entry.where!=='profile') return {state:'installOnly'};
  if(entry.key==='model') return {state:'profileOnly'};
 }
 // Checked on the server for every write: a person who is not an active Owner of the Company changes nothing.
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return {state:'notAllowed'};
 if(keys.some(key=>key.startsWith('delegation.'))&&(typeof agent!=='string'||!agent)) return {state:'invalid',problem:'type'};
 // The Company-wide form keeps #125's per-setting route; the sub-agent pair is one Agent's own profile, saved together.
 if(typeof agent!=='string'||!agent) {
  let answer={state:'written',settings:keys};
  for(const [setting,value] of Object.entries(settings)) {
   const result=await settingChange(db,{company,agent,setting,value,list});
   if(result.state!=='written') return result;
   answer={...result,settings:keys};
  }
  return answer;
 }
 const rows=await companyAgents(db,company);
 if(!rows) return {state:'failed'};
 const row=rows.find(found=>found.agent===agent);
 if(!row) return {state:'agentUnknown'};
 if(sharesProfile(rows,row)) return {state:'shared'};
 const target=await companyEngine(company,{reader:db});
 if(!target) return {state:'noEngine'};
 const connection=target.on(row.profile);
 if(!connection) return {state:'failed'};
 // Every value is checked, the changed keys go in one config body and each is read back (writeSettings).
 const result=await writeSettings(connection,{pairs:keys.map(key=>[key,settings[key]]),was,list});
 if(result.state==='invalid') return {state:'invalid',problem:result.problem};
 if(result.state!=='saved'&&result.state!=='unchanged') return {state:result.state,...(result.values?.length?{old:result.values[0].old}:{})};
 let logged=true;
 // One row per key, the value before and after each; a save tried again after a lost row completes it, and one that
 // changed nothing writes none (#1545).
 for(const {key,old,new:value} of result.values??[]) logged=(await logSettingChange(db,{company,agent:row.agent,setting:key,old,new:value,changed:!sameValue(old,value)}))&&logged;
 // `values`: what each key holds now, a list with another Administrator's lines included (#4246).
 return {state:'written',setting:keys[0],settings:keys,values:Object.fromEntries((result.values??[]).map(({key,new:value})=>[key,value])),agents:[{agent:row.agent,name:row.name,written:true}],...(logged?{}:{logged:false})};
}
