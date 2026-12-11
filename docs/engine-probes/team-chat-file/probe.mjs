// Probe of the team chat spec #2076 (#2079): does a Run started in a Bot Chat take a file with its message, and where does
// the file land in the session? gtmworks carries a Member's message into a team chat as a Run on the Run API
// (`POST /p/<profile>/v1/runs {input, session_id: <Bot Chat>}`, docs/engine-probes/team-chat-viewer.md). A private
// Conversation carries a file as a reference the Engine reads (docs/engine-probes/conversation-socket.md, section 18). This
// probe asks the pinned Engine, as gtmworks would, whether each way a file can go with a message reaches a Bot Chat's turn:
// a part of the Run's input, a file put on the Engine with `file.attach` and named by an `@file:` line, and an image
// staged with `image.attach_bytes`. It builds nothing in the product, ends with one verdict, and exits non-zero when an
// answer differs from the record (docs/engine-probes/team-chat-file.md).
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,api,makeProfile,startRun,waitRun,sleep,imageLine,docker} from '../engine-stack/engine.mjs';

const ALPHA='alpha';
const say=line=>console.log(line);
const answers={};
const record=(question,ok,why)=>{ answers[question]=ok; say(`${ok?'YES':'NO '} question ${question}: ${why}`); };
const mark=()=>randomUUID().slice(0,8);
const model=process.env.MODEL_ADDRESS;
if(!model) { console.error('no MODEL_ADDRESS: run this through stack.sh run <name> ...'); process.exit(2); }
// One pixel: the smallest PNG, so the probe sends an image without a fixture.
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const dataUrl=(type,bytes)=>`data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
const q=profile=>`?profile=${encodeURIComponent(profile)}`;

// One JSON-RPC call on the management listener's socket, as lib/engine/bot-chat.mjs marks a profile.
async function rpc(method,params={}) {
 const socket=await open();
 try { return await socket.call(method,params); } finally { socket.close(); }
}
// A socket that stays open for several calls: a session resumed on it lives as long as it does.
async function open() {
 const {ticket}=await must('mint a socket ticket',manage('/api/auth/ws-ticket',{method:'POST',body:{}}));
 const socket=new WebSocket(`${engine.manage.replace(/^http/,'ws')}/api/ws?ticket=${encodeURIComponent(ticket)}`);
 const waiting=new Map(); let id=0;
 socket.onmessage=frame=>{ const data=JSON.parse(frame.data); if(data.id!==undefined&&waiting.has(data.id)) { waiting.get(data.id)(data); waiting.delete(data.id); } };
 await new Promise((resolve,reject)=>{ socket.onopen=resolve; socket.onerror=()=>reject(new Error('the socket failed')); });
 return {close:()=>socket.close(),call:(method,params={})=>new Promise((resolve,reject)=>{
  const at=++id;
  const timer=setTimeout(()=>reject(new Error(`${method}: no answer on /api/ws in 30 s`)),30000);
  waiting.set(at,data=>{ clearTimeout(timer); if(data.error) reject(Object.assign(new Error(`${method}: ${JSON.stringify(data.error)}`),{error:data.error})); else resolve(data.result); });
  socket.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
 })};
}
const messages=async(profile,session)=>(await must(`read ${session}'s messages`,manage(`/api/sessions/${encodeURIComponent(session)}/messages${q(profile)}&order=oldest&limit=200&inline_images=false`))).messages;
const text=row=>typeof row.content==='string'?row.content:JSON.stringify(row.content);
// How many of the fake model's kept requests hold these words, whole body: the model's own call is what the Engine sent it.
const modelHolds=async words=>(await (await fetch(`${model}/requests?contains=${encodeURIComponent(words)}`)).json()).count;
const first=words=>String(words).split('\n')[0].slice(0,120);

await main(async()=>{
 say(`engine ${imageLine()}`);
 await makeProfile(ALPHA);
 await rpc('profiles.configure',{name:ALPHA,ui_meta:{'hermes-bots':{title:'Alpha Writer'}},description:'Alpha Writer: the probe\'s alpha'});
 const made=await must('make alpha\'s Bot Chat',api(`/p/${ALPHA}/api/sessions`,{method:'POST',body:{title:'Bot Chat'}}));
 const chat=made.id??made.session_id??made.session?.id;
 if(typeof chat!=='string') fail('make alpha\'s Bot Chat',JSON.stringify(made).slice(0,300));
 say(`alpha's Bot Chat: ${chat}`);
 const run=async(input,{timeout=60000}={})=>{
  const started=await api(`/p/${ALPHA}/v1/runs`,{method:'POST',body:{input,session_id:chat}});
  if(started.status!==202) return {refused:started};
  return {done:await waitRun(ALPHA,started.json.run_id,{timeout})};
 };

 // 1. A file as a part of the Run's input, as the Run API takes an image or a file for an ordinary session.
 {
  const tag=mark();
  const before=(await messages(ALPHA,chat)).length;
  const shapes={
   'an image part (input_image)':[{role:'user',content:[{type:'text',text:`Message from Mona: the picture ${tag}.\nREPLY seen`},{type:'input_image',image_url:dataUrl('image/png',Buffer.from(png,'base64'))}]}],
   'an image part (image_url)':[{role:'user',content:[{type:'text',text:`Message from Mona: the picture ${tag}.\nREPLY seen`},{type:'image_url',image_url:{url:dataUrl('image/png',Buffer.from(png,'base64'))}}]}],
   'a file part (input_file)':[{role:'user',content:[{type:'text',text:`Message from Mona: the file ${tag}.\nREPLY seen`},{type:'input_file',filename:'brief.txt',file_data:dataUrl('text/plain','the brief')}]}],
   'text parts only':[{role:'user',content:[{type:'text',text:`Message from Mona: only words ${tag}.\nREPLY seen`}]}],
  };
  const refusals=[];
  for(const [name,input] of Object.entries(shapes)) {
   const got=await run(input);
   const status=got.refused?`${got.refused.status} ${got.refused.json?.error?.code??got.refused.text.slice(0,80)}`:`ran ${got.done.status}`;
   refusals.push({name,status,refused:!!got.refused&&got.refused.status===409&&got.refused.json?.error?.code==='permission_denied'});
   say(`question 1: ${name} -> ${status}`);
  }
  // The control: the same message as words, and as a list of messages whose content is a string, which the door takes.
  const plain=await run(`Message from Mona: only words ${tag}.\nREPLY seen plain`);
  const listed=await run([{role:'user',content:`Message from Mona: only words ${tag}.\nREPLY seen listed`}]);
  say(`question 1: the same message as a string -> ${plain.refused?plain.refused.status:`ran ${plain.done.status}`}; as a list with string content -> ${listed.refused?listed.refused.status:`ran ${listed.done.status}`}`);
  // And the same image part on a Run with no session: the door that refuses it is the Bot Chat's, not the part's kind.
  const apart=await startRun(ALPHA,shapes['an image part (input_image)']);
  const apartDone=await waitRun(ALPHA,apart.run_id);
  say(`question 1: the same image part on a Run with no session -> accepted, ran ${apartDone.status}`);
  await sleep(500);
  const after=(await messages(ALPHA,chat)).slice(before);
  say(`question 1: the chat gained ${after.length} rows, all from the two accepted Runs: ${JSON.stringify(after.filter(row=>row.role==='user').map(row=>first(text(row))))}`);
  record('1-run-parts',refusals.every(one=>one.refused)&&!plain.refused&&plain.done.status==='completed'&&!listed.refused&&listed.done.status==='completed'&&apartDone.status==='completed'&&after.filter(row=>row.role==='user').length===2,
   'a Run in a Bot Chat takes its message as words and nothing else: any input made of content parts (an image, a file, even text alone) is refused 409 permission_denied before it reaches the chat, while a string, or a list whose content is a string, runs');
 }

 // 2. A file put on the Engine with `file.attach`, on the management socket, once the Bot Chat is resumed there.
 const staged={};
 {
  const socket=await open();
  const resumed=await socket.call('session.resume',{session_id:chat,omit_messages:true,profile:ALPHA});
  const live=resumed.session_id;
  say(`question 2: session.resume of the Bot Chat on the management socket answered a socket session ${live===chat?'with the chat\'s own id':'of its own'} (resumed ${resumed.resumed===chat}, running ${resumed.running})`);
  staged.brief=await socket.call('file.attach',{session_id:live,name:'brief.txt',data_url:dataUrl('text/plain','the brief says hello')});
  staged.again=await socket.call('file.attach',{session_id:live,name:'brief.txt',data_url:dataUrl('text/plain','the second brief says goodbye')});
  staged.picture=await socket.call('file.attach',{session_id:live,name:'picture.png',data_url:dataUrl('image/png',Buffer.from(png,'base64'))});
  staged.image=await socket.call('image.attach_bytes',{session_id:live,content_base64:png,filename:'staged.png'});
  socket.close();
  for(const [name,got] of Object.entries(staged)) say(`question 2: ${name} answered ${JSON.stringify({attached:got.attached,name:got.name,path:got.path,ref_path:got.ref_path,uploaded:got.uploaded})}`);
  const home=`/opt/data/profiles/${ALPHA}`;
  const onDisk=docker('exec',engine.container,'sh','-c',`ls ${home}/attachments ${home}/images 2>&1`).split('\n').join(' | ');
  say(`question 2: on the Engine's disk: ${onDisk}`);
  record('2-where-it-lands',staged.brief.attached===true&&staged.brief.path===`${home}/attachments/brief.txt`&&staged.brief.ref_path===`profiles/${ALPHA}/attachments/brief.txt`
    &&staged.brief.ref_text===`@file:profiles/${ALPHA}/attachments/brief.txt`&&staged.again.ref_path===`profiles/${ALPHA}/attachments/brief-2.txt`
    &&resumed.resumed===chat&&resumed.running===false,
   'a file put on a resumed Bot Chat with file.attach lands in the profile\'s own attachments folder, not in a folder of the session, and is named by a path to read from the Engine\'s home, `@file:profiles/<profile>/attachments/<name>`; a second file of the same name is numbered, never written over the first');
 }

 // 3. A Run whose words open with that `@file:` line: the Engine expands it for the turn.
 {
  const tag=mark();
  const got=await run(`${staged.brief.ref_text}\n\nMessage from Mona: what does the file say ${tag}?\nREPLY got it ${tag}`);
  const user=(await messages(ALPHA,chat)).filter(row=>row.role==='user').at(-1);
  const row=text(user);
  say(`question 3: the Run ended ${got.done?.status??`refused ${got.refused?.status}`} with the socket closed; the stored message: ${JSON.stringify(row.slice(0,400))}`);
  const modelSaw=await modelHolds('the brief says hello');
  say(`question 3: the model's call held the file's words: ${modelSaw} of its kept requests`);
  const second=await modelHolds('the second brief says goodbye');
  say(`question 3: the second file of the same name was not read: ${second} of its kept requests`);
  const picture=await run(`${staged.picture.ref_text}\n\nMessage from Mona: look at it ${tag}.\nREPLY seen ${tag}`);
  const note=text((await messages(ALPHA,chat)).filter(one=>one.role==='user').at(-1));
  say(`question 3: an image named by an @file: line: the Run ended ${picture.done?.status}; the stored message: ${JSON.stringify(note.slice(note.indexOf('--- Attached Context ---')).slice(0,330))}`);
  record('3-the-reference',got.done?.status==='completed'&&row.startsWith(staged.brief.ref_text)&&row.includes('--- Attached Context ---')&&row.includes('the brief says hello')&&modelSaw>=1&&second===0
    &&picture.done?.status==='completed'&&note.includes('binary file, not inlined as text')&&note.includes(`~/.hermes/attachments/picture.png`),
   'a Run in a Bot Chat whose words open with the `@file:` line takes the file: the Engine reads it from its own disk, the model\'s call holds a text file\'s words and the stored message keeps the line and the words after it under "--- Attached Context ---", also with the socket that put the file there already closed; an image or another binary file is named with where it is on disk, "binary file, not inlined as text", on the Engine\'s disk (an Agent\'s read of it is not measured)');
 }

 // 4. An image staged for the next message of a socket session is not taken by a Run.
 {
  const tag=mark();
  const got=await run(`Message from Mona: after the staged image ${tag}.\nREPLY seen ${tag}`);
  const noted=await modelHolds('staged.png')+await modelHolds('upload_');
  const user=text((await messages(ALPHA,chat)).filter(one=>one.role==='user').at(-1));
  say(`question 4: image.attach_bytes answered ${JSON.stringify({attached:staged.image.attached,path:staged.image.path,text:staged.image.text})}; the next Run ended ${got.done?.status}; its model call held a note of the image in ${noted} kept requests; the stored message: ${JSON.stringify(first(user))}`);
  record('4-staged-image',staged.image.attached===true&&got.done?.status==='completed'&&noted===0&&!user.includes('@image:'),
   'an image staged with image.attach_bytes waits for the next prompt.submit of that socket session, and a Run in the Bot Chat does not take it: the model\'s call holds no note of it and the stored message names none');
 }

 say('');
 say('VERDICT a file in a Bot Chat Run\'s input: no — the door takes words only; a Run whose input is made of content parts is refused 409 permission_denied, an image part included.');
 say('VERDICT a file with the message: yes, by reference — put the file on the Engine with file.attach on a socket that resumed the Bot Chat (it lands in the profile\'s attachments folder, a repeated name numbered), then open the Run\'s words with its `@file:` line; the Engine expands it for the turn and the chat keeps the line.');
 say('VERDICT an image: the same way, as a file — it is named with its place on the Engine\'s disk (an Agent\'s read of it is not measured), and is not shown to the model as a picture; image.attach_bytes is for a socket session\'s next prompt, and a Run does not take it.');
 const wrong=Object.entries(answers).filter(([,ok])=>!ok).map(([question])=>question);
 if(wrong.length) { console.error(`PROBE FAILED: the Engine no longer answers as recorded: ${wrong.join(', ')}`); process.exit(1); }
});
