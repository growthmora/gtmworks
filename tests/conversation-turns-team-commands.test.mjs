import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { onTheFakeEngine, until, fake, connection, KEY, PROFILE } from './conversation-turns-helpers.mjs';
import { runTeamChatCommand, watchTeamChat, watchingTeamChat, stopTeamChatTurn, forgetWatches } from '../lib/engine/turns.mjs';
import { watchGrace, watchRetry } from '../lib/engine/turns/watch.mjs';
import { commandWait } from '../lib/engine/turns/team-command.mjs';

// #4476 (ADR 0090): a command or a Skill run on a Team chat through the watch this process holds, over the fake Engine's
// plugin route, which answers as the probe recorded (docs/engine-probes/team-chat-viewer.md, question 6). The route's own
// refusals are tests/plugin-team-watch.test.mjs's; which command a Role runs is tests/engine-commands.test.mjs's.
onTheFakeEngine();
const agent=randomUUID();
const company=randomUUID();
let chat;
const run=(name,arg='',more={})=>runTeamChatCommand(connection,{agent,company,name,arg,...more});
async function start(input) {
 const answer=await fetch(`${fake.address}/p/${PROFILE}/v1/runs`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({input,session_id:chat})});
 assert.equal(answer.status,202);
}
const released=()=>{ for(const each of fake.settings.runs) { fake.settings.releaseWriting(each.id); if(!each.released) fake.settings.release(each.id); } };

test.beforeEach(async()=>{
 forgetWatches();
 watchGrace.ms=30; watchRetry.most=40; commandWait.ms=45000;
 Object.assign(fake.settings,{liveHold:false,livePace:1,writingHold:false,chatRefused:false,ending:'completed',liveSteps:()=>[],questions:()=>[],approvals:()=>[],noTeamCommands:false,teamCallDelay:0,teamCallGate:null});
 fake.settings.botChats.clear(); fake.settings.teamCalls.length=0; fake.settings.chat.ran.length=0; fake.settings.chat.outputs.clear();
 const made=await fetch(`${fake.address}/p/${PROFILE}/api/sessions`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({title:'Bot Chat'})});
 chat=(await made.json()).session.id;
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'});
 fake.settings.skills.set(PROFILE,new Map([['launch-report','---\ndescription: Write the launch report\n---\nWrite the report.']]));
});
test.afterEach(released);
test.after(()=>forgetWatches());

test('a Skill answers the message to send and a command its words, on the Agent\'s own chat, the caller naming neither chat nor method',async()=>{
 const skill=await run('/launch-report','for week 2',{builds:true});
 assert.equal(skill.state,'send');
 assert.match(skill.message,/^\[IMPORTANT: The user has invoked the "launch-report" skill/); assert.match(skill.message,/for week 2$/);
 fake.settings.chat.outputs.set('version','Hermes Agent v1.1.0');
 assert.deepEqual(await run('/version'),{state:'output',output:'Hermes Agent v1.1.0'});
 assert.deepEqual(fake.settings.teamCalls.map(({method,params})=>[method,params]),[['command',{name:'launch-report',arg:'for week 2'}],['command',{name:'version',arg:''}]]);
 assert.deepEqual(fake.settings.chat.ran.map(each=>each.chat),[chat,chat]);
 assert.deepEqual(fake.settings.sessions.get(chat).messages,[],'nothing is sent by running it');
 // With nobody on the chat the watch opened for it is let go a moment after.
 await until(()=>!watchingTeamChat(agent),'the watch to end');
});

test('while the Agent works a Skill still answers and most commands say they wait, and a slow command holds up no Stop',async()=>{
 fake.settings.liveHold=true;
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await start('Message from Mona: hold.');
 await until(async()=>(await run('/plan','the launch',{builds:true})).state==='busy','the Turn to be running');
 assert.equal((await run('/launch-report','',{builds:true})).state,'send');
 assert.equal((await run('/version')).state,'output');
 let open=()=>{}; fake.settings.teamCallGate=new Promise(resolve=>{ open=resolve; });
 const slow=run('/version');
 await until(()=>fake.settings.teamCalls.at(-1)?.params?.name==='version','the command to be asked');
 fake.settings.teamCallGate=null;
 assert.equal((await stopTeamChatTurn(agent,connection)).state,'stopped');
 open(); assert.equal((await slow).state,'output');
 reader.leave();
});

test('what the Engine does not run on a Bot Chat is unfit, and an Engine whose plugin has no such call is older',async()=>{
 assert.deepEqual(await run('/undo'),{state:'unfit'});
 fake.settings.noTeamCommands=true;
 assert.deepEqual(await run('/version'),{state:'older'});
});

test('an answer that never comes: a command may have run, one that only builds its message did nothing, and an Engine away ran nothing',async()=>{
 commandWait.ms=40; fake.settings.teamCallDelay=200;
 assert.deepEqual(await run('/version'),{state:'unknown'});
 assert.deepEqual(await run('/launch-report','',{builds:true}),{state:'unreachable'});
 fake.settings.teamCallDelay=0; commandWait.ms=45000;
 fake.settings.chat.dropOnCommand=true;
 assert.deepEqual(await run('/version'),{state:'unknown'});
 forgetWatches(); fake.settings.chatRefused=true;
 assert.deepEqual(await run('/version'),{state:'unreachable'});
});
