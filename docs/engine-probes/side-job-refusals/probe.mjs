// The probe of #5481 (run.sh beside it, docs/engine-probes/side-job-refusals.md): a long private Conversation is summed up while
// the model its Agent's profile chooses for that is refused. The Engine says the summing up on the Conversation's events and
// hands it to another model, and gtmworks's plugin keeps the refusal until the choice works or changes. Everything is sent and
// read as gtmworks does it. It exits non-zero when an answer is not as recorded.
import {randomUUID} from 'node:crypto';
import {docker,engine,fail,main,makeProfile,manage,must,sleep} from '../engine-stack/engine.mjs';
import {openTurns,sendTurn,turnEvents,forgetTurns} from '../../../lib/engine/turns.mjs';
import {readSideJobRefusals} from '../../../lib/engine/models.mjs';

const P=`ag-${randomUUID().replaceAll('-','')}`;
const conn={address:engine.run,managementAddress:engine.manage,profile:P,key:engine.key};
let bad=0;
const answer=(id,got,want)=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`); };
const choose=(provider,model)=>must('choose the model',manage(`/api/config?profile=${P}`,{method:'PUT',body:{config:{auxiliary:{compression:{provider,model}}}}}));
// The refused choices, once they are the ones wanted or 20 seconds passed: a summary may be written beside the Turn.
const refused=async want=>{ for(const by=Date.now()+20000;;await sleep(200)) { const got=await readSideJobRefusals(conn); if(JSON.stringify(got.refusals)===JSON.stringify(want)||Date.now()>by) return got.refusals??got.state; } };
const instead={compression:'fake-model'};
const filler='words '.repeat(2000);

// A Conversation of many short messages, so that when it crosses the trigger there is enough before the newest ones to sum up:
// what its page was told of the summing up, in order, and whether its end was told before the slow reply's first word.
async function summedUp(name) {
 const conversation=randomUUID();
 const opened=await openTurns(conn,{conversation,session:null}); if(opened.state!=='open') fail('open the session',JSON.stringify(opened));
 for(let i=1;i<=40;i++) {
  const sent=await sendTurn({conversation,text:`${name} question ${i}. ${filler}\nDELAY 1\nREPLY ${name} answer ${i}`});
  if(!['started','queued'].includes(sent.state)) fail('send',JSON.stringify(sent));
  const seen=kind=>turnEvents(conversation,0).some(event=>event.turn===sent.turn&&kind(event)); let over=0,word=0;
  for(const by=Date.now()+60000;!seen(event=>event.kind==='end');await sleep(50)) { if(!over&&seen(event=>event.kind==='summing'&&!event.on)) over=Date.now(); if(!word&&seen(event=>event.kind==='delta')) word=Date.now(); if(Date.now()>by) fail(`${name}: the Turn's end`,'never came'); }
  const said=turnEvents(conversation,0).filter(event=>event.kind==='summing').map(event=>event.on);
  if(said.length) return [...said,over>0&&word-over>500];
 }
 return [];
}

await main(async()=>{
 console.log(`engine ${engine.image}`);
 await makeProfile(P);
 docker('exec','-d','-u','10000',engine.container,'python3','/opt/probe/provider.py');
 docker('exec','-u','10000',engine.container,'sh','-c',`printf 'ANTHROPIC_API_KEY=sk-ant-api03-probe-not-a-key\nANTHROPIC_BASE_URL=http://127.0.0.1:9099\n' >> /opt/data/profiles/${P}/.env`);
 await must('set the trigger',manage(`/api/config?profile=${P}`,{method:'PUT',body:{config:{compression:{threshold_tokens:60000}}}}));
 await choose('anthropic','claude-opus-5-6');
 answer('R1 nothing refused yet',await refused({}),{});
 answer('R2 the Conversation is told it is summed up, and when that is done',await summedUp('refused'),[true,false,true]);
 answer('R3 the refused choice, with the model that did the work',await refused(instead),instead);
 await choose('auto','');
 answer('R4 another choice made',await refused({}),{});
 await choose('anthropic','claude-opus-5-6');
 answer('R5 the refused one chosen again',await refused(instead),instead);
 docker('exec','-u','10000',engine.container,'touch','/tmp/provider-works');
 answer('R6 the Provider takes it now: summed up',await summedUp('works'),[true,false,true]);
 answer('R6 and nothing is refused',await refused({}),{});
 forgetTurns();
 if(process.env.PROBE_LOG) console.log(docker('exec',engine.container,'sh','-c',`grep -i "auxiliary\\|compress" /opt/data/profiles/${P}/logs/agent.log | tail -40`));
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
});
