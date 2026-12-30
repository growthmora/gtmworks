// One Engine's part of the probe of a summary that grows at each compaction (growing.sh beside it): one private Conversation, on a
// clock sixty times faster, until six of its Turns waited for a compaction. What each waited goes to the file named, for growing-compare.mjs.
import {randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {main,fail,must,manage,makeProfile,sleep,docker,engine} from '../engine-stack/engine.mjs';
import {forgetTurns,openTurns,sendTurn,turnEvents} from '../../../lib/engine/turns.mjs';

const [,,name,out]=process.argv;
const MAIN=`co-${'1'.repeat(32)}`, WAITS=6, MOST_TURNS=120;
const conn={address:engine.run,managementAddress:engine.manage,profile:MAIN,key:engine.key};
// A Turn brings about 35,000 tokens, in its own text and in three results of a tool, so it crosses the band a summary is prepared in at once,
// as the measured Agent did.
const FILLER='words '.repeat(10000), CALLS=3, LINES=4000;

await main(async()=>{
 await makeProfile(MAIN);
 // The measured Agent's window and trigger: 272,000 tokens, and 85% of them (231,200).
 await must('set the window and the trigger',manage(`/api/config?profile=${MAIN}`,{method:'PUT',body:{config:{compression:{threshold:0.85},
  model:{provider:'custom',default:'fake-model',base_url:'http://fake-model:8080/v1',api_key:'fake-model-key',context_length:272000}}}}));
 const conversation=randomUUID();
 const opened=await openTurns(conn,{conversation,session:null}); if(opened.state!=='open') fail('open the session',JSON.stringify(opened));
 // Each try at a compaction, from the Engine's own telemetry, with when it ended.
 const attempts=()=>{
  const lines=docker('exec',engine.container,'sh','-c',`grep -h 'context compression attempt telemetry: ' /opt/data/profiles/${MAIN}/logs/agent.log /opt/data/logs/agent.log 2>/dev/null || true`).split('\n').filter(Boolean);
  return [...new Set(lines)].map(line=>({ended:Date.parse(`${line.slice(0,10)}T${line.slice(11,19)}.${line.slice(20,23)}Z`),...JSON.parse(line.split('context compression attempt telemetry: ')[1])}))
   .filter((one,at,all)=>one.session_id===opened.session&&all.findIndex(other=>other.attempt_id===one.attempt_id)===at).toSorted((a,b)=>a.ended-b.ended);
 };
 const waits=[];
 let turn=0, seen=0;
 for(;waits.length<WAITS;turn++) {
  if(turn===MOST_TURNS) fail(`${WAITS} Turns that wait for a compaction`,`${waits.length} in ${turn} Turns`);
  const calls=Array.from({length:CALLS},(_,i)=>{ const first=10000+(turn*CALLS+i)*50; return `CALL terminal ${JSON.stringify({command:`sleep 0.2; seq ${first} ${first+LINES-1}`})}`; });
  const sent=await sendTurn({conversation,text:[`question ${turn} ${FILLER}`,...calls,`REPLY answer ${turn}`].join('\n')}); if(!['started','queued'].includes(sent.state)) fail('send',JSON.stringify(sent));
  for(const by=Date.now()+120000;!turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===sent.turn);await sleep(25)) if(Date.now()>by) fail(`the end of Turn ${turn}`,'never came');
  const all=attempts(), now=all.slice(seen); seen=all.length;
  if(now.length) waits.push({turn,tries:now.map(one=>({took:one.total_duration_ms,wrote:one.summary_generation_ms??null,status:one.commit_status,failure:one.failure_class,prepared:one.prepared_summary===true}))});
 }
 forgetTurns();
 writeFileSync(out,JSON.stringify({name,turns:turn,waits}));
});
