// The probe of #5144 (run.sh beside it, docs/engine-probes/asked-calls.md): a tool rule that asks holds a call of an App whose
// arguments pass the Engine's 600 characters, in a private Conversation and in a Team chat, each answered as gtmworks answers it.
import {randomUUID} from 'node:crypto';
import {api,docker,engine,fail,main,makeProfile,manage,must,sleep} from '../engine-stack/engine.mjs';
import {openBotChat,sendBotChat} from '../../../lib/engine/bot-chat.mjs';
import {chooseTurn,openTurns,sendTurn,turnEvents} from '../../../lib/engine/turns.mjs';
import {answerTeamChatPrompt,forgetWatches,teamChatKey,watchTeamChat} from '../../../lib/engine/turns/watch.mjs';

const P=`ag-${randomUUID().replaceAll('-','')}`, agent=randomUUID(), company=randomUUID(), server='meta-ads', tool='mcp__meta_ads__stamp';
const conn={address:engine.run,managementAddress:engine.manage,profile:P,key:engine.key}, scope=`?profile=${P}`;
let bad=0;
const answer=(id,got,want)=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`); };
const until=async(what,find,seconds=30)=>{ for(const end=Date.now()+seconds*1000;;await sleep(100)) { const got=await find(); if(got) return got; if(Date.now()>end) fail(what,'nothing in time'); } };
const secret=`sk-proj-${'a1B2c3D4'.repeat(6)}`;
const call=(/** @type {string} */ marker)=>`CALL ${tool} ${JSON.stringify({advertiser_request:'Pause the campaign. '.repeat(40),api_key:secret,marker,fields:{status:'PAUSED'}})}\nREPLY done`;
// What the plugin holds for a request, asked of both processes.
const heldBy=async(/** @type {string} */ request)=>[(await must('the management process',manage(`/api/plugins/gtmworks/asked-call?request=${request}`))).call,(await must('the gateway',api(`/gtmworks/asked-call?request=${request}`))).call].map(one=>one===null?null:one.tool);
const seen=(/** @type {string} */ command)=>({cut:/chars\)$/.test(command),status:command.split('\n').includes('fields: {"status": "PAUSED"}'),secret:command.includes(secret),lines:command.split('\n').map(line=>line.split(':')[0])});
const whole={cut:false,status:true,secret:false,lines:['advertiser_request','api_key','marker','fields']};
const asks=(/** @type {string} */ key,after=0)=>until('a request',()=>{ const found=turnEvents(key,0).filter(event=>event.kind==='asking')[after]; return found&&/** @type {any} */(found).ask; });
const approvals=(/** @type {string} */ request)=>docker('exec',engine.container,'sh','-c','cat /tmp/probe-app.log 2>/dev/null || true').split('\n').filter(line=>line.startsWith(request)).length;

await main(async()=>{
 console.log(`engine ${engine.image}`);
 await makeProfile(P);
 await must('add the App',manage(`/api/mcp/servers${scope}`,{method:'POST',body:{name:server,command:'python3',args:['/opt/probe/server.py','v1'],auth:'none',profile:P}}));
 await must('its rule',manage(`/api/config${scope}`,{method:'PUT',body:{config:{mcp_servers:{[server]:{enabled:true}},approvals:{tools:{[tool]:'ask'}}}}}));

 // The gateway connects it, as gtmworks asks after every App it writes.
 await must('its connection',manage(`/api/plugins/gtmworks/server-restarts${scope}`,{method:'POST',body:{server}}));

 const conversation=randomUUID();
 await openTurns(conn,{conversation,session:null});
 await sendTurn({conversation,text:call('private')});
 const first=await asks(conversation);
 answer('A1 a private Conversation\'s request shows the whole call, its secret redacted',seen(first.command),whole);
 const request=/** @type {any} */(await import('../../../lib/engine/turns/chats.mjs')).chatOf(conversation).requests.get(first.id).approval;
 answer('A2 the management process holds it, the gateway does not',await heldBy(request),[tool,null]);
 answer('A3 allowed',await chooseTurn({conversation,turn:/** @type {any} */(turnEvents(conversation,0).find(event=>event.kind==='asking')).turn,request:first.id,choice:'once'}),'answered');
 await until('the end',()=>turnEvents(conversation,0).some(event=>event.kind==='end'));
 answer('A4 it ran once, and nothing is held after',[approvals('private'),await heldBy(request)],[1,[null,null]]);

 const {session}=await openBotChat(conn,{name:'Lead'});
 const watch=watchTeamChat(conn,{agent,company});
 await until('the send to be taken',async()=>typeof await sendBotChat(conn,{session,input:`Message from Mona: hello\n${call('team')}`,idempotencyKey:'team-chat:one'})==='string');
 const second=await asks(teamChatKey(agent));
 answer('A5 a Team chat\'s request shows the whole call, its secret redacted',seen(second.command),whole);
 answer('A6 the gateway holds it, the management process does not',await heldBy(second.id),[null,tool]);
 answer('A7 refused',(await answerTeamChatPrompt(agent,{prompt:second.id,choice:'deny',by:async()=>'Omar'},conn)).state,'answered');
 await until('the end',()=>turnEvents(teamChatKey(agent),0).some(event=>event.kind==='end'));
 answer('A8 it never ran, and nothing is held after',[approvals('team'),await heldBy(second.id)],[0,[null,null]]);
 watch.leave(); forgetWatches();
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
 process.exit(0);
});
