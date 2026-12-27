import { keyProfile, keyValue } from './providers.mjs';
import { readSavedConfig, writeConfig } from './config.mjs';
import { withCause } from './transport.mjs';
import { agentName, manage, query, reachable, refusal, stepState, tooLarge } from './wire.mjs';

// An Agent's voice (#162): the words the Engine speaks for a profile with its saved voice and speed, and the list of
// voices it offers for the profile's provider. The Engine offers a list only for ElevenLabs
// (hermes_cli/web_routers/audio.py get_elevenlabs_voices); every other provider answers the saved voice alone. Its
// voice-config route is never read here: it returns provider keys (ADR 0017). The sound comes back base64 inside the JSON answer, so a long
// sentence can pass the 4 MB reading cap: that is `tooLarge`, never a truncated sound.
export const speakLimit=600;
// The voice an Agent that saved none speaks with (#4758): the Engine's own default for its free Microsoft speech,
// `en-US-AriaNeural`, is English only and makes no sound at all for words that are only Arabic; this one reads both. It is
// the profile's own `tts.edge.voice`, never a managed key, so an Agent can keep another through its Advanced settings. The
// make-Agent tool inside the Engine gives the same one (voice.json, written from here by scripts/plugin-settings.mjs).
export const agentVoice='en-US-AvaMultilingualNeural';
/** What a profile that names no voice of its own is given; null when it names one, or speaks through another provider.
 * @param {any} config the profile's saved settings */
export const missingVoice=config=>config?.tts?.edge?.voice||String(config?.tts?.provider||'edge').trim().toLowerCase()!=='edge'?null:{tts:{edge:{voice:agentVoice}}};
/** Gives a profile its missing voice; one that lacks none is `kept` and not written.
 * @param {any} connection @returns {Promise<{state:'given'|'kept'|'refused'|'unreachable'|'failed'}>} */
export async function giveVoice(connection) {
 const read=await readSavedConfig(connection);
 if(read.state!=='found') return {state:read.state};
 const missing=missingVoice(read.config);
 if(!missing) return {state:'kept'};
 const written=await writeConfig(connection,missing);
 if(written.state!=='written') return {state:written.state};
 const after=await readSavedConfig(connection);
 return {state:after.state!=='found'?after.state:after.config.tts?.edge?.voice===agentVoice?'given':'failed'};
}
/** @param {any} connection */
export async function readVoices(connection) {
 const none=state=>({state,available:false,voices:[]});
 if(!agentName.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const read=await manage(connection,`/api/audio/elevenlabs/voices${query(connection.profile)}`);
  if(!read.response.ok) return none(refusal(read.response));
  if(!read.result||typeof read.result!=='object'||Array.isArray(read.result)) return none('failed');
  const voices=Array.isArray(read.result.voices)?read.result.voices.map(voice=>({id:typeof voice?.voice_id==='string'?voice.voice_id:'',
   name:typeof voice?.name==='string'&&voice.name?voice.name:typeof voice?.label==='string'?voice.label:'',label:typeof voice?.label==='string'?voice.label:''})).filter(voice=>voice.id):[];
  // The Engine's own line for a provider it cannot list (its key is missing or was refused) is kept as words, not a state.
  const error=typeof read.result.error==='string'?read.result.error:null;
  return {state:'found',available:read.result.available===true,voices,...(error?{error}:{})};
 } catch { return none('unreachable'); }
}
// A refusal that says the profile has no voice engine it can use (#1482): no provider at all, a provider's package not in
// the image (the shipped image's own answer, proved on the pinned digest), or a provider whose key is not set
// (tools/tts_tool.py `_BUILTIN_DISPATCH`, speech/synthesis/providers.py). It is `unavailable`, told apart from a
// sound that failed this time, so a person is told who sets it up rather than to try again.
const noVoiceEngine=/No TTS provider available|package not installed|is not installed|\b[A-Z][A-Z0-9_]+ not set\b|No \w+ credentials found/;
/** @param {any} connection @param {{text:string}} say @returns {Promise<{state:'spoken',dataUrl:string,mimeType:string|null,provider:string|null}|{state:'refused'|'unreachable'|'failed'|'tooLarge'|'unavailable',dataUrl:null,mimeType:null,provider:null}>} */
export async function speakText(connection,{text}) {
 const none=state=>({state,dataUrl:null,mimeType:null,provider:null});
 if(!agentName.test(connection.profile)||typeof text!=='string'||!text.trim()||text.length>speakLimit) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  // Synthesis is slower than a setting write: the Engine builds the whole sound before it answers.
  const spoken=await manage(connection,`/api/audio/speak${query(connection.profile)}`,{method:'POST',body:{text},timeout:30000});
  if(spoken.result===tooLarge) return none('tooLarge');
  const detail=typeof spoken.result?.detail==='string'?spoken.result.detail:'';
  if(spoken.response.status===400&&noVoiceEngine.test(detail)) return none('unavailable');
  if(!spoken.response.ok) return none(stepState(spoken));
  const dataUrl=spoken.result?.data_url;
  if(spoken.result?.ok!==true||typeof dataUrl!=='string'||!dataUrl.startsWith('data:')) return none('failed');
  return {state:'spoken',dataUrl,mimeType:typeof spoken.result.mime_type==='string'?spoken.result.mime_type:null,
   provider:typeof spoken.result.provider==='string'?spoken.result.provider:null};
 } catch { return none('unreachable'); }
}

// Speech-to-text (#430): a profile transcribes with its saved `stt.provider` (tools/transcription_tools.py 249-277) and
// that provider's key, one variable of the profile's own .env, read in the profile's own secret scope (agent/
// secret_scope.py). A provider the Engine has no handler for is its own `stt.providers.<name>` command
// (tools/transcription_command.py), so nothing inside the Engine changes. Of a key, only whether it is set leaves the
// driver: the row's redacted preview is dropped. `held` lists which of `envs` the profile holds; a profile the Engine
// does not answer for is null.
const envName=/^[A-Z][A-Z0-9_]{2,63}$/;
/** The variable each speech provider's key lives in (tools/transcription_cloud.py; Deepgram's is its command's own). */
export const speechEnvs=Object.freeze({deepgram:'DEEPGRAM_API_KEY',elevenlabs:'ELEVENLABS_API_KEY',openai:'VOICE_TOOLS_OPENAI_KEY',groq:'GROQ_API_KEY'});
/** @param {any} connection @param {{profiles:string[],envs:string[]}} asked */
export async function readSpeech(connection,{profiles,envs}) {
 const none=state=>({state,profiles:null});
 if(!Array.isArray(profiles)||!profiles.every(name=>typeof name==='string'&&keyProfile.test(name))||!Array.isArray(envs)||!envs.every(name=>envName.test(name))) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 const one=async profile=>{
  try {
   const [config,env]=await Promise.all([manage(connection,`/api/config${query(profile)}&include_defaults=false`),manage(connection,`/api/env${query(profile)}`)]);
   if(!config.response.ok||!env.response.ok||!env.result||typeof env.result!=='object') return null;
   const stt=config.result?.stt;
   // `stt` is the profile's own saved section, its options as Hermes names them (#863); it never holds a key.
   const own=stt&&typeof stt==='object'&&!Array.isArray(stt)?stt:{};
   // `live`: the profile's voice conversation is GPT-Live (`voice.voice_chat_mode`, #1496), as voiceChatMode reads it.
   return {provider:typeof stt?.provider==='string'&&stt.provider?stt.provider:null,language:typeof stt?.language==='string'?stt.language:null,
    held:envs.filter(name=>env.result[name]?.is_set===true),stt:own,live:voiceChatMode(config.result?.voice)==='gpt-live'};
  } catch { return null; }
 };
 const read=await Promise.all(profiles.map(one));
 return {state:'found',profiles:Object.fromEntries(profiles.map((profile,at)=>[profile,read[at]]))};
}
// One profile's provider and key. A set writes the key before the config, so the provider never points at a key the
// profile lacks; a removal (no value) writes the config first and then takes the key, a 404 being a key it never held,
// or leaves every key where it is when `env` is null. A null config takes the key alone and leaves the provider as it is.
// The config write deep-merges, so it states only its own keys.
/** @param {any} connection @param {{profile:string,env:string|null,value?:string,config:object|null}} change @returns {Promise<'written'|'invalid'|'refused'|'unreachable'|'failed'>} */
export async function writeSpeech(connection,{profile,env,value,config}) {
 const keyOnly=config===null&&value===undefined&&typeof env==='string';
 if(typeof profile!=='string'||!keyProfile.test(profile)||!(env===null&&value===undefined)&&(typeof env!=='string'||!envName.test(env))||!keyOnly&&(!config||typeof config!=='object'||Array.isArray(config))) return 'failed';
 if(value!==undefined&&(typeof value!=='string'||!keyValue.test(value))) return 'invalid';
 if(!reachable(connection)) return 'unreachable';
 const path=`/api/env${query(profile)}`;
 const writeConfigOf=async()=>{ const written=await manage(connection,`/api/config${query(profile)}`,{method:'PUT',body:{config}}); return written.response.ok&&written.result?.ok===true?'written':stepState(written); };
 try {
  if(value!==undefined) {
   const keyed=await manage(connection,path,{method:'PUT',body:{key:env,value}});
   // The Engine refuses a value that reads as its own redacted preview.
   if(keyed.response.status===400) return 'invalid';
   if(!keyed.response.ok||keyed.result?.ok!==true) return stepState(keyed);
   return await writeConfigOf();
  }
  const configured=keyOnly?'written':await writeConfigOf();
  if(configured!=='written'||env===null) return configured;
  const removed=await manage(connection,path,{method:'DELETE',body:{key:env}});
  return removed.response.status===404||removed.response.ok&&removed.result?.ok===true?'written':stepState(removed);
 } catch { return 'unreachable'; }
}

// One recording as text (#160), on the management listener for the Agent's own profile
// (hermes_cli/web_routers/audio.py transcribe_audio_upload): the recording is a base64 data URL of at most 25 MB, the
// answer the transcript and the provider that wrote it. The recording goes in the request body only: gtmworks stores it nowhere and
// logs nothing of it, and the driver returns its words only. An empty transcript is silence, not an error. `unavailable`
// is the Engine saying it holds no speech-to-text provider to use: the profile's `stt.provider` is `none`, or it names none and holds no key.
// `unreachable` carries its `cause` (transport.mjs withCause).
const maxRecording=25*1024*1024;
const maxAudioUrl=Math.ceil(maxRecording/3)*4+1024;
const noStt='No STT provider available';
// Who transcribes for a profile that names no provider, by the key it holds, in the order Hermes tried them until v0.23.0.
// Since v1 a key chooses nothing by itself: such a profile is transcribed by a small Whisper that Hermes downloads and runs on
// the Company's own server, tuned to English (speech/transcription/transcriber.py _get_provider). So the choice Hermes would
// have made is named in the profile the first time someone dictates, and an Administrator changes it on Settings, Voice. One
// that holds no key has no transcriber, as before, and nothing is written: a key given later chooses then. The plugin's
// own hearing of an attached recording follows the same list (voice.json, recordings.py).
export const heardBy=Object.freeze([['groq','GROQ_API_KEY'],['openai','VOICE_TOOLS_OPENAI_KEY'],['openai','OPENAI_API_KEY'],['mistral','MISTRAL_API_KEY'],['xai','XAI_API_KEY'],
 ['elevenlabs','ELEVENLABS_API_KEY'],['deepinfra','DEEPINFRA_API_KEY']]);
/** Whether the profile has one, named now when only its key says so. @param {any} connection @returns {Promise<boolean>} */
async function nameTranscriber(connection) {
 const config=await manage(connection,`/api/config${query(connection.profile)}&include_defaults=false`);
 if(!config.response.ok||!config.result||typeof config.result!=='object'||config.result.stt?.provider) return true;
 const env=await manage(connection,`/api/env${query(connection.profile)}`);
 if(!env.response.ok||!env.result||typeof env.result!=='object') return true;
 const provider=heardBy.find(([,name])=>env.result[name]?.is_set===true)?.[0];
 if(!provider) return false;
 await manage(connection,`/api/config${query(connection.profile)}`,{method:'PUT',body:{config:{stt:{provider}}}});
 return true;
}
/** @param {any} connection @param {{dataUrl:string,mimeType:string}} audio @returns {Promise<import('../engine.mjs').Transcription>} */
export async function transcribe(connection,audio) {
 if(!reachable(connection)) return {state:'unreachable'};
 const dataUrl=typeof audio?.dataUrl==='string'?audio.dataUrl:'';
 const mimeType=typeof audio?.mimeType==='string'&&/^audio\/[a-z0-9.+-]{1,40}$/i.test(audio.mimeType)?audio.mimeType:'audio/webm';
 if(!dataUrl.startsWith('data:audio/')||dataUrl.length>maxAudioUrl) return {state:'refused'};
 try {
  if(!await nameTranscriber(connection)) return {state:'unavailable'};
  const sent=await manage(connection,`/api/audio/transcribe${query(connection.profile)}`,{method:'POST',body:{data_url:dataUrl,mime_type:mimeType},timeout:60000});
  if([401,403].includes(sent.response.status)) return {state:'refused'};
  const detail=typeof sent.result?.detail==='string'?sent.result.detail:'';
  if(sent.response.status===400&&(detail.includes(noStt)||/stt[^\n]*\b(disabled|off)\b/i.test(detail))) return {state:'unavailable'};
  if(!sent.response.ok||sent.result?.ok!==true) return {state:'failed'};
  return {state:'transcribed',text:typeof sent.result.transcript==='string'?sent.result.transcript:''};
 } catch(error) { return withCause({state:'unreachable'},error); }
}
// The language the profile listens in (`stt.language`; the Engine's default is `en`, and an empty value means it detects
// the language itself), and the longest recording it takes (`voice.max_recording_seconds`, #1481). Read from the
// profile's config, as every other profile setting is.
// The longest recording is the profile's own, as Hermes Desktop reads it for its dictation (apps/desktop
// store/voice-prefs.ts): a positive number of seconds, held here to 1 to 600, and anything else the Engine's default of
// 120 (hermes_cli/config_defaults_voice.py). Zero or less is no limit in the Desktop since v1, and still the default here.
const recordingDefault=120;
const recordingMost=600;
/** @param {unknown} value @returns {number} */
const recordingLimit=value=>typeof value==='number'&&Number.isFinite(value)&&value>0?Math.max(1,Math.min(Math.trunc(value),recordingMost)):recordingDefault;
/** @param {any} connection @returns {Promise<import('../engine.mjs').DictationSettings>} */
export async function readDictation(connection) {
 if(!reachable(connection)) return {state:'unreachable',language:null,limit:recordingDefault};
 try {
  const read=await manage(connection,`/api/config${query(connection.profile)}`);
  if(!read.response.ok) return {state:refusal(read.response),language:null,limit:recordingDefault};
  // No `stt.language` at all is the Engine's own default (`en`); an empty one is the profile asking it to detect.
  const configured=read.result?.stt?.language;
  const language=typeof configured==='string'?configured.trim().slice(0,35):configured===undefined?'en':'';
  return {state:'found',language:language||null,limit:recordingLimit(read.result?.voice?.max_recording_seconds)};
 } catch { return {state:'unreachable',language:null,limit:recordingDefault}; }
}

// A live voice conversation (#1496), as Hermes Desktop holds one (apps/desktop use-voice-conversation.ts and
// use-voice-live-conversation.ts). The socket's own voice methods (tui_gateway/methods_voice.py voice.record, voice.tts)
// record and play on the Engine's host, which in an install has no microphone or speaker
// (docs/engine-probes/conversation-socket.md, section 10), so the page holds the microphone, as the Desktop's renderer
// does, and the Engine is reached through its audio routes: a recording is transcribed (transcribe above), a reply is
// spoken (speakText), and GPT-Live's session is opened with the Engine's key (openVoiceLive below).
// `voice.voice_chat_mode` is `chained` or `gpt-live`, the underscore spelling and "live" read as Hermes reads them
// (tools/voice_live.py voice_chat_mode).
/** @param {unknown} voice @returns {'chained'|'gpt-live'} */
function voiceChatMode(voice) {
 const raw=voice&&typeof voice==='object'&&!Array.isArray(voice)?/** @type {any} */(voice).voice_chat_mode:undefined;
 const mode=String(raw||'chained').trim().toLowerCase().replaceAll('_','-');
 return ['gpt-live','gptlive','live'].includes(mode)?'gpt-live':'chained';
}
// The profile's own stop phrases (`voice.stop_phrases`): null while it keeps the Engine's default (`["stop"]`, or none set),
// where the Desktop's own list of English phrases holds; an empty list turns spoken stop off; any other list replaces
// it, in any language (apps/desktop lib/voice-stop-word.ts, store/voice-prefs.ts).
/** @param {unknown} raw @returns {string[]|null} */
function stopPhrasesOf(raw) {
 const list=typeof raw==='string'?[raw]:raw;
 if(!Array.isArray(list)) return null;
 const phrases=list.filter(item=>['string','number'].includes(typeof item)).map(item=>String(item).trim().slice(0,60)).filter(Boolean).slice(0,40);
 if(list.length&&!phrases.length) return null;
 return phrases.length===1&&phrases[0].toLowerCase()==='stop'?null:phrases;
}
const seconds=(value,fallback,least,most)=>typeof value==='number'&&Number.isFinite(value)&&value>0?Math.max(least,Math.min(value,most)):fallback;
/** What a live voice conversation with this profile needs: how long a pause ends the person's turn (`silence_duration`,
 * seconds), whether the thinking sound plays, whether talking over the reply stops it, the stop phrases, and which
 * engine runs it: `chained` (speech-to-text, the Agent's turn, its voice) or `gpt-live`, with whether GPT-Live can start
 * (a key resolves: the Engine's own verdict, never the key, hermes_cli/web_routers/audio.py voice-live/status).
 * @param {any} connection @returns {Promise<import('./speech.d.mts').Conversing>} */
export async function readConversing(connection) {
 const none=state=>({state,turnEnd:3,thinking:true,bargeIn:true,stopPhrases:null,mode:'chained',liveReady:false});
 if(!agentName.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const [read,status]=await Promise.all([manage(connection,`/api/config${query(connection.profile)}`),manage(connection,`/api/audio/voice-live/status${query(connection.profile)}`)]);
  if(!read.response.ok) return none(refusal(read.response));
  const voice=read.result?.voice&&typeof read.result.voice==='object'&&!Array.isArray(read.result.voice)?read.result.voice:{};
  return {state:'found',turnEnd:seconds(voice.silence_duration,3,0.2,10),thinking:voice.thinking_sound!==false,bargeIn:voice.barge_in!==false,
   stopPhrases:stopPhrasesOf(voice.stop_phrases),mode:voiceChatMode(voice),
   liveReady:status.response.ok&&status.result?.ok===true&&status.result.available===true};
 } catch { return none('unreachable'); }
}
// GPT-Live's session (tools/voice_live.py create_webrtc_session): the page's WebRTC offer goes to the Engine, which
// opens the session with the profile's own OpenAI key and answers the session's id and its answer, so the key never
// reaches the page. `history` is the Conversation's last words for the voice model. A 503 is the Engine holding no key.
const maxOffer=40000;
/** @param {any} connection @param {{sdp:unknown,history?:unknown}} offer @returns {Promise<{state:'opened',sdp:string,session:string|null}|{state:'unavailable'|'refused'|'unreachable'|'failed'}>} */
export async function openVoiceLive(connection,{sdp,history}) {
 if(!agentName.test(connection.profile)||typeof sdp!=='string'||!sdp.startsWith('v=0')||sdp.length>maxOffer) return {state:'failed'};
 const turns=Array.isArray(history)?history.filter(item=>item&&typeof item==='object'&&['user','assistant'].includes(item.role)&&typeof item.text==='string'&&item.text.trim())
  .slice(-24).map(item=>({type:'message',role:item.role,content:[{type:item.role==='assistant'?'output_text':'input_text',text:item.text.replace(/\s+/g,' ').trim().slice(0,1200)}]})):[];
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const sent=await manage(connection,`/api/audio/voice-live/session${query(connection.profile)}`,{method:'POST',body:{sdp,history:turns},timeout:45000});
  if(sent.response.status===503) return {state:'unavailable'};
  if([401,403].includes(sent.response.status)) return {state:'refused'};
  const answer=sent.result?.transport?.sdp;
  if(!sent.response.ok||sent.result?.ok!==true||typeof answer!=='string'||!answer.startsWith('v=0')) return {state:'failed'};
  return {state:'opened',sdp:answer,session:typeof sent.result.session?.id==='string'?sent.result.session.id:null};
 } catch { return {state:'unreachable'}; }
}
