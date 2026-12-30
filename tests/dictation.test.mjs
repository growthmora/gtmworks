import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { hermesEngine as engineFor } from '../lib/engine/contract.mjs';

// #160: voice dictation. One recording becomes text on the Engine's management listener, for the Agent's own profile
// (hermes_cli/web_routers/audio.py transcribe_audio_upload). The recording goes in the request body only; the driver returns its
// words, and nothing of the recording is stored or logged.
const profile='ag-10000000000000000000000000000001';
const settings=fake=>{ fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:'test-only-key',config:{stt:{language:'ar-EG',provider:'deepgram'}},credentials:{}}); };
const connection=(fake,key='test-only-key')=>({address:fake.address,managementAddress:fake.managementAddress,profile,key});
const dataUrl=`data:audio/webm;base64,${Buffer.from('the recording').toString('base64')}`;
const audio={dataUrl,mimeType:'audio/webm'};

test('the driver posts one recording to the Engine for the Agent\'s profile and returns its words',async()=>{
 const fake=await fakeHermes(); settings(fake);
 try {
  fake.settings.transcriptionTranscript='Write the launch plan next week';
  const engine=engineFor(connection(fake));
  assert.deepEqual(await engine.transcribe(audio),{state:'transcribed',text:'Write the launch plan next week'});
  const sent=fake.settings.managementRequests.find(request=>request.path.startsWith('/api/audio/transcribe'));
  assert.deepEqual({method:sent.method,path:sent.path,authorization:sent.authorization},{method:'POST',path:`/api/audio/transcribe?profile=${profile}`,authorization:'Bearer test-only-key'});
  assert.deepEqual(sent.body,{data_url:dataUrl,mime_type:'audio/webm'});
  // The fake keeps only the recording's size and type for its assertions, never the recording itself.
  assert.deepEqual(fake.settings.transcriptions,[{profile,mimeType:'audio/webm',bytes:dataUrl.length-dataUrl.indexOf(',')-1}]);
 } finally { await fake.close(); }
});

test('an empty transcript is silence, not an error',async()=>{
 const fake=await fakeHermes(); settings(fake); fake.settings.transcriptionTranscript='';
 try {
  assert.deepEqual(await engineFor(connection(fake)).transcribe(audio),{state:'transcribed',text:''});
 } finally { await fake.close(); }
});

test('a refused key is refused, and a missing speech-to-text provider is unavailable',async()=>{
 const fake=await fakeHermes(); settings(fake);
 try {
  assert.deepEqual(await engineFor(connection(fake,'wrong-key')).transcribe(audio),{state:'refused'});
  fake.settings.transcriptionStatus=400;
  fake.settings.transcriptionDetail='No STT provider available. Configure stt.provider or install a local speech model.';
  assert.deepEqual(await engineFor(connection(fake)).transcribe(audio),{state:'unavailable'});
  fake.settings.transcriptionDetail='stt.enabled is off for this profile.';
  assert.deepEqual(await engineFor(connection(fake)).transcribe(audio),{state:'unavailable'});
  fake.settings.transcriptionStatus=500; fake.settings.transcriptionDetail='Internal Server Error';
  assert.deepEqual(await engineFor(connection(fake)).transcribe(audio),{state:'failed'});
 } finally { await fake.close(); }
});

test('an unreachable Engine is unreachable, and a body that is not an audio data URL is never sent',async()=>{
 const fake=await fakeHermes(); settings(fake); const engine=engineFor(connection(fake));
 try {
  for(const bad of [{dataUrl:'not-a-recording',mimeType:'audio/webm'},{dataUrl:'data:text/plain;base64,aGk=',mimeType:'text/plain'},{dataUrl:'',mimeType:'audio/webm'}])
   assert.deepEqual(await engine.transcribe(bad),{state:'refused'});
  assert.equal(fake.settings.transcriptions.length,0);
 } finally { await fake.close(); }
 const gone=await engine.transcribe(audio);
 assert.deepEqual(gone,{state:'unreachable'});
 // Nothing connected, so the recording never reached it and may be sent again (#5357).
 assert.equal(gone.cause,'refused');
});

test('the language the profile listens in is read from its config, and an empty one means detect',async()=>{
 const fake=await fakeHermes(); settings(fake);
 try {
  const engine=engineFor(connection(fake));
  assert.deepEqual(await engine.dictation(),{state:'found',language:'ar-EG',limit:120});
  fake.settings.profiles.get(profile).config={stt:{language:''}};
  assert.deepEqual(await engine.dictation(),{state:'found',language:null,limit:120});
  // No language set is the Engine's default, English.
  fake.settings.profiles.get(profile).config={};
  assert.deepEqual(await engine.dictation(),{state:'found',language:'en',limit:120});
 } finally { await fake.close(); }
});

test('the longest recording is the profile\'s own voice.max_recording_seconds, held to 1 to 600, else the Engine\'s 120 (#1481)',async()=>{
 const fake=await fakeHermes(); settings(fake);
 try {
  const engine=engineFor(connection(fake));
  const limitOf=async value=>{ fake.settings.profiles.get(profile).config={voice:{max_recording_seconds:value}}; return (await engine.dictation()).limit; };
  assert.equal(await limitOf(30),30);
  assert.equal(await limitOf(300.7),300);
  assert.equal(await limitOf(0.5),1);
  assert.equal(await limitOf(3600),600);
  // Hermes's own default stands for a value its Desktop would not take either: none, zero, negative, a word or a boolean.
  for(const value of [undefined,0,-5,'60',true,null]) assert.equal(await limitOf(value),120,String(value));
 } finally { await fake.close(); }
 assert.deepEqual(await engineFor(connection(fake)).dictation(),{state:'unreachable',language:null,limit:120});
});

test('the recording never reaches a log line',async()=>{
 const fake=await fakeHermes(); settings(fake);
 const written=[]; const originals=Object.fromEntries(['log','info','warn','error','debug'].map(name=>[name,console[name]]));
 for(const name of Object.keys(originals)) console[name]=(...args)=>{ written.push(args.map(value=>typeof value==='string'?value:JSON.stringify(value)).join(' ')); };
 try { await engineFor(connection(fake)).transcribe(audio); }
 finally { for(const [name,write] of Object.entries(originals)) console[name]=write; await fake.close(); }
 const marker=Buffer.from('the recording').toString('base64');
 assert.deepEqual(written.filter(line=>line.includes(marker)||line.includes('the recording')).map(line=>line.slice(0,120)),[]);
});

// #3587: each dictation's POST writes one `dictation_done` timing line, the recording's size and type and its two times,
// never its words, its audio or the person.
test('the dictation_done line names the Company, the Agent, the recording\'s size and type, the state and the two times, and nothing else',async()=>{
 const {dictationDoneLine}=await import('../lib/diagnostics.mjs');
 const company='10000000-0000-0000-0000-000000000001'; const agent='20000000-0000-0000-0000-000000000002';
 const line=JSON.parse(dictationDoneLine({company,agent,bytes:4810.4,mimeType:'audio/webm;codecs=opus',state:'transcribed',ms:{read:3.6,engine:1504.2}},{now:new Date('2026-12-16T15:47:00Z')}));
 assert.deepEqual(line,{event:'dictation_done',at:'2026-12-16T15:47:00.000Z',company,agent,bytes:4810,mimeType:'audio/webm;codecs=opus',state:'transcribed',ms:{read:4,engine:1504}});
 // Anything not of its shape is left out as null, and an unknown state is a failure.
 const odd=JSON.parse(dictationDoneLine({company:'nope',agent:'omar@example.com',bytes:-1,mimeType:'text/html',state:'words',ms:{}}));
 assert.deepEqual({company:odd.company,agent:odd.agent,bytes:odd.bytes,mimeType:odd.mimeType,state:odd.state,ms:odd.ms},{company:null,agent:null,bytes:null,mimeType:null,state:'failed',ms:{read:null,engine:null}});
});

// #4864: since Hermes v1 a key chooses no transcriber by itself: a profile that names none is heard by a small English Whisper
// on the Company's own server. The one Hermes chose before is named the first time someone dictates, and never over a choice.
test('a profile that names no transcriber keeps the one its key chose before, and one with no key has none until it holds one',async()=>{
 const keyless=await fakeHermes(); settings(keyless);
 try {
  const held=keyless.settings.profiles.get(profile), engine=engineFor(connection(keyless)); held.config={}; held.env={ANTHROPIC_API_KEY:'a'};
  assert.deepEqual([await engine.transcribe(audio),held.config,keyless.settings.transcriptions],[{state:'unavailable'},{},[]],'nothing is heard and nothing written');
  held.env.GROQ_API_KEY='g'; await engine.transcribe(audio);
  assert.equal(held.config.stt.provider,'groq');
 } finally { await keyless.close(); }
 for(const [env,stt,named] of /** @type {[Record<string,string>,any,string][]} */([[{GROQ_API_KEY:'g',OPENAI_API_KEY:'o'},{language:'ar-EG'},'groq'],[{OPENAI_API_KEY:'o'},{},'openai'],[{GROQ_API_KEY:'g'},{provider:'deepgram'},'deepgram']])) {
  const fake=await fakeHermes(); settings(fake);
  try {
   Object.assign(fake.settings.profiles.get(profile),{env,config:{stt}});
   const engine=engineFor(connection(fake));
   await engine.transcribe(audio);
   assert.deepEqual(fake.settings.profiles.get(profile).config.stt,{...stt,provider:named});
   await engine.transcribe(audio);
   assert.equal(fake.settings.managementRequests.filter(request=>request.method==='PUT').length,stt.provider?0:1,'named once, never over a choice');
  } finally { await fake.close(); }
 }
});
