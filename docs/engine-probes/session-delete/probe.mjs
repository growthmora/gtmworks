// The record of #1261 (docs/engine-probes/session-delete.md): deleting and exporting a session on the pinned Engine,
// through its own HTTP routes, on the listeners gtmworks's driver reaches them on (lib/engine/sessions.mjs). Run it
// through run.sh beside it. Every answer the record states is checked here, and one the Engine gives otherwise exits
// non-zero with the Engine's own answer.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,api,manage,makeProfile,startRun,waitRun,readRun,restartEngine,sleep} from '../engine-stack/engine.mjs';
import {deleteSession,exportSession,markSession,readSessionList,sessionHeld} from '../../../lib/engine/sessions.mjs';

const profile='alpha';
const connection={address:engine.run,managementAddress:engine.manage,profile,key:engine.key};
const manageConnection={...connection,address:engine.manage};
const pixel='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const expect=(step,ok,answer)=>{ if(!ok) fail(step,typeof answer==='string'?answer:JSON.stringify(answer).slice(0,600)); console.log(`ok: ${step}`); };
const runsPath=`/p/${profile}/v1/runs`;
const sessionPath=session=>`/p/${profile}/api/sessions/${encodeURIComponent(session)}`;

// A session made as a Conversation's is: a Run on `gtmworks-<uuid>`, its person's message with an image, a tool call and
// the reply.
async function seed() {
 const session=`gtmworks-${randomUUID()}`;
 const input=[{role:'user',content:[{type:'text',text:'Look at this.\nCALL skills_list {}\nREPLY Seen it.'},{type:'image_url',image_url:{url:`data:image/png;base64,${pixel}`}}]}];
 const run=await startRun(profile,input,{session_id:session});
 const done=await waitRun(profile,run.run_id);
 if(done.status!=='completed') fail('seed a session',JSON.stringify(done).slice(0,400));
 return session;
}

main(async()=>{
 console.log(`engine: ${engine.image}`);
 await makeProfile(profile);

 // 1. Export: the management listener's GET /api/sessions/<id>/export?profile=<p>; the Run API has none.
 const session=await seed();
 const raw=await manage(`/api/sessions/${encodeURIComponent(session)}/export?profile=${profile}`);
 expect('export answers 200 with JSON',raw.status===200&&raw.json&&Array.isArray(raw.json.messages),`${raw.status} ${raw.text.slice(0,300)}`);
 const keys=Object.keys(raw.json).filter(key=>key!=='messages').sort();
 console.log(`export: the session's fields: ${keys.join(', ')}`);
 const roles=raw.json.messages.map(message=>message.role);
 console.log(`export: ${raw.json.messages.length} messages, roles ${roles.join(', ')}`);
 const person=raw.json.messages.find(message=>message.role==='user');
 const call=raw.json.messages.find(message=>message.role==='assistant'&&message.tool_calls);
 const tool=raw.json.messages.find(message=>message.role==='tool');
 const reply=raw.json.messages.findLast(message=>message.role==='assistant');
 expect("export holds the person's message",JSON.stringify(person?.content??'').includes('Look at this.'),person);
 expect('export holds the tool call',call?.tool_calls?.[0]?.function?.name==='skills_list',call);
 expect("export holds the tool's answer",tool?.tool_name==='skills_list',tool);
 expect('export holds the reply',reply?.content==='Seen it.',reply);
 const image=JSON.stringify(person?.content??'').includes(pixel);
 console.log(`export: the person's message as exported: ${JSON.stringify(person?.content).slice(0,400)}`);
 console.log(`export: the person's image is ${image?'inlined in their message':'not in the export'}`);
 const driver=await exportSession(manageConnection,session);
 expect("gtmworks's driver gives the Engine's export",driver.state==='found'&&JSON.parse(new TextDecoder().decode(driver.body)).id===session,driver.state);
 const unknownExport=await manage(`/api/sessions/gtmworks-${randomUUID()}/export?profile=${profile}`);
 expect('export of a session the Engine does not hold answers 404',unknownExport.status===404,unknownExport.status);
 const runExport=await api(`${sessionPath(session)}/export`);
 console.log(`the Run API's export route: ${runExport.status}`);

 // 2. Delete with a Run still open in the session: the Run API refuses it, and the session stays whole.
 const busy=await seed();
 const open=await startRun(profile,'DELAY 60\nREPLY Late.',{session_id:busy});
 for(let wait=0;wait<40;wait++) { if((await readRun(profile,open.run_id)).status==='running') break; await sleep(250); }
 const refused=await api(sessionPath(busy),{method:'DELETE'});
 console.log(`delete with a Run open: ${refused.status} ${refused.text.slice(0,200)}`);
 expect('delete with a Run open answers 409 session_active_turn',refused.status===409&&refused.json?.error?.code==='session_active_turn',refused.text);
 expect('the refused session is still held',await sessionHeld(manageConnection,busy)==='found','gone');
 expect("gtmworks's driver reads that refusal as busy",await deleteSession(connection,busy)==='busy','not busy');
 // Once the Run is stopped and its end seen, the delete is taken.
 await must(api(`/p/${profile}/v1/runs/${encodeURIComponent(open.run_id)}/stop`,{method:'POST',body:{}}));
 await waitRun(profile,open.run_id);
 expect('after the Run is stopped the delete is taken',await deleteSession(connection,busy)==='deleted','refused');

 // 3. Delete: the Run API's DELETE /p/<p>/api/sessions/<id> (the route the archived mark takes).
 const deleted=await api(sessionPath(session),{method:'DELETE'});
 console.log(`delete: ${deleted.status} ${deleted.text.slice(0,200)}`);
 expect('delete answers 200 deleted:true',deleted.status===200&&deleted.json?.deleted===true,deleted.text);
 expect('the deleted session is not held',await sessionHeld(manageConnection,session)==='missing','held');
 const listed=await readSessionList(manageConnection);
 expect("the deleted session is in none of the Engine's lists",listed.state==='found'&&!listed.sessions.some(row=>row.id===session),listed.state);
 const again=await api(sessionPath(session),{method:'DELETE'});
 console.log(`delete again: ${again.status} ${again.text.slice(0,200)}`);
 expect("gtmworks's driver reads a session already gone as deleted",await deleteSession(connection,session)==='deleted','not deleted');
 expect('export of a deleted session answers 404',(await manage(`/api/sessions/${encodeURIComponent(session)}/export?profile=${profile}`)).status===404,'not 404');
 expect('the archived mark of a deleted session is missing',await markSession(connection,session,true)==='missing','marked');
 const wrongKey=await api(sessionPath(await seed()),{method:'DELETE',key:'wrong'});
 expect('a key the Engine does not take is refused',wrongKey.status===401||wrongKey.status===403,wrongKey.status);
 const noProfile=await api(`/p/nobody/api/sessions/${encodeURIComponent(session)}`,{method:'DELETE'});
 console.log(`delete on a profile the Engine does not know: ${noProfile.status} ${noProfile.text.slice(0,200)}`);
 const noProfileRead=await deleteSession({...connection,profile:'nobody'},session);
 console.log(`gtmworks's driver reads it as: ${noProfileRead}`);

 // 4. Does it come back? After a restart, and when a Run is started on the same id.
 await restartEngine();
 expect('the deleted session is still gone after a restart',await sessionHeld(manageConnection,session)==='missing','held');
 const reborn=await api(runsPath,{method:'POST',body:{input:'REPLY Fresh.',session_id:session}});
 console.log(`a Run on the deleted id: ${reborn.status} ${reborn.text.slice(0,200)}`);
 expect('a Run on the deleted id is refused: the session does not come back',reborn.status===409&&reborn.json?.error?.code==='not_found',reborn.text);
 expect('and the Engine still holds no such session',await sessionHeld(manageConnection,session)==='missing','held');
 console.log('verdict: delete and export are the Engine\'s own; a delete is refused while a Run is open; a deleted session does not come back');
});
async function must(answer) { const got=await answer; if(got.status<200||got.status>=300) fail('stop the Run',`${got.status} ${got.text.slice(0,300)}`); return got; }
