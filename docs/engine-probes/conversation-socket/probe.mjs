// Probe of #1313: one profile's chat driven over the management listener's JSON-RPC socket (/api/ws, tui_gateway/ws.py),
// as Hermes Desktop drives a chat, on a throwaway Engine of the pinned image with the fake model. Run it through run.sh
// beside it. The socket is opened with gtmworks's own engineSocket (lib/engine/transport.mjs), the path the Screen and the
// Team chat's marking already open, with the key gtmworks already holds. It prints one line per answer, with nothing in it
// that changes from one run to the next (no ids, no times), so two runs print the same lines.
import {createHash,randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {engine,main,fail,must,manage,api,runs,makeProfile,startRun,waitRun,sleep,restartEngine,docker} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';
import {docx,pdf,png,xlsx} from './attach-files.mjs';

const PROFILE='chat';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const modelAddress=process.env.MODEL_ADDRESS;
const say=line=>console.log(line);
const answer=(id,label,value)=>say(`${id} ${label}: ${value}`);
const methodsCalled=new Set();

// --- the socket ---------------------------------------------------------------------------------------------------------
// One socket: the Engine's `gateway.ready` event first, then calls and their answers by id, the Engine's events (each with
// the live session's id and a sequence number) and its requests to the client (an approval), which `onRequest` answers.
function openSocket({token=engine.key,capabilities=true,onRequest=null}={}) {
 const ws=engineSocket(connection,{path:'/api/ws',search:token===null?{}:{token}});
 const waiting=new Map(); const events=[]; const requests=[]; let id=0;
 const ready=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('close',event=>reject(new Error(`socket closed ${event.code}`)));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(frame.params); return; }
   if(frame.method&&frame.id!==undefined) {
    requests.push(frame);
    onRequest?.(frame,result=>ws.send(JSON.stringify({jsonrpc:'2.0',id:frame.id,result})));
    return;
   }
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 const call=(method,params={},timeout=60000)=>new Promise((resolve,reject)=>{
  methodsCalled.add(method);
  const at=++id; waiting.set(at,resolve);
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
  setTimeout(()=>{ if(waiting.delete(at)) reject(new Error(`${method}: no answer in ${timeout/1000} s`)); },timeout);
 });
 const socket={ws,events,requests,call,
  must:async(method,params,timeout)=>{ const got=await call(method,params,timeout); if(got.error) fail(method,JSON.stringify(got.error)); return got.result; },
  close:()=>new Promise(resolve=>{
  if(ws.readyState===WebSocket.CLOSED) return resolve();
  ws.addEventListener('close',()=>resolve(),{once:true}); setTimeout(resolve,3000); ws.close();
 })};
 socket.ready=ready.then(async ready=>{ if(capabilities) await socket.must('client.capabilities',{server_requests:true}); return ready; });
 return socket;
}
// The end of a turn is its `message.complete`: the next one for the live session after those already seen.
async function waitTurn(socket,session,before,{timeout=120000}={}) {
 const until=Date.now()+timeout;
 for(;;) {
  const done=socket.events.filter(event=>event.session_id===session&&event.type==='message.complete');
  if(done.length>before) return done[before].payload;
  if(Date.now()>until) fail(`a turn of ${session} ends`,`no message.complete in ${timeout/1000} s`);
  await sleep(100);
 }
}
async function turn(socket,session,text) {
 const before=socket.events.filter(event=>event.session_id===session&&event.type==='message.complete').length;
 const submitted=await socket.must('prompt.submit',{session_id:session,text});
 return {submitted,complete:await waitTurn(socket,session,before)};
}
const create=socket=>socket.must('session.create',{profile:PROFILE});
// The stored session and its messages, read with the routes docs/engine-probes/conversation-read.md reads.
const storedRow=session=>must(`read session ${session}`,manage(`/api/sessions/${encodeURIComponent(session)}?profile=${PROFILE}`));
const storedMessages=async session=>(await must(`read the messages of ${session}`,manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${PROFILE}&order=oldest&limit=100`))).messages;
// What the fake model was asked: the first request that holds a turn's own marker is that turn's first model call.
async function modelRequest(marker) {
 const kept=await (await fetch(`${modelAddress}/requests`)).json();
 const found=kept.find(request=>request.tools.length&&request.users.some(text=>text.includes(marker)));
 if(!found) fail(`the fake model was asked for ${marker}`,'no request holds it');
 return found;
}
// The reasoning a live session reports: its newest session.info event, and its stored row's model_config.
const infoReasoning=(sock,session)=>sock.events.filter(event=>event.session_id===session&&event.type==='session.info').at(-1)?.payload?.reasoning_effort||'none';
async function storedReasoning(session) {
 const row=await storedRow(session);
 try { return JSON.parse(row.model_config||'{}').reasoning_config?.effort??'none'; } catch { return 'unreadable'; }
}
const mark=()=>`m-${randomUUID().slice(0,8)}`;
// One line of what the Engine said, with this run's own markers and session ids taken out.
const short=text=>String(text??'').replace(/\bm-[0-9a-f]{8}\b/g,'<marker>').replace(/"session_id": "[^"]*"/g,'"session_id": "<id>"')
 .replace(/\s+/g,' ').trim().slice(0,140);

// --- 12. Attachments (#1494) ---------------------------------------------------------------------------------------------
// A person's files on a socket turn, as Hermes Desktop attaches them (apps/desktop/src/app/session/hooks/use-prompt-actions):
// an image's bytes with image.attach_bytes, a PDF's with pdf.attach, any other file's with file.attach as a data URL,
// whose `@file:` reference goes at the head of the turn's text, and a link as an `@url:` reference there
// (use-composer-url-dialog.ts). A large paste is a text file attached the same way (large-paste.ts). What the model was
// then asked is read from the fake model's own record.
async function attachments() {
 say('--- 18. attachments');
 const socket=openSocket(); await socket.ready;
 const made=await create(socket); const live=made.session_id;
 const lastUser=async marker=>{
  const kept=await (await fetch(`${modelAddress}/requests`)).json();
  const found=kept.findLast(request=>request.users.some(text=>text.includes(marker)));
  if(!found) fail(`the fake model was asked for ${marker}`,'no request holds it');
  const content=found.last?.role==='user'?found.last.content:null;
  const parts=Array.isArray(content)?content:[{type:'text',text:String(content??'')}];
  return {text:found.users.at(-1)??'',images:parts.filter(part=>part?.type==='image_url').length};
 };
 const keys=value=>Object.keys(value).join(', ');
 const dataUrl=(type,bytes)=>`data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
 const sheetMarker=`cell-${mark()}`;
 /** @type {[string,string,string,string,string|Buffer][]} */
 const files=[];
 // An image.
 const image=await socket.must('image.attach_bytes',{session_id:live,content_base64:png().toString('base64'),filename:'shot.png'});
 answer('18.1','image.attach_bytes {session_id, content_base64, filename} answers',`${keys(image)}; attached ${image.attached}, count ${image.count}, text "${short(image.text).replace(/upload_\S+/,'upload_<name>.png')}"`);
 const imageMarker=mark();
 await turn(socket,live,`${imageMarker}\nREPLY seen the image`);
 const seen=await lastUser(imageMarker);
 const imageNote=text=>short(text.slice(0,text.indexOf(imageMarker)).replace(/upload_\w+\.png/g,'upload_<name>.png'));
 answer('18.2','the next turn\'s model call holds',`${seen.images} image part(s); its text starts "${imageNote(seen.text)}"`);
 const nextMarker=mark(); await turn(socket,live,`${nextMarker}\nREPLY the turn after`);
 const nextSeen=await lastUser(nextMarker);
 answer('18.3','the turn after it holds',`${nextSeen.images} image part(s), the note: ${nextSeen.text.includes('attached an image')}; an attachment goes with one turn only`);
 // A PDF of two pages.
 const brief=pdf(['Brief page one: tidewater cold brew','Brief page two: launch in May']);
 // pdf.attach renders the pages to pictures with poppler's pdftoppm (methods_prompt.py), when the image holds it.
 const paged=await socket.call('pdf.attach',{session_id:live,content_base64:brief.toString('base64'),filename:'brief.pdf'},180000);
 answer('18.4','pdf.attach {session_id, content_base64, filename} answers',paged.error?`error ${paged.error.code}: ${short(paged.error.message)}`:`${keys(paged.result)}; pages_attached ${paged.result.pages_attached}, text "${paged.result.text}"`);
 if(!paged.error) await turn(socket,live,`${paged.result.text}\n\n${mark()}\nREPLY read the brief`);
 // So a PDF goes as any other file, below (18.5 on), and the Agent reads it with its own tools.
 files.unshift(['18.5','a PDF','brief.pdf','application/pdf',brief]);
 // Any other file: a spreadsheet as CSV and as a workbook, a Word document, a large paste.
 files.push(
  ['18.7','a CSV','week1.csv','text/csv',`Shop,Cans\nHarbour Deli,${sheetMarker}\nNorth Pier,41\n`],
  ['18.9','an Excel workbook','week1.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',xlsx([['Shop','Cans'],['Harbour Deli',sheetMarker],['North Pier',41]])],
  ['18.11','a Word document','plan.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document',docx(['Launch plan',sheetMarker])],
  ['18.13','a large paste, as a text file','pasted_content.txt','text/plain',`${sheetMarker}\n${'A long plan line.\n'.repeat(250)}`],
 );
 for(const [line,label,name,type,bytes] of files) {
  const staged=await socket.must('file.attach',{session_id:live,name,data_url:dataUrl(type,bytes)});
  answer(line,`file.attach {session_id, name, data_url} of ${label} answers`,`${keys(staged)}; attached ${staged.attached}, uploaded ${staged.uploaded}, name ${staged.name}, ref_text ${staged.ref_text.startsWith('@file:')?'"@file:<the path>"':JSON.stringify(staged.ref_text)}, the path ${staged.ref_path.includes('attachments/')?'in the session\'s attachments/':short(staged.ref_path)}`);
  const marker=mark();
  await turn(socket,live,`${staged.ref_text}\n\n${marker}\nREPLY read ${name}`);
  const read=await lastUser(marker);
  const said=read.text.includes(sheetMarker)||read.text.includes('tidewater cold brew')?'its words, inlined':read.text.includes('binary file, not inlined')?`a note: "${short(read.text.slice(read.text.indexOf('binary file')).split('.')[0])}." and where it is on disk, for its tools`:short(read.text);
  answer(String(Number(line.split('.')[1])+1).replace(/^/,'18.'),`the turn whose text starts with its ref_text gives the model`,said);
 }
 const python=docker('exec',engine.container,'/opt/hermes/.venv/bin/python','-c','import importlib.util as u; print(",".join(m for m in ["openpyxl","docx","pandas","pypdf","fitz"] if u.find_spec(m)))');
 answer('18.15','the Python modules the Engine\'s image holds for reading such files',python.trim().split('\n').at(-1)||'none');
 // A link.
 const page=`${modelAddress.replace(/:\d+$/,':8080')}/probe-page`;
 const linkMarker=mark();
 await turn(socket,live,`@url:${page}\n\n${linkMarker}\nREPLY read the link`);
 const linked=await lastUser(linkMarker);
 answer('18.16','a turn whose text starts with "@url:<link>" gives the model',short(linked.text.replaceAll(page,'<link>').replace(linkMarker,'<marker>')));
 // Past the Engine's limits.
 const big=Buffer.alloc(26*1024*1024,1);
 const bigImage=await socket.call('image.attach_bytes',{session_id:live,content_base64:Buffer.concat([png(),big]).toString('base64'),filename:'big.png'},120000);
 answer('18.17','image.attach_bytes of 26 MB',bigImage.error?`error ${bigImage.error.code}: ${short(bigImage.error.message)}`:short(JSON.stringify(bigImage.result)));
 // The stored record of a turn that carried an image: what the session's messages route gives back.
 const stored=await storedMessages(made.stored_session_id);
 const imageRow=stored.find(message=>message.role==='user'&&String(JSON.stringify(message.content)).includes(imageMarker));
 answer('18.18','the stored row of the turn that carried the image',imageRow?`content ${typeof imageRow.content==='string'?`text ${JSON.stringify(imageRow.content.replace(imageMarker,'<marker>').replace(/upload_\w+\.png/g,'upload_<name>.png'))}`:keys(imageRow.content)}`:'none found');
 // An image staged for a message that then is not sent (another of its files was refused) is taken back by its path,
 // so the next turn does not carry it (lib/engine/turns.mjs sendOnce).
 const staged=await socket.must('image.attach_bytes',{session_id:live,content_base64:png().toString('base64'),filename:'taken-back.png'});
 const detached=await socket.must('image.detach',{session_id:live,path:staged.path});
 const backMarker=mark(); await turn(socket,live,`${backMarker}\nREPLY nothing attached`);
 const back=await lastUser(backMarker);
 answer('18.19','image.detach {session_id, path} of a staged image answers',`${keys(detached)}; detached ${detached.detached}, count ${detached.count}; the next turn holds ${back.images} image part(s)`);
 // A path the session does not hold staged (#1761): before the next submit of a session gtmworks is unsure of, it lets go of
 // every image it can name, and reads from this answer how many stay staged.
 const kept=await socket.must('image.attach_bytes',{session_id:live,content_base64:png().toString('base64'),filename:'kept.png'});
 const none=await socket.must('image.detach',{session_id:live,path:`${kept.path}.none`});
 await socket.must('image.detach',{session_id:live,path:kept.path});
 answer('18.20','image.detach {session_id, path} of a path not staged, with one image staged',`${keys(none)}; detached ${none.detached}, count ${none.count}`);
 await socket.close();
}

await main(async()=>{
 say(`engine ${engine.image}`);
 // A stack kept up for another try (KEEP=1) already has the profile.
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===PROFILE)) await makeProfile(PROFILE);
 // PROBE_ONLY=18 runs section 18 alone, against a stack kept up (stack.sh exec conversation-socket node …/probe.mjs).
 if(process.env.PROBE_ONLY==='18') { await attachments(); return; }

 // --- 1. A turn, start to end -------------------------------------------------------------------------------------------
 say('--- 1. a turn, start to end');
 for(const [label,token] of [['no token',null],['a wrong token','probe-wrong']]) {
  const refused=openSocket({token,capabilities:false});
  const outcome=await refused.ready.then(()=>'opened',error=>error.message.replace(/ \d+$/,'').replace('socket error','refused'));
  answer('1.1',`a socket with ${label}`,outcome);
  await refused.close().catch(()=>{});
 }
 const socket=openSocket();
 const ready=await socket.ready;
 answer('1.2','gtmworks\'s engineSocket with the Engine key (token=) opens',`yes, first frame ${ready.type}`);
 const capabilities=await socket.must('client.capabilities',{server_requests:true});
 answer('1.3','client.capabilities {server_requests:true} answers the requests the Engine may send',capabilities.server_requests.join(', '));
 const first=await create(socket);
 answer('1.4','session.create {profile} answers',`${Object.keys(first).join(', ')}; info.profile_name ${first.info.profile_name}, info.model ${first.info.model}`);
 const firstMarker=mark();
 const one=await turn(socket,first.session_id,`${firstMarker}\nCALL skills_list {"category":"none"}\nREPLY Hi from the socket.`);
 answer('1.5','prompt.submit {session_id, text} answers',JSON.stringify({...one.submitted,user_row_id:typeof one.submitted.user_row_id}));
 const own=socket.events.filter(event=>event.session_id===first.session_id).map(event=>event.type);
 // Sorted, and without session.usage: that event comes in some runs before message.complete and in others not by
 // then; message.complete carries the same usage (1.9).
 answer('1.6','the turn\'s own events (session_id set), by name, besides session.usage',[...new Set(own)].filter(type=>type!=='session.usage').sort().join(', '));
 // What follows message.complete (a new title, the session's info) varies from run to run; the text and the tools do not.
 const end=own.indexOf('message.complete');
 const after=own.slice(end+1).filter(type=>/^(message\.delta|tool\.)/.test(type));
 answer('1.6','the order',`${own[0]} first, then message.start; message.complete comes after every message.delta and tool event: ${after.length===0}`);
 // Which of them arrive depends on what else the Engine did meanwhile; sessions.changed comes with every new session.
 const global=new Set(socket.events.filter(event=>!event.session_id&&event.type!=='gateway.ready').map(event=>event.type));
 answer('1.7','events with no session arrive on the same socket',global.has('sessions.changed')?'yes, sessions.changed among them':[...global].join(', ')||'none');
 const toolDone=socket.events.find(event=>event.session_id===first.session_id&&event.type==='tool.complete')?.payload;
 answer('1.8','tool.complete carries',`name ${toolDone?.name}, args, result ${toolDone?.result?.success===true?'(the tool\'s own answer, parsed)':JSON.stringify(toolDone?.result)}`);
 answer('1.9','message.complete carries',`text "${one.complete.text}", usage with ${Object.keys(one.complete.usage??{}).length} fields`);
 answer('1.10','every event of the turn carries a seq',socket.events.filter(event=>event.session_id===first.session_id).every(event=>Number.isInteger(event.seq))?'yes':'no');

 // --- 2. Stop and steer -------------------------------------------------------------------------------------------------
 say('--- 2. stop and steer');
 const steered=await create(socket);
 const steerMarker=mark();
 const steerBefore=socket.events.filter(event=>event.session_id===steered.session_id&&event.type==='message.complete').length;
 await socket.must('prompt.submit',{session_id:steered.session_id,text:`${steerMarker}\nCALL skills_list {"category":"none"}\nDELAY 4\nREPLY not steered`});
 await sleep(1500);
 const steer=await socket.must('session.steer',{session_id:steered.session_id,text:'Answer this instead.\nREPLY steered'});
 answer('2.1','session.steer during a turn that calls a tool answers',JSON.stringify({status:steer.status}));
 const steerEnd=await waitTurn(socket,steered.session_id,steerBefore);
 answer('2.2','the turn ends with',`"${steerEnd.text}"`);
 const steerRows=(await storedMessages(steered.stored_session_id)).map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''}`);
 answer('2.3','the session holds afterwards',steerRows.join(', '));
 // A steer while the model is answering with no tool to come: there is no tool result to put it after.
 const late=await create(socket);
 const lateBefore=socket.events.filter(event=>event.session_id===late.session_id&&event.type==='message.complete').length;
 await socket.must('prompt.submit',{session_id:late.session_id,text:`${mark()}\nDELAY 4\nREPLY answered first`});
 await sleep(1500);
 const lateSteer=await socket.must('session.steer',{session_id:late.session_id,text:'A steer with no tool to follow.\nREPLY steered late'});
 const lateEnd=await waitTurn(socket,late.session_id,lateBefore);
 await sleep(1500);
 const lateRows=(await storedMessages(late.stored_session_id)).map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''} "${short(row.content).slice(0,60)}"`);
 answer('2.4','session.steer during a turn with no tool call',`${lateSteer.status}; the turn ends "${lateEnd.text}"; the session holds ${lateRows.join(', ')}`);
 // Stop.
 const stopped=await create(socket);
 const stopBefore=socket.events.filter(event=>event.session_id===stopped.session_id&&event.type==='message.complete').length;
 await socket.must('prompt.submit',{session_id:stopped.session_id,text:`${mark()}\nDELAY 30\nREPLY never seen`});
 await sleep(1500);
 const interrupt=await socket.must('session.interrupt',{session_id:stopped.session_id});
 const stopEnd=await waitTurn(socket,stopped.session_id,stopBefore,{timeout:20000});
 answer('2.5','session.interrupt during a held turn answers',`${JSON.stringify(interrupt)}; message.complete text "${stopEnd.text}"`);
 const afterStop=await turn(socket,stopped.session_id,`${mark()}\nREPLY after the stop`);
 const stopRows=(await storedMessages(stopped.stored_session_id)).map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''} "${short(row.content).slice(0,60)}"`);
 answer('2.6','the next turn after a stop',`"${afterStop.complete.text}"; the session holds ${stopRows.join(', ')}`);

 // --- 3. A model of the session's own -----------------------------------------------------------------------------------
 say('--- 3. a model of the session\'s own');
 const profileModel=async()=>{ const listed=await must('list profiles',manage('/api/profiles')); return (Array.isArray(listed)?listed:listed.profiles).find(row=>row.name===PROFILE)?.model; };
 const a=await create(socket), b=await create(socket);
 const setModel=await socket.must('config.set',{session_id:a.session_id,key:'model',value:'fake-model-b'});
 answer('3.1','config.set {session_id, key: model, value: fake-model-b} answers',JSON.stringify({value:setModel.value,scope:setModel.scope,warning:setModel.warning?'a warning that the model is not in the endpoint\'s listing':''}));
 const setReasoning=await socket.must('config.set',{session_id:a.session_id,key:'reasoning',value:'high'});
 answer('3.2','config.set {session_id, key: reasoning, value: high} answers',JSON.stringify(setReasoning));
 const modelsOf=async(label)=>{
  const out=[];
  for(const [name,session] of [['A',a],['B',b]]) {
   const marker=mark();
   await turn(socket,session.session_id,`${marker}\nREPLY ${name}`);
   const asked=await modelRequest(marker);
   const usage=await socket.must('session.usage',{session_id:session.session_id});
   const row=await storedRow(session.stored_session_id);
   out.push(`${name}: the fake model was asked for ${asked.model}, session.usage ${usage.model}, the stored row ${row.model}; reasoning in session.info ${infoReasoning(socket,session.session_id)}, in the stored row ${await storedReasoning(session.stored_session_id)}`);
  }
  answer('3.3',label,`${out.join('; ')}; the profile's model ${await profileModel()}`);
 };
 await modelsOf('the next turn of each session');
 // The note the Engine adds to the model's view of the chat when its model changes.
 const kept=await (await fetch(`${modelAddress}/requests`)).json();
 const note=kept.flatMap(request=>request.users).find(text=>text.startsWith('[System: The active model'));
 answer('3.4','the model\'s view of A after the change holds a note',note?`"${short(note).replace(/fake-model-b/g,'<model>').slice(0,100)}…"`:'none');
 // The socket closes; a new one resumes each session by its stored id.
 await socket.close();
 const resumed=openSocket(); await resumed.ready;
 for(const session of [a,b]) {
  const again=await resumed.must('session.resume',{session_id:session.stored_session_id,profile:PROFILE});
  session.session_id=again.session_id;
 }
 const modelsOn=async(sock,label)=>{
  const out=[];
  for(const [name,session] of [['A',a],['B',b]]) {
   const marker=mark();
   await turn(sock,session.session_id,`${marker}\nREPLY ${name}`);
   out.push(`${name} ${(await modelRequest(marker)).model}`);
  }
  answer('3.5',label,out.join(', '));
 };
 await modelsOn(resumed,'after the socket closed and session.resume {session_id: stored id}, the next turn runs on');
 await resumed.close();
 await restartEngine();
 const afterRestart=openSocket(); await afterRestart.ready;
 const infos=[];
 for(const [name,session] of [['A',a],['B',b]]) {
  const again=await afterRestart.must('session.resume',{session_id:session.stored_session_id,profile:PROFILE});
  session.session_id=again.session_id;
  infos.push(`${name} info.model ${again.info?.model}, reasoning ${again.info?.reasoning_effort||'none'}`);
 }
 answer('3.6','after the Engine restarted, session.resume answers',infos.join('; '));
 const restartModels=[];
 for(const [name,session] of [['A',a],['B',b]]) {
  const marker=mark();
  await turn(afterRestart,session.session_id,`${marker}\nREPLY ${name}`);
  restartModels.push(`${name} ${(await modelRequest(marker)).model} (reasoning in session.info ${infoReasoning(afterRestart,session.session_id)}, in the stored row ${await storedReasoning(session.stored_session_id)})`);
 }
 answer('3.7','after the Engine restarted, the next turn runs on',`${restartModels.join(', ')}; the profile's model ${await profileModel()}`);
 const fresh=await create(afterRestart);
 answer('3.8','a new session of the profile starts on',fresh.info.model);
 const sessionless=await afterRestart.call('config.set',{profile:PROFILE,key:'model',value:'fake-model-b'});
 answer('3.9','config.set of model with no session answers',sessionless.error?`error ${sessionless.error.code}: ${short(sessionless.error.message).slice(0,90)}`:JSON.stringify(sessionless.result));
 await afterRestart.close();

 // --- 4. An approval ----------------------------------------------------------------------------------------------------
 say('--- 4. an approval');
 const asked=[];
 let reply=null;
 const approving=openSocket({onRequest:(frame,respond)=>{ asked.push(frame); if((frame.method==='approval'||frame.method==='clarify')&&reply) reply(frame,respond); }});
 await approving.ready;
 const guarded=await create(approving);
 const guardedCall=`CALL tool_call ${JSON.stringify({name:'probe_guarded',arguments:{note:'socket'}})}`;
 const guardedTurn=async(how)=>{
  reply=how;
  const before=asked.length;
  await turn(approving,guarded.session_id,`${mark()}\n${guardedCall}\nREPLY ok`);
  const rows=await storedMessages(guarded.stored_session_id);
  const tool=rows.findLast(row=>row.role==='tool');
  return {request:asked[before],tool:short(tool?.content)};
 };
 // Once, answered as the Desktop answers: the reply to the Engine's own request.
 const once=await guardedTurn((frame,respond)=>respond({choice:'once'}));
 const params=once.request?.params??{};
 answer('4.1','a turn that needs an approval is announced as',`the Engine's request "${once.request?.method}" to the client, params ${Object.keys(params).sort().join(', ')}; choices ${params.choices?.join(', ')}; timeout_s ${params.timeout_s}`);
 answer('4.2','once (the reply to the request)',once.tool);
 const hookSession=JSON.parse((await storedMessages(guarded.stored_session_id)).findLast(row=>row.role==='tool')?.content||'{}').session_id;
 answer('4.2','the session id the plugin\'s tool was given is the stored one',String(hookSession===guarded.stored_session_id));
 // Deny, answered with approval.respond, after approval.pending reads it.
 let pending=null;
 const deny=await guardedTurn(async frame=>{
  pending=await approving.must('approval.pending',{session_id:guarded.session_id});
  await approving.must('approval.respond',{session_id:guarded.session_id,request_id:frame.params.request_id,choice:'deny'});
 });
 const pendingRows=pending?.pending??pending?.approvals??pending;
 answer('4.3','approval.pending while it waits answers',short(JSON.stringify(Array.isArray(pendingRows)?pendingRows.map(row=>Object.keys(row).sort().join('/')):Object.keys(pending??{}))));
 answer('4.4','deny (approval.respond {session_id, request_id, choice: deny})',deny.tool);
 const session=await guardedTurn(async frame=>{ await approving.must('approval.respond',{session_id:guarded.session_id,request_id:frame.params.request_id,choice:'session'}); });
 answer('4.5','allow for the rest of the session (choice: session)',session.tool);
 const next=await guardedTurn((frame,respond)=>respond({choice:'once'}));
 answer('4.6','the next call in the same session',next.request?`asked again (the probe plugin's hook gives each call a new rule key)`:'not asked');
 // A socket that never said it answers the Engine's requests.
 const silent=openSocket({capabilities:false}); await silent.ready;
 const unsaid=await create(silent);
 await turn(silent,unsaid.session_id,`${mark()}\n${guardedCall}\nREPLY ok`);
 answer('4.7','a socket that never sent client.capabilities',`${silent.requests.length} requests reached it; the tool answered ${short((await storedMessages(unsaid.stored_session_id)).findLast(row=>row.role==='tool')?.content)}`);
 await silent.close();
 // gtmworks's plugin gate: the rule in the system prompt, and the connections hook in a session no Administrator marked.
 const gateMarker=mark();
 await turn(approving,guarded.session_id,`${gateMarker}\nCALL manage_connections {"action":"authorize","connectors":[{"name":"probe","mcp":true}]}\nREPLY ok`);
 const socketTool=short((await storedMessages(guarded.stored_session_id)).findLast(row=>row.role==='tool')?.content);
 const socketHeadings=(await modelRequest(gateMarker)).headings.filter(line=>/gtmworks|Publishing|Doing the work|Connecting/.test(line));
 const runSession=`probe-gate-${randomUUID().slice(0,8)}`;
 const runMarker=mark();
 const run=await startRun(PROFILE,`${runMarker}\nCALL manage_connections {"action":"authorize","connectors":[{"name":"probe","mcp":true}]}\nREPLY ok`,{session_id:runSession});
 await waitRun(PROFILE,run.run_id);
 const runTool=short((await storedMessages(runSession)).findLast(row=>row.role==='tool')?.content);
 const runHeadings=(await modelRequest(runMarker)).headings.filter(line=>/gtmworks|Publishing|Doing the work|Connecting/.test(line));
 answer('4.8','gtmworks\'s rule in the socket turn\'s system prompt',socketHeadings.join(' | '));
 answer('4.9','the same in a Run of the same profile',JSON.stringify(runHeadings)===JSON.stringify(socketHeadings)?'the same headings':runHeadings.join(' | '));
 answer('4.10','manage_connections authorize, unmarked, on the socket',socketTool);
 answer('4.11','the same in a Run',runTool===socketTool?'the same refusal':runTool);
 // A question of three parts (#1484): asked as one request, each part locked on its own, one skipped with null.
 const clarifyCall=`CALL clarify ${JSON.stringify({questions:[{question:'Which channel?',choices:['Email','LinkedIn']},{question:'Which tone?',choices:['Warm','Plain']},{question:'Anything to add?'}]})}`;
 const locks=[];
 reply=async frame=>{
  if(frame.method!=='clarify') return;
  for(const [at,part] of frame.params.questions.entries()) locks.push(await approving.must('clarify.lock',{request_id:frame.id,question_id:part.qid,answer:at===1?null:at===0?part.choices[1]:'Keep it short'}));
 };
 const clarifyBefore=asked.length;
 await turn(approving,guarded.session_id,`${mark()}\n${clarifyCall}\nREPLY ok`);
 const clarifyRequest=asked.slice(clarifyBefore).find(frame=>frame.method==='clarify');
 answer('4.12','a question of three parts is asked as',clarifyRequest?`one request "clarify", params ${Object.keys(clarifyRequest.params).sort().join(', ')}; parts ${clarifyRequest.params.questions.map(part=>`${part.qid} {${Object.keys(part).sort().join(', ')}}`).join(', ')}`:'no clarify request');
 answer('4.13','clarify.lock per part, the second with null, answers',locks.map(lock=>JSON.stringify(lock)).join(', '));
 const clarifyTool=JSON.parse((await storedMessages(guarded.stored_session_id)).findLast(row=>row.role==='tool')?.content||'{}');
 answer('4.14','the stored tool result',JSON.stringify({outcome:clarifyTool.outcome,responses:clarifyTool.responses?.map(one=>({status:one.status,user_response:one.user_response}))}));
 const lateLock=await approving.must('clarify.lock',{request_id:clarifyRequest?.id??'none',question_id:'q0',answer:'Email'});
 answer('4.15','clarify.lock after the question settled answers',JSON.stringify(lateLock));
 // An approval left unanswered while its Turn is stopped: the Engine's request.cancel and its reason.
 reply=null;
 const cancelBefore=approving.events.filter(event=>event.type==='request.cancel').length;
 const heldBefore=approving.events.filter(event=>event.session_id===guarded.session_id&&event.type==='message.complete').length;
 const approvalsBefore=asked.filter(frame=>frame.method==='approval').length;
 await approving.must('prompt.submit',{session_id:guarded.session_id,text:`${mark()}\n${guardedCall}\nREPLY ok`});
 for(let i=0;i<100&&asked.filter(frame=>frame.method==='approval').length===approvalsBefore;i++) await sleep(100);
 if(asked.filter(frame=>frame.method==='approval').length===approvalsBefore) fail('an approval asked before its Turn is stopped','no approval request in 10 s');
 await approving.must('session.interrupt',{session_id:guarded.session_id});
 await waitTurn(approving,guarded.session_id,heldBefore,{timeout:30000});
 const cancelled=approving.events.filter(event=>event.type==='request.cancel').slice(cancelBefore);
 answer('4.16','an approval waiting when its Turn is stopped ends with',cancelled.length?cancelled.map(event=>`request.cancel {${Object.keys(event.payload??{}).sort().join(', ')}} reason ${event.payload?.reason}`).join('; '):'no request.cancel');

 // --- 5. The commands list ----------------------------------------------------------------------------------------------
 say('--- 5. the commands list');
 const listed=await create(approving);
 const catalog=await approving.must('commands.catalog',{session_id:listed.session_id});
 answer('5.1','commands.catalog answers',`${Object.keys(catalog).join(', ')}; ${catalog.pairs.length} pairs, skill_count ${catalog.skill_count}`);
 const slash=await approving.must('complete.slash',{session_id:listed.session_id,text:'/'});
 const kinds={}; for(const item of slash.items) kinds[item.kind]=(kinds[item.kind]||0)+1;
 answer('5.2','complete.slash {text: "/"} answers',`${slash.items.length} items by kind ${JSON.stringify(kinds)}`);
 const help=await approving.must('slash.exec',{session_id:listed.session_id,command:'/help'});
 answer('5.3','slash.exec {command: /help} answers',`${Object.keys(help).join(', ')}; the output ${/Available Commands/.test(help.output)?'lists the commands':short(help.output)}`);
 const skill='probe-socket-skill';
 const content=`---\nname: ${skill}\ndescription: A Skill the probe adds while the Engine runs.\n---\n\n# Probe\n\nSay that the Skill was read.\n`;
 await must('add a Skill to the profile',manage(`/api/skills?profile=${PROFILE}`,{method:'POST',body:{name:skill,content}}));
 const catalogAfter=await approving.must('commands.catalog',{session_id:listed.session_id});
 const slashAfter=await approving.must('complete.slash',{session_id:listed.session_id,text:'/probe-socket'});
 answer('5.4','a Skill added on the management listener, with no restart',`commands.catalog ${JSON.stringify(catalogAfter).includes(skill)?'lists it':'does not list it'} (skill_count ${catalogAfter.skill_count}); complete.slash "/probe-socket" gives ${slashAfter.items.map(item=>`${item.display} (${item.kind})`).join(', ')||'nothing'}`);
 // #5068: the catalogue is rebuilt behind that answer, and the Engine then tells every socket so.
 const toldBefore=approving.events.filter(event=>event.type==='skills.changed').length; const askedAt=Date.now();
 for(let i=0;i<400&&approving.events.filter(event=>event.type==='skills.changed').length===toldBefore&&!JSON.stringify(catalogAfter).includes(skill);i++) await sleep(100);
 const told=approving.events.filter(event=>event.type==='skills.changed').slice(toldBefore);
 const catalogTold=await approving.must('commands.catalog',{session_id:listed.session_id});
 answer('5.4a','behind that answer, the same socket hears',`${told.length?`skills.changed, session_id ${JSON.stringify(told[0].session_id??null)}, payload ${JSON.stringify(told[0].payload??null)}, within ${Date.now()-askedAt<5000?'5':'40'} s`:'no skills.changed'}; the next commands.catalog ${JSON.stringify(catalogTold).includes(skill)?'lists it':'does not list it'}`);
 const ranSkill=await approving.call('slash.exec',{session_id:listed.session_id,command:`/${skill}`});
 answer('5.5','slash.exec of the Skill answers',ranSkill.error?`error ${ranSkill.error.code}: ${short(ranSkill.error.message).slice(0,120)}`:short(JSON.stringify(ranSkill.result)).slice(0,140));
 // #1490: the whole catalogue of built-in commands, kept as commands.json beside this probe, which
 // tests/engine-commands.test.mjs holds lib/engine-commands.mjs to. A plugin's and a profile's own quick commands are not
 // built-ins, and a Skill is listed only in `pairs`, never in a category.
 const builtIns=catalog.categories.filter(category=>!['Plugin commands','User commands'].includes(category.name))
  .flatMap(category=>category.pairs.map(([name,description])=>({name,category:category.name,description})));
 const builtInNames=new Set(builtIns.map(command=>command.name));
 const snapshot={engine:engine.image,commands:builtIns,
  aliases:Object.fromEntries(Object.entries(catalog.canon).filter(([alias,name])=>alias!==name.toLowerCase()&&builtInNames.has(name)).sort(([a],[b])=>a<b?-1:a>b?1:0)),
  sub:Object.fromEntries(Object.entries(catalog.sub).filter(([name])=>builtInNames.has(name)).sort(([a],[b])=>a<b?-1:a>b?1:0))};
 writeFileSync(new URL("./commands.json",import.meta.url),`${JSON.stringify(snapshot,null,1)}\n`);
 const {commandRoles}=await import('../../../lib/engine-commands.mjs');
 const noRole=builtIns.map(command=>command.name).filter(name=>!Object.hasOwn(commandRoles,name.toLowerCase()));
 answer('5.6','the catalogue\'s built-in commands, kept in commands.json',`${builtIns.length} in ${new Set(builtIns.map(command=>command.category)).size} categories, ${Object.keys(snapshot.aliases).length} aliases; with no Role in lib/engine-commands.mjs: ${noRole.join(', ')||'none'}`);
 const skillMarker=mark();
 const dispatched=await approving.call('command.dispatch',{session_id:listed.session_id,name:skill,arg:`on this request ${skillMarker}`});
 const directive=dispatched.result??{};
 answer('5.7','command.dispatch {name: the Skill, arg} answers',dispatched.error?`error ${dispatched.error.code}: ${short(dispatched.error.message)}`
  :`${Object.keys(directive).join(', ')}; type ${directive.type}; display ${short(directive.display)}; the message holds the Skill's words: ${String(directive.message).includes('Say that the Skill was read.')}, the request: ${String(directive.message).includes(skillMarker)}`);
 const skillTurn=await turn(approving,listed.session_id,directive.message);
 const skillAsked=await modelRequest(skillMarker);
 answer('5.8','prompt.submit of that message runs a turn',`submit ${Object.keys(skillTurn.submitted).join(', ')}; reply ${short(skillTurn.complete.text)}; the model was asked with the Skill's words: ${skillAsked.users.some(text=>text.includes('Say that the Skill was read.'))}`);
 const skillRows=await storedMessages(listed.stored_session_id);
 const skillRow=skillRows.findLast(row=>row.role==='user');
 answer('5.9','its stored message, as GET /api/sessions/<id>/messages gives it',`fields ${Object.keys(skillRow).sort().join(', ')}; content ${String(skillRow.content).includes('Say that the Skill was read.')?'the Skill\'s whole message':short(skillRow.content)}; starts ${short(String(skillRow.content).slice(0,60))}`);
 const skillHistory=(await approving.must('session.history',{session_id:listed.session_id})).messages.findLast(row=>row.role==='user');
 answer('5.10','the same message in session.history',`text ${String(skillHistory?.text).includes('Say that the Skill was read.')?'the Skill\'s whole message':short(skillHistory?.text)}`);
 const dispatchedHelp=await approving.call('command.dispatch',{session_id:listed.session_id,name:'help',arg:''});
 answer('5.11','command.dispatch of a built-in (/help) answers',dispatchedHelp.error?`error ${dispatchedHelp.error.code}: ${short(dispatchedHelp.error.message)}`:short(JSON.stringify(dispatchedHelp.result)));
 const planned=await approving.call('slash.exec',{session_id:listed.session_id,command:'/plan a launch week'});
 answer('5.12','slash.exec {command: /plan a launch week} answers',planned.error?`error ${planned.error.code}: ${short(planned.error.message)}`:`${Object.keys(planned.result).join(', ')}; type ${planned.result.type??'none'}`);
 const whoami=await approving.call('slash.exec',{session_id:listed.session_id,command:'/whoami'});
 answer('5.13','slash.exec {command: /whoami} answers',whoami.error?`error ${whoami.error.code}: ${short(whoami.error.message)}`:`${Object.keys(whoami.result).join(', ')}; ${short(whoami.result.output)}`);

 // --- 6. Read-outs ------------------------------------------------------------------------------------------------------
 say('--- 6. read-outs');
 const usage=await approving.must('session.usage',{session_id:guarded.session_id});
 answer('6.1','session.usage answers',Object.keys(usage).join(', '));
 const breakdown=await approving.must('session.context_breakdown',{session_id:guarded.session_id});
 answer('6.2','session.context_breakdown answers',`${Object.keys(breakdown).join(', ')}; categories ${breakdown.categories.map(row=>row.id).join(', ')}; context files ${breakdown.context_files.map(row=>row.label).join(', ')}`);
 const history=await approving.must('session.history',{session_id:guarded.session_id});
 answer('6.3','session.history answers',`${Object.keys(history).join(', ')}; a message has ${Object.keys(history.messages[0]).join(', ')}`);

 // --- 7. The record gtmworks keeps --------------------------------------------------------------------------------------
 say('--- 7. the record gtmworks keeps');
 const row=await storedRow(first.stored_session_id);
 answer('7.1','a socket session\'s stored row',`id is session.create's stored_session_id: ${row.id===first.stored_session_id}; source ${row.source}`);
 const rows=await storedMessages(first.stored_session_id);
 answer('7.2','GET /api/sessions/<id>/messages?profile= gives its turn as',rows.map(message=>`${message.role}${message.tool_name?` ${message.tool_name}`:''}`).join(', '));
 const list=await must('list the profile\'s sessions',manage(`/api/sessions?profile=${PROFILE}&order=recent&limit=100`));
 answer('7.3','the profile\'s session list holds it',list.sessions.some(one=>one.id===first.stored_session_id)?'yes':'no');
 const onSocket=await api(runs(PROFILE),{method:'POST',body:{input:`${mark()}\nREPLY by a Run`,session_id:guarded.stored_session_id}});
 answer('7.4','POST /p/<profile>/v1/runs with a socket session\'s id, its socket open',`${onSocket.status} ${onSocket.json?.error?.code??onSocket.text.slice(0,80)}`);
 const closedSession=first.stored_session_id;
 await approving.close();
 await sleep(2000);
 const onClosed=await api(runs(PROFILE),{method:'POST',body:{input:`${mark()}\nREPLY by a Run`,session_id:closedSession}});
 let closedOutcome=`${onClosed.status} ${onClosed.json?.error?.code??''}`;
 if(onClosed.status===200||onClosed.status===202) closedOutcome+=`, the Run ${(await waitRun(PROFILE,onClosed.json.run_id)).status}`;
 answer('7.5','the same after the socket closed',closedOutcome);
 // A session a Run made, then a turn on the socket.
 const byRun=`probe-run-${randomUUID().slice(0,8)}`;
 const madeRun=await startRun(PROFILE,`${mark()}\nREPLY by the Run API`,{session_id:byRun});
 await waitRun(PROFILE,madeRun.run_id);
 const crossing=openSocket(); await crossing.ready;
 const takeOver=await crossing.call('session.resume',{session_id:byRun,profile:PROFILE});
 if(takeOver.error) answer('7.6','session.resume of a session a Run made',`error ${takeOver.error.code}: ${short(takeOver.error.message)}`);
 else {
  const socketTurn=await turn(crossing,takeOver.result.session_id,`${mark()}\nREPLY by the socket`);
  const both=(await storedMessages(byRun)).filter(message=>message.role!=='tool').map(message=>`${message.role} "${short(message.content).split(' ').slice(-3).join(' ')}"`);
  answer('7.6','session.resume of a session a Run made, then prompt.submit',`"${socketTurn.complete.text}"; the session holds ${both.join(', ')}`);
  const runAfter=await api(runs(PROFILE),{method:'POST',body:{input:`${mark()}\nREPLY by a Run again`,session_id:byRun}});
  answer('7.7','then a Run on it again, the socket open',`${runAfter.status} ${runAfter.json?.error?.code??''}`.trim());
  if(runAfter.json?.run_id) await waitRun(PROFILE,runAfter.json.run_id);
  // The route that keeps the Run API for the turn: a model set on the socket, then a Run of the same session.
  const live=takeOver.result.session_id;
  await crossing.must('config.set',{session_id:live,key:'model',value:'fake-model-b'});
  const runMarker2=mark();
  const modelRun=await api(runs(PROFILE),{method:'POST',body:{input:`${runMarker2}\nREPLY model by a Run`,session_id:byRun}});
  let modelRunOutcome=`${modelRun.status} ${modelRun.json?.error?.code??''}`.trim();
  if(modelRun.json?.run_id) modelRunOutcome+=`, the Run ${(await waitRun(PROFILE,modelRun.json.run_id)).status}, the fake model was asked for ${(await modelRequest(runMarker2)).model}`;
  answer('7.8','config.set of model on the socket, then a Run of the same session',`${modelRunOutcome}; the stored row's model ${(await storedRow(byRun)).model}`);
  // And a Run's turn stopped from the socket.
  const held=await api(runs(PROFILE),{method:'POST',body:{input:`${mark()}\nDELAY 20\nREPLY never seen by a Run`,session_id:byRun}});
  if(held.json?.run_id) {
   await sleep(2000);
   const stop=await crossing.call('session.interrupt',{session_id:live});
   const until=Date.now()+8000; let read;
   for(;;) { read=await must('read the held Run',api(`${runs(PROFILE)}/${held.json.run_id}`)); if(!['queued','started','running','claimed'].includes(read.status)||Date.now()>until) break; await sleep(250); }
   answer('7.9','session.interrupt on the socket while a Run of the same session is held',`${stop.error?`error ${stop.error.code}`:JSON.stringify(stop.result)}; within 8 s the Run reads ${read.status}`);
   await api(`${runs(PROFILE)}/${held.json.run_id}/stop`,{method:'POST'});
   await waitRun(PROFILE,held.json.run_id).catch(()=>{});
  } else answer('7.9','a held Run of the same session',`${held.status} ${held.json?.error?.code??''}`);
 }
 await crossing.close();

 // --- 8. A dropped socket -----------------------------------------------------------------------------------------------
 say('--- 8. a dropped socket');
 const dropping=openSocket(); await dropping.ready;
 const dropped=await create(dropping);
 await dropping.must('prompt.submit',{session_id:dropped.session_id,text:`${mark()}\nDELAY 6\nREPLY after the drop`});
 await sleep(1500);
 const lastSeen=Math.max(0,...dropping.events.filter(event=>event.session_id===dropped.session_id).map(event=>event.seq||0));
 await dropping.close();
 const back=openSocket(); await back.ready;
 const resumedDrop=await back.must('session.resume',{session_id:dropped.stored_session_id,profile:PROFILE});
 answer('8.1','session.resume after the drop, mid-turn',`the same live session id: ${resumedDrop.session_id===dropped.session_id}; info.running ${resumedDrop.info?.running}`);
 await sleep(7000);
 const since=await back.must('session.events.since',{session_id:dropped.session_id,last_seen:lastSeen});
 answer('8.2','session.events.since {session_id, last_seen} after the turn ended',`${Object.keys(since).join(', ')}; truncated ${since.truncated}; the missed events, by name, ${[...new Set(since.events.map(event=>event.type??event.params?.type))].sort().join(', ')}`);
 const missed=since.events.find(event=>(event.type??event.params?.type)==='message.complete');
 answer('8.3','the missed message.complete holds',`"${(missed?.payload??missed?.params?.payload)?.text}"; the stored reply "${(await storedMessages(dropped.stored_session_id)).findLast(message=>message.role==='assistant')?.content}"`);
 // Several sessions on one socket, several sockets at once.
 const many=[];
 for(let i=0;i<4;i++) many.push(await create(back));
 const all=await Promise.all(many.map((one,i)=>turn(back,one.session_id,`${mark()}\nDELAY 2\nREPLY session ${i}`)));
 answer('8.4','four sessions on one socket, a turn in each at once',all.map(one=>`"${one.complete.text}"`).join(', '));
 await back.close();
 const sockets=Array.from({length:16},()=>openSocket());
 const opened=await Promise.allSettled(sockets.map(one=>one.ready));
 answer('8.5','sixteen sockets opened at once',`${opened.filter(one=>one.status==='fulfilled').length} got gateway.ready`);
 await Promise.all(sockets.map(one=>one.close().catch(()=>{})));

 // --- 9. What the pinned Engine lacks -----------------------------------------------------------------------------------
 say('--- 9. what the pinned Engine lacks');
 const asking=openSocket(); await asking.ready;
 const probeSession=await create(asking);
 for(const name of ['session.model','session.rewind']) {
  const got=await asking.call(name,{session_id:probeSession.session_id});
  answer('9.1',`${name}`,got.error?`error ${got.error.code} ${short(got.error.message)}`:`answers ${short(JSON.stringify(got.result))}`);
 }
 await asking.close();
 const table=docker('exec','-u','10000',engine.container,'/opt/hermes/.venv/bin/python','-c',
  'import os,sys,tempfile; os.environ["HERMES_HOME"]=tempfile.mkdtemp(); import tui_gateway.server as s; sys.__stdout__.write(str(len(s._methods)))');
 answer('9.2','the socket\'s method table in the pinned Engine holds (read in its own table)',`${table.trim().split('\n').at(-1)} methods`);
 answer('9.3','the methods this probe called, each answered',[...methodsCalled].filter(name=>!['session.model','session.rewind'].includes(name)).sort().join(', '));

 // --- 10. Voice (#1496) -------------------------------------------------------------------------------------------------
 // The socket's voice methods (tui_gateway/methods_voice.py) and the management listener's audio routes
 // (hermes_cli/web_routers/audio.py), as Hermes Desktop's voice conversation uses them. The Engine runs in a container
 // with no sound device, and the stack has no route out: an OpenAI address is the fake model's.
 say('--- 10. voice');
 const voiceSocket=openSocket(); await voiceSocket.ready;
 const voiced=await create(voiceSocket);
 const voiceAnswer=got=>got.error?`error ${got.error.code}: ${short(got.error.message)}`:JSON.stringify(got.result);
 const status=await voiceSocket.call('voice.toggle',{action:'status'});
 answer('10.1','voice.toggle {action: status} answers',status.error?voiceAnswer(status):`${Object.keys(status.result).sort().join(', ')}; enabled ${status.result.enabled}, available ${status.result.available}, audio_available ${status.result.audio_available}, stt_available ${status.result.stt_available}`);
 answer('10.2','voice.record {action: start} with voice mode off',voiceAnswer(await voiceSocket.call('voice.record',{action:'start',session_id:voiced.session_id})));
 const on=await voiceSocket.call('voice.toggle',{action:'on'});
 answer('10.3','voice.toggle {action: on} answers',on.error?voiceAnswer(on):`${Object.keys(on.result).sort().join(', ')}; stop_hint "${on.result.stop_hint}"`);
 // The Engine's answer names an install path that changes from run to run: its first sentence is kept.
 answer('10.4','then voice.record {action: start}, on the Engine\'s own microphone',voiceAnswer(await voiceSocket.call('voice.record',{action:'start',session_id:voiced.session_id})).replace(/\. venv:.*$/,'.'));
 answer('10.5','voice.tts {text}, on the Engine\'s own speaker',voiceAnswer(await voiceSocket.call('voice.tts',{text:'Hello from the probe.'})));
 await voiceSocket.call('voice.toggle',{action:'off'});
 const heard=voiceSocket.events.filter(event=>String(event.type).startsWith('voice.')).map(event=>event.type);
 answer('10.6','voice events that reached the socket',heard.length?[...new Set(heard)].sort().join(', '):'none');
 await voiceSocket.close();
 const voiceConfig=(await must('read the profile config',manage(`/api/config?profile=${PROFILE}`))).voice??{};
 answer('10.7','the profile\'s voice options as the Engine reads them',['voice_chat_mode','silence_duration','thinking_sound','barge_in','stop_phrases','max_recording_seconds'].map(key=>`${key} ${JSON.stringify(voiceConfig[key])}`).join(', '));
 const liveStatus=async()=>{ const read=await manage(`/api/audio/voice-live/status?profile=${PROFILE}`); return `${read.status} ${read.json?`mode ${read.json.mode}, available ${read.json.available}, model ${read.json.model}, keys ${Object.keys(read.json).sort().join(', ')}`:''}`; };
 answer('10.8','GET /api/audio/voice-live/status, nothing set',await liveStatus());
 const offer='v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n';
 const openLive=async()=>{ const sent=await manage(`/api/audio/voice-live/session?profile=${PROFILE}`,{method:'POST',body:{sdp:offer,history:[]}}); return `${sent.status} ${short(String(sent.json?.detail??JSON.stringify(sent.json)))}`; };
 answer('10.9','POST /api/audio/voice-live/session with no OpenAI key',await openLive());
 await must('set GPT-Live',manage(`/api/config?profile=${PROFILE}`,{method:'PUT',body:{config:{voice:{voice_chat_mode:'gpt-live',gpt_live:{base_url:'http://fake-model:8080/v1'}}}}}));
 answer('10.10','the same status after voice.voice_chat_mode gpt-live, still no key',await liveStatus());
 await must('give the profile an OpenAI key',manage(`/api/env?profile=${PROFILE}`,{method:'PUT',body:{key:'OPENAI_API_KEY',value:'sk-probe-not-a-real-key-0000000000'}}));
 answer('10.11','the same status with the profile\'s own OPENAI_API_KEY',await liveStatus());
 answer('10.12','POST /api/audio/voice-live/session, the OpenAI address the fake model\'s',await openLive());
 await must('put chained back',manage(`/api/config?profile=${PROFILE}`,{method:'PUT',body:{config:{voice:{voice_chat_mode:'chained'}}}}));
 answer('10.13','the same status after voice.voice_chat_mode chained',await liveStatus());
 await manage(`/api/env?profile=${PROFILE}`,{method:'DELETE',body:{key:'OPENAI_API_KEY'}});
 const wav=Buffer.alloc(44+3200); wav.write('RIFF',0); wav.writeUInt32LE(36+3200,4); wav.write('WAVEfmt ',8); wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22); wav.writeUInt32LE(16000,24); wav.writeUInt32LE(32000,28); wav.writeUInt16LE(2,32); wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(3200,40);
 const transcribed=await manage(`/api/audio/transcribe?profile=${PROFILE}`,{method:'POST',body:{data_url:`data:audio/wav;base64,${wav.toString('base64')}`,mime_type:'audio/wav'}});
 answer('10.14','POST /api/audio/transcribe, no speech-to-text provider',`${transcribed.status} ${short(String(transcribed.json?.detail??JSON.stringify(transcribed.json)))}`);
 const spoken=await manage(`/api/audio/speak?profile=${PROFILE}`,{method:'POST',body:{text:'Hello from the probe.'},timeout:60000});
 answer('10.15','POST /api/audio/speak',`${spoken.status} ${spoken.json?.ok===true?`ok, ${spoken.json.mime_type}, provider ${spoken.json.provider}`:short(String(spoken.json?.detail??''))}`);

 // --- 11. A branch (#1491) -----------------------------------------------------------------------------------------------
 // Hermes Desktop's "branch from here" on the pinned Engine (tui_gateway/methods_session_branch.py): `session.branch` of a
 // live session copies the first `count` rows of its history that a person reads (a person's or an Agent's row with
 // words) into a new stored session of the same profile, and the parent is left as it was. gtmworks counts those rows in
 // the session as its messages route gives them (the route lib/engine/sessions.mjs reads), up to the reply.
 say('--- 11. a branch');
 const branching=openSocket(); await branching.ready;
 const parent=await create(branching);
 await turn(branching,parent.session_id,`${mark()}\nCALL skills_list {"category":"none"}\nREPLY the first reply`);
 await turn(branching,parent.session_id,`${mark()}\nREPLY the second reply`);
 await turn(branching,parent.session_id,`${mark()}\nREPLY the third reply`);
 const readRows=async session=>(await must(`read the messages of ${session}`,manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${PROFILE}&order=oldest&limit=100&include_compacted=true&inline_images=false`))).messages;
 const wordsOf=content=>typeof content==='string'?content:Array.isArray(content)?content.map(part=>typeof part==='string'?part:part?.text??'').join(''):'';
 const readable=message=>(message?.role==='user'||message?.role==='assistant')&&!!wordsOf(message.content).trim();
 const parentRows=await readRows(parent.stored_session_id);
 const at=parentRows.findIndex(message=>message.role==='assistant'&&wordsOf(message.content)==='the second reply');
 const count=parentRows.slice(0,at+1).filter(readable).length;
 answer('11.1','the parent\'s rows, as the messages route gives them',parentRows.map(message=>`${message.role}${readable(message)?'':'(no words)'}`).join(', '));
 const branchKey=`probe-branch-${randomUUID().slice(0,8)}`;
 const branched=await branching.must('session.branch',{session_id:parent.session_id,count,name:'Probe · branch',idempotency_key:branchKey});
 answer('11.2','session.branch {session_id, count, name, idempotency_key} answers',`${Object.keys(branched).join(', ')}; parent is the parent's stored id: ${branched.parent===parent.stored_session_id}; title "${branched.title}"; message_count ${branched.message_count} (count ${count})`);
 const childRows=await readRows(branched.stored_session_id);
 answer('11.3','the branch\'s stored messages',`${childRows.map(message=>`${message.role} "${short(wordsOf(message.content)).split(' ').slice(-2).join(' ')}"`).join(', ')}; the last is the reply branched from: ${wordsOf(childRows.at(-1)?.content)==='the second reply'}`);
 const sameUid=childRows.every((message,index)=>!!message.message_uid&&message.message_uid===parentRows.filter(readable)[index]?.message_uid);
 const sameTime=childRows.every((message,index)=>message.timestamp===parentRows.filter(readable)[index]?.timestamp);
 answer('11.4','each carried message keeps the parent\'s',`message_uid: ${sameUid}; timestamp: ${sameTime}`);
 const childRow=await storedRow(branched.stored_session_id);
 answer('11.5','the branch\'s stored row',`parent_session_id is the parent's: ${childRow.parent_session_id===parent.stored_session_id}; source ${childRow.source}; title "${childRow.title}"; started after its last carried message: ${Number(childRow.started_at)>Number(childRows.at(-1)?.timestamp)}`);
 const listed2=await must('list the profile\'s sessions',manage(`/api/sessions?profile=${PROFILE}&order=recent&limit=100`));
 const listedChild=listed2.sessions.find(one=>one.id===branched.stored_session_id);
 answer('11.6','the profile\'s session list holds it',listedChild?`yes; its row names parent_session_id: ${listedChild.parent_session_id===parent.stored_session_id}; started_at: ${typeof listedChild.started_at}`:'no');
 const again=await branching.must('session.branch',{session_id:parent.session_id,count,name:'Probe · branch',idempotency_key:branchKey});
 answer('11.7','the same branch asked again with its key',`the same session: ${again.stored_session_id===branched.stored_session_id}`);
 const childTurn=await turn(branching,branched.session_id,`${mark()}\nREPLY only in the branch`);
 const parentAfter=await readRows(parent.stored_session_id);
 answer('11.8','a turn in the branch',`"${childTurn.complete.text}"; the parent's rows are as before: ${parentAfter.length===parentRows.length&&!parentAfter.some(message=>wordsOf(message.content).includes('only in the branch'))}`);
 await branching.close();
 const reopen=openSocket(); await reopen.ready;
 const resumedChild=await reopen.must('session.resume',{session_id:branched.stored_session_id,profile:PROFILE});
 const laterTurn=await turn(reopen,resumedChild.session_id,`${mark()}\nREPLY the branch again`);
 answer('11.9','session.resume of the branch\'s stored id on another socket, then prompt.submit',`"${laterTurn.complete.text}"`);
 const nothing=await reopen.must('session.create',{profile:PROFILE});
 const empty=await reopen.call('session.branch',{session_id:nothing.session_id,count:1});
 answer('11.10','session.branch of a session with no message',empty.error?`error ${empty.error.code}: ${short(empty.error.message)}`:'answers');
 await reopen.close();
 // --- 12. The wake word (#1506) -----------------------------------------------------------------------------------------
 // The socket's wake methods (tui_gateway/methods_voice.py wake.*, tools/wake_word.py), called as Hermes Desktop's renderer
 // calls them for a remote Engine (apps/desktop/src/store/wake-word.ts, src/lib/wake-client-capture.ts): surface "gui",
 // client capture, so the page's microphone is fed to the Engine's detector with wake.feed. The stack has no route out.
 say('--- 12. wake word');
 let wakeSocket=openSocket(); await wakeSocket.ready;
 const wakeAnswer=got=>got.error?`error ${got.error.code}: ${short(got.error.message)}`:JSON.stringify(got.result);
 const wakeStatus=async(params={})=>{
  const got=await wakeSocket.call('wake.status',{surface:'gui',client_capture:true,...params});
  if(got.error) return wakeAnswer(got);
  const {available,enabled,listening,capture,phrase,provider,hint,frame_length:frame,sample_rate:rate}=got.result;
  return `available ${available}, enabled ${enabled}, listening ${listening}, capture ${capture}, phrase "${phrase}", provider ${provider}, frames ${frame} at ${rate} Hz, hint "${short(hint)}"`;
 };
 answer('12.1','wake.status {surface: gui, client_capture: true}, the launch profile as the install makes it',await wakeStatus());
 answer('12.2','wake.start {surface: gui, client_capture: true, persist: true}',wakeAnswer(await wakeSocket.call('wake.start',{surface:'gui',client_capture:true,persist:true})));
 // A speech-to-text provider on the Agent's own profile, as gtmworks sets the Company's (lib/company-speech.mjs).
 await must('give the profile speech-to-text',manage(`/api/config?profile=${PROFILE}`,{method:'PUT',body:{config:{stt:{enabled:true,provider:'openai'}}}}));
 await must('give the profile an OpenAI voice key',manage(`/api/env?profile=${PROFILE}`,{method:'PUT',body:{key:'VOICE_TOOLS_OPENAI_KEY',value:'sk-probe-not-a-real-key-0000000000'}}));
 answer('12.3','wake.status with {profile} named, the Agent\'s profile holding speech-to-text',await wakeStatus({profile:PROFILE}));
 answer('12.4','wake.feed with no listener armed',wakeAnswer(await wakeSocket.call('wake.feed',{pcm:Buffer.alloc(2560).toString('base64'),sample_rate:16000})));
 answer('12.5','wake.stop with no listener armed',wakeAnswer(await wakeSocket.call('wake.stop',{})));
 // The same on the launch profile: its own speech-to-text, then the gesture again. Its detector installs at first use.
 await must('give the launch profile speech-to-text',manage('/api/config',{method:'PUT',body:{config:{stt:{enabled:true,provider:'openai'}}}}));
 await must('give the launch profile an OpenAI voice key',manage('/api/env',{method:'PUT',body:{key:'VOICE_TOOLS_OPENAI_KEY',value:'sk-probe-not-a-real-key-0000000000'}}));
 answer('12.6','wake.status once the launch profile holds speech-to-text, the Engine still running',await wakeStatus());
 // The launch profile's key reaches the Engine's own process at its next start.
 await wakeSocket.close(); await restartEngine();
 wakeSocket=openSocket(); await wakeSocket.ready;
 answer('12.7','wake.status after the Engine restarted',await wakeStatus());
 const armed=await wakeSocket.call('wake.start',{surface:'gui',client_capture:true,persist:true},240000);
 answer('12.8','wake.start {persist: true} again, no route out for its first-use install',wakeAnswer(armed).replace(/(uv sync exited \d+).*$/,'$1'));
 const launchWake=(await must('read the launch profile config',manage('/api/config'))).wake_word??{};
 answer('12.9','the launch profile\'s wake_word.enabled after the gesture',JSON.stringify(launchWake.enabled));
 if(armed.result?.started) {
  const other=openSocket(); await other.ready;
  answer('12.10','wake.start from a second socket while the first listens',wakeAnswer(await other.call('wake.start',{surface:'gui',client_capture:true})));
  answer('12.11','wake.feed of 80 ms of silence from the owner',wakeAnswer(await wakeSocket.call('wake.feed',{pcm:Buffer.alloc(2560).toString('base64'),sample_rate:16000})));
  answer('12.12','wake.stop from the owner',wakeAnswer(await wakeSocket.call('wake.stop',{})));
  await other.close();
 }
 await wakeSocket.close();

 // --- 13. What a plugin adds around the box (#1503) ---------------------------------------------------------------------
 // In Hermes Desktop a plugin's banner above the box, its attach-menu rows, its pills and its send middleware are the
 // plugin's desktop half (`<plugin>/desktop/plugin.js`), code the Desktop's renderer runs (apps/desktop/src/app/chat/
 // composer/contrib.ts). A web client reaches that code only through `/api/desktop-plugins/*`, which the Engine serves
 // on its Webapp surface alone (hermes_cli/web_server_surface.py). This reads what the socket and the management
 // listener gtmworks reaches give a client: the socket's two plugin lists, and that door.
 say('--- 13. what a plugin adds around the box');
 const plugged=openSocket(); await plugged.ready;
 const pluginList=await plugged.call('plugins.list',{});
 answer('13.1','plugins.list answers',pluginList.error?`error ${pluginList.error.code}: ${short(pluginList.error.message)}`:`${Object.keys(pluginList.result).sort().join(', ')}; each row ${[...new Set((pluginList.result.plugins??[]).flatMap(row=>Object.keys(row)))].sort().join(', ')}`);
 const managed=await plugged.call('plugins.manage',{action:'list'});
 answer('13.2','plugins.manage {action: list} answers',managed.error?`error ${managed.error.code}: ${short(managed.error.message)}`:`${Object.keys(managed.result).sort().join(', ')}; each row ${[...new Set((managed.result.plugins??[]).flatMap(row=>Object.keys(row)))].sort().join(', ')}`);
 await plugged.close();
 const desktopPlugins=await manage('/api/desktop-plugins/root');
 answer('13.3','GET /api/desktop-plugins/root on the management listener',`${desktopPlugins.status}${desktopPlugins.status<300?` ${short(desktopPlugins.text)}`:''}`);
 // --- 14. A session from another app (#1498) ----------------------------------------------------------------------------
 // Hermes Desktop's import (apps/desktop/src/app/session-import) lists the Claude Code and Codex logs the Engine finds on
 // its own disk, by a handle (session.foreign.list), and imports one by it (session.foreign.import): a request names no
 // path (hermes_cli/foreign_sessions_browser.py). The log is put on the Engine's disk here through its own files route,
 // as gtmworks puts a file a person uploads, and the handle is the one the Engine hands out for that file.
 say('--- 14. a session from another app');
 const importing=openSocket(); await importing.ready;
 const foreignList=await importing.must('session.foreign.list',{});
 answer('14.1','session.foreign.list answers',`${Object.keys(foreignList).join(', ')}; ${foreignList.sessions.length} sessions on a fresh Engine`);
 const home=docker('exec','-u','10000',engine.container,'sh','-c','tr "\\0" "\\n" < /proc/$(pgrep -f " dashboard " | head -1)/environ | sed -n "s/^HOME=//p"');
 answer('14.2','where the dashboard looks for them: its HOME',`${home.trim()}, ~/.claude/projects/*/*.jsonl and $CODEX_HOME/sessions/**/rollout-*.jsonl`);
 const handleOf=(source,path)=>createHash('sha256').update(`${source}:${path}`).digest('hex');
 const put=async(path,text)=>must(`upload ${path}`,manage('/api/files/upload',{method:'POST',body:{path,data_url:`data:application/octet-stream;base64,${Buffer.from(text).toString('base64')}`,overwrite:false}}));
 const lines=rows=>rows.map(row=>JSON.stringify(row)).join('\n')+'\n';
 const claudeLog=lines([{type:'summary',summary:'Pricing page review'},
  {type:'user',sessionId:'probe-claude-1',cwd:'/Users/someone/site',message:{role:'user',content:'Review the pricing page copy'}},
  {type:'assistant',sessionId:'probe-claude-1',message:{role:'assistant',content:[{type:'text',text:'Here is my review.'},{type:'tool_use',name:'Read',input:{}}]}},
  {type:'user',sessionId:'probe-claude-1',message:{role:'user',content:[{type:'tool_result',content:'…'}]}},
  {type:'assistant',sessionId:'probe-claude-1',message:{role:'assistant',content:'Shorten the headline.'}}]);
 const placed=await put(`.claude/projects/gtmworks-${mark()}/one.jsonl`,claudeLog);
 answer('14.3','/api/files/upload {path: ".claude/projects/<folder>/<file>.jsonl", data_url} answers',`ok ${placed.ok}; the file is under the dashboard's HOME: ${placed.path.startsWith(`${home.trim()}/.claude/projects/`)}`);
 const foreignListed=await importing.must('session.foreign.list',{});
 const claudeHandle=handleOf('claude',placed.path);
 const foreignRow=foreignListed.sessions.find(one=>one.id===claudeHandle);
 answer('14.4','session.foreign.list then lists it, by sha256("<source>:<path>")',foreignRow?`${Object.keys(foreignRow).join(', ')}; source ${foreignRow.source}, title "${foreignRow.title}", turn_count ${foreignRow.turn_count}`:'not listed');
 const foreignPreview=await importing.must('session.foreign.preview',{id:claudeHandle,profile:PROFILE});
 answer('14.5','session.foreign.preview {id, profile} answers',`${Object.keys(foreignPreview).join(', ')}; ${foreignPreview.messages.map(one=>`${one.role} "${short(one.content)}"`).join(', ')}`);
 const foreignImported=await importing.must('session.foreign.import',{id:claudeHandle,profile:PROFILE});
 answer('14.6','session.foreign.import {id, profile} answers',`${Object.keys(foreignImported).join(', ')}; already_imported ${foreignImported.already_imported}`);
 const importedRow=await storedRow(foreignImported.session_id);
 answer('14.7','the imported session, read with the session routes',`source ${importedRow.source}, title "${importedRow.title}", in the profile's list ${(await must('list sessions',manage(`/api/sessions?profile=${PROFILE}&limit=100`))).sessions?.some(one=>one.id===foreignImported.session_id)}; its messages ${(await storedMessages(foreignImported.session_id)).map(message=>`${message.role} "${short(message.content)}"`).join(', ')}`);
 const resumedImport=await importing.must('session.resume',{session_id:foreignImported.session_id,profile:PROFILE});
 const goOn=await turn(importing,resumedImport.session_id,`${mark()}\nREPLY continued here`);
 answer('14.8','session.resume of it, then prompt.submit',`"${goOn.complete.text}"; the session holds ${(await storedMessages(foreignImported.session_id)).map(message=>message.role).join(', ')}`);
 const runOnImport=await api(runs(PROFILE),{method:'POST',body:{input:`${mark()}\nREPLY by a Run`,session_id:foreignImported.session_id}});
 answer('14.9','a Run on the imported session',`${runOnImport.status} ${runOnImport.json?.error?.code??''}`.trim());
 const importedAgain=await importing.must('session.foreign.import',{id:claudeHandle,profile:PROFILE});
 answer('14.10','the same file imported again',`already_imported ${importedAgain.already_imported}, the same session: ${importedAgain.session_id===foreignImported.session_id}`);
 const elsewhere=await put(`.claude/projects/gtmworks-${mark()}/two.jsonl`,claudeLog);
 const second=await importing.must('session.foreign.import',{id:handleOf('claude',elsewhere.path),profile:PROFILE});
 answer('14.11','the same Claude Code session (its own sessionId) from another file, into the same profile',`already_imported ${second.already_imported}, the same session: ${second.session_id===foreignImported.session_id}`);
 const otherProfile=await importing.must('session.foreign.import',{id:claudeHandle,profile:'default'});
 answer('14.12','the same file into another profile',`already_imported ${otherProfile.already_imported}, another session: ${otherProfile.session_id!==foreignImported.session_id}`);
 const codexLog=lines([{type:'session_meta',payload:{id:'probe-codex-1',cwd:'/home/someone/app'}},
  {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'Draft a launch email'}]}},
  {type:'response_item',payload:{type:'function_call',name:'shell'}},
  {type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Subject: We are live'}]}}]);
 const codexPlaced=await put(`imported/codex/sessions/gtmworks-${mark()}/rollout-one.jsonl`,codexLog);
 const codexImported=await importing.must('session.foreign.import',{id:handleOf('codex',codexPlaced.path),profile:PROFILE});
 answer('14.13','a Codex log under $CODEX_HOME/sessions/<folder>/rollout-<name>.jsonl, imported',`already_imported ${codexImported.already_imported}; source ${(await storedRow(codexImported.session_id)).source}; its messages ${(await storedMessages(codexImported.session_id)).map(message=>`${message.role} "${short(message.content)}"`).join(', ')}`);
 const refusedAs=async(label,path,text,source)=>{ const at=await put(path,text); const got=await importing.call('session.foreign.import',{id:handleOf(source,at.path),profile:PROFILE});
  return `${label}: ${got.error?`error ${got.error.code} ${got.error.message}`:'imported'}`; };
 answer('14.14','files that are not a session',[
  await refusedAs('a Codex log put where Claude Code logs go',`.claude/projects/gtmworks-${mark()}/codex.jsonl`,codexLog,'claude'),
  await refusedAs('plain text',`.claude/projects/gtmworks-${mark()}/notes.jsonl`,'hello\nnot a session\n','claude'),
  await refusedAs('an empty file',`imported/codex/sessions/gtmworks-${mark()}/rollout-empty.jsonl`,'','codex')].join('; '));
 const unknown=await importing.call('session.foreign.import',{id:'0'.repeat(64),profile:PROFILE});
 answer('14.15','a handle of no file',`error ${unknown.error?.code} ${unknown.error?.message}`);
 const cleared=await manage('/api/files',{method:'DELETE',body:{path:placed.path.replace(/\/[^/]+$/,''),recursive:true}});
 answer('14.16','the uploaded folder removed (DELETE /api/files {path, recursive})',`${cleared.status}; the imported session stays: ${(await manage(`/api/sessions/${foreignImported.session_id}?profile=${PROFILE}`)).status===200}`);
 await importing.close();

 // --- 15. A rate limit's reset (#1493) ----------------------------------------------------------------------------------
 // The fake model refuses every call 429 until LIMIT seconds after the message's first call, naming the reset in the body
 // (`error.resets_at`). Two sessions: a rate-limited message that is the session's first, and one after a turn that
 // answered. Hermes Desktop retries such a turn at the reset itself, on a timer of its own (apps/desktop
 // assistant-message.tsx ScheduledRetryAction): the same call as its Retry, a prompt.submit that cuts the session before
 // the person's message and sends its words again. Its Cancel only drops that timer: nothing goes on the wire.
 { // Its own scope, so a name here cannot collide with one of an earlier section (#2010).
 say('--- 15. a rate limit\'s reset');
 const limited=openSocket(); await limited.ready;
 const alone=await create(limited); const later=await create(limited);
 await turn(limited,later.session_id,`${mark()}\nREPLY before the limit`);
 const limitText=session=>`${mark()} ${session===alone?'alone':'after'}\nLIMIT 60\nREPLY after the reset`;
 const texts=new Map([[alone.session_id,limitText(alone)],[later.session_id,limitText(later)]]);
 const started=Date.now();
 const [aloneEnd,afterEnd]=await Promise.all([alone,later].map(each=>turn(limited,each.session_id,texts.get(each.session_id))));
 const surface=afterEnd.complete.error_surface??{};
 answer('15.1','a turn whose model calls are all refused 429 with a reset ahead ends with message.complete',
  `status ${afterEnd.complete.status}; error_surface ${Object.keys(surface).join(', ')}; code ${surface.code}, retryable ${surface.retryable}; resets_at in epoch seconds, ahead of the end: ${typeof surface.resets_at==='number'&&surface.resets_at*1000>Date.now()}; the same for the session's first message: ${aloneEnd.complete.status} ${aloneEnd.complete.error_surface?.code}`);
 const waits=limited.events.filter(event=>event.session_id===later.session_id&&event.type==='status.update').map(event=>String(event.payload?.text??''));
 answer('15.2','before it ends, the Engine itself waits and tries again',`${waits.filter(text=>/Waiting/.test(text)).length} waits told by status.update; the last: "${short(waits.at(-1)).replace(/\(resets in [^)]*\)/,'(resets in <time>)')}"; under a minute: ${Date.now()-started<60000}`);
 const failedRows=(await storedMessages(later.stored_session_id)).map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''}`);
 const failedHistory=(await limited.must('session.history',{session_id:later.session_id})).messages;
 const keptSurface=failedHistory.at(-1)?.display_metadata?.error_surface;
 answer('15.3','the session holds afterwards',`${failedRows.join(', ')}; session.history's failed_turn row carries display_metadata.error_surface, code ${keptSurface?.code}, the same resets_at: ${keptSurface?.resets_at===surface.resets_at}; persisted_turn.user_row_id is the person's row: ${afterEnd.complete.persisted_turn?.user_row_id===afterEnd.submitted.user_row_id}`);
 await sleep(Math.max(0,Math.max(surface.resets_at??0,aloneEnd.complete.error_surface?.resets_at??0)*1000-Date.now())+1500);
 const resend=async(session,submitted,extra={})=>{
  const before=limited.events.filter(event=>event.session_id===session.session_id&&event.type==='message.complete').length;
  const got=await limited.call('prompt.submit',{session_id:session.session_id,text:texts.get(session.session_id),truncate_before_row_id:submitted.user_row_id,confirm_truncate:true,...extra});
  if(got.error) return {error:got.error};
  return {result:got.result,complete:await waitTurn(limited,session.session_id,before)};
 };
 const retried=await resend(later,afterEnd.submitted);
 const againRows=(await storedMessages(later.stored_session_id)).map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''}`);
 answer('15.4','after the reset, prompt.submit {text, truncate_before_row_id: the person\'s row, confirm_truncate: true} answers',
  retried.error?`error ${retried.error.code} ${short(retried.error.message)}`:`${Object.keys(retried.result).sort().join(', ')}, status ${retried.result.status}; the turn ends "${retried.complete.text}"; the session holds ${againRows.join(', ')}`);
 const bare=await resend(alone,aloneEnd.submitted);
 answer('15.5','the same on a session whose first message it is',bare.error?`error ${bare.error.code}: ${short(bare.error.message)}`:`status ${bare.result.status}`);
 const emptied=await resend(alone,aloneEnd.submitted,{confirm_empty_truncate:true});
 const emptyRows=(await storedMessages(alone.stored_session_id)).map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''}`);
 answer('15.5','with confirm_empty_truncate: true as well',emptied.error?`error ${emptied.error.code} ${short(emptied.error.message)}`:`status ${emptied.result.status}; the turn ends "${emptied.complete.text}"; the session holds ${emptyRows.join(', ')}`);
 const gone=await limited.call('prompt.submit',{session_id:later.session_id,text:'again',truncate_before_row_id:afterEnd.submitted.user_row_id,confirm_truncate:true});
 answer('15.6','the same row cut a second time',gone.error?`error ${gone.error.code}: ${short(gone.error.message)}`:`status ${gone.result?.status}`);
 await limited.close();
 }
 await attachments();
});
// A socket the Engine still holds open would keep the probe running.
process.exit(0);
