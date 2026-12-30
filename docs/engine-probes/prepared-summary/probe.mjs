// One Engine's half of the probe of a summary written before it is needed (run.sh beside it): two private Conversations whose
// Turn crosses the compaction trigger, one with slow calls (the summary is done before the trigger) and one with quick calls (the
// compaction comes while it is still being written). What each did, and the rows it left, go to the file named, for compare.mjs.
import {randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {engine,main,fail,must,manage,makeProfile,sleep,docker} from '../engine-stack/engine.mjs';
import {forgetTurns,openTurns,sendTurn,turnEvents} from '../../../lib/engine/turns.mjs';
import {pagePath} from '../../../lib/engine/sessions.mjs';

const [,,mode,out]=process.argv;
const MAIN=`co-${'1'.repeat(32)}`;
const conn={address:engine.run,managementAddress:engine.manage,profile:MAIN,key:engine.key};
// The questions before the working Turn bring the Conversation near the trigger, and are many and short: the Engine takes no summary
// larger than the messages it stands for. It starts one 12% under the trigger, which is at least four of the slow calls.
const TRIGGER=80000, FILLER='words '.repeat(2000);
const inEngine=code=>docker('exec','-u','10000','-w','/opt/hermes','-e',`HERMES_HOME=/opt/data/profiles/${MAIN}`,engine.container,'/opt/hermes/.venv/bin/python','-c',code);
const model=async path=>(await fetch(`${process.env.MODEL_ADDRESS}${path}`)).json();

await main(async()=>{
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(have.profiles??have).some(row=>row.name===MAIN)) {
  await makeProfile(MAIN);
  await must('set the trigger',manage(`/api/config?profile=${MAIN}`,{method:'PUT',body:{config:{compression:{threshold_tokens:TRIGGER}}}}));
 }
 // What the Engine makes of the managed limit: the wait for a summary, and the summary call's own total limit, which must not be shorter.
 const [wait,call]=JSON.parse(inEngine(`
import json
from agent.conversation_compression_deadline import resolve_context_compression_timeouts
from agent.auxiliary_client import _aux_stream_total_ceiling, _effective_aux_timeout
print(json.dumps([resolve_context_compression_timeouts()[1], _aux_stream_total_ceiling(_effective_aux_timeout('compression', None))]))`).split('\n').at(-1));

 const talk=async(name,{before,calls,slowFrom=calls})=>{
  const conversation=randomUUID();
  const opened=await openTurns(conn,{conversation,session:null}); if(opened.state!=='open') fail('open the session',JSON.stringify(opened));
  const {session}=opened;
  const send=async text=>{
   const sent=await sendTurn({conversation,text}); if(!['started','queued'].includes(sent.state)) fail('send',JSON.stringify(sent));
   for(const by=Date.now()+120000;!turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===sent.turn);await sleep(100)) if(Date.now()>by) fail(`${name}: the Turn's end`,'never came');
  };
  const read=()=>manage(pagePath(conn,session,0,200),{key:engine.key});
  for(let i=1;i<=before;i++) await send(`${name} question ${i}. ${FILLER}\nREPLY ${name} answer ${i}`);
  const worked=Date.now();
  // A command prints its lines once: the fake model answers a request written again after a compaction from its first call.
  const command=i=>`if mkdir /tmp/${conversation}-${i}; then ${i>=slowFrom?`sleep 0.9; seq ${i+1}0000 ${i+1}0450`:`seq ${i+1}0000 ${i+1}1900`}; fi`;
  const working=send([`${name} work`,...Array.from({length:calls},(_,i)=>`CALL terminal ${JSON.stringify({command:command(i)})}`),`REPLY ${name} done`].join('\n'));
  // The request as it was first kept, before any compaction: its uid is what a carrier that restates it must name.
  // The Engine answers 404 until it has written the session's first row.
  let request; for(const by=Date.now()+20000;!request&&Date.now()<by;await sleep(100)) request=(await read()).json?.messages?.find(row=>row.role==='user'&&String(row.content).startsWith(`${name} work`))?.message_uid;
  await working;
  // The Agent's own requests to the model in the working Turn offer tools; a summary's offers none.
  const {timings}=await model(`/timings?contains=${encodeURIComponent(name)}`);
  const asked=timings.filter(one=>one.tools&&one.at>=worked).map(one=>one.at);
  return {name,session,request,calls:asked,rows:(await must('read the session',read())).messages};
 };
 const chats=await Promise.all([
  // Its first message starts one long Turn, so the compaction finds the request before what it summarises and writes it again.
  talk('slow',{before:0,calls:34,slowFrom:14}),
  talk('quick',{before:18,calls:5}),
 ]);
 forgetTurns();
 const log=docker('exec',engine.container,'sh','-c',`cat /opt/data/profiles/${MAIN}/logs/agent.log /opt/data/logs/agent.log 2>/dev/null || true`).split('\n');
 const attempts=log.flatMap(line=>{ const said=line.split('context compression attempt telemetry: ')[1]; return said?[JSON.parse(said)]:[]; });
 for(const chat of chats) {
  chat.attempts=attempts.filter((one,at,list)=>one.session_id===chat.session&&list.findIndex(other=>other.attempt_id===one.attempt_id)===at);
  chat.passes=log.filter((line,at,list)=>line.includes(`session=${chat.session}`)&&line.includes('prepared compaction: ')&&list.indexOf(line)===at)
   .map(line=>({at:Date.parse(`${line.slice(0,10)}T${line.slice(11,19)}.${line.slice(20,23)}Z`),what:line.split('prepared compaction: ')[1].split(' session=')[0]}));
 }
 writeFileSync(out,JSON.stringify({mode,limits:{wait,call},chats}));
 console.log(`${mode}: ${engine.image}`);
});
