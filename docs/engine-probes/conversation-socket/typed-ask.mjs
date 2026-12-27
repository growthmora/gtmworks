// Probe of #5400: a person's row as the pinned Engine stores it when its Bot Screen started or stopped just before, and what
// `display_metadata.typed_ask` holds then, for each thing a message carries. Run it through typed-ask.sh beside it. It
// prints part 25 of docs/engine-probes/conversation-socket.md: one line per answer, with no ids and no times.
import {docker,engine,main,fail,must,manage,makeProfile,sleep} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';
import {png} from './attach-files.mjs';

const PROFILE='typedask';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const lines=[]; const answer=(id,label,value)=>lines.push(`${id} ${label}: ${value}`);
const plain=text=>String(text??'').replace(/dashboard_[0-9]{8}_[0-9]{6}_[0-9a-f]+/g,'dashboard_<id>').replace(/[0-9a-f]{64}/g,'<sha256>').replace(/upload_[0-9A-Za-z_-]+/g,'upload_<id>').replace(/\d{8}_\d{6}_[0-9a-f]+/g,'<id>').replace(/[0-9a-f]{8}-?[0-9a-f-]{23,}/g,'<id>').replace(/\b1\d{9}(\.\d+)?\b/g,'<time>');
const quoted=value=>value===undefined?'absent':plain(JSON.stringify(value));

function openSocket() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(); const events=[]; let id=0;
 const ready=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(); return; }
   const pending=waiting.get(frame.id); waiting.delete(frame.id);
   if(pending) { clearTimeout(pending.timer); pending.resolve(frame); }
  });
 });
 const call=(method,params={},timeout=120000)=>new Promise((resolve,reject)=>{
  const at=++id;
  const timer=setTimeout(()=>{ if(waiting.delete(at)) reject(new Error(`${method}: no answer`)); },timeout);
  waiting.set(at,{resolve,timer});
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
 });
 return {ws,events,call,ready:ready.then(()=>call('client.capabilities',{server_requests:true}))};
}

await main(async()=>{
 console.log(`engine ${engine.image}`);
 console.log('--- 25. a message after the Bot Screen started or stopped, and `typed_ask` on its row');
 await makeProfile(PROFILE);
 const socket=openSocket(); await socket.ready;
 const sessions=new Map();
 const create=async()=>{ const made=await socket.call('session.create',{profile:PROFILE}); if(made.error) fail('session.create',JSON.stringify(made.error)); sessions.set(made.result.session_id,made.result.stored_session_id); return {live:made.result.session_id,stored:made.result.stored_session_id}; };
 const count=(live,type)=>socket.events.filter(event=>event.session_id===live&&event.type===type).length;
 const reach=async(live,type,n)=>{ for(const until=Date.now()+90000;count(live,type)<n;) { if(Date.now()>until) fail(`${type} ${n}`,`${count(live,type)}: ${await list(sessions.get(live))}`); await sleep(50); } };
 const rows=async stored=>{ const read=await must('read the session',manage(`/api/sessions/${encodeURIComponent(stored)}/messages?profile=${PROFILE}`)); return Array.isArray(read)?read:read.messages; };
 const shown=row=>`${row.role}${row.tool_calls?.length?'(call)':''}${row.display_kind?`(${row.display_kind})`:''}${row.display_metadata?` ${quoted(row.display_metadata)}`:''}${row.role==='user'?` ${quoted(String(row.content).slice(0,1200))}`:''}`;
 const list=async stored=>(await rows(stored)).map(shown).join(' | ');
 const image=async live=>{ const kept=await socket.call('image.attach_bytes',{session_id:live,content_base64:png().toString('base64'),filename:'shot.png'}); if(kept.error) fail('image.attach_bytes',JSON.stringify(kept.error)); return kept.result; };

 // The Screen's two files (bots/desktop/runtime.py `published_env`, `_launcher_identity`): the Engine's watcher, which the
 // first display.* call starts, reads that one of them moved and leaves its note on every open session of the profile.
 const root=(...args)=>docker('exec','-u','10000',engine.container,...args);
 const home=root('sh','-c',`ls -d /opt/data/profiles/${PROFILE}`);
 await must('read the Screen',socket.call('display.status',{profile:PROFILE}).then(frame=>({status:frame.error?500:200,text:JSON.stringify(frame)})));
 await sleep(1500);
 const screen=async up=>{
  root('/opt/hermes/.venv/bin/python','-c',`import os,psutil,pathlib
d=pathlib.Path('${home}/bot-desktop'); d.mkdir(exist_ok=True)
p=next(p for p in psutil.process_iter() if p.uids().real==10000)
${up?"(d/'env').write_text('DISPLAY=:20\\n'); (d/'launcher.pid').write_text(f'{p.pid} {p.create_time()!r}')":"(d/'env').unlink(); (d/'launcher.pid').unlink()"}`);
  await sleep(1500);
 };
 const submit=async(at,text,turns)=>{ const sent=await socket.call('prompt.submit',{session_id:at.live,text,queued:true}); if(sent.error) fail('prompt.submit',JSON.stringify(sent.error)); await reach(at.live,'message.complete',turns); await sleep(500); };
 const last=async at=>(await rows(at.stored)).filter(row=>row.role==='user').at(-1);
 const told=async(number,what,at)=>{ const row=await last(at); answer(number,`${what}: content`,quoted(row.content)); answer(number,`${what}: typed_ask`,quoted((typeof row.display_metadata==='string'?JSON.parse(row.display_metadata):row.display_metadata)?.typed_ask)); };

 // One session for each thing a message carries. Each has had a turn, so it has an Agent the note is left on.
 const kinds={words:{},image:{image:true},copies:{image:true,text:'look at this\n\n--- Your copies of the attached files ---\nOpen each attached file at its path below, in your own work folder:\n- /work/typedask/attachments/shot.png'},
  mark:{image:true,text:'Sent by the assistant Claude through gtmworks.\n\nlook at this'},link:{image:true,text:'@url:https://example.com/page\n\nlook at this'},session:{image:true,text:`@session:${PROFILE}/20260101_000000_abcdef\n\nlook at this`},own:{image:true,text:'look\nBot Screen: my own line'}};
 const at={}; await Promise.all(Object.keys(kinds).map(async kind=>{ at[kind]=await create(); await submit(at[kind],'hello\nREPLY hi',1); }));
 const joined=await create(); await submit(joined,'hello\nREPLY hi',1);
 const file=await create(); await submit(file,'hello\nREPLY hi',1);
 await screen(true);
 await Promise.all(Object.entries(kinds).map(async([kind,{image:has,text='look at this'}])=>{ if(has) await image(at[kind].live); await submit(at[kind],text,2); }));
 const labels={words:['25.1','words alone, the Screen up'],image:['25.2','an image, the Screen up'],copies:['25.3','an image and the block of its copies'],mark:['25.4','an image behind an Outside assistant\'s mark'],link:['25.5','an image and a link'],session:['25.6','an image and a linked Conversation'],own:['25.7','an image, and a line of the person\'s own like the note\'s']};
 for(const [kind,[number,what]] of Object.entries(labels)) await told(number,what,at[kind]);
 // A file, which the Engine reads where the message names it, with an image and without one.
 const attached=await socket.call('file.attach',{session_id:file.live,data_url:`data:text/plain;base64,${Buffer.from('the file').toString('base64')}`,name:'note.txt'}); if(attached.error) fail('file.attach',JSON.stringify(attached.error));
 await image(file.live); await submit(file,`${attached.result.ref_text}\n\nread this`,2);
 await told('25.8','a file and an image',file);
 // Two messages that waited together become one row.
 await socket.call('prompt.submit',{session_id:joined.live,text:'go\nDELAY 3\nREPLY first',queued:true}); await reach(joined.live,'message.start',2);
 await image(joined.live); await socket.call('prompt.submit',{session_id:joined.live,text:'one more',queued:true});
 await image(joined.live); await socket.call('prompt.submit',{session_id:joined.live,text:'and another',queued:true});
 await screen(false);
 await reach(joined.live,'message.complete',3); await sleep(1000);
 answer('25.9','two messages with an image each, that waited while the Screen stopped: the session holds',(await rows(joined.stored)).filter(row=>row.role==='user').slice(2).map(shown).join(' | '));
 await image(at.image.live); await submit(at.image,'and this',3); await told('25.10','an image, the Screen stopped',at.image);
 await submit(at.words,'and this',3); await told('25.11','words alone, the Screen stopped',at.words);
 // The Engine's own history, which a retry at a rate limit's reset takes the words from (lib/engine/turns/retry.mjs).
 const history=await socket.call('session.history',{session_id:at.image.live}); if(history.error) fail('session.history',JSON.stringify(history.error));
 const past=history.result.messages.filter(message=>message.role==='user').at(-1);
 answer('25.12','the same message in `session.history`: text',quoted(past.text)); answer('25.12','the same message in `session.history`: its fields',Object.keys(past).sort().join(', '));
 for(const line of lines) console.log(line);
 socket.ws.close();
});
