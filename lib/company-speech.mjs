import { keyTarget } from './provider-keys.mjs';
import { heardBy, speechProviders } from './settings-voice-providers.mjs';
import { envPaths, savedConfigPaths } from './engine-read-plans.mjs';
import { liveVoiceHeldLine } from './diagnostics.mjs';

// The Company's speech-to-text provider (#430): the Owner picks one and pastes its key once, and every Agent of the
// Company transcribes with it, with the options the Owner sets once on Settings → Voice (#863, below). The key
// goes straight to the Engine, into the .env of the Company's shared space and of each of its Agent profiles, as model
// keys do (lib/provider-keys.mjs, ADR 0016): no answer, log line or database row holds it. The provider is each
// profile's `stt.provider`; the space's is the Company's choice. An Agent's profile made later is given the space's key and
// `stt` section (lib/engine/agents.mjs giveProviders); one that does not match it yet (one the Engine did not answer
// for) is named to the Owner, who sets the key again.
// Deepgram is not one of the Engine's own providers, so it is an Engine command provider (stt.providers.deepgram,
// tools/transcription_command.py) that runs curl, which the pinned Engine image ships, and reads the transcript with the
// image's own Python; the key reaches the command only through env_passthrough, never in its text.

/** The models Hermes accepts for each provider it names one for, under its own key and in its own order, its default
 * first (hermes_cli/config_defaults.py 1167-1192, tools/transcription_tools.py _BUILTIN_MODEL_KEYS). Deepgram is a
 * command provider: Hermes has no model for it, and its command asks Nova-3. */
// `language` is the provider's own language key, which Hermes reads before `stt.language`
// (tools/transcription_tools.py _resolve_stt_language): a Company language save leaves it blank, so the Company's wins.
const speechModels=Object.freeze({
 elevenlabs:Object.freeze({key:'model_id',language:'language_code',values:Object.freeze(['scribe_v2','scribe_v1'])}),
 openai:Object.freeze({key:'model',language:'language',values:Object.freeze(['whisper-1','gpt-4o-mini-transcribe','gpt-4o-transcribe','gpt-transcribe'])}),
 groq:Object.freeze({key:'model',language:'language',values:Object.freeze(['whisper-large-v3-turbo','whisper-large-v3'])}),
});
/** The languages offered for a provider: blank is Hermes's automatic (stt.language ""), then Arabic and English. On
 * Deepgram Arabic is Egyptian and its other Arabic variants stay; it has no automatic, since Hermes sends a command
 * provider English for a blank language (tools/transcription_command.py DEFAULT_COMMAND_STT_LANGUAGE).
 * @param {string|null|undefined} provider */
const speechLanguages=provider=>provider==='deepgram'?['ar',...deepgramArabic,'en']:['','ar','en'];

/** Deepgram Nova-3's Arabic variants besides Egyptian (developers.deepgram.com/docs/models-languages-overview, read
 * 2026-11-20). Plain `ar` on Deepgram is Egyptian, `ar-EG`: the command maps it. */
export const deepgramArabic=Object.freeze(['ar-AE','ar-SA','ar-QA','ar-KW','ar-SY','ar-LB','ar-PS','ar-JO','ar-SD','ar-TD','ar-MA','ar-DZ','ar-TN','ar-IQ','ar-IR']);
// The Engine fills {language} and {input_path} shell-quoted (tools/tts_command_provider.py render_command_template);
// `normalize` hands the command a 16 kHz mono m4a, whatever container the browser recorded.
export const deepgramCommand=[
 'lang={language}; [ "$lang" = ar ] && lang=ar-EG;',
 'curl -sS --fail-with-body --max-time 55 -H "Authorization: Token $DEEPGRAM_API_KEY" -H "Content-Type: audio/mp4" --data-binary @{input_path}',
 '"https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&language=$lang"',
 `| /opt/hermes/.venv/bin/python -c 'import json,sys; print(json.load(sys.stdin)["results"]["channels"][0]["alternatives"][0]["transcript"])'`,
].join(' ');
/** The config one profile is given for a provider. @param {string} id */
const speechConfig=id=>id==='deepgram'
 ?{stt:{provider:'deepgram',providers:{deepgram:{type:'command',command:deepgramCommand,normalize:true,env_passthrough:['DEEPGRAM_API_KEY']}}}}
 :{stt:{provider:id}};
// A removal leaves the profile with no provider, which the Engine answers as "No STT provider available".
const noProvider={stt:{provider:'none'}};

const envs=speechProviders.flatMap(provider=>provider.envs);
const providerOf=id=>speechProviders.find(provider=>provider.id===id);
const holds=(found,provider)=>provider.envs.some(env=>found.held.includes(env));
// The provider a profile transcribes with: the one it names, else the one its first dictation will name (heardBy).
const uses=found=>found.provider??heardBy.find(([,env])=>found.held.includes(env))?.[0]??null;
// The providers a profile holds a key of, in the screens' order. OpenAI's model key counts only while it is in use: its
// own key is what Use takes, and Remove could not take the model's.
const keysOf=found=>speechProviders.filter(provider=>found.held.includes(provider.envs[0])||(provider.keptIn||uses(found)===provider.id)&&holds(found,provider)).map(provider=>provider.id);
const outcomes={invalid:[400,'speechInvalid'],liveNotReady:[409,'liveVoiceNotReady'],notAllowed:[403,'speechNotAllowed'],noSpace:[409,'speechNoSpace'],refused:[502,'speechFailed'],failed:[502,'speechFailed'],unreachable:[503,'speechFailed']};
const refused=state=>{ const [status,error]=outcomes[state]||outcomes.failed; return {status,body:{error}}; };
const named=found=>({agent:found.agent,name:found.name});

// The held providers with no key of their own to remove (OpenAI on its model key alone), named only when there is one:
// which others keep their key, the list itself says.
const keptOf=(space,keys)=>{ const kept=keys.filter(id=>!space.held.includes(providerOf(id).envs[0])); return kept.length?{kept}:{}; };

// What a member sees: the Company's provider (null when none is set with its key), the providers whose key the space
// holds (in the Owner's order), so one is chosen again with no new key, and the Agents whose profile does not transcribe
// with the provider yet. null for all three when the Engine or the Company's profiles cannot be read.
/** @param {any} db @param {{company:string}} request */
export async function readCompanySpeech(db,{company}) {
 const unread={provider:null,keys:null,missing:null};
 const target=await keyTarget(db,company);
 if(!target) return unread;
 const profiles=[target.space,...target.agents.map(found=>found.profile)];
 // Each profile's saved speech options and variables, in one call to the Engine (#2478).
 await target.engine.prefetch([...savedConfigPaths(profiles),...envPaths(profiles)]);
 const read=await target.at.speech.read({profiles,envs});
 const space=read.state==='found'?read.profiles[target.space]:null;
 if(!space) return unread;
 const keys=keysOf(space);
 const chosen=providerOf(uses(space));
 if(!chosen||!keys.includes(chosen.id)) return {provider:null,keys,missing:[],...keptOf(space,keys)};
 const missing=target.agents.filter(found=>{ const own=read.profiles[found.profile]; return !own||uses(own)!==chosen.id||!holds(own,chosen); }).map(named);
 return {provider:chosen.id,keys,missing,...keptOf(space,keys)};
}

// The listening language a profile keeps on a provider, or undefined to leave it: an Arabic variant only Deepgram has goes
// back to Arabic elsewhere, and "detect" becomes English on Deepgram, which is what the Engine sends it for an empty
// language (tools/transcription_command.py) and which Nova-3 cannot detect Arabic in anyway.
/** @param {string} id @param {string|null|undefined} language */
const languageOn=(id,language)=>id!=='deepgram'&&/^ar-/i.test(language??'')?'ar':id==='deepgram'&&language===''?'en':undefined;

// An Owner sets the Company's provider, with its key or with the key the space already holds for it, or removes one
// provider's key. A set writes that provider's key and `stt.provider` to the space and every Agent profile, each keeping
// its listening language as languageOn says, and nothing else: every other provider's key stays where the Engine keeps
// it, as the Engine itself never takes a key away when `stt.provider` changes (#862, ADR 0033). A removal takes that
// provider's key from every profile, and turns off the provider of each profile that transcribes with it (a removed
// Agent's profile went with it, #1099); Groq's key is also the Company's Groq model key, so removing Groq only turns it off.
// The answer is a fresh read, so it never counts a 200 as saved.
/** @param {any} db @param {{company:string,provider?:unknown,intent:unknown,value?:unknown}} request */
export async function changeCompanySpeech(db,{company,provider,intent,value}) {
 const chosen=providerOf(provider);
 if(!chosen||intent!=='set'&&intent!=='remove'||intent==='set'&&value!==undefined&&(typeof value!=='string'||chosen.keptIn)) return refused('invalid');
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return refused('notAllowed');
 const target=await keyTarget(db,company);
 if(!target) return refused('noSpace');
 const profiles=[target.space,...target.agents.map(found=>found.profile)];
 const before=await target.at.speech.read({profiles,envs});
 if(before.state!=='found') return refused(before.state);
 const space=before.profiles[target.space];
 if(!space) return refused('unreachable');
 // With no key sent, the provider is chosen again with the key the space holds; a provider it holds none for is refused.
 const key=typeof value==='string'?value.trim():undefined;
 if(intent==='set'&&key===undefined&&!holds(space,chosen)) return refused('invalid');
 // Every profile a write did not finish is named in the answer, so the Owner sees which Agents to try again for.
 const failed=new Set();
 const note=(list,states)=>list.forEach((profile,at)=>{ if(states[at]!=='written') failed.add(profile); });
 if(intent==='set') {
  const states=await Promise.all(profiles.map(async profile=>{
   const own=before.profiles[profile];
   // With the held key, a profile that lacks it keeps the provider it has, never one it holds no key for; the read names
   // it as still waiting for the key.
   if(key===undefined&&own&&!holds(own,chosen)) return 'written';
   const config=speechConfig(chosen.id); const language=languageOn(chosen.id,own?.language);
   return target.at.speech.write({profile,env:key===undefined?null:chosen.envs[0],...(key===undefined?{}:{value:key}),config:language?{stt:{...config.stt,language}}:config});
  }));
  if(states[0]!=='written') return refused(states[0]);
  note(profiles,states);
 } else {
  // Each profile is cleaned by what it holds itself, not by the space's provider, so a removal that stopped part way
  // is finished by the next one. A shared key stays (Groq's models'), as does one given elsewhere in Settings; a profile
  // the Engine did not read counts as not done.
  const env=chosen.shared||chosen.keptIn?null:chosen.envs[0];
  const states=await Promise.all(profiles.map(async profile=>{
   const own=before.profiles[profile];
   const using=!own||uses(own)===chosen.id;
   if(!using&&!(env&&own.held.includes(env))) return 'written';
   const state=await target.at.speech.write({profile,env,config:using?noProvider:null});
   return own?state:'failed';
  }));
  if(states[0]!=='written') return refused(states[0]);
  note(profiles,states);
 }
 const people=new Map(target.agents.map(found=>[found.profile,named(found)]));
 return {status:200,body:{...await readCompanySpeech(db,{company}),failed:[...failed].map(profile=>people.get(profile)??{agent:null,name:null})}};
}

// The Company's speech options (#863, vault decision 0075) are Hermes's own `stt` options, read from the Company's shared
// space, which every save writes alongside each Agent's profile: the provider in use (one whose key the space holds),
// that provider's model, the language (blank is automatic; none saved is Hermes's own `en`), the vocabulary and the
// silence trim, each as Hermes reads an absent value. Null for all when the Engine or the space cannot be read.
// `languages` and `models` are the choices Hermes offers for that provider, in its order.
const unreadVoice=Object.freeze({provider:null,keys:null,language:null,model:null,prompt:null,trimSilence:null,languages:null,models:null,live:null,liveReady:null,liveApart:null});
/** @param {{provider:string|null,held:string[],stt:Record<string,any>,live?:boolean}} space @param {boolean|null} [liveReady] */
function voiceOf(space,liveReady=null) {
 const keys=keysOf(space);
 const chosen=providerOf(uses(space));
 const provider=chosen&&keys.includes(chosen.id)?chosen.id:null;
 const stt=space.stt||{};
 const models=provider?speechModels[provider]:undefined;
 const section=provider&&stt[provider]&&typeof stt[provider]==='object'?stt[provider]:{};
 const saved=models?section[models.key]:undefined;
 return {provider,keys,
  language:typeof stt.language==='string'?stt.language:'en',
  model:models?typeof saved==='string'&&saved?saved:models.values[0]:null,
  prompt:typeof stt.prompt==='string'?stt.prompt:'',
  trimSilence:stt.cloud_trim_silence!==false,
  languages:speechLanguages(provider),models:models?[...models.values]:[],
  // Live voice conversations with GPT-Live (#1496): on when the space's `voice.voice_chat_mode` is `gpt-live`. It can be
  // turned on only with a speech-to-text provider and a key the Engine resolves for GPT-Live (`liveReady`, its own
  // verdict on the space: the Company's own OpenAI key, never one gtmworks gives).
  live:space.live===true,liveReady:provider?liveReady:false};
}
// Whether the space's Engine can start GPT-Live, or null when it does not say.
/** @param {any} target */
async function liveReadyOf(target) {
 const read=await target.engine.on(target.space)?.speech.conversing();
 return read?.state==='found'?read.liveReady:null;
}
/** @param {any} db @param {{company:string}} request */
// `liveApart`: the Agents whose own profile is not on the Company's GPT-Live mode (a switch that missed them), or cannot
// be read to say it is, read each time, so the page can offer the switch again after a reload.
export async function readCompanyVoice(db,{company}) {
 const target=await keyTarget(db,company);
 if(!target) return {...unreadVoice};
 const [read,ready]=await Promise.all([target.at.speech.read({profiles:[target.space,...target.agents.map(found=>found.profile)],envs}),liveReadyOf(target)]);
 const space=read.state==='found'?read.profiles[target.space]:null;
 if(!space||read.state!=='found') return {...unreadVoice};
 const liveApart=target.agents.filter(found=>read.profiles[found.profile]?.live!==(space.live===true)).map(named);
 return {...voiceOf(space,ready),liveApart};
}

// An Owner changes one or more options; each save writes the same values to every profile of the Company, its shared
// space first and then its main Agent's and each Agent's, as keys are written, and a new Agent's profile is given the
// space's `stt` section when it is made (lib/engine/agents.mjs giveProviders). A model is the chosen provider's; a
// language one speechLanguages offers for it. The answer is a fresh read of the space with the Agents a write missed.
/** @param {any} db @param {{company:string,language?:unknown,model?:unknown,prompt?:unknown,trimSilence?:unknown,live?:unknown}} request */
export async function changeCompanyVoice(db,{company,language,model,prompt,trimSilence,live}) {
 if(live!==undefined) return switchLiveVoice(db,{company,live});
 const given=[language,model,prompt].filter(value=>value!==undefined);
 if(given.some(value=>typeof value!=='string')||trimSilence!==undefined&&typeof trimSilence!=='boolean'||!given.length&&trimSilence===undefined) return refused('invalid');
 // Hermes keeps the end of a long vocabulary for the providers that read only that much, and never refuses one.
 const vocabulary=typeof prompt==='string'?prompt.trim():undefined;
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return refused('notAllowed');
 const target=await keyTarget(db,company);
 if(!target) return refused('noSpace');
 const profiles=[target.space,...target.agents.map(found=>found.profile)];
 const before=await target.at.speech.read({profiles:[target.space],envs});
 if(before.state!=='found') return refused(before.state);
 const space=before.profiles[target.space];
 if(!space) return refused('unreachable');
 const {provider}=voiceOf(space);
 if(typeof language==='string'&&!speechLanguages(provider).includes(language)) return refused('invalid');
 const models=provider?speechModels[provider]:undefined;
 if(typeof model==='string'&&(!models||!models.values.includes(model))) return refused('invalid');
 const section={...(typeof model==='string'&&models?{[models.key]:model}:{}),...(typeof language==='string'&&models?{[models.language]:''}:{})};
 const stt={...(typeof language==='string'?{language}:{}),...(vocabulary!==undefined?{prompt:vocabulary}:{}),
  ...(trimSilence!==undefined?{cloud_trim_silence:trimSilence}:{}),...(provider&&Object.keys(section).length?{[provider]:section}:{})};
 const states=await Promise.all(profiles.map(profile=>target.at.speech.write({profile,env:null,config:{stt}})));
 if(states[0]!=='written') return refused(states[0]);
 const people=new Map(target.agents.map(found=>[found.profile,named(found)]));
 const failed=profiles.filter((profile,at)=>states[at]!=='written').map(profile=>people.get(profile)??{agent:null,name:null});
 return {status:200,body:{...await readCompanyVoice(db,{company}),failed}};
}

// An Administrator turns live voice conversations with GPT-Live on or off for the whole Company (#1496, A115, D41, D42).
// GPT-Live is billed by the minute on the Company's own OpenAI key, so it is off until turned on, and it is turned on only
// when the Company has a speech-to-text provider and the Engine resolves a key for it: gtmworks gives no key and spends
// nothing. The switch is Hermes's own `voice.voice_chat_mode`, written to every profile of the Company as the other
// options are (`gpt-live`, or `chained` when off); a change is one row of the Activity log under the Administrator's name.
// One switch at a time for a Company: a second, from another tab or a repeated press, waits for the first to finish, so
// the profiles never end on different modes from two switches written at once.
// A GPT-Live session opening (openingLiveVoice) and a switch never cross: a switch waits for the opens already under
// way, and an open waits for a switch under way, then reads the Company as the switch left it.
// Both are kept on the process, as the Settings route and the live voice route each bundle this module: one web server
// (the self-hosted install's scripts/web-server.mjs) then has one queue per Company, whichever route reaches it.
/** @type {Map<string,Promise<unknown>>} */
const switching=/** @type {any} */(globalThis)[Symbol.for('gtmworks.liveVoiceSwitching')]??=new Map();
/** @type {Map<string,Set<Promise<unknown>>>} */
const opening=/** @type {any} */(globalThis)[Symbol.for('gtmworks.liveVoiceOpening')]??=new Map();
/** @param {any} db @param {{company:string,live:unknown}} request */
function switchLiveVoice(db,request) {
 const before=switching.get(request.company)??Promise.resolve();
 const run=before.catch(()=>{}).then(()=>Promise.all([...opening.get(request.company)??[]].map(open=>open.catch(()=>{})))).then(()=>switchLiveVoiceNow(db,request));
 const held=run.catch(()=>{}).finally(()=>{ if(switching.get(request.company)===held) switching.delete(request.company); });
 switching.set(request.company,held);
 return run;
}
/** Opens a GPT-Live session for the Company (`open` reads the Company's switch and asks the Engine) once no switch is
 * under way, and holds any switch that starts meanwhile until it is done.
 * @template T @param {string} company @param {()=>Promise<T>} open @returns {Promise<T>} */
export async function openingLiveVoice(company,open) {
 if(switching.has(company)) console.log(liveVoiceHeldLine({company}));
 while(switching.has(company)) await switching.get(company)?.catch(()=>{});
 const run=open(); const held=run.catch(()=>{});
 const set=opening.get(company)??new Set(); set.add(held); opening.set(company,set);
 try { return await run; } finally { set.delete(held); if(!set.size&&opening.get(company)===set) opening.delete(company); }
}
/** @param {any} db @param {{company:string,live:unknown}} request */
async function switchLiveVoiceNow(db,{company,live}) {
 if(typeof live!=='boolean') return refused('invalid');
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return refused('notAllowed');
 const target=await keyTarget(db,company);
 if(!target) return refused('noSpace');
 const [before,ready]=await Promise.all([target.at.speech.read({profiles:[target.space],envs}),liveReadyOf(target)]);
 if(before.state!=='found') return refused(before.state);
 const space=before.profiles[target.space];
 if(!space) return refused('unreachable');
 if(live&&(!voiceOf(space,ready).provider||ready!==true)) return refused('liveNotReady');
 const profiles=[target.space,...target.agents.map(found=>found.profile)];
 // The switch is logged before it is written, so a Company is never billed by the minute with no line in its log.
 if(space.live!==live) {
  const {error:unlogged}=await db.rpc('log_live_voice',{c:company,switched_on:live});
  if(unlogged) return refused('failed');
 }
 // The shared space first: it is the Company's switch (lib/live-voice.ts companyLive), so Off holds for every Agent
 // before any Agent's own profile is written.
 const write=profile=>target.at.speech.write({profile,env:null,config:{voice:{voice_chat_mode:live?'gpt-live':'chained'}}});
 const first=await write(target.space);
 if(first!=='written') return refused(first);
 const states=[first,...await Promise.all(profiles.slice(1).map(write))];
 // Each profile is read back, so an Agent whose profile does not end on the switch's mode is named, as one whose write
 // failed is: what the Engine holds, not what it answered.
 const after=await target.at.speech.read({profiles,envs});
 const people=new Map(target.agents.map(found=>[found.profile,named(found)]));
 const failed=profiles.filter((profile,at)=>states[at]!=='written'||after.state!=='found'||after.profiles[profile]?.live!==live).map(profile=>people.get(profile)??{agent:null,name:null});
 return {status:200,body:{...await readCompanyVoice(db,{company}),failed}};
}
