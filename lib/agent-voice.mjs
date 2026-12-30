import { agentGate, agentTarget } from './agent-gate.mjs';
import { speakLimit } from './engine/handle.mjs';
import { engineSettings, withCompanySettings, writeSetting } from './engine-settings.mjs';
import { logSettingChange, settingMark } from './agent-setting-log.mjs';
import { i18n } from './i18n.mjs';
import { isUuid } from './uuid.mjs';

// An Agent's voice (#162): the speed it speaks at (`tts.speed`, read as 1 when the profile saved none), the voice of the
// profile's `tts.provider` (for example `tts.edge.voice`), the list of voices the Engine offers, and the sample it speaks.
// The language it listens in is the Company's, set once on Settings → Voice (#863, lib/company-speech.mjs). The Engine's
// own choices decide everything: five speeds inside what it accepts; `tts.provider` decides which voice key is the
// profile's (hermes_cli/config_defaults.py 1061-1139). The list of voices exists only for
// ElevenLabs (web_routers/audio.py 223-295); every other provider reads its saved voice with no list, and the page says
// so instead of inventing names. Its voice-config route is never called: it returns provider keys (ADR 0017).

/** The reference's five steps, all inside what the Engine accepts (tools/tts_tool_providers.py 199). */
export const voiceSpeeds=Object.freeze([0.7,0.85,1,1.25,1.5]);
// The sample Listen speaks is the page's own sentence, built here from the reader's first name so no route ever speaks
// text a browser sent.
/** @param {unknown} name */
export function voiceSample(name) {
 const first=typeof name==='string'?name.trim().split(/\s+/)[0]:'';
 return i18n().t('settingsVoiceSample',first||'');
}
// Where a provider keeps its voice: ElevenLabs names a voice id, every other provider a voice (config_defaults.py 1061-1139).
const voiceKey=provider=>provider==='elevenlabs'?'tts.elevenlabs.voice_id':`tts.${provider}.voice`;
const at=(object,key)=>key.split('.').reduce((found,part)=>found&&typeof found==='object'?found[part]:undefined,object);
const stringAt=(object,key)=>{ const value=at(object,key); return typeof value==='string'&&value?value:null; };

// What the profile's merged config says, in the Engine's own terms: its tts.provider (default edge), that provider's voice
// key and tts.speed (absent reads as 1).
function heldVoice(config) {
 const provider=stringAt(config,'tts.provider')||'edge';
 const speed=at(config,'tts.speed');
 return {provider,voice:stringAt(config,voiceKey(provider)),
  speed:typeof speed==='number'&&Number.isFinite(speed)?speed:1};
}

/** @type {any} */
const noneRead=state=>({state,own:false,speed:1,provider:'edge',voice:null,voiceName:null,list:null});

// What the Agent's page shows of its voice, or null when the Agent is not one the person sees. The list of voices is read
// only for ElevenLabs, the one provider the Engine offers a list for; every other provider shows its saved voice. An
// Engine that cannot be read is that state with no values, so the page still draws.
/** @param {any} db @param {{company:string,agent:string}} request */
export async function readAgentVoice(db,{company,agent}) {
 if(!isUuid(company)||!isUuid(agent)) return null;
 const target=await agentTarget(db,company,agent);
 if(target.state!=='found') return null;
 const engine=target.engine;
 const read=await engine.config.read();
 if(read.state!=='found') return {...noneRead(read.state),own:target.own};
 const held=heldVoice(read.config);
 const list=held.provider==='elevenlabs'?await engine.speech.voices():null;
 const chosen=list?.state==='found'&&list.available?list.voices.find(voice=>voice.id===held.voice):undefined;
 return {state:'found',own:target.own,...held,voiceName:chosen?chosen.name||chosen.label||chosen.id:held.voice,list};
}

// One save of the Voice section from the Agent's page: the speed and a voice the profile's provider offers.
// Only the values that changed are written, each through #125's writeSetting on the Agent's own profile (an Agent still on
// the Company's shared profile would change the main Agent too, so it is refused), and the Engine's read-back decides
// whether it was saved. One Company log row records the save: "changed the voice in the settings of {Agent}". It runs
// after the Company's setting writes before it have ended (#436), so an overlapping save never reads a voice another is
// still changing (#1545).
// States: written (with the values the Engine holds), invalid (a choice the Engine does not have), notOwn, notAllowed
// (below Manager), noEngine, noVoices (ElevenLabs without its list), or the Engine's refused / unreachable / failed.
/** @param {any} db @param {{company:string,agent:unknown,voice:unknown}} request */
export const changeAgentVoice=(db,request)=>withCompanySettings(request?.company,()=>changeVoice(db,request));
/** @param {any} db @param {{company:string,agent:unknown,voice:unknown}} request */
async function changeVoice(db,{company,agent,voice}) {
 const refused=state=>({state,voice:null});
 if(!isUuid(company)||!isUuid(agent)
  ||!voice||typeof voice!=='object'||Array.isArray(voice)) return refused('invalid');
 const asked=/** @type {Record<string,unknown>} */(voice);
 const given=['speed','voice'].filter(field=>asked[field]!==undefined);
 if(!given.length||given.some(field=>typeof asked[field]!=='string')) return refused('invalid');
 const gate=await agentGate(db,{company,agent,check:'check_agent_setting'});
 if(gate.state!=='allowed') return refused(gate.state);
 const engine=gate.target.engine;
 const read=await engine.config.read();
 if(read.state!=='found') return refused(read.state);
 const held=heldVoice(read.config);
 // Every value is checked before the first write: one of the five speeds, and a voice the provider offers (only
 // ElevenLabs has a list; another provider's voice is never changed here). The speed the profile already holds stays,
 // whatever it is: Advanced settings and Hermes take others, and a change of voice alone is not refused for one.
 const speed=asked.speed===undefined?held.speed:Number(asked.speed);
 if(speed!==held.speed&&!voiceSpeeds.includes(speed)) return refused('invalid');
 let chosen=held.voice;
 if(asked.voice!==undefined&&held.provider==='elevenlabs') {
  const list=await engine.speech.voices();
  if(list.state!=='found') return refused(list.state);
  if(!list.available) return refused('noVoices');
  if(!list.voices.some(choice=>choice.id===asked.voice)) return refused('invalid');
  chosen=/** @type {string} */(asked.voice);
 } else if(asked.voice!==undefined&&asked.voice!==held.voice) return refused('invalid');
 const line=[...engineSettings,{key:voiceKey(held.provider),where:'profile',type:'string',label:''}];
 const current={'tts.speed':held.speed,[voiceKey(held.provider)]:held.voice};
 const wanted=/** @type {[string,unknown][]} */([['tts.speed',speed],[voiceKey(held.provider),chosen]]);
 let changed=false;
 for(const [setting,value] of wanted) {
  if(value===null||value===current[setting]) continue;
  const written=await writeSetting(engine,{setting,value,list:line});
  if(written.state==='invalid') return refused('invalid');
  if(written.state!=='saved'&&written.state!=='unchanged') return refused(written.state);
  if(written.state==='saved') changed=true;
 }
 // One row records the save, with a digest of the voice the Engine holds and never its values: a save tried again after a
 // lost row completes it, and one that changed nothing writes none (#1545).
 const logged=await logSettingChange(db,{company,agent,field:'voice',new:settingMark([held.provider,chosen,speed]),changed});
 if(!logged) return refused('failed');
 return {state:'written',voice:{speed,voice:chosen}};
}

// The Engine speaks the sample with the profile's saved voice and speed, which is why the page asks to save first. The
// text alone is sent (web_routers/audio.py 298-352): nothing here names a voice, and no key is read or logged. `text` is
// the server's own sample sentence, never a string the browser chose.
/** @param {any} db @param {{company:string,agent:unknown,text:unknown}} request */
export async function speakAgentSample(db,{company,agent,text}) {
 const none=state=>({state,dataUrl:null,mimeType:null,provider:null});
 if(!isUuid(company)||!isUuid(agent)||typeof text!=='string'||!text.trim()||text.length>speakLimit) return none('invalid');
 const gate=await agentGate(db,{company,agent,check:'check_agent_setting',own:false,missing:'notAllowed'});
 if(gate.state!=='allowed') return none(gate.state);
 return gate.target.engine.speech.speak({text});
}
