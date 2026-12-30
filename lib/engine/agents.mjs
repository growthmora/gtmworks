import { inheritedSettings, isAgentProfile, profileConfig } from '../agent-toolsets.mjs';
import { engineRequest, isHermesAddressAllowed, onProfile } from './transport.mjs';
import { downloadTime } from './sessions.mjs';
import { readConfig, readConfigDefaults, readSavedConfig, writeConfig } from './config.mjs';
import { canAnswer, fallbackChainOf, readFallbackChain, readProfileModels, sameChain, writeFallbackChain, writeProfileModel } from './models.mjs';
import { pruneSignIns } from './app-sign-ins.mjs';
import { nameUnnamedAgentProfile } from './plugin.mjs';
import { defaultModel, keyProfile, providerTable, spaceState } from './providers.mjs';
import { spaceName } from './skills.mjs';
import { restoreBuiltInSkills, reviewSkillOn } from './skill-hub.mjs';
import { redact } from '../redact.mjs';
import { missingVoice, speechEnvs } from './speech.mjs';
import { toolKeyTable } from './tool-keys.mjs';
import { companyEfforts } from '../engine-effort.mjs';
import { toldOf } from './roster.mjs';
import { agentName, boundedJson, manage, modelOf, noAgent, noProfile, query, reachable, refusal, stepState } from './wire.mjs';

export async function createAgent(connection,{name,instructions,model=null}) {
 const pair=model?modelOf(model):null;
 if(!agentName.test(name)||typeof instructions!=='string'||model&&!pair) return noAgent('failed');
 if(!reachable(connection)) return noAgent('unreachable');
 try {
  const made=await manage(connection,'/api/profiles',{method:'POST',body:{name,soul:instructions}});
  if(made.response.status===400&&typeof made.result?.detail==='string'&&made.result.detail.includes('already exists')) return noAgent('exists');
  if(!made.response.ok) return noAgent(made.response.status===400?'failed':refusal(made.response));
  if(made.result?.ok!==true||made.result.name!==name) return noAgent('failed');
  // A 200 alone is not trusted: each step answers ok:true when it was applied.
  const steps=[...(pair?[[`/api/profiles/${encodeURIComponent(name)}/model`,{provider:pair[0],model:pair[1]}]]:[]),
   [`/api/env?profile=${encodeURIComponent(name)}`,{key:'API_SERVER_KEY',value:connection.key}]];
  for(const [path,body] of steps) {
   const step=await manage(connection,path,{method:'PUT',body});
   if(!step.response.ok||step.result?.ok!==true) return noAgent('failed');
  }
  return {state:'created',agent:{name,instructions,model:pair?model:null,ready:true}};
 } catch { return noAgent('unreachable'); }
}
// The Abouts of the profiles named, from gtmworks's plugin (#4510, gtmworks-plugin/roster.py), which reads that one line of
// each; the Engine's list reads every profile's model, gateway and Skills for it. A profile the Engine lost has none. An
// Engine whose plugin does not answer is asked for its list, as before.
/** @param {any} connection @param {string[]} profiles @returns {Promise<{state:'found',descriptions:Record<string,string>}|{state:'refused'|'unreachable'}>} */
export async function readAbouts(connection,profiles) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const told=await toldOf(connection,'abouts',profiles);
  return told?{state:'found',descriptions:Object.fromEntries(Object.entries(told).filter(([,about])=>typeof about==='string'))}:await listProfiles(connection);
 } catch { return {state:'unreachable'}; }
}
// Every profile the Engine holds, by name, as its management listener lists them, with its description: the About every
// screen shows is the Engine's own (#2104). A profile the Engine lost is absent, and this release never makes it again
// (#1058): the read that draws an Agent finds it missing.
/** @param {any} connection @returns {Promise<{state:'found',names:string[],descriptions:Record<string,string>}|{state:'refused'|'unreachable'}>} */
export async function listProfiles(connection) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const listed=await manage(connection,'/api/profiles');
  if(!listed.response.ok) return {state:refusal(listed.response)};
  const profiles=Array.isArray(listed.result?.profiles)?listed.result.profiles:[];
  const names=profiles.flatMap((/** @type {any} */ one)=>typeof one?.name==='string'?[one.name]:[]);
  const descriptions=Object.fromEntries(profiles.flatMap((/** @type {any} */ one)=>typeof one?.name==='string'?[[one.name,typeof one?.description==='string'?one.description:'']]:[]));
  return {state:'found',names,descriptions};
 } catch { return {state:'unreachable'}; }
}
// An Agent's About as its profile holds it now, read from the same profile list the page reads it by: a save compares the
// words before and after its write, so a row names a change only when the words changed (#1545). An Engine that cannot be
// read is that state, as every read here answers.
/** @param {any} connection @param {string} name @returns {Promise<{state:'found',description:string}|{state:'missing'|'refused'|'unreachable',description:null}>} */
export async function readAgentDescription(connection,name) {
 if(!agentName.test(name)) return {state:'missing',description:null};
 if(!reachable(connection)) return {state:'unreachable',description:null};
 try {
  const listed=await manage(connection,'/api/profiles');
  if(!listed.response.ok) return {state:refusal(listed.response),description:null};
  const profile=Array.isArray(listed.result?.profiles)?listed.result.profiles.find(found=>found?.name===name):undefined;
  if(!profile) return {state:'missing',description:null};
  return {state:'found',description:typeof profile.description==='string'?profile.description:''};
 } catch { return {state:'unreachable',description:null}; }
}
export async function readAgent(connection,name) {
 if(!agentName.test(name)) return noAgent('missing');
 if(!reachable(connection)) return noAgent('unreachable');
 try {
  const listed=await manage(connection,'/api/profiles');
  if(!listed.response.ok) return noAgent(refusal(listed.response));
  const profile=Array.isArray(listed.result?.profiles)?listed.result.profiles.find(found=>found?.name===name):undefined;
  if(!profile) return noAgent('missing');
  const soul=await manage(connection,`/api/profiles/${encodeURIComponent(name)}/soul`);
  if(!soul.response.ok) return noAgent(refusal(soul.response));
  // Ready when the Run API of that profile accepts the connection's key: a Run can then start for the Agent.
  const capabilities=await engineRequest(connection,{path:onProfile(name,'/v1/capabilities')});
  const text=value=>typeof value==='string'&&value?value:null;
  const [provider,model]=[text(profile.provider),text(profile.model)];
  // The name the person gave it, its About and its title are the Engine's own (v0.23.0 GET /api/profiles): gtmworks
  // never invents one (#161). No management route writes a named profile's display_name, so nothing here writes it.
  return {state:'found',agent:{name,instructions:typeof soul.result?.content==='string'?soul.result.content:'',model:provider&&model?`${provider}/${model}`:null,ready:capabilities.ok,
   displayName:text(profile.display_name),description:typeof profile.description==='string'?profile.description:'',descriptionAuto:profile.description_auto!==false,botTitle:text(profile.bot_title)}};
 } catch { return noAgent('unreachable'); }
}
// An Agent's About is its profile's description, written as a person wrote it (v0.23.0 PUT
// /api/profiles/{name}/description, hermes_cli/web_routers/profiles.py 1042-1053): the Engine trims it, stores it with
// description_auto false and answers what it kept, which is what the page then shows. The Engine sets no length limit.
/** @param {any} connection @param {{name:string,description:string}} change @returns {Promise<{state:'written',description:string}|{state:'refused'|'unreachable'|'failed',description:null}>} */
export async function writeAgentAbout(connection,{name,description}) {
 if(!agentName.test(name)||typeof description!=='string') return {state:'failed',description:null};
 if(!reachable(connection)) return {state:'unreachable',description:null};
 try {
  const written=await manage(connection,`/api/profiles/${encodeURIComponent(name)}/description`,{method:'PUT',body:{description}});
  if(!written.response.ok||written.result?.ok!==true) return {state:stepState(written),description:null};
  return typeof written.result.description==='string'?{state:'written',description:written.result.description}:{state:'failed',description:null};
 } catch { return {state:'unreachable',description:null}; }
}

// A Company's own profile in the Engine (ADR 0014): its own home, so its memory, skills, sessions and model sign-in,
// with what is an Agent's own written once (#1057, spec #1054): its Run API key, its start folder (lib/agent-toolsets.mjs
// profileConfig), its voice (speech.mjs missingVoice, #4758), and, given `shared`, the one line that reads the Company's
// shared Skills folder (skills.external_dirs) and its lock on each of the Company's locked shared Skills (#1155), so the Agent's own skill_manage refuses to rewrite
// what every Agent reads (docs/engine-probes/profile-setup.md, question 5; docs/engine-probes/locked-skills.md). Nothing
// reads them back later, and nothing writes them again: a line an Administrator removes in the Engine's own dashboard
// stays removed (vault decision 0094). The voice alone is given again to a profile that names none, at the worker's start
// (lib/profile-cleanup.mjs): the Engine's own default makes no sound for Arabic.
// It is made in steps like an Agent's (ADR 0011): the profile with its soul, then its Run API key, then its settings;
// each step answers ok:true. The name is derived from the Company's id and reserved for that Company, so a profile
// already there under that name is a create that stopped part way: it is finished, never left held. A profile is never
// cloned from another, so it starts with no memory.
// The Engine seeds its built-in Skills as a step of its own, and answers ok:true when that failed, the reason in `warnings`
// (v1.1.0 hermes_cli/profile_provision.py): a profile without the Skill reviews need is never configured (#5072). The reason
// goes to the log, and the next call restores them on the profile already there (skill-hub.mjs restoreBuiltInSkills).
// An Agent's profile is given the main Agent's default model, Fallback model, image and video backends, side-job models,
// the Company's auto-archive keys and the other settings an Administrator may set, but those that delete by themselves
// (inheritedSettings), as it is made
// (`mainAgent`, the main Agent's profile; #937, #1131, #1262, #3707, #3912): the Engine has no Company level, so a new Agent starts on what the main Agent holds, read from the Engine. A
// main Agent that cannot be read now leaves the profile unrecorded, so the worker makes it again later; once made,
// nothing writes them again but a person.
// The Engine holds every Agent's tools, approvals and Screen for every profile (scripts/engine-managed.yml, ADR 0040):
// nothing is written into the profile for them, and nothing reads them back. Its two write approvals are among them
// (#1483): every Agent learns by itself, whatever the main Agent's profile holds, so they are never given.
/** @param {any} connection @param {{name:string,soul:string,config:object,noSkills?:boolean,mainAgent?:string|null,shared?:{folder:string,skills:string[]}|null,displayName?:string|null,effort?:string|null,archiveOf?:string|null}} profile */
export async function provideProfile(connection,{name,soul,config,noSkills=false,mainAgent=null,shared=null,displayName=null,effort=null,archiveOf=null}) {
 if(!agentName.test(name)||typeof soul!=='string'||!config||typeof config!=='object') return noProfile('failed');
 if(shared&&(typeof shared.folder!=='string'||!shared.folder.startsWith('/')||!Array.isArray(shared.skills)||!shared.skills.length||!shared.skills.every(skill=>agentName.test(skill)))) return noProfile('failed');
 if(!reachable(connection)) return noProfile('unreachable');
 try {
  const made=await manage(connection,'/api/profiles',{method:'POST',body:{name,soul,...(noSkills?{no_skills:true}:{})}});
  const exists=made.response.status===400&&typeof made.result?.detail==='string'&&made.result.detail.includes('already exists');
  if(!exists&&!made.response.ok) return noProfile(made.response.status===400?'failed':refusal(made.response));
  if(!exists&&(made.result?.ok!==true||made.result.name!==name)) return noProfile('failed');
  if(!noSkills) {
   const review=await reviewSkillOn(connection,name);
   if(review==='lacking'&&!exists) {
    const why=(Array.isArray(made.result.warnings)?made.result.warnings:[]).filter((/** @type {unknown} */ line)=>typeof line==='string').join('; ');
    console.error('Agent made without the built-in Skills:',name,redact(why.replaceAll(connection.key,'[redacted]'))||'the Engine gave no reason');
    return noProfile('failed');
   }
   const reviewState=review==='lacking'?(await restoreBuiltInSkills({...connection,profile:name})).state:review;
   if(!['held','kept','restored'].includes(reviewState)) return noProfile(reviewState==='missing'?'failed':reviewState);
  }
  const key=await manage(connection,`/api/env${query(name)}`,{method:'PUT',body:{key:'API_SERVER_KEY',value:connection.key}});
  if(!key.response.ok||key.result?.ok!==true) return noProfile(stepState(key));
  if(mainAgent&&mainAgent!==name) { const given=await takeMainAgentSettings(connection,{from:mainAgent,to:name}); if(given) return noProfile(given); }
  if(archiveOf&&archiveOf!==name) { const given=await takeCompanyArchive(connection,{from:archiveOf,to:name}); if(given) return noProfile(given); }
  // The Company's default thinking level is written into the new profile's own setting (#3986).
  const level=typeof effort==='string'&&companyEfforts.includes(effort)?effort:null;
  const ownConfig=level?{...config,agent:{...(config&&typeof config==='object'&&!Array.isArray(config)&&config.agent&&typeof config.agent==='object'&&!Array.isArray(config.agent)?config.agent:{}),reasoning_effort:level}}:config;
  // A profile already there (a make that stopped, an Agent's file) may hold a voice of its own: it is kept (#4758).
  const held=await readSavedConfig({...connection,profile:name});
  if(held.state!=='found') return noProfile(held.state);
  const voiced={...ownConfig,...missingVoice(held.config)};
  const own=shared?{...voiced,skills:{...(/** @type {any} */(voiced).skills||{}),external_dirs:[shared.folder]}}:voiced;
  const written=await manage(connection,`/api/config${query(name)}`,{method:'PUT',body:{config:own}});
  if(!written.response.ok||written.result?.ok!==true) return noProfile(stepState(written));
  // Each lock is the profile's own (a lock on the space does not cover its Agents); a Skill must be listed to lock it, so a
  // space that lost one leaves the profile unrecorded.
  for(const skill of shared?.skills??[]) {
   const locked=await manage(connection,`/api/skills/lock${query(name)}`,{method:'PUT',body:{name:skill,locked:true}});
   if(locked.response.status===404) return noProfile('failed');
   if(!locked.response.ok||locked.result?.ok!==true||locked.result.locked!==true) return noProfile(stepState(locked));
  }
  // The name people call the Agent by, written last in the same make (#2391): a profile whose key, settings or locks did
  // not finish is never named, so the team tools never list a half-made Agent. Never over a name it already shows. A write
  // the Engine refuses fails the make, and the next call finishes it through the existing profile above.
  if(typeof displayName==='string'&&displayName.trim()) {
   const named=await nameUnnamedAgentProfile(connection,{profile:name,name:displayName});
   if(named.state!=='renamed') return noProfile(named.state==='missing'||named.state==='invalid'?'failed':named.state);
  }
  return {state:'configured'};
 } catch { return noProfile('unreachable'); }
}
// The main Agent's model, fallback chain, image and video backends given to a new profile, each read back: null when it holds them, else the state it stopped in. A model on a custom endpoint is not
// given, as giveProviders does not: no route gives its address back. The Engine checks a model against the profile's own
// keys (web_routers/profiles.py 124-150), and a new profile holds no API key until the Company's are copied into it once
// it is made (giveProviders, from the worker's key wait), so a model it refuses here does not hold the profile back:
// giveProviders gives it the main Agent's model then. The image backend is the Engine's own `image_gen.provider` (#1131): a new Agent makes images the way
// the main Agent does, with no new key and no choice of its own; that holds for gtmworks's own plugin's backend `codex-gemini`
// too (#3697, gtmworks-plugin/image_fallback.py), registered on every profile, whose cap and ledger are the Engine's, not
// the profile's. It makes videos with the main Agent's `video_gen.provider` the same way (#3707). Its side jobs run on the
// main Agent's models (#1262).
// Each side job's route in a saved config (#1262): the provider and model of a block `auxiliary.<job>` that names one,
// never its address or key (lib/side-jobs.mjs).
/** @param {any} config @returns {Record<string,Record<string,string>>} */
const sideJobRoutes=config=>{
 const blocks=config?.auxiliary;
 if(!blocks||typeof blocks!=='object'||Array.isArray(blocks)) return {};
 return Object.fromEntries(Object.entries(blocks).filter(([name,block])=>/^[a-z0-9][a-z0-9_]{0,63}$/.test(name)&&block&&typeof block==='object'&&!Array.isArray(block))
  .map(([name,block])=>[name,Object.fromEntries(['provider','model'].filter(key=>typeof block[key]==='string').map(key=>[key,block[key]]))])
  .filter(([,route])=>Object.keys(route).length));
};
const providerOf=(config,toolset)=>{ const value=config?.[toolset]?.provider; return typeof value==='string'&&value?value:null; };
/** @param {any} connection @param {{from:string,to:string}} copy */
async function takeMainAgentSettings(connection,{from,to}) {
 if(!agentName.test(from)) return 'failed';
 // The main Agent's saved config is read once: its fallback chain, image backend and side jobs. The new profile's own is
 // read beside it, so a value it already holds is never written again.
 const [saved,target,models,held]=await Promise.all([readSavedConfig({...connection,profile:from}),readFallbackChain({...connection,profile:to}),
  readProfileModels(connection,[from,to]),readSavedConfig({...connection,profile:to})]);
 if(saved.state!=='found') return saved.state;
 if(target.state!=='found') return target.state;
 if(models.state!=='found') return models.state;
 if(held.state!=='found') return held.state;
 const source=fallbackChainOf(saved.config);
 if(!sameChain(target.chain,source.chain)) {
  const written=await writeFallbackChain({...connection,profile:to},{chain:source.chain,legacy:target.legacy});
  if(written.state!=='saved') return written.state;
 }
 const model=models.models?.[from]; const own=models.models?.[to];
 if(model&&model.provider!=='custom'&&!(own&&own.provider===model.provider&&own.model===model.model)) {
  const written=await writeProfileModel(connection,{profile:to,...model});
  if(written.state!=='saved'&&written.state!=='failed') return written.state;
 }
 // Its image and video backends (#1131, #3707): each toolset's `provider` the main Agent holds and the new one does not.
 for(const toolset of ['image_gen','video_gen']) {
  const backend=providerOf(saved.config,toolset);
  if(!backend||providerOf(held.config,toolset)===backend) continue;
  const written=await writeConfig({...connection,profile:to},{[toolset]:{provider:backend}});
  if(written.state!=='written') return written.state;
  const after=await readSavedConfig({...connection,profile:to});
  if(after.state!=='found') return after.state;
  if(providerOf(after.config,toolset)!==backend) return 'mismatch';
 }
 // Each side job's model (#1262, lib/side-jobs.mjs): the provider and model of every block the main Agent's saved config
 // names one for, never its address or key, written in one body and read back.
 const routes=sideJobRoutes(saved.config);
 const owned=sideJobRoutes(held.config);
 const missing=Object.fromEntries(Object.entries(routes).filter(([name,route])=>Object.entries(route).some(([key,value])=>owned[name]?.[key]!==value)));
 if(Object.keys(missing).length) {
  const written=await writeConfig({...connection,profile:to},{auxiliary:missing});
  if(written.state!=='written') return written.state;
  const after=sideJobRoutes((await readSavedConfig({...connection,profile:to})).config);
  if(!Object.entries(missing).every(([name,route])=>Object.entries(route).every(([key,value])=>after[name]?.[key]===value))) return 'mismatch';
 }
 const archive=await takeArchiveKeys(connection,{to,saved:saved.config,held:held.config});
 return archive??takeInheritedSettings(connection,{to,saved:saved.config});
}
// The other settings an Administrator may set, so one applied to every Agent holds for this one too (lib/agent-toolsets.mjs
// inheritedSettings): what the new profile does not run with already, written in one body and read back.
const isBlock=value=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
const notHeld=(wanted,held)=>Object.fromEntries(Object.entries(wanted).flatMap(([key,value])=>{
 if(isBlock(value)) { const inner=notHeld(value,held?.[key]); return Object.keys(inner).length?[[key,inner]]:[]; }
 return JSON.stringify(value)===JSON.stringify(held?.[key])?[]:[[key,value]];
}));
/** @param {any} connection @param {{to:string,saved:any}} copy */
async function takeInheritedSettings(connection,{to,saved}) {
 const defaults=await readConfigDefaults(connection);
 if(defaults.state!=='found') return defaults.state;
 const wanted=inheritedSettings(saved,defaults.config);
 if(!Object.keys(wanted).length) return null;
 const held=await readConfig({...connection,profile:to});
 if(held.state!=='found') return held.state;
 const missing=notHeld(wanted,held.config);
 if(!Object.keys(missing).length) return null;
 const written=await writeConfig({...connection,profile:to},missing);
 if(written.state!=='written') return written.state;
 const after=await readConfig({...connection,profile:to});
 if(after.state!=='found') return after.state;
 return Object.keys(notHeld(missing,after.config)).length?'mismatch':null;
}
// The Company's auto-archive (#3912): the three `sessions` keys the Company control writes into every Agent, so a new
// Agent, one copied from another Company included (`archiveOf`), starts with the Company's choice, read from the main
// Agent's profile and never stored in gtmworks.
/** @param {any} connection @param {{to:string,saved:any,held:any}} copy */
async function takeArchiveKeys(connection,{to,saved,held}) {
 const archiveKeys=['auto_archive','auto_archive_days','min_interval_hours'];
 const sessions=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:{};
 const source=sessions(saved.sessions), own=sessions(held.sessions);
 const missing=Object.fromEntries(archiveKeys.filter(key=>key in source&&own[key]!==source[key]).map(key=>[key,source[key]]));
 if(!Object.keys(missing).length) return null;
 const written=await writeConfig({...connection,profile:to},{sessions:missing});
 if(written.state!=='written') return written.state;
 const after=sessions((await readSavedConfig({...connection,profile:to})).config?.sessions);
 return Object.entries(missing).every(([key,value])=>after[key]===value)?null:'mismatch';
}
/** @param {any} connection @param {{from:string,to:string}} copy */
async function takeCompanyArchive(connection,{from,to}) {
 if(!agentName.test(from)) return 'failed';
 const [saved,held]=await Promise.all([from,to].map(profile=>readSavedConfig({...connection,profile})));
 if(saved.state!=='found') return saved.state;
 if(held.state!=='found') return held.state;
 return takeArchiveKeys(connection,{to,saved:saved.config,held:held.config});
}
// The toolsets a Run on this profile gets, as the profile's own Run API reports them (Hermes applies the platform list
// and then agent.disabled_toolsets). Any profile is read, a pasted one too: it is only read, never changed.
/** @param {{address:string,profile:string,key:string}} connection */
export async function readToolsets(connection) {
 if(!isHermesAddressAllowed(connection.address)||!/^[a-zA-Z0-9_-]{1,100}$/.test(connection.profile)) return noProfile('unreachable');
 try {
  const response=await engineRequest(connection,{path:onProfile(connection.profile,'/v1/toolsets')});
  const result=await boundedJson(response);
  // Hermes answers 404 for a profile it does not serve (it was removed, or its data was not restored with a backup).
  if(response.status===404&&typeof result?.error==='string'&&result.error.includes('Unknown or unconfigured profile')) return noProfile('missing');
  if(!response.ok) return noProfile([401,403].includes(response.status)?'refused':'unreachable');
  if(!Array.isArray(result?.data)) return noProfile('failed');
  return {state:'found',toolsets:result.data.filter(toolset=>toolset?.enabled===true&&typeof toolset.name==='string').map(toolset=>toolset.name)};
 } catch { return noProfile('unreachable'); }
}

// An Agent's own profile (ADR 0016), made as a Company's is: its soul, the connection's key as its Run API key, and its
// start folder; the managed configuration gives it every Agent's tools, approvals and Screen (ADR 0040). Only an Agent's
// reserved name (ag-<agent id>) is provided, since a profile already there under it is finished, and finishing any other
// name would rewrite another profile's key.
/** @param {any} connection @param {{name:string,instructions:string,mainAgent?:string|null,shared?:{folder:string,skill:string}|null,displayName?:string|null}} agent @returns {Promise<import('../engine.mjs').ProvidedAgent>} */
// `mainAgent` is the main Agent's profile, whose model, Fallback model and image backend the new profile starts with
// (#937, #1131).
// `shared` is the Company's shared Skills folder and Skill, written into the profile as it is made (#1057).
// `displayName` is the name the person gave the Agent, written to the profile as it is made (#2391): Lead's team tools
// find an Agent by the Engine's name to show, so a profile made without one is an Agent they say does not exist.
export async function provideAgent(connection,{name,instructions,mainAgent=null,shared=null,displayName=null,effort=null}) {
 if(!isAgentProfile(name)||typeof instructions!=='string') return {state:'failed'};
 const made=await provideProfile(connection,{name,soul:instructions,config:profileConfig(name),mainAgent,shared,displayName,effort});
 if(made.state!=='configured') return {state:made.state==='missing'?'failed':made.state};
 const answers=await canAnswer(connection,name);
 return {state:answers==='answers'?'provided':answers};
}

// An Agent's own profile given the Company's Providers as they stand (#660, spec #611; GLOSSARY: Provider). A
// subscription needs nothing: it is the Engine root's, which every profile reads, in the Owner's order (ADR 0018, #621).
// Each API key the Company's shared space holds is read on the Engine's own reveal route and written straight into the
// profile: it never leaves this process or reaches a log. A profile with no model of its own, or one it cannot answer with, then takes the model the Company's keeper
// (Lead) runs on, or, when that one names none or a custom endpoint no route gives back, the first model the space lists
// for a key it holds. Its model and Fallback model it took from the main Agent when it was made (provideProfile, #937).
// It is
// given the Company's tools' keys (#1132) and its speech (giveSpeech, #863): the speech keys and the `stt` options the space holds.
// `provided` once the profile can answer; `noModel` when the Company has no account that gives it a model.
/** @param {any} connection @param {{name:string,space:string,keeper:string}} target @returns {Promise<import('../engine.mjs').ProvidedAgent>} */
export async function giveProviders(connection,{name,space,keeper}) {
 if(!isAgentProfile(name)||typeof space!=='string'||!spaceName.test(space)||typeof keeper!=='string'||!keyProfile.test(keeper)||keeper.startsWith('cs-')) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const table=await providerTable(connection,space);
  if(table.state!=='found') return {state:spaceState(table.state)};
  const held=table.rows.filter(row=>row.set);
  const copied=await copyKeys(connection,{from:space,to:name,rows:held});
  if(copied) return {state:copied};
  // The tools' keys the space holds (#1132), each written straight into the profile as a Provider's key is.
  const tools=await toolKeyTable(connection,space);
  if(tools.state!=='found'||!tools.rows) return {state:spaceState(tools.state)};
  const toolCopied=await copyKeys(connection,{from:space,to:name,rows:tools.rows.filter(row=>row.set&&!held.some(one=>one.env===row.name)).map(row=>({env:row.name}))});
  if(toolCopied) return {state:toolCopied};
  // Every pass ends with the profile holding no Provider's or tool's key the space does not: a key removed while an
  // earlier pass copied it, whose clean-up did not finish then, is taken now, so the wait stays until it is gone.
  const stale=await dropStale(connection,{from:space,to:name});
  if(stale) return {state:spaceState(stale)};
  const spoken=await giveSpeech(connection,{from:space,to:name,given:held.map(row=>row.env)});
  if(spoken) return {state:spoken};
  // The new Agent starts on the main Agent's model (#938), now that its keys are in: the model it was made with may have
  // been refused before them (provideProfile). A main Agent on a custom endpoint, or a model the Engine refuses here,
  // leaves the profile's own model while it answers; one that cannot is replaced by the first model the space lists for a
  // key it holds, as a missing one is.
  const models=await readProfileModels(connection,[name,keeper,'default']);
  if(models.state!=='found') return {state:models.state};
  const own=models.models?.[name]; const lead=models.models?.[keeper];
  const same=(one,other)=>!!one&&!!other&&one.provider===other.provider&&one.model===other.model;
  // A model the profile was not made with (the Engine starts one on the launch profile's) was chosen for it: the file an
  // Agent was imported from named it, or an Administrator picked it meanwhile. It stays while it can answer.
  if(own&&!same(own,lead)&&!same(own,models.models?.default)) {
   const chosen=await canAnswer(connection,name);
   if(chosen!=='noModel') return {state:chosen==='answers'?'provided':chosen};
  }
  let current=own;
  if(lead&&lead.provider!=='custom'&&!same(own,lead)) {
   const given=await manage(connection,`/api/profiles/${encodeURIComponent(name)}/model`,{method:'PUT',body:{provider:lead.provider,model:lead.model}});
   if(given.response.ok&&given.result?.ok===true) current=lead;
  }
  const before=await canAnswer(connection,name);
  if(before!=='noModel') return {state:before==='answers'?'provided':before};
  const pick=await firstKeyModel(connection,space,held);
  if(!pick||same(current,pick)) return {state:'noModel'};
  const picked=await manage(connection,`/api/profiles/${encodeURIComponent(name)}/model`,{method:'PUT',body:{provider:pick.provider,model:pick.model}});
  if(!picked.response.ok||picked.result?.ok!==true) return {state:stepState(picked)};
  const answers=await canAnswer(connection,name);
  return {state:answers==='answers'?'provided':answers};
 } catch { return {state:'unreachable'}; }
}
// A removal that left the Company no key keeps the wait of each Agent on its own profile (#1152): a worker pass that
// revealed the key before the removal may have written it after, and the Engine may have failed that pass's clean-up.
// This takes from the profile every Provider's and tool's key the Company's space does not hold, as each giveProviders
// pass ends (dropStale), and reveals nothing. `taken` once the profile holds none, a profile the Engine does not hold
// included; else the state it stopped in, and the wait stays for the next pass.
/** @param {any} connection @param {{name:string,space:string}} target @returns {Promise<{state:string}>} */
export async function takeRemovedKeys(connection,{name,space}) {
 if(!isAgentProfile(name)||typeof space!=='string'||!spaceName.test(space)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const stale=await dropStale(connection,{from:space,to:name});
  return {state:!stale||stale==='missing'?'taken':stale};
 } catch { return {state:'unreachable'}; }
}
// Each of `rows`, the keys one profile holds, read on the Engine's own reveal route and written straight into another
// profile: the value never leaves this process or reaches a log. Null when done, else the state it stopped in.
// A key change can run while this copies (a removal or a replacement on the web server, this on the worker): what was
// revealed may be gone from the space, or replaced, by the time it is written. So once written, the two profiles' rows are
// read again and compared by the Engine's own redacted preview, which stays in this process: a key the space no longer
// holds is taken from the profile, and one the space now holds another value of is copied again. A removal that ran
// before that read is seen by it; one that ran after takes the key from this profile itself, as it is among its profiles.
/** @param {any} connection @param {{from:string,to:string,rows:{env:string}[]}} copy */
async function copyKeys(connection,{from,to,rows}) {
 let pending=rows;
 for(let round=0;pending.length&&round<3;round++) {
  for(const row of pending) {
   const revealed=await revealEnv(connection,from,row.env);
   if(revealed.absent) continue;
   if(typeof revealed.value!=='string') return revealed.state;
   const written=await manage(connection,`/api/env${query(to)}`,{method:'PUT',body:{key:row.env,value:revealed.value}});
   if(!written.response.ok||written.result?.ok!==true) return stepState(written);
  }
  const [source,target]=await Promise.all([manage(connection,`/api/env${query(from)}`),manage(connection,`/api/env${query(to)}`)]);
  if(!source.response.ok) return stepState(source);
  if(!target.response.ok) return stepState(target);
  const again=[];
  for(const row of pending) {
   const held=source.result?.[row.env]; const own=target.result?.[row.env];
   if(held?.is_set!==true) {
    if(own?.is_set!==true) continue;
    const removed=await manage(connection,`/api/env${query(to)}`,{method:'DELETE',body:{key:row.env}});
    if(removed.response.status!==404&&(!removed.response.ok||removed.result?.ok!==true)) return stepState(removed);
   } else if(own?.is_set!==true||held.redacted_value!==own.redacted_value) again.push(row);
  }
  pending=again;
 }
 return pending.length?'failed':null;
}
// The Provider and tool keys `to` holds that `from` does not, each taken from `to` (a 404 is one already gone). Null when
// done, else the state it stopped in: 'missing' when the Engine holds no profile `to`. Only whether a key is set is read.
// `to` is read before `from`: a set writes the space before the profiles, so a key a set has written to `to` is already in
// `from` when it is read, and a key set again since a removal is never taken as stale.
/** @param {any} connection @param {{from:string,to:string}} pair */
async function dropStale(connection,{from,to}) {
 const [own,ownTools]=await Promise.all([providerTable(connection,to),toolKeyTable(connection,to)]);
 const [providers,tools]=await Promise.all([providerTable(connection,from),toolKeyTable(connection,from)]);
 if(own.state==='missing'||ownTools.state==='missing') return 'missing';
 for(const table of [providers,own,tools,ownTools]) if(table.state!=='found'||!table.rows) return spaceState(table.state);
 const held=new Set([...providers.rows.filter(row=>row.set).map(row=>row.env),...tools.rows.filter(row=>row.set).map(row=>row.name)]);
 const stale=[...own.rows.filter(row=>row.set).map(row=>row.env),...ownTools.rows.filter(row=>row.set).map(row=>row.name)].filter(env=>!held.has(env));
 for(const env of stale) {
  const removed=await manage(connection,`/api/env${query(to)}`,{method:'DELETE',body:{key:env}});
  if(removed.response.status!==404&&(!removed.response.ok||removed.result?.ok!==true)) return stepState(removed);
 }
 return null;
}
// The Company's speech (#430, #863) as its shared space holds it: each speech provider's key the space holds (one a
// Provider row already gave, as Groq's, is not copied again) and the space's own `stt` section, the provider and every
// option the Owner set, so an Agent made after a save transcribes as every other Agent of the Company does. A space with
// no `stt` of its own gives nothing. The Company's live voice switch (#1496, `voice.voice_chat_mode`) goes with it, so an
// Agent made while GPT-Live is on is on it too. Null when done, else the state it stopped in.
/** @param {any} connection @param {{from:string,to:string,given:string[]}} copy */
async function giveSpeech(connection,{from,to,given}) {
 const [config,env]=await Promise.all([manage(connection,`/api/config${query(from)}&include_defaults=false`),manage(connection,`/api/env${query(from)}`)]);
 if(!config.response.ok) return stepState(config);
 if(!env.response.ok) return stepState(env);
 const stt=config.result?.stt;
 if(!stt||typeof stt!=='object'||Array.isArray(stt)) return null;
 const rows=Object.values(speechEnvs).filter(name=>!given.includes(name)&&env.result?.[name]?.is_set===true).map(name=>({env:name}));
 const copied=await copyKeys(connection,{from,to,rows});
 if(copied) return copied;
 const mode=config.result?.voice?.voice_chat_mode;
 const written=await manage(connection,`/api/config${query(to)}`,{method:'PUT',body:{config:{stt,...(typeof mode==='string'?{voice:{voice_chat_mode:mode}}:{})}}});
 return written.response.ok&&written.result?.ok===true?null:stepState(written);
}
// One variable of a profile's .env, read on the Engine's reveal route: its value, or the state the read stopped in;
// `absent` when the Engine's 404 says the profile holds no such variable. The value stays in this process.
/** @param {any} connection @param {string} profile @param {string} key @returns {Promise<{value:string,state?:undefined,absent?:undefined}|{value:null,state:string,absent:boolean}>} */
export async function revealEnv(connection,profile,key) {
 const revealed=await manage(connection,'/api/env/reveal',{method:'POST',body:{key,profile}});
 return revealed.response.ok&&typeof revealed.result?.value==='string'?{value:revealed.result.value}:{value:null,state:stepState(revealed),absent:revealed.response.status===404};
}
/** @param {any} connection @param {string} space @param {{provider:string}[]} held */
async function firstKeyModel(connection,space,held) {
 for(const row of held) {
  const model=await defaultModel(connection,space,row.provider);
  if(model) return {provider:row.provider,model};
 }
 return null;
}

// DELETE /api/profiles/<name> (v0.23.0 hermes_cli/web_routers/profiles.py 984-1002): ok is removed, also with
// settlement_pending, whose profile home is already gone; 404 is missing; 400 (the default profile, a name that is not a
// profile name) and a refused key are refused; anything else, such as the 500 of a gateway that still runs the profile,
// may pass and is unreachable. The Engine waits up to 10 s for the profile's gateway to stop.
/** @param {any} connection @param {string} name @returns {Promise<import('../engine.mjs').RemovedAgent>} */
export async function removeAgent(connection,name) {
 if(typeof name!=='string'||!agentName.test(name)||name==='default') return {state:'refused'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const removed=await manage(connection,`/api/profiles/${encodeURIComponent(name)}`,{method:'DELETE',timeout:20000});
  // A sign-in only this Agent had goes with it (#4449); one that could not be asked now goes with the next removal.
  if(removed.response.ok&&removed.result?.ok===true) { await pruneSignIns(connection); return {state:'removed'}; }
  if(removed.response.status===404) return {state:'missing'};
  return {state:[400,401,403].includes(removed.response.status)?'refused':'unreachable'};
 } catch { return {state:'unreachable'}; }
}


// Copying an Agent's profile through the Engine's own export and import routes (#3998, v0.23.0
// hermes_cli/web_routers/profiles.py export_profile_endpoint and import_profile_endpoint). Both exchange paths on the
// Engine's disk, never bytes; gtmworks names a path under /opt/data/agent-transfers, reads the export back through the
// managed files route and uploads an import there before asking the Engine to take it. The caller removes every path it
// made, whatever happened.
const transferFolder='/opt/data/agent-transfers';
const transferPath=value=>typeof value==='string'&&value.startsWith(`${transferFolder}/`)&&!value.split('/').includes('..')&&value.endsWith('.tar.gz');

/** Exports a profile to a path on the Engine's disk. @param {any} connection @param {{name:string,output:string}} asked
 * @returns {Promise<{state:'exported',path:string}|{state:'invalid'|'missing'|'refused'|'unreachable'|'failed'}>} */
export async function exportProfileArchive(connection,{name,output}) {
 if(!agentName.test(name)||name==='default'||!transferPath(output)) return {state:'invalid'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,`/api/profiles/${encodeURIComponent(name)}/export`,{method:'POST',body:{output},timeout:downloadTime});
  if(response.status===404) return {state:'missing'};
  if(response.status===400||response.status===422) return {state:'invalid'};
  if(!response.ok) return {state:refusal(response)};
  return result?.ok===true&&transferPath(result.archive)?{state:'exported',path:result.archive}:{state:'failed'};
 } catch { return {state:'unreachable'}; }
}

/** Imports a clean profile archive on the Engine's disk under `name`. @param {any} connection @param {{archive:string,name:string}} asked
 * @returns {Promise<{state:'imported'|'exists'|'invalid'|'missing'|'refused'|'unreachable'|'failed'}>} */
export async function importProfileArchive(connection,{archive,name}) {
 if(!agentName.test(name)||name==='default'||!transferPath(archive)) return {state:'invalid'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,'/api/profiles/import',{method:'POST',body:{archive,name},timeout:downloadTime});
  if(response.status===404) return {state:'missing'};
  const detail=typeof result?.detail==='string'?result.detail:'';
  if(response.status===409||response.status===400&&detail.includes('already exists')) return {state:'exists'};
  if(response.status===400||response.status===422) return {state:'invalid'};
  if(!response.ok) return {state:refusal(response)};
  return result?.ok===true&&result.name===name?{state:'imported'}:{state:'failed'};
 } catch { return {state:'unreachable'}; }
}

/** Puts an Agent file on the Engine's disk for importArchive. @param {any} connection @param {{path:string,body:Uint8Array}} file
 * @returns {Promise<{state:'uploaded'|'invalid'|'refused'|'unreachable'}>} */
export async function putProfileArchive(connection,{path,body}) {
 if(!transferPath(path)||!body?.byteLength) return {state:'invalid'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const form=new FormData();
  form.append('file',new Blob([body],{type:'application/gzip'}),path.slice(path.lastIndexOf('/')+1));
  form.append('path',path);
  form.append('overwrite','false');
  const {response}=await manage(connection,'/api/files/upload-stream',{method:'POST',body:form,timeout:downloadTime});
  return {state:response.ok?'uploaded':refusal(response)};
 } catch { return {state:'unreachable'}; }
}

/** An archive the Engine wrote, streamed back for gtmworks to read; null when the read failed. @param {any} connection @param {string} path */
export async function readProfileArchive(connection,path) {
 if(!transferPath(path)||!reachable(connection)) return null;
 try {
  const response=await engineRequest(connection,{listener:'management',path:`/api/files/download?path=${encodeURIComponent(path)}`,deadline:downloadTime,signal:AbortSignal.timeout(downloadTime),stream:true});
  return response.ok?response:null;
 } catch { return null; }
}

/** Removes a temporary Agent file from the Engine's disk, whatever the act answered. @param {any} connection @param {string} path */
export async function removeProfileArchive(connection,path) {
 if(!transferPath(path)||!reachable(connection)) return;
 await manage(connection,'/api/files',{method:'DELETE',body:{path}}).catch(()=>{});
}
