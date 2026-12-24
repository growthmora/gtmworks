// Can an Agent hear a recording a person attached, in both kinds of chat, and no other file? On a throwaway Engine of the
// pinned image with gtmworks's plugin, its managed configuration and the fake model; run.sh beside it,
// docs/engine-probes/listen.md. Each recording is staged as gtmworks stages an attached file (`file.attach`, its `@file:`
// line above the words), and the speech-to-text is a command provider of the probe's own (`stt.providers`, Hermes's own way to
// add one), which answers what it was handed: no provider's key is used. It exits non-zero when an answer is not as recorded.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,docker,sleep} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';
import {openBotChat,sendBotChat} from '../../../lib/engine/bot-chat.mjs';
import {profileConfig} from '../../../lib/agent-toolsets.mjs';

const P=`ag-${'a'.repeat(32)}`;
const conn={address:engine.run,managementAddress:engine.manage,profile:P,key:engine.key};
let bad=0;
const answer=(id,label,got,want)=>{ const same=got===want; if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id} ${label}: ${got}${same?'':` (recorded: ${want})`}`); };
const ws=engineSocket(conn,{path:'/api/ws',search:{token:engine.key}}); const waiting=new Map(); let last=0;
const ready=new Promise(resolve=>ws.addEventListener('message',message=>{ const frame=JSON.parse(message.data);
 if(frame.method==='event') { if(frame.params?.type==='gateway.ready') resolve(); return; } waiting.get(frame.id)?.(frame); }));
const rpc=(method,params={})=>new Promise((resolve,reject)=>{ const id=++last; waiting.set(id,frame=>frame.error?reject(new Error(`${method}: ${JSON.stringify(frame.error)}`)):resolve(frame.result)); ws.send(JSON.stringify({jsonrpc:'2.0',id,method,params})); });
const config=body=>must('save a setting',manage(`/api/config?profile=${P}`,{method:'PUT',body:{config:body}}));
const rows=async session=>(await must('read the session',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${P}&order=oldest&limit=200`))).messages;
const call=(name,args)=>`CALL tool_call ${JSON.stringify({name,arguments:args})}`;
// The tool's newest answer in the session, once the turn that holds `mark` has its reply.
const heard=async(session,mark)=>{
 for(let i=0;i<240;i++) { const all=await rows(session); const at=all.findIndex(one=>one.role==='user'&&String(one.content).includes(mark)); const turn=at<0?[]:all.slice(at+1);
  if(turn.some(one=>one.role==='assistant'&&String(one.content??'')==='done')) { const tool=turn.find(one=>one.role==='tool'); if(!tool) fail('the tool answered','no row'); return JSON.parse(tool.content); } await sleep(250); }
 return fail(`the turn of ${mark}`,'nothing in time');
};
const told=one=>one.success?`heard "${one.said}"`:`refused: ${one.error.split(/[.:]/)[0]}`;

await main(async()=>{
 console.log(`engine ${engine.image}`);
 await makeProfile(P); await config(profileConfig(P)); await ready; await rpc('client.capabilities',{server_requests:true});
 const sound=(name,seconds)=>{ docker('exec',engine.container,'ffmpeg','-loglevel','error','-y','-f','lavfi','-i',`sine=frequency=440:duration=${seconds}`,'-ac','1',`/tmp/${name}`); return docker('exec',engine.container,'base64','-w0',`/tmp/${name}`).trim(); };
 const attach=async(live,name,base64)=>(await rpc('file.attach',{session_id:live,name,data_url:`data:audio/ogg;base64,${base64}`})).ref_text;

 const own=await rpc('session.create',{profile:P}); const ref=await attach(own.session_id,'رسالة صوتية.mp3',sound('note.mp3',2));
 const named=line=>line.replace(/^@file:/,'').replace(/^[`"']|[`"']$/g,'');
 const inPrivate=async(input,args)=>{ const mark=`m-${randomUUID().slice(0,8)}`; await rpc('prompt.submit',{session_id:own.session_id,text:`${input}${mark}\n${call('gtmworks_listen',args)}\nREPLY done`}); return heard(own.stored_session_id,mark); };
 answer('L1','with no speech-to-text set up',told(await inPrivate(`${ref}\n\n`,{attachment:named(ref)})),'refused: Nothing here can hear a recording yet');
 await config({stt:{provider:'probe',providers:{probe:{type:'command',command:'printf "%s bytes" "$(wc -c < {input_path})" > {output_path}'}}}});
 const size=()=>docker('exec',engine.container,'sh','-c',`stat -c %s /tmp/note.mp3`).trim();
 answer('L2','a voice note in a private Conversation, sent in the message before',told(await inPrivate('and what does it say? ',{attachment:named(ref)})).replace(size(),'all its'),'heard "all its bytes"');

 const chat=(await openBotChat(conn,{name:'Agent'})).session; const live=(await rpc('session.resume',{session_id:chat,profile:P})).session_id;
 const shared=await attach(live,'call.webm',docker('exec',engine.container,'base64','-w0','/tmp/note.mp3').trim());
 const inTeam=async(before,after,args)=>{ const mark=`m-${randomUUID().slice(0,8)}`; const run=await sendBotChat(conn,{session:chat,input:`${before}Message from Mona: ${mark} ${after}\n${call('gtmworks_listen',args)}\nREPLY done`,idempotencyKey:randomUUID()}); if(typeof run!=='string') fail('send',JSON.stringify(run)); return heard(chat,mark); };
 answer('L3','a recording in a Team chat',told(await inTeam(`${shared}\n\n`,'hear it',{attachment:named(shared)})).replace(size(),'all its'),'heard "all its bytes"');
 answer('L4','the private Conversation\'s voice note, named in the Team chat',told(await inTeam('',`hear @\u2060${ref.slice(1)}`,{attachment:named(ref)})),'refused: That is not a file a person attached in this chat; only those can be heard');
 answer('L5','what is left of the copies',docker('exec',engine.container,'sh','-c','find / -name "gtmworks-listen-*" -not -path "/proc/*" 2>/dev/null | wc -l').trim(),'0');
 if(bad) fail('the answers of docs/engine-probes/listen.md',`${bad} differ`);
 console.log('every answer is as recorded');
});
process.exit(process.exitCode??0);
