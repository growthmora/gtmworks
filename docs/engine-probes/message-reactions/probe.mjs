// Probe of #1492: reactions on a message of one profile's chat on the management listener's JSON-RPC socket (/api/ws),
// as Hermes Desktop reacts (`message.react`, apps/desktop/src/store/reactions.ts), on a throwaway Engine of the pinned
// image with the fake model. Run it through run.sh beside it. Where the Engine keeps a reaction, how it is read back
// with the routes gtmworks reads a Conversation with (conversation-read.md), whether the Agent hears a person's reaction
// and whether it is offered its own. It prints one line per answer, with no ids and no times, so two runs print the same.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,startRun,waitRun,sleep} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const PROFILE='chat';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const modelAddress=process.env.MODEL_ADDRESS;
const say=line=>console.log(line);
const answer=(id,label,value)=>say(`${id} ${label}: ${value}`);

// One socket, as conversation-socket/probe.mjs opens it: calls answered by id, the Engine's events kept.
function openSocket() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(); const events=[]; let id=0;
 const ready=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(); return; }
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 const call=(method,params={})=>new Promise((resolve,reject)=>{
  const at=++id; waiting.set(at,resolve);
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
  setTimeout(()=>{ if(waiting.delete(at)) reject(new Error(`${method}: no answer`)); },60000);
 });
 const socket={events,call,
  must:async(method,params)=>{ const got=await call(method,params); if(got.error) fail(method,JSON.stringify(got.error)); return got.result; },
  close:()=>new Promise(resolve=>{ ws.addEventListener('close',()=>resolve(),{once:true}); setTimeout(resolve,3000); ws.close(); })};
 socket.ready=ready.then(()=>socket.must('client.capabilities',{server_requests:true}));
 return socket;
}
async function turn(socket,session,text) {
 const before=socket.events.filter(event=>event.session_id===session&&event.type==='message.complete').length;
 const submitted=await socket.must('prompt.submit',{session_id:session,text});
 const until=Date.now()+120000;
 for(;;) {
  if(socket.events.filter(event=>event.session_id===session&&event.type==='message.complete').length>before) return submitted;
  if(Date.now()>until) fail('a turn ends','no message.complete in 120 s');
  await sleep(100);
 }
}
const storedMessages=async session=>(await must(`read the messages of ${session}`,manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${PROFILE}&order=oldest&limit=100`))).messages;
const kept=async()=>(await fetch(`${modelAddress}/requests`)).json();
async function modelRequest(marker) {
 const found=(await kept()).find(request=>request.tools.length&&request.users.some(text=>text.includes(marker)));
 if(!found) fail(`the fake model was asked for ${marker}`,'no request holds it');
 return found;
}
const mark=()=>`m-${randomUUID().slice(0,8)}`;
// A reaction list without its time: who and what.
const listed=reactions=>JSON.stringify((reactions??[]).map(({emoji,author,seen})=>({emoji,author,...(seen!==undefined?{seen}:{})})));
const reactionsOf=row=>row?.display_metadata?.reactions;

await main(async()=>{
 say(`engine ${engine.image}`);
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===PROFILE)) await makeProfile(PROFILE);

 // --- 1. Where a reaction is kept ---------------------------------------------------------------------------------------
 say('--- 1. where a reaction is kept');
 const socket=openSocket(); await socket.ready;
 const made=await socket.must('session.create',{profile:PROFILE});
 const firstMarker=mark();
 const sent=await turn(socket,made.session_id,`${firstMarker}\nREPLY Here are the three subject lines.`);
 const rows=await storedMessages(made.stored_session_id);
 const person=rows.find(row=>row.role==='user'); const reply=rows.findLast(row=>row.role==='assistant');
 answer('1.1','the stored messages route gives each row the Engine\'s own row id (`id`), the person\'s the one prompt.submit answered',
  `${typeof person.id==='number'&&typeof reply.id==='number'?'yes':'no'}, ${person.id===sent.user_row_id?'the same':'another'}`);
 const good=await socket.must('message.react',{session_id:made.session_id,row_id:reply.id,emoji:'👍'});
 answer('1.2','message.react {session_id, row_id: the reply\'s, emoji: 👍} answers',`row_id the reply's: ${good.row_id===reply.id}; reactions ${listed(good.reactions)}`);
 const replaced=await socket.must('message.react',{session_id:made.session_id,row_id:reply.id,emoji:'❤️'});
 answer('1.3','another emoji from the same person',`reactions ${listed(replaced.reactions)}`);
 const same=await socket.must('message.react',{session_id:made.session_id,row_id:reply.id,emoji:'❤️'});
 answer('1.4','the same emoji again',`reactions ${listed(same.reactions)}`);
 await socket.must('message.react',{session_id:made.session_id,row_id:reply.id,emoji:'💡'});
 const cleared=await socket.must('message.react',{session_id:made.session_id,row_id:reply.id,emoji:null});
 answer('1.5','emoji: null after 💡',`reactions ${listed(cleared.reactions)}`);
 const agentOn=await socket.must('message.react',{session_id:made.session_id,row_id:person.id,emoji:'👍',author:'agent'});
 answer('1.6','message.react {row_id: the person\'s, emoji: 👍, author: agent} answers',`reactions ${listed(agentOn.reactions)}`);
 await socket.must('message.react',{session_id:made.session_id,row_id:reply.id,emoji:'✅'});
 const other=await socket.call('message.react',{session_id:made.session_id,row_id:999999,emoji:'👍'});
 answer('1.7','a row that is not the session\'s',other.error?`error ${other.error.code} ${other.error.message}`:`answers ${JSON.stringify(other.result)}`);
 const bad=await socket.call('message.react',{session_id:made.session_id,row_id:reply.id,emoji:'  '});
 answer('1.8','an empty emoji',bad.error?`error ${bad.error.code} ${bad.error.message}`:'answers');
 await socket.close();

 // --- 2. Read back after the socket closes ------------------------------------------------------------------------------
 say('--- 2. read back');
 const again=await storedMessages(made.stored_session_id);
 answer('2.1','the stored messages route, after the socket closed, gives the reply\'s display_metadata.reactions',listed(reactionsOf(again.find(row=>row.id===reply.id))));
 answer('2.2','and the person\'s message\'s',listed(reactionsOf(again.find(row=>row.id===person.id))));
 const back=openSocket(); await back.ready;
 const resumed=await back.must('session.resume',{session_id:made.stored_session_id,profile:PROFILE});
 const history=await back.must('session.history',{session_id:resumed.session_id});
 answer('2.3','session.history on a new socket: the reply\'s display_metadata.reactions',listed(reactionsOf(history.messages?.findLast(message=>message.role==='assistant'))));

 // --- 3. The Agent hears the person's reaction --------------------------------------------------------------------------
 say('--- 3. the Agent hears it');
 const nextMarker=mark();
 await turn(back,resumed.session_id,`${nextMarker}\nREPLY Noted.`);
 const asked=await modelRequest(nextMarker);
 const note=asked.users.find(text=>text.includes('reacted'));
 answer('3.1','the next turn\'s model input holds a note of the person\'s ✅ (display.message_reactions in the managed configuration)',note?`"${note.replace(nextMarker,'<marker>').split('\n').find(line=>line.includes('reacted'))}"`:'none');
 const seenNow=await storedMessages(made.stored_session_id);
 answer('3.2','the reaction afterwards',listed(reactionsOf(seenNow.find(row=>row.id===reply.id))));
 const later=mark();
 await turn(back,resumed.session_id,`${later}\nREPLY Again.`);
 answer('3.3','the turn after that: its own message holds the note again',(await modelRequest(later)).users.at(-1).includes('reacted')?'yes':'no');

 // --- 4. The Agent's own reaction ---------------------------------------------------------------------------------------
 say('--- 4. the Agent\'s own');
 const tools=new Set(asked.tools);
 answer('4.1','react_to_message offered on a socket session gtmworks makes (session.create {profile})',tools.has('react_to_message')?'yes':'no');
 const desktop=await back.must('session.create',{profile:PROFILE,source:'desktop'});
 const desktopMarker=mark();
 await turn(back,desktop.session_id,`${desktopMarker}\nREPLY desktop`);
 const desktopTools=new Set((await modelRequest(desktopMarker)).tools);
 answer('4.2','on a session made with source: desktop, react_to_message offered',desktopTools.has('react_to_message')?'yes':'no');
 answer('4.3','and the desktop_ui tools besides it offered there',[...desktopTools].filter(name=>['read_terminal','close_terminal','desktop_preview','drive_preview','annotate_preview','read_window_below','focus_pane','gui_tour','show_tip','set_theme','tool_search'].includes(name)).sort().join(', ')||'none');
 if(desktopTools.has('react_to_message')) {
  const reacting=mark();
  await turn(back,desktop.session_id,`${reacting}\nThanks, these work\nCALL react_to_message {"emoji":"👍"}\nREPLY `);
  const live=back.events.find(event=>event.session_id===desktop.session_id&&event.type==='message.reaction');
  answer('4.4','the Agent calls react_to_message: a live event',live?`message.reaction ${JSON.stringify({role:live.payload.role,reactions:JSON.parse(listed(live.payload.reactions))})}`:'none');
  const desktopRows=await storedMessages(desktop.stored_session_id);
  const thanked=desktopRows.findLast(row=>row.role==='user');
  answer('4.5','the person\'s message then carries',listed(reactionsOf(thanked)));
 }
 await back.close();

 // --- 5. A session a Run made ------------------------------------------------------------------------------------------
 say('--- 5. a session a Run made');
 const runSession=`probe-${randomUUID().slice(0,8)}`;
 const run=await startRun(PROFILE,`${mark()}\nREPLY from a Run`,{session_id:runSession});
 await waitRun(PROFILE,run.run_id??run.id);
 const runRows=await storedMessages(runSession);
 const third=openSocket(); await third.ready;
 const onRun=await third.call('session.resume',{session_id:runSession,profile:PROFILE});
 const runReact=onRun.error?onRun:await third.call('message.react',{session_id:onRun.result.session_id,row_id:runRows.findLast(row=>row.role==='assistant').id,emoji:'👍'});
 answer('5.1','message.react on a Run\'s session resumed on the socket',runReact.error?`error ${runReact.error.code} ${runReact.error.message}`:`answers ${listed(runReact.result.reactions)}`);
 await third.close();
 const nextRun=await startRun(PROFILE,`${mark()}\nREPLY a Run after`,{session_id:runSession}).catch(error=>({error:String(error.message).slice(0,140)}));
 answer('5.2','a Run on that session afterwards',nextRun.error?`refused: ${nextRun.error}`:`starts, ends ${(await waitRun(PROFILE,nextRun.run_id??nextRun.id)).status}`);
});
// A socket the Engine still holds open would keep the probe running.
process.exit(0);
