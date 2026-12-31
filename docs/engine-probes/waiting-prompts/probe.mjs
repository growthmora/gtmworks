// The probe of #5081 (run.sh beside it, docs/engine-probes/waiting-prompts.md): a question and a Permission request of an Agent's
// Team chat are told to gtmworks's plugin with nobody's page open, each with the delivery its message's Run names, and are gone
// once answered or stopped. The messages are sent, answered and stopped as gtmworks does it. It exits non-zero when an answer is
// not as recorded.
import {randomUUID} from 'node:crypto';
import {docker,engine,main,fail,makeProfile,sleep} from '../engine-stack/engine.mjs';
import {openBotChat,readWaiting,sendBotChat} from '../../../lib/engine/bot-chat.mjs';
import {readRun} from '../../../lib/engine/runs.mjs';
import {turnEvents} from '../../../lib/engine/turns.mjs';
import {answerTeamChatPrompt,forgetWatches,teamChatKey,watchTeamChat} from '../../../lib/engine/turns/watch.mjs';
import {stopTeamChatTurn} from '../../../lib/engine/turns/team-stop.mjs';

const P=`ag-${randomUUID().replaceAll('-','')}`, agent=randomUUID(), company=randomUUID();
const conn={address:engine.run,managementAddress:engine.manage,profile:P,key:engine.key};
const asking=question=>`CALL clarify ${JSON.stringify({questions:[{question,choices:['One','Two']}]})}`;
let bad=0;
const answer=(id,got,want)=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`); };
const until=async(what,find,seconds=30)=>{ for(const end=Date.now()+seconds*1000;;await sleep(100)) { const got=await find(); if(got) return got; if(Date.now()>end) fail(what,'nothing in time'); } };

await main(async()=>{
 console.log(`engine ${engine.image}`);
 await makeProfile(P);
 docker('exec','-u','10000',engine.container,'sh','-c','mkdir -p /tmp/sandbox/one /tmp/sandbox/two');
 const {session}=await openBotChat(conn,{name:'Lead'});
 // The gateway serves a profile a moment after it is made, so a send it did not take is sent again under its own key.
 const send=async words=>{ const turn={session,input:`Message from Mona: ${randomUUID()}\n${words}`,idempotencyKey:`team-chat:${randomUUID()}`}; return until('the send to be taken',async()=>{ const run=await sendBotChat(conn,turn); return typeof run==='string'?run:null; }); };
 const read=run=>readRun({...conn,run});
 const waiting=()=>readWaiting(conn);
 const asks=()=>until('a prompt',async()=>{ const got=await waiting(); return got?.length?got:null; });
 answer('W1 nothing asked yet',await waiting(),[]);

 // Nobody has the chat open: the Engine asks no question then, and waits for a Permission request all the same.
 const alone=await send(`${asking('Which plan?')}\nREPLY went on`);
 await until('its end',async()=>(await read(alone)).status==='completed');
 answer('W2 a question with nobody on the chat is not asked, and the Turn goes on',await waiting(),[]);
 const first=await send(`CALL terminal ${JSON.stringify({command:'rm -rf /tmp/sandbox/one'})}\nREPLY cleaned`);
 const [permission,...more]=await asks();
 // A second message, which waits behind the first one's Turn, changes nothing of whom the request waits for.
 const second=await send(`${asking('Which plan?')}\nREPLY noted`);
 await sleep(1000);
 answer('W3 a Permission request with nobody on it names its own message, one queued behind it too',[more.length,permission.delivery===(await read(first)).delivery,(await waiting()).map(one=>one.prompt===permission.prompt)],[0,true,[true]]);
 answer('W3 the Run\'s own record names no prompt',Object.keys(await read(first)).filter(field=>field==='question'||field==='permission'),[]);

 // Answered from a page, as gtmworks answers.
 const watch=watchTeamChat(conn,{agent,company});
 const shown=prompt=>until('the page to show it',()=>turnEvents(teamChatKey(agent),0).some(event=>event.kind==='asking'&&event.ask.id===prompt));
 await shown(permission.prompt);
 answer('W4 the request answered',(await answerTeamChatPrompt(agent,{prompt:permission.prompt,choice:'once',by:async()=>'Omar'},conn)).state,'answered');
 const question=await until('the second message to ask',async()=>(await waiting())?.find(one=>one.prompt!==permission.prompt));
 answer('W5 a question of the message behind it, with a page on the chat',[(await waiting()).length,question.delivery===(await read(second)).delivery],[1,true]);
 await shown(question.prompt);
 answer('W6 the question answered',(await answerTeamChatPrompt(agent,{prompt:question.prompt,answer:'Two',by:async()=>'Omar'},conn)).state,'answered');
 await until('its end',async()=>(await read(second)).status==='completed');
 answer('W6 nothing waits after',await waiting(),[]);

 const third=await send(`${asking('Which city?')}\nREPLY never`);
 const [last]=await asks(); await shown(last.prompt);
 answer('W7 a Turn stopped at its question',(await stopTeamChatTurn(agent,conn)).state,'stopped');
 await until('its end',async()=>!['running','unreachable'].includes((await read(third)).status));
 await until('it to be gone',async()=>(await waiting())?.length===0);
 answer('W7 its Run ends as stopped, and nothing waits',[(await read(third)).status,await waiting()],['cancelled',[]]);
 const fourth=await send('DELAY 6\nREPLY too late');
 await until('it to run',async()=>(await read(fourth)).status==='running');
 let stopped; await until('the stop to find the Turn',async()=>{ stopped=(await stopTeamChatTurn(agent,conn)).state; return stopped!=='none'; });
 answer('W8 a Turn stopped as it works on its reply',stopped,'stopped');
 await until('its end',async()=>!['running','unreachable'].includes((await read(fourth)).status));
 answer('W8 its Run ends as stopped too',(await read(fourth)).status,'cancelled');
 watch.leave(); forgetWatches();
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
});
