// Probe of #5168: how the pinned Engine takes a steer with an image or a file, and what a session's rows hold while a
// message waits in the Engine's own queue, on its socket (/api/ws), with a throwaway Engine of the pinned image. Run it
// through steer-files.sh beside it. It prints part 24 of docs/engine-probes/conversation-socket.md: one line per answer,
// with no ids and no times.
import {engine,main,fail,must,manage,makeProfile,sleep} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';
import {png} from './attach-files.mjs';

const PROFILE='steerfiles';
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
const said=frame=>frame.error?`error ${frame.error.code} "${plain(frame.error.message)}"`:plain(JSON.stringify(frame.result));

await main(async()=>{
 console.log(`engine ${engine.image}`);
 console.log('--- 24. a steer with an image or a file, and the row of a message that waits');
 await makeProfile(PROFILE);
 const socket=openSocket(); await socket.ready;
 const sessions=new Map();
 const create=async()=>{ const made=await socket.call('session.create',{profile:PROFILE}); if(made.error) fail('session.create',JSON.stringify(made.error)); sessions.set(made.result.session_id,made.result.stored_session_id); return {live:made.result.session_id,stored:made.result.stored_session_id}; };
 const count=(live,type)=>socket.events.filter(event=>event.session_id===live&&event.type===type).length;
 const reach=async(live,type,n)=>{ for(const until=Date.now()+90000;count(live,type)<n;) { if(Date.now()>until) fail(`${type} ${n}`,`${count(live,type)}: ${await list(sessions.get(live))}`); await sleep(50); } };
 const rows=async stored=>{ const read=await must('read the session',manage(`/api/sessions/${encodeURIComponent(stored)}/messages?profile=${PROFILE}`)); return Array.isArray(read)?read:read.messages; };
 const shown=row=>`${row.role}${row.tool_calls?.length?'(call)':''}${row.display_kind?`(${row.display_kind})`:''}${row.display_metadata?` ${quoted(row.display_metadata)}`:''}${row.role==='user'?` ${quoted(String(row.content).slice(0,400))}`:''}`;
 const list=async stored=>(await rows(stored)).map(shown).join(' | ');
 const image=async live=>{ const kept=await socket.call('image.attach_bytes',{session_id:live,content_base64:png().toString('base64'),filename:'shot.png'}); if(kept.error) fail('image.attach_bytes',JSON.stringify(kept.error)); return kept.result; };
 const step='CALL terminal {"command":"true"}';

 // `POST /api/chat/image-upload`: the image goes in the profile's image cache, where the web chat's own pasted images go.
 const upload=async where=>must('image-upload',manage(`/api/chat/image-upload${where}`,{method:'POST',body:{data_url:`data:image/png;base64,${png().toString('base64')}`,filename:'shot.png'}}));
 const start=async text=>{ const made=await create(); await socket.call('prompt.submit',{session_id:made.live,text,queued:true}); await reach(made.live,'message.start',1); return made; };
 const steer=(live,text,attachments)=>socket.call('session.steer',{session_id:live,text,...(attachments?{attachments}:{})});

 // Each scenario has a session of its own, so they run side by side; the lines are printed in their numbers' order.
 await Promise.all([async()=>{
  // The Engine's own attachments, from each folder an image can be put in for a named profile, and from the root home.
  const one=await start(`go\nDELAY 6\n${step}\nREPLY the turn's own answer`);
  const kept=await image(one.live);
  answer('24.1','image.attach_bytes keeps an image at',plain(kept.path));
  answer('24.1','image.detach of it',said(await socket.call('image.detach',{session_id:one.live,path:kept.path})));
  answer('24.1','session.steer with that path in attachments',said(await steer(one.live,'use this picture',[{path:kept.path,mime:'image/png'}])));
  const own=await upload(`?profile=${PROFILE}`);
  answer('24.2','POST /api/chat/image-upload for the profile keeps it at',plain(own.path));
  answer('24.2','session.steer with that path in attachments',said(await steer(one.live,'use this picture',[{path:own.path,mime:own.mime_type}])));
  const root=await upload('');
  answer('24.2','the same with no profile keeps it at',plain(root.path));
  answer('24.2','session.steer with that path in attachments',said(await steer(one.live,'use this picture\nREPLY steered',[{path:root.path,mime:root.mime_type}])));
  await reach(one.live,'message.complete',1); await sleep(1000);
  const steered=(await rows(one.stored)).find(row=>row.display_kind==='steer');
  answer('24.3','the steer row: content',quoted(steered?.content)); answer('24.3','the steer row: display_content',quoted(steered?.display_content));
  const native=/saved at: (\S+\.png)\./.exec(String(steered?.content))?.[1];
  const opened=await start(`go\nCALL vision_analyze ${JSON.stringify({image_url:native,question:'what'})}\nREPLY done`);
  await reach(opened.live,'message.complete',1);
  answer('24.3',"vision_analyze of the path it names, by that profile's Agent",plain(String((await rows(opened.stored)).find(row=>row.role==='tool')?.content).replace(/\s+/g,' ')).slice(0,260));
  answer('24.4','a steer with nothing running',said(await steer(one.live,'too late')));
 },async()=>{
  // As gtmworks sends one: the image staged with image.attach_bytes, let go, and named by its path in the words.
  const by=await start(`go\nDELAY 6\n${step}\nREPLY the turn's own answer`);
  const kept=await image(by.live); await socket.call('image.detach',{session_id:by.live,path:kept.path});
  answer('24.5','session.steer with the path in its words',plain(said(await steer(by.live,`look\nCALL vision_analyze ${JSON.stringify({image_url:kept.path,question:'what'})}\nREPLY seen\n@image:${kept.path}`))));
  await reach(by.live,'message.complete',1); await sleep(1000);
  const read=await rows(by.stored);
  answer('24.5','the session holds',read.map(row=>row.display_kind?`${row.role}(${row.display_kind})`:row.role+(row.tool_calls?.length?'(call)':'')).join(', '));
  answer('24.5','the steer row: display_content',quoted(read.find(row=>row.display_kind==='steer')?.display_content));
  answer('24.5','vision_analyze of that path',plain(String(read.filter(row=>row.role==='tool').at(-1)?.content).replace(/\s+/g,' ')));
 },async()=>{
  // No Step left: the steer becomes the next turn.
  const last=await start('go\nDELAY 6\nREPLY the only answer');
  const put=await image(last.live); await socket.call('image.detach',{session_id:last.live,path:put.path});
  answer('24.6','a steer with an image during a turn that takes no more Steps',said(await steer(last.live,`and this one\nREPLY the next turn\n@image:${put.path}`)));
  await reach(last.live,'message.complete',2); await sleep(1000);
  answer('24.6',`turns ended ${count(last.live,'message.complete')}; the session holds`,await list(last.stored));
 },async()=>{
  // A message sent during a turn: at accept, once the turn has taken a Step, and once its own turn began.
  const queue=await start(`go\nDELAY 3\n${step}\nCALL terminal {"command":"date"}\nREPLY first`);
  await image(queue.live);
  answer('24.7','prompt.submit with a staged image during a turn',said(await socket.call('prompt.submit',{session_id:queue.live,text:'look at this\nDELAY 3\nREPLY second',queued:true})));
  await sleep(300);
  answer('24.7','the session then holds',await list(queue.stored));
  await reach(queue.live,'tool.complete',1); await sleep(500);
  answer('24.8','after a Step of the running turn',await list(queue.stored));
  await reach(queue.live,'message.start',2); await sleep(500);
  answer('24.8','once its own turn began',await list(queue.stored));
 },async()=>{
  const two=await start('go\nDELAY 3\nREPLY first');
  await socket.call('prompt.submit',{session_id:two.live,text:'one more',queued:true});
  await socket.call('prompt.submit',{session_id:two.live,text:'and another\nREPLY second',queued:true});
  await sleep(300);
  answer('24.9','two messages waiting: the session holds',await list(two.stored));
  await reach(two.live,'message.complete',2); await sleep(1500);
  answer('24.9',`turns ended ${count(two.live,'message.complete')}; the session holds`,await list(two.stored));
 },async()=>{
  const stop=await start('go\nDELAY 6\nREPLY first');
  await socket.call('prompt.submit',{session_id:stop.live,text:'never read\nREPLY second',queued:true});
  answer('24.10','session.interrupt with a message waiting',said(await socket.call('session.interrupt',{session_id:stop.live})));
  await reach(stop.live,'message.complete',1); await sleep(3000);
  answer('24.10',`turns ended ${count(stop.live,'message.complete')}; the session holds`,await list(stop.stored));
  await socket.call('prompt.submit',{session_id:stop.live,text:'a new one\nREPLY third',queued:true});
  await reach(stop.live,'message.complete',2); await sleep(1000);
  answer('24.10','after the next message the session holds',await list(stop.stored));
 }].map(scenario=>scenario()));
 for(const line of lines.sort((a,b)=>Number(a.split(' ')[0].slice(3))-Number(b.split(' ')[0].slice(3)))) console.log(line);
 socket.ws.close();
});
