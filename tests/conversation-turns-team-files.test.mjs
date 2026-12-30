import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onTheFakeEngine, until, fake, connection as chatConnection, KEY } from './conversation-turns-helpers.mjs';
import { attachTeamChatFiles } from '../lib/engine/turns.mjs';
import { workName } from '../lib/engine/turns/team-files.mjs';
import { teamChatSender } from '../lib/team-chat-sends.mjs';

// #2084, ADR 0041 item 10: a Team chat message's files put on the Engine the way docs/engine-probes/team-chat-file.md measured:
// `file.attach` on a socket session that resumed the Agent's Bot Chat, its `@file:` line opening the Run's words, and the
// Engine reading the file for the turn. The fake Engine plays the pinned image's file.attach and its turn's expansion.
// #3255: each file is also copied, with the same bytes, into the Agent's own folder of the work folder through the plugin's
// guarded Library upload, where the Agent's tools run; the path answered is the one the Run's words give the Agent.
onTheFakeEngine();

// An Agent's profile: the Library writes only into an Agent's own folder.
const PROFILE='ag-3a000000000000000000000000000021';
const work=`/opt/data/work/${PROFILE}`;
let chat; let connection;
const copied=name=>fake.settings.fileBytes.get(`${work}/attachments/${name}`)?.body;
const staged=()=>fake.settings.chat.staged;
const bytes=text=>new TextEncoder().encode(text);

test.beforeEach(async()=>{
 connection={...chatConnection,profile:PROFILE};
 fake.settings.profiles.set(PROFILE,{...fake.settings.profiles.get(chatConnection.profile)});
 fake.settings.sandboxDown=false;
 for(const key of [...fake.settings.files.keys()]) if(key.startsWith(work)) fake.settings.files.delete(key);
 for(const key of [...fake.settings.fileBytes.keys()]) if(key.startsWith(work)) fake.settings.fileBytes.delete(key);
 fake.settings.files.set(work,[]);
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
 const copies=`/work/${PROFILE}/attachments`;
 assert.deepEqual(first,{state:'attached',refs:[`@file:\`${folder}/brief notes.txt\``],paths:[`${copies}/brief notes.txt`]},'a name with a space is quoted, as the Engine reads it back whole');
 assert.deepEqual(again,{state:'attached',refs:[`@file:\`${folder}/brief notes-2.txt\``,`@file:${folder}/list.csv`],paths:[`${copies}/brief notes-2.txt`,`${copies}/list.csv`]},'a taken name is numbered, never written over');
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

test('the copy in the work folder holds the same bytes, a binary file and a name with brackets or of another script included, under the name the Engine kept',async()=>{
 const docx=new Uint8Array([0x50,0x4b,0x03,0x04,0,255,1,2,0x80,0x81]);
 const second=new Uint8Array([0x25,0x50,0x44,0x46,0,254]);
 const sent=await attachTeamChatFiles(connection,{session:chat,files:[{name:'sample (1).docx',type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',body:docx},{name:'Café campaign report.pdf',type:'application/pdf',body:second}]});
 assert.equal(sent.state,'attached');
 assert.deepEqual(sent.paths,[`/work/${PROFILE}/attachments/sample (1).docx`,`/work/${PROFILE}/attachments/Café campaign report.pdf`]);
 assert.deepEqual([...copied('sample (1).docx')],[...docx],'the exact bytes, never re-encoded');
 assert.deepEqual([...copied('Café campaign report.pdf')],[...second]);
 const uploads=fake.settings.libraryWrites.filter(write=>write.act==='upload'&&write.target===PROFILE);
 assert.ok(uploads.every(write=>write.folder==='attachments'),'only into the Agent\'s own attachments folder');
});

test('a name already in the work folder is numbered there, never written over',async()=>{
 fake.settings.files.set(work,[{name:'attachments',isFolder:true}]);
 fake.settings.files.set(`${work}/attachments`,[{name:'plan.txt',size:4}]);
 fake.settings.fileBytes.set(`${work}/attachments/plan.txt`,{body:Buffer.from('mine')});
 const sent=await attachTeamChatFiles(connection,{session:chat,files:[{name:'plan.txt',type:'text/plain',body:bytes('theirs')}]});
 assert.deepEqual(sent.paths,[`/work/${PROFILE}/attachments/plan-2.txt`]);
 assert.equal(String(copied('plan.txt')),'mine','the file already there is kept');
 assert.equal(String(copied('plan-2.txt')),'theirs');
});

// #3269: a send tried again after its staging was lost (a restart, an eviction) or failed partway stages again; the work
// folder keeps one copy of each file, the one already there holding the same bytes, never a new numbered one.
test('a staging tried again finds its copy already in the work folder and gives that path, never a second copy',async()=>{
 const files=[{name:'brief.txt',type:'text/plain',body:bytes('Launch on Sunday.')},{name:'list.csv',type:'text/csv',body:bytes('a,b')}];
 // Each try through a new sender: what the first staged is lost, as after a restart, so the second stages again.
 const tried=[];
 const send=()=>teamChatSender()({key:'agent:member:send-1',files,attach:given=>attachTeamChatFiles(connection,{session:chat,files:given}),start:async lines=>{ tried.push(lines); return 'run-1'; }});
 assert.deepEqual(await send(),{state:'started',run:'run-1'});
 assert.deepEqual(await send(),{state:'started',run:'run-1'});
 assert.notDeepEqual(tried[1].refs,tried[0].refs,'the Engine numbered its own file anew');
 assert.deepEqual(tried[1].paths,tried[0].paths,'the same paths in the work folder as the first staging');
 assert.deepEqual(fake.settings.files.get(`${work}/attachments`).map(entry=>entry.name).sort(),['brief.txt','list.csv'],'one copy of each file');
 assert.equal(String(copied('brief.txt')),'Launch on Sunday.');
});

test('a copy of the same bytes under a numbered name is found too, and another file\'s copy of that name is kept',async()=>{
 fake.settings.files.set(work,[{name:'attachments',isFolder:true}]);
 fake.settings.files.set(`${work}/attachments`,[{name:'plan.txt',size:4},{name:'plan-2.txt',size:6}]);
 fake.settings.fileBytes.set(`${work}/attachments/plan.txt`,{body:Buffer.from('mine')});
 fake.settings.fileBytes.set(`${work}/attachments/plan-2.txt`,{body:Buffer.from('theirs')});
 const sent=await attachTeamChatFiles(connection,{session:chat,files:[{name:'plan.txt',type:'text/plain',body:bytes('theirs')}]});
 assert.deepEqual(sent.paths,[`/work/${PROFILE}/attachments/plan-2.txt`]);
 assert.equal(String(copied('plan.txt')),'mine','the other file of that name is kept');
 assert.equal(fake.settings.files.get(`${work}/attachments`).length,2,'no third copy');
});

test('a copy is looked for among the numbered names before one is made, and made under the Engine\'s name when none holds the bytes',async()=>{
 fake.settings.files.set(work,[{name:'attachments',isFolder:true}]);
 // An earlier staging's copy survives as plan-2.txt after plan.txt was deleted; 20 other files hold the names of report.txt.
 fake.settings.files.set(`${work}/attachments`,[{name:'plan-2.txt',size:6},...Array.from({length:20},(_,n)=>({name:n?`report-${n+1}.txt`:'report.txt',size:5}))]);
 fake.settings.fileBytes.set(`${work}/attachments/plan-2.txt`,{body:Buffer.from('theirs')});
 for(let n=0;n<20;n++) fake.settings.fileBytes.set(`${work}/attachments/${n?`report-${n+1}.txt`:'report.txt'}`,{body:Buffer.from(`old${String(n).padStart(2,'0')}`)});
 const plan=await attachTeamChatFiles(connection,{session:chat,files:[{name:'plan.txt',type:'text/plain',body:bytes('theirs')}]});
 assert.deepEqual(plan.paths,[`/work/${PROFILE}/attachments/plan-2.txt`],'the surviving numbered copy, never a new plan.txt');
 assert.equal(copied('plan.txt'),undefined);
 // The Engine already holds report.txt to report-20.txt, so it keeps the 21st as report-21.txt.
 for(let n=1;n<=20;n++) fake.settings.chat.staged.set(`/opt/data/profiles/${PROFILE}/attachments/${n>1?`report-${n}.txt`:'report.txt'}`,'old');
 const report=await attachTeamChatFiles(connection,{session:chat,files:[{name:'report.txt',type:'text/plain',body:bytes('new!!')}]});
 assert.deepEqual(report.paths,[`/work/${PROFILE}/attachments/report-21.txt`],'made under the name the Engine kept');
});

test('a staging whose second file failed, tried again, reuses the first file\'s copy',async()=>{
 const files=[{name:'one.txt',type:'text/plain',body:bytes('one')},{name:'two.txt',type:'text/plain',body:bytes('two')}];
 // The sandbox stops once the first copy is written, so the second file's copy fails.
 fake.settings.beforeLibraryUpload=async()=>{ fake.settings.sandboxDown=true; };
 assert.deepEqual(await attachTeamChatFiles(connection,{session:chat,files}),{state:'unreachable'});
 fake.settings.sandboxDown=false;
 const again=await attachTeamChatFiles(connection,{session:chat,files});
 // The second file's copy is made under the name the Engine kept on this try, which it numbered.
 assert.deepEqual(again.paths,[`/work/${PROFILE}/attachments/one.txt`,`/work/${PROFILE}/attachments/two-2.txt`]);
 assert.deepEqual(fake.settings.files.get(`${work}/attachments`).map(entry=>entry.name).sort(),['one.txt','two-2.txt'],'the first file\'s copy is reused');
});

test('a copy that fails stops the send: no turn starts with a file the Agent cannot open',async()=>{
 fake.settings.sandboxDown=true;
 assert.deepEqual(await attachTeamChatFiles(connection,{session:chat,files:[{name:'a.txt',type:'text/plain',body:bytes('a')}]}),{state:'unreachable'},'a stopped sandbox');
 fake.settings.sandboxDown=false;
 fake.settings.files.set(work,[{name:'attachments',size:3}]);
 assert.deepEqual(await attachTeamChatFiles(connection,{session:chat,files:[{name:'a.txt',type:'text/plain',body:bytes('a')}]}),{state:'refused'},'an attachments entry that is no folder');
});

test('the name the Engine kept is held to the Library\'s rule for a name',()=>{
 assert.equal(workName({name:'sample (1).docx'},'x'),'sample (1).docx');
 assert.equal(workName({path:'/opt/data/profiles/p/attachments/a b.txt'},'x'),'a b.txt');
 assert.equal(workName({},'given.txt'),'given.txt');
 assert.equal(workName({name:'..hidden:bad\\name.txt'},'x'),'hidden_bad_name.txt');
 const long=workName({name:`${'a'.repeat(200)}.docx`},'x');
 assert.equal(long.length,128); assert.ok(long.endsWith('.docx'));
});

test('no files asks the Engine nothing, a Bot Chat the Engine cannot resume is refused, and an Engine out of reach is unreachable',async()=>{
 assert.deepEqual(await attachTeamChatFiles(connection,{session:'no-such-chat',files:[]}),{state:'attached',refs:[],paths:[]});
 assert.notEqual((await attachTeamChatFiles(connection,{session:'no-such-chat',files:[{name:'a.txt',type:'text/plain',body:bytes('a')}]})).state,'attached');
 assert.equal(staged().size,0,'nothing is written for a chat the Engine does not hold');
 assert.deepEqual(await attachTeamChatFiles({...connection,address:'http://127.0.0.1:1',managementAddress:'http://127.0.0.1:1'},{session:chat,files:[{name:'a.txt',type:'text/plain',body:bytes('a')}]}),{state:'unreachable'});
});
