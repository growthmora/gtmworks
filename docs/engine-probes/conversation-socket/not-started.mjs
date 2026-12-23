// Probe of #4183: what the Engine sends for a turn that ends before it begins, on its socket (/api/ws), with a throwaway
// Engine of the pinned image. Run it through not-started.sh beside it. It prints part 22 of
// docs/engine-probes/conversation-socket.md: one line per answer, with no ids and no times.
import {engine,main,fail,must,manage,makeProfile,sleep} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const answer=(id,label,value)=>console.log(`${id} ${label}: ${value}`);
const short=text=>String(text??'').replace(/\s+/g,' ').trim().slice(0,160);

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
// The turn's own events of a session, in order: its start, its error and its end.
const told=(socket,session,from=0)=>socket.events.slice(from).filter(event=>event.session_id===session&&['message.start','error','message.complete'].includes(event.type))
 .map(event=>`${event.type}${event.type==='error'?` "${short(event.payload?.message)}"`:event.type==='message.complete'?` {status: ${event.payload?.status}, text: "${short(event.payload?.text)}", surface: ${event.payload?.error_surface?.code??'none'}}`:''}`);
const settled=async(socket,session,from,until)=>{ const ends=Date.now()+60000; while(!until(told(socket,session,from))) { if(Date.now()>ends) break; await sleep(100); } await sleep(1500); return told(socket,session,from).join('; ')||'nothing'; };

await main(async()=>{
 console.log(`engine ${engine.image}`);
 console.log('--- 22. a turn that ends before it begins');
 await makeProfile('notstarted');
 const socket=openSocket(); await socket.ready;

 // Stop pressed while the Agent is still being built: the first message of a new session, stopped at once.
 const made=await socket.call('session.create',{profile:'notstarted'}); if(made.error) fail('session.create',JSON.stringify(made.error));
 const first=made.result.session_id; let from=socket.events.length;
 const [sent,stopped]=await Promise.all([socket.call('prompt.submit',{session_id:first,text:'hello\nREPLY never wanted',queued:true}),socket.call('session.interrupt',{session_id:first})]);
 answer('22.1','prompt.submit, and session.interrupt at once, answer',`status ${sent.result?.status??JSON.stringify(sent.error)}; ${JSON.stringify(stopped.result??stopped.error)}`);
 answer('22.1','the session then sends',await settled(socket,first,from,list=>list.some(one=>/^(error|message.complete)/.test(one))));
 from=socket.events.length;
 const next=await socket.call('prompt.submit',{session_id:first,text:'again\nREPLY the next one',queued:true});
 answer('22.2','the next message answers and sends',`status ${next.result?.status??JSON.stringify(next.error)}; ${await settled(socket,first,from,list=>list.some(one=>/^message.complete/.test(one)))}`);

 // An Agent that cannot be built: its model's provider has no credential, so the Engine ends the build.
 await makeProfile('nobuild');
 await must('set the model',manage('/api/config?profile=nobuild',{method:'PUT',body:{config:{model:{provider:'anthropic',default:'claude-none',base_url:'',api_key:''}}}}));
 const bad=await socket.call('session.create',{profile:'nobuild'}); if(bad.error) { answer('22.3','session.create on an Agent that cannot be built',JSON.stringify(bad.error)); socket.ws.close(); return; }
 const session=bad.result.session_id;
 const lost=await socket.call('prompt.submit',{session_id:session,text:'hello\nREPLY never',queued:true});
 answer('22.3','a message to an Agent that cannot be built answers',`status ${lost.result?.status??JSON.stringify(lost.error)}`);
 answer('22.3','the session sends',await settled(socket,session,0,list=>list.some(one=>/^message.complete/.test(one))));
 const twice=socket.events.length;
 const second=await socket.call('prompt.submit',{session_id:session,text:'and again\nREPLY never',queued:true});
 answer('22.4','a second message answers and sends',`status ${second.result?.status??JSON.stringify(second.error)}; ${await settled(socket,session,twice,list=>list.some(one=>/^message.complete/.test(one)))}`);
 // An Engine with no provider at all: its default model asks for one by itself and finds none.
 await makeProfile('noprovider');
 await must('set the model',manage('/api/config?profile=noprovider',{method:'PUT',body:{config:{model:{provider:'auto',default:'',base_url:'',api_key:''}}}}));
 const none=await socket.call('session.create',{profile:'noprovider'});
 if(none.error) answer('22.5','session.create with no provider',JSON.stringify(none.error));
 else {
  const alone=await socket.call('prompt.submit',{session_id:none.result.session_id,text:'hello\nREPLY never',queued:true});
  answer('22.5','a message with no provider signed in answers and sends',`status ${alone.result?.status??JSON.stringify(alone.error)}; ${await settled(socket,none.result.session_id,0,list=>list.some(one=>/^message.complete/.test(one)))}`);
 }
 socket.ws.close();
});
