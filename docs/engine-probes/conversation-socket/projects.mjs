// Probe of #1497: a folder of an Agent's work folder as one of the Engine's own projects, driven over the management
// listener's JSON-RPC socket (/api/ws) as Hermes Desktop's projects sidebar drives it (tui_gateway/methods_projects.py,
// methods_config.py `projects.tree`, hermes_cli/projects_db.py in the pinned v0.23.0), on a throwaway Engine of the
// pinned image with the fake model. Run it through projects.sh beside it. It prints one line per answer, with nothing in
// it that changes from one run to the next (no ids, no times), so two runs print the same lines.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const PROFILE='chat';
const OTHER='chat-two';
// The Agent's own folder of the Company's work folder, as the work sandbox names it (lib/engine/files.mjs).
const FOLDER=`/work/${PROFILE}/tidewater/spring-plan`;
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const say=line=>console.log(line);
const answer=(id,label,value)=>say(`${id} ${label}: ${value}`);

function openSocket() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(); const events=[]; let id=0;
 const ready=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('close',event=>reject(new Error(`socket closed ${event.code}`)));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(frame.params); return; }
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 const call=(method,params={},timeout=60000)=>new Promise((resolve,reject)=>{
  const at=++id; waiting.set(at,resolve);
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
  setTimeout(()=>{ if(waiting.delete(at)) reject(new Error(`${method}: no answer in ${timeout/1000} s`)); },timeout);
 });
 const must=async(method,params,timeout)=>{ const got=await call(method,params,timeout); if(got.error) fail(method,JSON.stringify(got.error)); return got.result; };
 const close=()=>new Promise(resolve=>{ ws.addEventListener('close',()=>resolve(),{once:true}); setTimeout(resolve,3000); ws.close(); });
 return {ready,call,must,events,close};
}

// A project as the lines print it: what a person sees of it, never its id or its time.
const shown=project=>project?JSON.stringify({name:project.name,color:project.color??null,archived:!!project.archived,primary_path:project.primary_path??null,
 folders:(project.folders||[]).map(folder=>folder.path)}):'none';
const listed=list=>list.projects.map(project=>`${project.name}${project.archived?' (archived)':''}`).join(', ')||'none';
const errorOf=got=>got.error?`error ${got.error.code} ${String(got.error.message).replace(/p_[0-9a-f]+/g,'p_…')}`:'answered';

await main(async()=>{
 say(`engine ${engine.image}`);
 const have=await must('list profiles',manage('/api/profiles'));
 for(const name of [PROFILE,OTHER]) if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===name)) await makeProfile(name);
 const socket=openSocket();
 await socket.ready;
 await socket.must('client.capabilities',{server_requests:true});

 // 1. Made, read and listed, per profile.
 const before=await socket.must('projects.list',{profile:PROFILE});
 answer(1,'projects.list before any',listed(before));
 const made=await socket.must('projects.create',{profile:PROFILE,name:'spring-plan',folders:[FOLDER],primary_path:FOLDER,color:'teal'});
 answer(1,'projects.create of a folder of the work folder',shown(made.project));
 const id=made.project.id;
 answer(1,'projects.get by its id',shown((await socket.must('projects.get',{profile:PROFILE,id})).project));
 answer(1,'projects.list of the same profile',listed(await socket.must('projects.list',{profile:PROFILE})));
 answer(1,"projects.list of another profile",listed(await socket.must('projects.list',{profile:OTHER})));
 answer(1,'projects.create of the same folder again',errorOf(await socket.call('projects.create',{profile:PROFILE,name:'again',folders:[FOLDER],primary_path:FOLDER})));
 answer(1,'projects.create with no name',errorOf(await socket.call('projects.create',{profile:PROFILE,name:'',folders:[`/work/${PROFILE}/other`]})));

 // 2. Renamed and given a colour: the path stays the folder's.
 answer(2,'projects.update name',shown((await socket.must('projects.update',{profile:PROFILE,id,name:'Spring plan'})).project));
 answer(2,'projects.update color',shown((await socket.must('projects.update',{profile:PROFILE,id,color:'rose'})).project));
 answer(2,'projects.update of no such project',errorOf(await socket.call('projects.update',{profile:PROFILE,id:'p_00000000',name:'x'})));

 // 3. Active: one pointer for the profile.
 answer(3,'projects.set_active',JSON.stringify((await socket.must('projects.set_active',{profile:PROFILE,id})).active_id===id));
 answer(3,'projects.list active_id is it',JSON.stringify((await socket.must('projects.list',{profile:PROFILE})).active_id===id));
 answer(3,'projects.set_active with no id clears it',JSON.stringify((await socket.must('projects.set_active',{profile:PROFILE})).active_id));

 // 4. Hidden: archived, still listed with archived true, and back.
 answer(4,'projects.archive',listed(await socket.must('projects.archive',{profile:PROFILE,id})));
 answer(4,'projects.archive restore',listed(await socket.must('projects.archive',{profile:PROFILE,id,restore:true})));

 // 5. A Conversation's session made in the folder: its working folder is the folder, the session the Engine stores
 // keeps it, and the Engine's own tree puts the session under the project.
 const session=await socket.must('session.create',{profile:PROFILE,cwd:FOLDER,cwd_explicit:true,idempotency_key:`probe:${randomUUID()}`});
 answer(5,'session.create with the folder: info.cwd',session.info?.cwd===FOLDER?'the folder':JSON.stringify(session.info?.cwd));
 const before5=socket.events.filter(event=>event.session_id===session.session_id&&event.type==='message.complete').length;
 await socket.must('prompt.submit',{session_id:session.session_id,text:'REPLY in the folder'});
 for(let until=Date.now()+120000;;) {
  if(socket.events.filter(event=>event.session_id===session.session_id&&event.type==='message.complete').length>before5) break;
  if(Date.now()>until) fail('the Turn in the folder ends','no message.complete');
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 const stored=await must('read the stored session',manage(`/api/sessions/${encodeURIComponent(session.stored_session_id)}?profile=${PROFILE}`));
 answer(5,'the stored session keeps the cwd',stored.cwd===FOLDER?'the folder':JSON.stringify(stored.cwd));
 const tree=await socket.must('projects.tree',{profile:PROFILE,preview_limit:50});
 const node=tree.projects.find(project=>project.id===id);
 answer(5,'projects.tree: the project holds the session',JSON.stringify(!!node&&JSON.stringify(node).includes(session.stored_session_id)));
 answer(5,'projects.tree: scoped_session_ids holds it',JSON.stringify(tree.scoped_session_ids.includes(session.stored_session_id)));
 const plain=await socket.must('session.create',{profile:PROFILE,idempotency_key:`probe:${randomUUID()}`});
 answer(5,'session.create with no folder: info.cwd',JSON.stringify(plain.info?.cwd));
 answer(5,'projects.for_cwd of the folder',shown((await socket.must('projects.for_cwd',{profile:PROFILE,cwd:FOLDER})).project));

 // 6. The idea: one call to the model with no session, on the profile's own side backend, as the Desktop's "Generate idea".
 const idea=await socket.must('llm.oneshot',{profile:PROFILE,instructions:'You generate a single, concrete project idea as a short IDEA.md body.',input:'Project name: Spring plan',temperature:1});
 answer(6,'llm.oneshot answers text',JSON.stringify(typeof idea.text==='string'&&idea.text.length>0));
 answer(6,'llm.oneshot with nothing to say',errorOf(await socket.call('llm.oneshot',{profile:PROFILE})));

 // 7. Deleted: gone from the list, its folder never touched (the Engine's own disk holds no such folder to touch, and
 // delete_project removes two rows), and the session keeps its cwd.
 answer(7,'projects.delete',listed(await socket.must('projects.delete',{profile:PROFILE,id})));
 answer(7,'projects.get after delete',errorOf(await socket.call('projects.get',{profile:PROFILE,id})));
 const after=await must('read the stored session again',manage(`/api/sessions/${encodeURIComponent(session.stored_session_id)}?profile=${PROFILE}`));
 answer(7,'the session still keeps the cwd',after.cwd===FOLDER?'the folder':JSON.stringify(after.cwd));
 await socket.close();
});
