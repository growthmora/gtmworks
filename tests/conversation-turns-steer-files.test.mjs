import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { letCopiesGo, prepareAttachments, referenceEngine } from '../lib/conversation-references.mjs';
import { copyFilesToWork, openTurn, openTurns, removeWorkCopies, sendTurn, steerTurn, turnEvents } from '../lib/engine/turns.mjs';
import { liveRows } from '../lib/compaction-carrier.mjs';
import { connection, ended, fake, fileOf, liveOf, onTheFakeEngine, pixel, staging, until } from './conversation-turns-helpers.mjs';

// The socket holder on the Hermes wire fake: images and files steered into the running Turn (#5168,
// docs/engine-probes/conversation-socket.md section 24). The words name each: an image by the path the Engine keeps it at,
// any other file by its copy in the Agent's work folder.

onTheFakeEngine();

const AGENT=`ag-${'b'.repeat(32)}`;
const work=`/opt/data/work/${AGENT}`;
/** The Engine's side of a Conversation with a work folder; `copies`: what its copy answers instead. */
const engineOf=(conversation,copies)=>{
 fake.settings.profiles.set(AGENT,{key:fake.settings.key,config:{},credentials:{}});
 if(!fake.settings.files.has(work)) fake.settings.files.set(work,[]);
 const own={...connection,profile:AGENT};
 return referenceEngine(/** @type {any} */({...staging,turns:{...staging.turns,copyToWork:copies??(files=>copyFilesToWork(own,files)),uncopyFromWork:names=>removeWorkCopies(own,names)}}),conversation);
};
const copiesLeft=()=>[...fake.settings.fileBytes.keys()].filter(path=>path.startsWith(`${work}/attachments/`));
const working=async(text='go\nDELAY 1\nCALL skills_list {}\nREPLY never seen')=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 return {conversation,session,turn:sent.turn,live:liveOf(session).live};
};
const states=conversation=>turnEvents(conversation,0).filter(event=>event.kind==='steer').map(event=>[event.steer.state,event.steer.files]);

test('an image and a file are steered as words that name them, with nothing left staged for the next message',async()=>{
 const {conversation,session,turn,live}=await working();
 const submitted=fake.settings.chat.submitted.length;
 const ready=await prepareAttachments(engineOf(conversation),{text:'Use these\nREPLY steered',files:[pixel,fileOf('week1.csv','text/csv','Shop,Cans\n')],links:[],refs:[],steer:true});
 assert.equal(ready.state,'ready');
 assert.deepEqual(liveOf(session).images,[],'the image waits for no message');
 assert.equal((await steerTurn({conversation,turn,text:ready.text,words:'Use these\nREPLY steered',files:['shot.png','week1.csv']})).state,'steered');
 fake.settings.chat.release(live); await ended(conversation);
 assert.deepEqual(states(conversation),[['waiting',['shot.png','week1.csv']],['landed',['shot.png','week1.csv']]]);
 assert.equal(fake.settings.chat.submitted.length,submitted,'no message was sent');
 const asked=fake.settings.chat.steered.at(-1);
 assert.equal(asked.params.attachments,undefined);
 const row=liveRows(fake.settings.sessions.get(session).messages).find(each=>each.display_kind==='steer');
 assert.equal(row.content,asked.text);
 assert.match(row.content,new RegExp(`^@file:\\S+/week1\\.csv\\n\\nUse these\\nREPLY steered\\n\\n--- Your copies[^]*\\n- /work/${AGENT}/attachments/week1\\.csv\\n- /work/${AGENT}/attachments/shot\\.png\\n@image:/opt/data/profiles/\\S+/images/upload_\\w+\\.png$`));
});

test('a file whose copy cannot be made is not steered, and an image alone still is',async()=>{
 const {conversation,session}=await working();
 const engine=engineOf(conversation,async()=>({state:'unreachable'}));
 assert.deepEqual(await prepareAttachments(engine,{text:'Read it',files:[fileOf('week1.csv','text/csv','Shop\n')],links:[],refs:[],steer:true}),{state:'unreachable'});
 const pasted=fileOf('pasted_content_20261225_101010_ab12.txt','text/plain','long words');
 assert.deepEqual(await prepareAttachments(engine,{text:'Read it',files:[pasted],links:[],refs:[],steer:true}),{state:'unreachable'},'a long paste is a file here: a steer reads no reference');
 assert.equal((await prepareAttachments(engine,{text:'Look',files:[pixel],links:[],refs:[],steer:true})).state,'ready');
 assert.deepEqual(liveOf(session).images,[]);
});

test('a steer refused because its Turn ended leaves no copy and nothing staged',async()=>{
 const {conversation,session,turn,live}=await working('go\nDELAY 1\nREPLY done');
 const before=copiesLeft(); const engine=engineOf(conversation);
 const ready=await prepareAttachments(engine,{text:'Too late',files:[fileOf('late.png','image/png','\x89PNG\r\n\x1a\nlate'),fileOf('late.csv','text/csv','Shop\n')],links:[],refs:[],steer:true});
 assert.equal(copiesLeft().length,before.length+2);
 fake.settings.chat.release(live); await ended(conversation);
 assert.deepEqual(await steerTurn({conversation,turn,text:ready.text}),{state:'notRunning'});
 await letCopiesGo(engine.uncopy,ready.copies);
 assert.deepEqual(copiesLeft(),before);
 assert.deepEqual(liveOf(session).images,[]);
});

test('a refused steer takes back its copy under a name an earlier send had found there, once that file was gone',async()=>{
 const {conversation,turn,live}=await working('go\nDELAY 1\nREPLY done');
 const before=copiesLeft(); const engine=engineOf(conversation);
 const steer=()=>prepareAttachments(engine,{text:'Look',files:[fileOf('again.png','image/png','\x89PNG\r\n\x1a\nagain')],links:[],refs:[],steer:true});
 // The first writes the copy and the second takes it as its own; then the Agent deletes the file.
 await steer(); assert.deepEqual((await steer()).copies,[]);
 const path=`${work}/attachments/again.png`;
 fake.settings.fileBytes.delete(path); fake.settings.files.set(`${work}/attachments`,fake.settings.files.get(`${work}/attachments`).filter(file=>file.name!=='again.png'));
 assert.deepEqual(copiesLeft(),before);
 const ready=await steer(); assert.ok(copiesLeft().includes(path));
 fake.settings.chat.release(live); await ended(conversation);
 assert.deepEqual(await steerTurn({conversation,turn,text:ready.text}),{state:'notRunning'});
 await letCopiesGo(engine.uncopy,ready.copies);
 assert.deepEqual(copiesLeft(),before);
});

test('a copy another send took as its own stays when the send that wrote it is refused',async()=>{
 const {conversation}=await working('go\nDELAY 1\nREPLY done');
 const engine=engineOf(conversation), file=()=>[fileOf('shared.png','image/png','\x89PNG\r\n\x1a\nshared')];
 const wrote=await prepareAttachments(engine,{text:'Look',files:file(),links:[],refs:[],steer:true});
 assert.deepEqual((await prepareAttachments(engine,{text:'Look too',files:file(),links:[],refs:[],steer:true})).copies,[]);
 await letCopiesGo(engine.uncopy,wrote.copies);
 assert.ok(copiesLeft().includes(`${work}/attachments/shared.png`));
});

test('a refused send leaves the same file another send wrote after its own was gone',async()=>{
 const {conversation}=await working('go\nDELAY 1\nREPLY done');
 const engine=engineOf(conversation), path=`${work}/attachments/twice.png`;
 const send=()=>prepareAttachments(engine,{text:'Look',files:[fileOf('twice.png','image/png','\x89PNG\r\n\x1a\ntwice')],links:[],refs:[],steer:true});
 // One writes it, another takes it, the Agent deletes it, and a third writes it anew.
 const first=await send(); await send();
 fake.settings.fileBytes.delete(path); fake.settings.files.set(`${work}/attachments`,fake.settings.files.get(`${work}/attachments`).filter(file=>file.name!=='twice.png'));
 const third=await send();
 await letCopiesGo(engine.uncopy,first.copies);
 assert.ok(copiesLeft().includes(path));
 // Its own writer's refusal still takes it back.
 await letCopiesGo(engine.uncopy,third.copies);
 assert.ok(!copiesLeft().includes(path));
});

test('a steer taken while the session is compacted is told as the next Turn at once, never as landed',async()=>{
 const {conversation,session,turn,live}=await working('go\nDELAY 1\nCALL skills_list {}\nREPLY the first');
 fake.settings.chat.compact(live);
 // The Engine's line reaches the holder in order, before the answer to what is asked after it.
 const steered=await steerTurn({conversation,turn,text:'REPLY and the second',files:['shot.png']});
 assert.equal(steered.state,'steered');
 assert.deepEqual(states(conversation),[['next',['shot.png']]]);
 fake.settings.chat.compact(live,false);
 fake.settings.chat.release(live); await ended(conversation,2);
 assert.deepEqual(states(conversation),[['next',['shot.png']]]);
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='turn').map(event=>event.turn),[turn,steered.steer]);
 assert.deepEqual(fake.settings.sessions.get(session).messages.filter(row=>row.role==='assistant'&&row.content).map(row=>row.content),['the first','and the second']);
});
