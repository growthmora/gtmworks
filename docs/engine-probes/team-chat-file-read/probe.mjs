// Probe of #3255: can an Agent open, on its first turn, the file a Member attached to its Team chat, at the path the Run's
// words give it? Started by run.sh on the pinned Engine with a Work sandbox, as an install runs both (`ssh_sync_files: false`,
// the Agent's terminal in the sandbox over ssh). The Team chat's files go through gtmworks's own code: lib/engine/turns.mjs
// attachTeamChatFiles puts each on the Engine with `file.attach` on the resumed Bot Chat and copies it into the Agent's work
// folder through the plugin's Library upload, and the Run's words are built as lib/team-chat.ts builds them (the `@file:`
// lines, the head, the message, lib/team-chat-words.mjs withWorkCopies). The fake model (engine-stack/fake-model.mjs) is
// told by the message to run one terminal command on a path; the marker inside each DOCX is never in the command, so the
// model's next call holds it only when the Agent's tool opened those bytes. Every answer is checked against the record
// (docs/engine-probes/team-chat-file-read.md): a different one exits non-zero.
import {createHash, randomUUID} from 'node:crypto';
import {crc32} from 'node:zlib';
import {engine,main,must,manage,api,makeProfile,waitRun,docker,imageLine} from '../engine-stack/engine.mjs';
import {attachTeamChatFiles,forgetTurns} from '../../../lib/engine/turns.mjs';
import {withoutEngineBlocks,withWorkCopies} from '../../../lib/team-chat-words.mjs';
import {teamChatHead} from '../../../lib/outside-assistant-mark.mjs';

const P=`ag-${'c'.repeat(32)}`;
const sandbox=process.env.SANDBOX_CONTAINER;
const model=process.env.MODEL_ADDRESS;
if(!sandbox||!model) { console.error('run this through run.sh: no SANDBOX_CONTAINER or MODEL_ADDRESS'); process.exit(2); }
const say=line=>console.log(line);
const check=(label,ok,why)=>{ say(`${ok?'YES':'NO '} ${label}: ${why}`); if(!ok) process.exitCode=1; };
const connection={address:engine.run,managementAddress:engine.manage,key:engine.key,profile:P};
const q=`?profile=${encodeURIComponent(P)}`;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const modelHolds=async words=>(await (await fetch(`${model}/requests?contains=${encodeURIComponent(words)}`)).json()).count;
const messages=async session=>(await must('read the chat',manage(`/api/sessions/${encodeURIComponent(session)}/messages${q}&order=oldest&limit=200&inline_images=false`))).messages;
const text=row=>typeof row.content==='string'?row.content:JSON.stringify(row.content);
const inSandbox=(...args)=>{ try { return docker('exec','-u','pn',sandbox,...args).trim(); } catch(error) { return `failed: ${String(error.stderr??error.message).trim().slice(0,200)}`; } };

// The smallest DOCX a reader opens: a ZIP, stored, with the three parts Word needs and the marker in the document's text.
function docx(marker) {
 const parts={
  '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  '_rels/.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  'word/document.xml':`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>The launch code is ${marker}.</w:t></w:r></w:p></w:body></w:document>`,
 };
 const locals=[]; const centrals=[]; let offset=0;
 for(const [name,body] of Object.entries(parts)) {
  const named=Buffer.from(name); const data=Buffer.from(body); const crc=crc32(data);
  const local=Buffer.alloc(30); local.writeUInt32LE(0x04034b50,0); local.writeUInt16LE(20,4); local.writeUInt32LE(crc,14);
  local.writeUInt32LE(data.length,18); local.writeUInt32LE(data.length,22); local.writeUInt16LE(named.length,26);
  const central=Buffer.alloc(46); central.writeUInt32LE(0x02014b50,0); central.writeUInt16LE(20,4); central.writeUInt16LE(20,6);
  central.writeUInt32LE(crc,16); central.writeUInt32LE(data.length,20); central.writeUInt32LE(data.length,24);
  central.writeUInt16LE(named.length,28); central.writeUInt32LE(offset,42);
  locals.push(local,named,data); centrals.push(central,named); offset+=30+named.length+data.length;
 }
 const directory=Buffer.concat(centrals);
 const end=Buffer.alloc(22); end.writeUInt32LE(0x06054b50,0); end.writeUInt16LE(centrals.length/2,8); end.writeUInt16LE(centrals.length/2,10);
 end.writeUInt32LE(directory.length,12); end.writeUInt32LE(offset,16);
 return new Uint8Array(Buffer.concat([...locals,directory,end]));
}
// The one command the fake model is told to run on a path: the document's text out of the DOCX, never the marker itself.
// `unzip -p` prints a part of the archive to standard output, and no approval rule flags it.
const reading=path=>`CALL terminal ${JSON.stringify({command:`unzip -p "${path}" word/document.xml`,timeout:60})}`;
// The Run's words as lib/team-chat.ts builds them: the `@file:` lines, a blank line, then the head and the message, then
// the block of the copies.
const words=(refs,paths,message)=>`${refs.length?`${refs.join('\n')}\n\n`:''}${withWorkCopies(`${teamChatHead('Mona')}${message}`,paths)}`;
// The paths the words give the Agent, read back out of the words: what the Agent has, nothing else.
const given=input=>input.split('\n').filter(line=>line.startsWith(`- /work/${P}/attachments/`)).map(line=>line.slice(2));

await main(async()=>{
 say(`engine ${imageLine()}`);
 await makeProfile(P);
 const made=await must('make the Bot Chat',api(`/p/${P}/api/sessions`,{method:'POST',body:{title:'Bot Chat'}}));
 const chat=made.id??made.session_id??made.session?.id;
 say(`${P}'s Bot Chat: ${chat}`);
 say(`managed terminal: ${docker('exec',engine.container,'sh','-c','grep -E "^  (backend|ssh_sync_files):" /etc/hermes/config.yaml | tr -s " " | tr "\\n" " "').trim()}`);
 // The probe's own socket, which resumed the chat to attach, is closed first, as the Engine's viewer would otherwise be
 // asked about the turn's tool calls (gtmworks's watch answers that, not this probe).
 const run=async input=>{
  forgetTurns();
  const started=await must('start the Run',api(`/p/${P}/v1/runs`,{method:'POST',body:{input,session_id:chat}}));
  return await waitRun(P,started.run_id,{timeout:180000});
 };

 // 1. Before #3255: the path the Engine gives for the file, which is the one the Agent had. Read in the sandbox as the Agent.
 {
  const marker=`before-${randomUUID().slice(0,8)}`;
  const link=await import('../../../lib/engine/turns/socket.mjs');
  if(!await link.ready(link.linkOf(connection))) throw new Error('the management socket did not open');
  const live=await link.call(link.linkOf(connection),'session.resume',{session_id:chat,profile:P});
  const answer=await link.call(link.linkOf(connection),'file.attach',{session_id:live.session_id,name:'sample (1).docx',data_url:`data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${Buffer.from(docx(marker)).toString('base64')}`});
  say(`1: file.attach answered ${JSON.stringify({name:answer.name,path:answer.path,ref_text:answer.ref_text})}`);
  const done=await run(`${answer.ref_text}\n\n${teamChatHead('Mona')}read the attached document\n${reading(answer.path)}\nREPLY read it`);
  const stored=(await messages(chat)).filter(row=>row.role==='user').at(-1);
  const hint=/available on disk at `([^`]+)`/.exec(text(stored))?.[1]??'';
  const tool=(await messages(chat)).filter(row=>row.role==='tool').at(-1);
  say(`1: the Run ${done.status}; the Engine's own hint names ${hint}; the Agent's terminal on ${answer.path} answered ${text(tool).replace(/\s+/g,' ').slice(0,200)}`);
  say(`1: as the sandbox user: ${answer.path} -> ${inSandbox('test','-e',answer.path).startsWith('failed')?'absent':'present'}, ${hint} -> ${inSandbox('sh','-c',`test -e "${hint.replace('~','$HOME')}"`).startsWith('failed')?'absent':'present'}`);
  check('1-before',done.status==='completed'&&await modelHolds(marker)===0,
   'the path the Engine gives for a Team chat file (its own disk, or the hint\'s home path) is not in the Work sandbox, so the Agent\'s terminal cannot open it and the marker never reaches the model');
 }

 // 2. With #3255: the files of one send, through gtmworks's own attach, and a Run whose words give each copy's path.
 const markers={sample:`sample-${randomUUID().slice(0,8)}`,arabic:`arabic-${randomUUID().slice(0,8)}`};
 const files=[
  {name:'sample (1).docx',type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',body:docx(markers.sample)},
  {name:'تقرير الحملة (نهائي).docx',type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',body:docx(markers.arabic)},
  {name:'brief notes.txt',type:'text/plain',body:new TextEncoder().encode(`The brief says ${randomUUID().slice(0,8)}.`)},
 ];
 const sent=await attachTeamChatFiles(connection,{session:chat,files});
 say(`2: attachTeamChatFiles answered ${JSON.stringify(sent)}`);
 const copies=sent.state==='attached'?sent.paths:[];
 const message=`read both documents\n${reading('PATH_0')}\n${reading('PATH_1')}\nREPLY read them`;
 // The message the Member sends names no path: the command is aimed at the path the words give, read back out of them.
 const draft=words(sent.refs??[],copies,message);
 const paths=given(draft);
 const input=draft.replace('PATH_0',paths[0]??'').replace('PATH_1',paths[1]??'');
 for(const [n,path] of paths.entries()) say(`2: the sandbox holds ${path}: sha256 ${inSandbox('sha256sum',path).slice(0,64)} (sent ${sha(files[n].body)}), owner ${inSandbox('stat','-c','%U',path)}`);
 check('2-copied',sent.state==='attached'&&paths.length===3&&paths.every((path,n)=>inSandbox('sha256sum',path).slice(0,64)===sha(files[n].body)),
  'each file of the send is in the Agent\'s own attachments folder of the work folder, byte for byte, under the name the Engine kept, at the path the words give');
 const done=await run(input);
 const tools=(await messages(chat)).filter(row=>row.role==='tool').slice(-2);
 for(const tool of tools) say(`2: the Agent's terminal answered ${text(tool).replace(/\s+/g,' ').slice(0,220)}`);
 const held={sample:await modelHolds(markers.sample),arabic:await modelHolds(markers.arabic)};
 say(`2: the Run ${done.status}; the model's calls holding each marker: ${JSON.stringify(held)}`);
 check('2-read',done.status==='completed'&&held.sample>0&&held.arabic>0,
  'on its first turn the Agent\'s terminal, in the sandbox, opens each DOCX at the path its words give and extracts the marker, a name with brackets and one in Arabic included');
 const stored=(await messages(chat)).filter(row=>row.role==='user').at(-1);
 const raw=text(stored);
 const refs=sent.refs??[];
 const after=raw.slice(refs.join('\n').length+2);
 const drawn=withoutEngineBlocks(after,refs);
 say(`2: the stored message opens with its @file: lines: ${raw.startsWith(`${refs.join('\n')}\n\n`)}; drawn without its blocks: ${JSON.stringify(drawn.slice(0,80))}…`);
 check('2-drawn',raw.startsWith(`${refs.join('\n')}\n\n`)&&drawn===`${teamChatHead('Mona')}${message.replace('PATH_0',paths[0]).replace('PATH_1',paths[1])}`&&raw.includes('--- Attached Context ---')&&raw.includes('The brief says'),
  'the chat keeps the @file: lines (the page\'s chips), the text file\'s words inline, and the words drawn are the Member\'s alone: the Engine\'s blocks and the block of copies are cut');

 // 3. The same names again: numbered in the Engine and in the work folder, the first copies kept.
 {
  const again=await attachTeamChatFiles(connection,{session:chat,files:[{...files[0],body:docx('other')},{name:'second.pdf',type:'application/pdf',body:new Uint8Array([0x25,0x50,0x44,0x46,0,1,2,254])}]});
  say(`3: the same name again answered ${JSON.stringify(again)}`);
  check('3-collision',again.state==='attached'&&again.paths[0]!==paths[0]&&/^sample \(1\)-\d+\.docx$/.test(again.paths[0].split('/').at(-1))&&inSandbox('sha256sum',paths[0]).slice(0,64)===sha(files[0].body)&&inSandbox('test','-f',again.paths[1])==='',
   'a name taken is numbered, never written over: the first copy keeps its bytes, and a second binary file lands beside it');
 }

 // 4. A send whose copy cannot be made starts no Run: the sandbox stopped.
 {
  forgetTurns();
  docker('stop',sandbox);
  const before=(await messages(chat)).length;
  const stopped=await attachTeamChatFiles(connection,{session:chat,files:[{name:'late.docx',type:'application/octet-stream',body:docx('late')}]});
  docker('start',sandbox);
  const gained=(await messages(chat)).length-before;
  say(`4: with the sandbox stopped, attachTeamChatFiles answered ${JSON.stringify(stopped)}; the chat gained ${gained} rows`);
  check('4-failed-copy',stopped.state!=='attached'&&gained===0,
   'a copy the sandbox cannot take fails the staging and the chat gains no row; the sender starts a Run only on staging that attached (tests/team-chat-sends.test.mjs)');
 }
 forgetTurns();
 say(process.exitCode?'VERDICT: an answer differs from the record':'VERDICT: a Team chat file is opened by the Agent at the path its words give, on the first turn, from the pinned Engine and its ssh sandbox');
});
// The library's socket keeps a reconnect timer of its own; the probe is done, whatever it holds.
process.exit(process.exitCode??0);
