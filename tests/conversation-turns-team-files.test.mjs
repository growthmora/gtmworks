import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onTheFakeEngine, until, fake, connection, KEY, PROFILE } from './conversation-turns-helpers.mjs';
import { attachTeamChatFiles } from '../lib/engine/turns.mjs';

// #2084, ADR 0041 item 10: a Team chat message's files put on the Engine the way docs/engine-probes/team-chat-file.md measured:
// `file.attach` on a socket session that resumed the Agent's Bot Chat, its `@file:` line opening the Run's words, and the
// Engine reading the file for the turn. The fake Engine plays the pinned image's file.attach and its turn's expansion.
onTheFakeEngine();

let chat;
const staged=()=>fake.settings.chat.staged;
const bytes=text=>new TextEncoder().encode(text);

test.beforeEach(async()=>{
 Object.assign(fake.settings,{reply:input=>`read: ${input}`,liveHold:false,livePace:1,writingHold:false,chatRefused:false,ending:'completed',liveSteps:()=>[],questions:()=>[],approvals:()=>[]});
 fake.settings.botChats.clear(); staged().clear();
 const made=await fetch(`${fake.address}/p/${PROFILE}/api/sessions`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({title:'Bot Chat'})});
 chat=(await made.json()).session.id;
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'});
});

test('each file is written in the Agent\'s own attachments folder, a taken name numbered, and the Run that opens with their lines is read with them',async()=>{
 const first=await attachTeamChatFiles(connection,{session:chat,files:[{name:'brief notes.txt',type:'text/plain',body:bytes('Launch on Sunday.')}]});
 const again=await attachTeamChatFiles(connection,{session:chat,files:[{name:'brief notes.txt',type:'text/plain',body:bytes('Launch on Monday.')},{name:'list.csv',type:'not a type',body:bytes('a,b')}]});
 const folder=`/opt/data/profiles/${PROFILE}/attachments`;
 assert.deepEqual(first,{state:'attached',refs:[`@file:\`${folder}/brief notes.txt\``]},'a name with a space is quoted, as the Engine reads it back whole');
 assert.deepEqual(again,{state:'attached',refs:[`@file:\`${folder}/brief notes-2.txt\``,`@file:${folder}/list.csv`]},'a taken name is numbered, never written over');
 assert.equal(staged().get(`${folder}/brief notes.txt`),'Launch on Sunday.');
 assert.equal(staged().get(`${folder}/list.csv`),'a,b','a type that is no media type goes as bytes');

 const input=`${first.refs[0]}\n\nMessage from Mona: when do we launch?`;
 const answer=await fetch(`${fake.address}/p/${PROFILE}/v1/runs`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({input,session_id:chat})});
 assert.equal(answer.status,202);
 await until(()=>fake.settings.sessions.get(chat).messages.some(message=>message.role==='assistant'),'the reply');
 const [said]=fake.settings.sessions.get(chat).messages.filter(message=>message.role==='user');
 assert.ok(said.content.startsWith(`${input}\n\n--- Attached Context ---`),'the chat keeps the line, and the Engine adds the file it read');
 assert.match(said.content,/Launch on Sunday\./);
});

test('no files asks the Engine nothing, a Bot Chat the Engine cannot resume is refused, and an Engine out of reach is unreachable',async()=>{
 assert.deepEqual(await attachTeamChatFiles(connection,{session:'no-such-chat',files:[]}),{state:'attached',refs:[]});
 assert.notEqual((await attachTeamChatFiles(connection,{session:'no-such-chat',files:[{name:'a.txt',type:'text/plain',body:bytes('a')}]})).state,'attached');
 assert.equal(staged().size,0,'nothing is written for a chat the Engine does not hold');
 assert.deepEqual(await attachTeamChatFiles({...connection,address:'http://127.0.0.1:1',managementAddress:'http://127.0.0.1:1'},{session:chat,files:[{name:'a.txt',type:'text/plain',body:bytes('a')}]}),{state:'unreachable'});
});
