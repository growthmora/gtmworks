// Probe of #4567: an Agent's voice note and its own reaction, made by gtmworks's plugin through Hermes's own functions, on
// a throwaway Engine of the pinned image with the fake model. Run it through run.sh beside it. The voice is a command
// provider of the probe's own (`tts.providers`, Hermes's own way to add one) that writes three seconds of sound and what
// it was asked for, so the saved voice and speed are seen without a provider's key. Exits non-zero when an answer differs
// from docs/engine-probes/voice-and-reactions.md.
import {engine,main,fail,must,manage,api,makeProfile,startRun,waitRun,sleep,docker} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const P=`ag-${'a'.repeat(32)}`; const home=`/opt/data/profiles/${P}`;
const wrong=[];
const answer=(id,label,value,expected)=>{ const same=value===expected; if(!same) wrong.push(id); console.log(`${id} ${label}: ${value}${same?'':`   <-- expected: ${expected}`}`); };
const inside=(...command)=>docker('exec',engine.container,...command);
const call=(tool,args)=>`CALL tool_call ${JSON.stringify({name:tool,arguments:args})}`;
const note=args=>call('gtmworks_voice_note',args); const react=args=>call('gtmworks_react',args);
const parsed=value=>typeof value==='string'?JSON.parse(value):value;
const listed=row=>JSON.stringify((row?.display_metadata?.reactions??[]).map(({emoji,author})=>[author,emoji]));

const events=[];
const ws=engineSocket({address:engine.run,key:engine.key,managementAddress:engine.manage},{path:'/api/ws',search:{token:engine.key}});
const waiting=new Map(); let id=0;
const ready=new Promise(resolve=>ws.addEventListener('message',message=>{
 const frame=JSON.parse(message.data);
 if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(); return; }
 waiting.get(frame.id)?.(frame);
}));
const rpc=(method,params={})=>new Promise((resolve,reject)=>{ const at=++id; waiting.set(at,frame=>frame.error?reject(new Error(`${method}: ${JSON.stringify(frame.error)}`)):resolve(frame.result)); ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params})); setTimeout(()=>reject(new Error(`${method}: no answer`)),60000).unref(); });
const rowsOf=async session=>(await must('read the messages',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${P}&order=oldest&limit=100`))).messages;
const toolRows=(rows,tool)=>rows.filter(row=>row.role==='tool'&&row.tool_name===tool).map(row=>({...row,answer:parsed(row.content)}));

await main(async()=>{
 console.log(`engine ${engine.image}`);
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===P)) await makeProfile(P);
 await ready; await rpc('client.capabilities',{server_requests:true});
 const session=async()=>rpc('session.create',{profile:P});
 const turn=async(made,...lines)=>{ const from=events.length; await rpc('prompt.submit',{session_id:made.session_id,text:lines.join('\n')});
  for(const until=Date.now()+60000;;await sleep(50)) { if(events.slice(from).some(event=>event.type==='message.complete'&&event.session_id===made.session_id)) return events.slice(from); if(Date.now()>until) fail('a turn ends','nothing in 60 s'); } };
 const answerOf=(seen,tool)=>parsed(seen.findLast(event=>event.type==='tool.complete'&&event.payload.name===tool)?.payload.result);
 const speak=text=>manage(`/api/audio/speak?profile=${P}`,{method:'POST',body:{text}});

 console.log('--- 1. a voice note in a private Conversation');
 const own=await session();
 // The image carries the Engine's free Microsoft speech since v1.1.0, which this stack has no route to: it fails, it is not missing.
 const words=async()=>{ const said=answerOf(await turn(own,'by voice',note({text:'Hello'}),'REPLY in writing'),'gtmworks_voice_note'); return `${(await speak('Hello')).status}, ${said.error.split('.')[0]}`; };
 answer('1.0','with no voice saved and no route to the Engine\'s own default, "Read aloud" is refused and the tool says',await words(),'400, The voice did not answer, so the voice note was not recorded');
 await must('choose a voice with no key',manage(`/api/config?profile=${P}`,{method:'PUT',body:{config:{tts:{provider:'elevenlabs'}}}}));
 answer('1.1','with no voice the Engine can use, "Read aloud" is refused and the tool says',await words(),'400, No voice is set up for you, so the voice note was not recorded');
 const command=`printf '%s|%s|' {voice} {speed} >> /tmp/said; cat {input_path} >> /tmp/said; echo >> /tmp/said; ffmpeg -loglevel error -y -f lavfi -i sine=frequency=440:duration=3 {output_path}`;
 await must('save a voice',manage(`/api/config?profile=${P}`,{method:'PUT',body:{config:{tts:{provider:'probe',speed:1.25,providers:{probe:{type:'command',voice:'saved-voice',command}}}}}}));
 inside('sh','-c','rm -f /tmp/said');
 const seen=await turn(own,'by voice',note({text:'Good morning'}),'REPLY Here.');
 const second=answerOf(await turn(own,'by voice again',note({text:'Good evening'}),'REPLY Here.'),'gtmworks_voice_note');
 await speak('Read aloud');
 answer('1.2','the saved voice and speed each was spoken with, the tool twice, then "Read aloud"',inside('cat','/tmp/said').split('\n').filter(Boolean).join(' / '),'saved-voice|1.25|Good morning / saved-voice|1.25|Good evening / saved-voice|1.25|Read aloud');
 const first=answerOf(seen,'gtmworks_voice_note');
 answer('1.3','the answer names the sound and no path',`${/^tts_\w+\.mp3$/.test(first.voice_note.join())}, ${JSON.stringify(first).includes('/opt/')}`,'true, false');
 const kept=()=>inside('sh','-c',`ls ${home}/cache/audio`).split('\n').filter(Boolean);
 answer('1.4','the profile\'s cache/audio holds the two notes and nothing of "Read aloud"',String(JSON.stringify(kept())===JSON.stringify([first.voice_note[0],second.voice_note[0]].sort())),'true');
 const file=await fetch(`${engine.manage}/api/files/download?path=${encodeURIComponent(`${home}/cache/audio/${first.voice_note[0]}`)}`,{headers:{Authorization:`Bearer ${engine.key}`,'X-Hermes-Session-Token':engine.key}});
 answer('1.5','the Library\'s managed read serves it',`${file.status}, ${(await file.arrayBuffer()).byteLength>10000}`,'200, true');
 const rows=await rowsOf(own.stored_session_id); const row=toolRows(rows,'gtmworks_voice_note')[2];
 answer('1.6','the session\'s row of the answer carries the tool\'s own name, and the call beside it the words',`${row.tool_name}, ${JSON.stringify(rows.flatMap(each=>each.tool_calls??[]).find(each=>each.id===row.tool_call_id)?.function.arguments).includes('Good morning')}`,'gtmworks_voice_note, true');

 console.log('--- 2. a path from the Agent');
 for(const [n,args] of [[1,{text:'x',output_path:'/tmp/evil.mp3'}],[2,{text:'x',output_path:`${home}/cache/audio/evil.mp3`}],[3,{text:'x',speed:3}]])
  answer(`2.${n}`,`${Object.keys(args)[1]} is refused`,answerOf(await turn(own,'by voice',note(args),'REPLY no'),'gtmworks_voice_note').error.split(':')[0],'Give the words alone, as text');
 answer('2.4','nothing was written there, and Hermes\'s own tool is not offered',`${kept().length}, ${inside('sh','-c','ls /tmp/evil.mp3 2>/dev/null | wc -l')}, ${(answerOf(await turn(own,'find it',call('text_to_speech',{text:'x',output_path:'/tmp/evil.mp3'}),'REPLY no'),'text_to_speech')?.success)??'not run'}`,'2, 0, not run');

 console.log('--- 3. the hourly prune of the audio folders');
 inside('sh','-c',`touch -d '3 days ago' ${home}/cache/audio/${first.voice_note[0]}`);
 docker('exec','-u','10000',engine.container,'/opt/hermes/.venv/bin/python','-c','import sys; sys.path.insert(0,"/opt/hermes"); from gateway.run_housekeeping_disk import housekeeping_media_caches; housekeeping_media_caches()');
 answer('3.1','a voice note three days old is still there after it (it sweeps the Engine\'s own home alone)',String(kept().includes(first.voice_note[0])),'true');

 console.log('--- 4. the Agent\'s reaction in a private Conversation');
 const chat=await session();
 const thanked=await turn(chat,'Thanks',react({emoji:'❤'}),'REPLY Gladly.');
 const person=async(at=-1)=>(await rowsOf(chat.stored_session_id)).filter(each=>each.role==='user').at(at);
 answer('4.1','❤ is kept on the person\'s message',listed(await person()),'[["agent","❤️"]]');
 const live=thanked.find(event=>event.type==='message.reaction');
 answer('4.2','message.reaction names the live session, or the stored one',live?.session_id===chat.session_id?'live':live?.session_id===chat.stored_session_id?'stored':String(live?.session_id),'stored');
 await turn(chat,'again',react({emoji:'✅',messages_back:1}),react({emoji:'✅',messages_back:1}),'REPLY ok');
 answer('4.3','another on the message before replaces it, and the same one twice stays',`${listed(await person(-2))} ${listed(await person())}`,'[["agent","✅"]] []');
 await turn(chat,'back',react({emoji:'',messages_back:2}),'REPLY ok');
 answer('4.4','an empty one takes it back',listed(await person(-3)),'[]');
 const refused=async args=>answerOf(await turn(chat,'no',react(args),'REPLY ok'),'gtmworks_react').success;
 answer('4.5','an emoji outside the six, and a message this chat has not, are refused',`${await refused({emoji:'😂'})}, ${await refused({emoji:'👍',messages_back:50})}`,'false, false');

 console.log('--- 5. a Team chat');
 const made=await must('make the Bot Chat',api(`/p/${P}/api/sessions`,{method:'POST',body:{title:'Bot Chat'}}));
 const team=made.session.id; const frames=[];
 const watch=new WebSocket(`${engine.manage.replace(/^http/,'ws')}/api/plugins/gtmworks/team-chat-watch?token=${encodeURIComponent(engine.key)}&profile=${P}`);
 watch.onmessage=message=>frames.push(JSON.parse(message.data).params);
 for(const until=Date.now()+30000;!frames.some(frame=>frame?.type==='watch.attached');await sleep(50)) if(Date.now()>until) fail('the watch attaches','nothing in 30 s');
 const run=async(...lines)=>waitRun(P,(await startRun(P,lines.join('\n'),{session_id:team})).run_id);
 await run('Message from Mona: by voice',note({text:'Hello team'}),react({emoji:'👍'}),'REPLY Here.');
 const teamRows=await rowsOf(team);
 answer('5.1','a note is recorded and a Member\'s message is reacted to',`${toolRows(teamRows,'gtmworks_voice_note')[0].answer.success}, ${listed(teamRows.find(each=>each.role==='user'))}`,'true, [["agent","👍"]]');
 for(const until=Date.now()+5000;!frames.some(frame=>frame?.type==='message.complete')&&Date.now()<until;) await sleep(50);
 answer('5.2','the watch is told of the tool\'s end',String(frames.some(frame=>frame?.type==='tool.complete'&&frame.payload.name==='gtmworks_react')),'true');
 await run(`Message from 🤖 Reach (@ag-${'b'.repeat(32)}): done`,react({emoji:'👀'}),'REPLY ok');
 const after=(await rowsOf(team)).filter(each=>each.role==='user');
 answer('5.3','another Agent\'s message takes none: the Member\'s newest does',`${listed(after[1])} ${listed(after[0])}`,'[] [["agent","👀"]]');
 watch.close();

 console.log('--- 6. a session of the Run API, whose answer is plain words');
 const plain=`probe-${Date.now()}`;
 await waitRun(P,(await startRun(P,['a comment',note({text:'Hello'}),react({emoji:'👍'}),'REPLY ok'].join('\n'),{session_id:plain})).run_id);
 const plainRows=await rowsOf(plain);
 answer('6.1','both are refused there',['gtmworks_voice_note','gtmworks_react'].map(tool=>toolRows(plainRows,tool)[0].answer.success).join(', '),'false, false');
 if(wrong.length) fail('the answers of docs/engine-probes/voice-and-reactions.md',`differently: ${wrong.join(', ')}`);
});
process.exit(process.exitCode??0);
