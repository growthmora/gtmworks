// Who can transcribe for a Company, one list for the Engine's own choice, the Settings rows and the Voice page: Hermes's
// providers that work with a key (speech/transcription/cloud.py) and Deepgram, which is gtmworks's command. `envs` are
// the variables the key is found in, the first the one the screens write. `shared` is a key that is also the model's.
// `keptIn` is a provider whose key is given elsewhere in Settings, so Voice only turns it on and off. The order is the
// screens', Deepgram first for Arabic.
/** @type {readonly {id:string,name:string,envs:string[],shared?:boolean,keptIn?:'providers'|'tools'}[]} */
export const speechProviders=Object.freeze([
 {id:'deepgram',name:'Deepgram Nova-3',envs:['DEEPGRAM_API_KEY']},
 {id:'elevenlabs',name:'ElevenLabs',envs:['ELEVENLABS_API_KEY']},
 // OpenAI's own voice key, apart from its model key, which Hermes takes when there is no other.
 {id:'openai',name:'OpenAI',envs:['VOICE_TOOLS_OPENAI_KEY','OPENAI_API_KEY']},
 {id:'groq',name:'Groq',envs:['GROQ_API_KEY'],shared:true},
 {id:'mistral',name:'Mistral',envs:['MISTRAL_API_KEY'],keptIn:'tools'},
 {id:'xai',name:'xAI',envs:['XAI_API_KEY'],keptIn:'providers'},
 {id:'deepinfra',name:'DeepInfra',envs:['DEEPINFRA_API_KEY'],keptIn:'providers'},
 {id:'gemini',name:'Google Gemini',envs:['GEMINI_API_KEY','GOOGLE_API_KEY'],keptIn:'providers'},
]);
// Who transcribes for a profile that names no provider, by the key it holds, in the order Hermes tried them until v0.23.0.
// Since v1 a key chooses nothing by itself: such a profile is transcribed by a small Whisper that Hermes downloads and runs on
// the Company's own server, tuned to English (speech/transcription/transcriber.py _get_provider). So the choice Hermes would
// have made is named in the profile the first time someone dictates, and an Administrator changes it on Settings, Voice. One
// that holds no key has no transcriber, as before, and nothing is written: a key given later chooses then. The plugin's
// own hearing of an attached recording follows the same list (voice.json, recordings.py).
export const heardBy=Object.freeze([['groq','GROQ_API_KEY'],['openai','VOICE_TOOLS_OPENAI_KEY'],['openai','OPENAI_API_KEY'],['mistral','MISTRAL_API_KEY'],['xai','XAI_API_KEY'],
 ['elevenlabs','ELEVENLABS_API_KEY'],['deepinfra','DEEPINFRA_API_KEY']]);
