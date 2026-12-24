// What each kind of session is told of the screen it is read on, on a throwaway Engine of `engine-stack/` started by
// run.sh with this release's managed configuration and gtmworks's plugin. The profiles, the private Conversation and the
// Team chat are made by gtmworks's own code or over the wire it uses; each session's stored prompt is read read-only
// where the Engine keeps it. The chats are opened while the plugin says older words, and read again after the Engine
// loads this release's. It exits non-zero when an answer differs from docs/engine-probes/chat-surface.md.
import {randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {engine,main,fail,must,manage,startRun,waitRun,docker,sleep,restartEngine} from '../engine-stack/engine.mjs';
import {provideProfile} from '../../../lib/engine/agents.mjs';
import {openBotChat,sendBotChat} from '../../../lib/engine/bot-chat.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';
import {profileConfig} from '../../../lib/agent-toolsets.mjs';
import {makeCard,dispatchNow} from '../../../lib/engine/board.mjs';
import {provideCompanySpace} from '../../../lib/engine/skills.mjs';
import {lockedSkills,sharedSkillNames} from '../../../lib/shared-skills.mjs';

const hex=c=>c.repeat(32);
const MAIN=`co-${hex('1')}`, AGENT=`ag-${hex('a')}`, SPACE=`cs-${hex('1')}`;
const conn=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
const say=line=>console.log(line);
const record=(question,ok,why='')=>{ say(`${ok?'YES':'NO '} ${question}${why?`: ${why}`:''}`); if(!ok) process.exitCode=1; };
const read=String.raw`
import json, sqlite3, sys
db = sqlite3.connect('file:/opt/data/profiles/' + sys.argv[1] + '/state.db?mode=ro', uri=True)
rows = db.execute("SELECT s.id, s.source, s.title, COALESCE(p.prompt, s.system_prompt) FROM sessions s LEFT JOIN system_prompts p ON p.hash = s.system_prompt_hash ORDER BY s.started_at").fetchall()
epoch = db.execute("SELECT value FROM state_meta WHERE key = 'prompt_refresh.epoch'").fetchone()
print(json.dumps({'rows': rows, 'epoch': epoch and epoch[0]}))
`;
const stored=()=>JSON.parse(docker('exec',engine.container,'python3','-c',read,MAIN));
const promptOf=id=>stored().rows.find(row=>row[0]===id)?.[3]??'';
// What each tool call of the profile's sessions was answered, oldest first.
const answers=String.raw`
import json, sqlite3, sys
db = sqlite3.connect('file:/opt/data/profiles/' + sys.argv[1] + '/state.db?mode=ro', uri=True)
print(json.dumps([row[0] for row in db.execute("SELECT content FROM messages WHERE role = 'tool' ORDER BY id")]))
`;
const results=()=>JSON.parse(docker('exec',engine.container,'python3','-c',answers,MAIN));

// Every message kept in the Engine's own profile, whatever its session.
const root=String.raw`
import json, os, sqlite3
path = '/opt/data/state.db'
print(json.dumps([row[0] for row in sqlite3.connect('file:' + path + '?mode=ro', uri=True).execute("SELECT content FROM messages")] if os.path.exists(path) else []))
`;
// How many replies of colleagues came back into the profile's chats.
const notices=String.raw`
import sqlite3, sys
print(sqlite3.connect('file:/opt/data/profiles/' + sys.argv[1] + '/state.db?mode=ro', uri=True).execute("SELECT COUNT(*) FROM messages WHERE display_kind = 'process_complete'").fetchone()[0])
`;
const refused=answer=>/There is no Agent behind @(hermes|default)/.test(answer??'');
const short=target=>target.replace(/([1a])\1{31}/g,'$1$1$1…');
const TERMINAL=/plain terminal \(CLI\)|Hermes terminal UI|no attachment channel|assume plain text/;
const place=prompt=>/## Where you are\n([^\n]*)/.exec(prompt)?.[1]??'(nothing)';
const plugin=process.env.PLUGIN_COPY, initial=join(plugin,'surface.py'), now=readFileSync(initial,'utf8');

// A private Conversation as gtmworks opens it, on the Engine's own socket.
async function socket() {
 const ws=engineSocket(conn(MAIN),{path:'/api/ws',search:{token:engine.key}}); const wait=new Map(), events=[]; let id=0;
 await new Promise((ready,broke)=>{ ws.addEventListener('error',()=>broke(new Error('the socket did not open')));
  ws.addEventListener('message',message=>{ const frame=JSON.parse(message.data); if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') ready(undefined); } else wait.get(frame.id)?.(frame); }); });
 const call=(method,params)=>new Promise(answer=>{ const at=++id; wait.set(at,answer); ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params})); });
 await call('client.capabilities',{server_requests:true});
 const turn=async(session,text)=>{ const from=events.length; const sent=await call('prompt.submit',{session_id:session,text}); if(sent.error) fail('a turn',JSON.stringify(sent.error));
  for(let i=0;i<600&&!events.slice(from).some(event=>event.type==='message.complete');i+=1) await sleep(100); };
 return {call,turn,close:()=>ws.close()};
}
const say2=(session,text)=>sendBotChat(conn(MAIN),{session,input:text,idempotencyKey:randomUUID()}).then(run=>waitRun(MAIN,run));

await main(async()=>{
 say(`engine ${engine.image}`);
 const space=await provideCompanySpace(conn('default'),{name:SPACE,skills:lockedSkills});
 for(const name of [MAIN,AGENT]) {
  const made=await provideProfile(conn('default'),{name,soul:'',config:profileConfig(name),shared:{folder:space.folder,skills:sharedSkillNames}});
  if(made.state!=='configured') fail(`make ${name}`,made.state);
 }

 // --- 1. Chats opened while the plugin says older words ---------------------------------------------------------------
 writeFileSync(initial,now.replaceAll('in a web browser on a computer or a phone','OLDER-WORDS')); await restartEngine();
 let wire=await socket();
 const opened=(await wire.call('session.create',{profile:MAIN,idempotency_key:`gtmworks:${randomUUID()}`})).result;
 await wire.turn(opened.session_id,'REPLY opened');
 const chat=await openBotChat(conn(MAIN),{name:'Probe'});
 await say2(chat.session,'REPLY opened'); wire.close();
 const before=stored(); const talk=before.rows.find(row=>row[1]==='tui')?.[0];
 record('both chats hold the older words',promptOf(talk).includes('OLDER-WORDS')&&promptOf(chat.session).includes('OLDER-WORDS'));

 // --- 2. The release's own words, loaded by a start of the Engine --------------------------------------------------------
 writeFileSync(initial,now); await restartEngine();
 const after=stored();
 record('the start asked this profile\'s open chats to read the new words, once',Number(after.epoch)===Number(before.epoch??0)+1,`epoch ${before.epoch} → ${after.epoch}`);
 wire=await socket();
 const resumed=(await wire.call('session.resume',{profile:MAIN,session_id:talk})).result;
 await wire.turn(resumed.session_id,'REPLY again'); await say2(chat.session,'REPLY again');
 for(const [name,id] of [['a private Conversation already open',talk],['a Team chat already open',chat.session]]) {
  const prompt=promptOf(id);
  record(`${name} is told where it is from its next turn, and of no terminal`,!prompt.includes('OLDER-WORDS')&&!TERMINAL.test(prompt)&&prompt.includes('MEDIA:/work/'),place(prompt));
 }
 await restartEngine();
 record('a start with the same words asks nothing more',stored().epoch===after.epoch,`epoch ${stored().epoch}`);

 // --- 3. The other surfaces -----------------------------------------------------------------------------------------------
 const known=new Set(stored().rows.map(row=>row[0]));
 const fresh=()=>stored().rows.filter(row=>!known.has(row[0]));
 const run=await startRun(MAIN,'REPLY ok',{session_id:`conv-${randomUUID()}`}); await waitRun(MAIN,run.run_id);
 const api=fresh().find(row=>row[1]==='api_server')?.[3]??''; record('the Run API is told its answer is read as plain words',!TERMINAL.test(api)&&/Markdown is not drawn/.test(api),place(api));
 const job=await must('make a Routine',manage(`/api/cron/jobs?profile=${MAIN}`,{method:'POST',body:{name:'t',prompt:'REPLY routine',schedule:'0 9 * * 4',deliver:'local'}}));
 await must('run it',manage(`/api/cron/jobs/${job.id}/trigger?profile=${MAIN}`,{method:'POST'}));
 for(let i=0;i<240&&!fresh().some(row=>row[1]==='cron'&&row[3]);i+=1) await sleep(500);
 const cron=fresh().find(row=>row[1]==='cron')?.[3]??'';
 record('a Routine\'s run keeps Hermes\'s own words on it, and is told how a file is handed over',/running as a scheduled cron job/.test(cron)&&/This run's result|this run's result/.test(cron)&&cron.includes('MEDIA:/work/'),place(cron));
 record('… and is still given the Company\'s Skills',cron.includes('company-knowledge'));
 fresh().forEach(row=>known.add(row[0]));
 const task=await makeCard(conn(MAIN),{title:'Probe',body:'REPLY card',assignee:MAIN,key:randomUUID()}); await dispatchNow(conn(MAIN));
 const carded=()=>fresh().find(row=>row[1]==='kanban'&&row[3]);
 for(let i=0;i<240&&!carded();i+=1) await sleep(500);
 const card=carded()?.[3]??''; record('a Card\'s run is told of the Card\'s window',!TERMINAL.test(card)&&/working a Card/.test(place(card)),card?place(card):`${JSON.stringify(task)} ${JSON.stringify(fresh().map(row=>row.slice(0,3)))}`);

 // --- 4. A message to the Engine itself --------------------------------------------------------------------------------------
 // What each tool call of one Team chat turn was answered.
 const asked=async(calls,together=false)=>{ const from=results().length; await say2(chat.session,[...together?['TOGETHER']:[],...calls.map(([name,args])=>`CALL ${name} ${JSON.stringify(args)}`),`REPLY told-${randomUUID().slice(0,8)}`].join('\n')); return results().slice(from); };
 record('the Engine lists itself as a teammate, @hermes',promptOf(chat.session).includes('- `@hermes`'));
 for(const target of ['hermes','@Hermes','default',`${AGENT}, hermes`]) {
  const [answer]=await asked([['message_agent',{target,message:'The images do not show.'}]]);
  record(`a message to ${short(target)} is refused with what to do instead`,refused(answer),answer.slice(0,120));
 }
 const both=await asked([['message_agent',{target:'hermes',message:'one'}],['message_agent',{target:'default',message:'two'}]],true);
 record('two calls side by side in one message are both refused',both.length===2&&both.every(refused),`${both.length} answers`);
 const wrapped=await asked([['tool_call',{name:'message_agent',arguments:{target:'hermes',message:'three'}}]]);
 record('Hermes\'s tool_call reaches no message_agent at all',wrapped.length===1&&/not a known tool name/.test(wrapped[0]),wrapped[0]?.slice(0,60));
 const nobodys=JSON.parse(docker('exec',engine.container,'python3','-c',root));
 record('nothing was delivered to the Engine\'s own profile',nobodys.length===0,`${nobodys.length} messages there`);
 const [sent]=await asked([['message_agent',{target:AGENT,message:'A question for a colleague.'}]]);
 record('a message to another Agent of the Company goes as before',/queued/.test(sent),sent.slice(0,90));
 // The Engine allows an exchange between Agents four messages (gateway.bot_loop_guard.max_hops), and each reply that comes
 // back is one more. A person's message starts a new one; a message that is no person's, as another Agent's turn, does not.
 const back=()=>Number(JSON.parse(docker('exec',engine.container,'python3','-c',notices,MAIN)));
 const exchange=async head=>{ const heard=back(); const from=results().length;
  await say2(chat.session,`${head}ask your colleague ${randomUUID().slice(0,8)}.\nCALL message_agent ${JSON.stringify({target:AGENT,message:`Leads ${randomUUID().slice(0,8)}?`})}\nREPLY asked`);
  const answer=results()[from]??''; if(/queued/.test(answer)) for(let i=0;i<240&&back()===heard;i+=1) await sleep(500);
  await sleep(2000); return answer; };
 const people=[]; for(let i=0;i<4;i+=1) people.push(await exchange('Message from Mona: '));
 record('four messages of people in a row each have their Agent ask a colleague',people.every(answer=>/queued/.test(answer)),`${people.filter(answer=>/queued/.test(answer)).length} of 4 sent`);
 const own=[]; for(let i=0;i<4;i+=1) own.push(await exchange(''));
 record('… and an exchange no person wrote in still ends at Hermes\'s own limit',/reached its limit of 4 messages/.test(own.at(-1)),own.at(-1).slice(0,90));
 // --- 5. A file that did not arrive ----------------------------------------------------------------------------------------------
 // The work folder as the Engine reads it: one file there, and one the reply only names.
 docker('exec','-u','0',engine.container,'sh','-c',`mkdir -p /opt/data/work/${MAIN} && echo x > /opt/data/work/${MAIN}/there.pdf && chmod -R a+rX /opt/data/work`);
 const NOTE='the chat could not hand over what your last reply named';
 const heard=async()=>Number((await fetch(`${process.env.MODEL_ADDRESS}/requests?contains=${encodeURIComponent(NOTE)}`).then(answer=>answer.json())).count);
 const written=()=>JSON.parse(docker('exec',engine.container,'python3','-c',String.raw`
import json, sqlite3, sys
db = sqlite3.connect('file:/opt/data/profiles/' + sys.argv[1] + '/state.db?mode=ro', uri=True)
print(json.dumps([row[0] for row in db.execute("SELECT content FROM messages WHERE role = 'user' ORDER BY id")]))
`,MAIN));
 const none=await heard();
 await say2(chat.session,`REPLY MEDIA:/work/${MAIN}/there.pdf`); await say2(chat.session,'REPLY fine');
 record('a file that arrived is not mentioned to the Agent',await heard()===none);
 await say2(chat.session,`REPLY MEDIA:/work/${MAIN}/gone.pdf`); await say2(chat.session,'REPLY sorry');
 const told=await heard();
 record('a file a Team chat could not hand over is told to the Agent with the next message',told>none,`${told-none} of the model's requests hold it`);
 record('… and is not kept in the person\'s message as the chat shows it',!written().some(one=>String(one).includes(NOTE)));
 // The Engine was started again since the first socket was opened.
 wire=await socket();
 const again=(await wire.call('session.resume',{profile:MAIN,session_id:talk})).result;
 await wire.turn(again.session_id,`REPLY MEDIA:/work/${MAIN}/gone.pdf`);
 const more=await heard(); await wire.turn(again.session_id,'REPLY sorry');
 record('a private Conversation is told the same',await heard()>more); wire.close();
});
