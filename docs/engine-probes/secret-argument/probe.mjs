// The probe of #5331 (run.sh beside it, docs/engine-probes/secret-argument.md): a chat of the main Agent has a plugin's tool send a
// value to an App over HTTP, and everything the Engine keeps or prints is then searched for that value.
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {docker,engine,fail,main,makeProfile,manage,must,restartEngine,sleep} from '../engine-stack/engine.mjs';
import {forgetTurns,openTurns,sendTurn,turnEvents} from '../../../lib/engine/turns.mjs';

const MAIN=`co-${'3'.repeat(32)}`, conn={address:engine.run,managementAddress:engine.manage,profile:MAIN,key:engine.key};
let bad=0;
const answer=(id,got,want)=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`); };
const inEngine=(...command)=>{ try { return execFileSync('docker',['exec',engine.container,...command],{encoding:'utf8',maxBuffer:1e8}).trim(); } catch(error) { return String(error.stdout??'').trim(); } };
const until=async(what,test,most=180000)=>{ for(const by=Date.now()+most;;) { const got=await test(); if(got) return got; if(Date.now()>by) fail(what,'never came'); await sleep(500); } };
const serve=()=>docker('exec','-d',engine.container,'python3','/opt/probe/server.py');

/** One chat in which the tool is called once in each of `ways`; what the tool answered each. */
async function chat(ways,tag) {
 const conversation=randomUUID(), opened=await openTurns(conn,{conversation,session:null}); if(opened.state!=='open') fail('open the session',JSON.stringify(opened));
 const sent=await sendTurn({conversation,text:[...ways.map(tool=>`CALL tool_call ${JSON.stringify({name:'argprobe_send',arguments:{tool,way:`${tag}-${tool}`}})}`),'REPLY done'].join('\n')});
 if(sent.state!=='started') fail('send',JSON.stringify(sent));
 await until('the Turn\'s end',()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===sent.turn));
 const read=await must('read the session',manage(`/api/sessions/${encodeURIComponent(opened.session)}/messages?profile=${MAIN}&order=latest&limit=100`));
 return (read.messages??read).toSorted((a,b)=>a.id-b.id).filter(one=>one.role==='tool').map(one=>{ try { return JSON.parse(one.content).ended??one.content; } catch { return one.content; } });
}
/** Whether the value arrived, and where the Engine has it: its files, by the last part of their names, and its printed log. */
const where=way=>{
 const value=inEngine('cat',`/tmp/probe-values/${way}`); if(value.length<40) fail('the value',way);
 // A log may cut what it prints, so either end of the value counts as the value.
 const ends=[value.slice(0,12),value.slice(-12)];
 const files=inEngine('grep','-rlaF','-e',ends[0],'-e',ends[1],'/opt/data').split('\n').filter(Boolean).map(path=>path.split('/').pop());
 const printed=execFileSync('sh',['-c',`docker logs ${engine.container} 2>&1`],{encoding:'utf8',maxBuffer:1e8});
 // SHOW=1 prints the lines, the value taken out.
 const line=process.env.SHOW&&files.length?inEngine('grep','-rahF','-e',ends[0],'-e',ends[1],'/opt/data').replaceAll(value,'<VALUE>').slice(0,1500):'';
 if(line) console.log(line);
 return [inEngine('cat','/tmp/probe-arrived').includes(value),[...new Set(files)].sort(),ends.some(end=>printed.includes(end))];
};

await main(async()=>{
 console.log(`engine ${engine.image}`);
 docker('exec',engine.container,'sh','-c','mkdir -p /opt/data/cache/scratch && chown hermes /opt/data/cache/scratch');
 await makeProfile(MAIN); serve();
 await must('add the App',manage(`/api/mcp/servers?profile=${MAIN}`,{method:'POST',body:{name:'standin',url:'http://127.0.0.1:9777/mcp',auth:'none',profile:MAIN}}));
 await must('turn it on',manage(`/api/config?profile=${MAIN}`,{method:'PUT',body:{config:{mcp_servers:{standin:{enabled:true}}}}}));
 await until('the App in a chat',async()=>(await chat(['put'],'first'))[0]==='ok');
 // Three failures in a row and Hermes pauses the App, so those come last.
 const ways=['put','log','refuse','reject','garble'];
 answer('S1 how each call ended, in a chat',await chat(ways,'info'),['ok','ok','error','error','error']);
 const logs={put:[],log:['agent.log'],refuse:[],reject:['agent.log','errors.log'],garble:['agent.log','errors.log']};
 for(const [at,way] of ways.entries()) answer(`S${at+2} ${way}: it arrived, the Engine's files that hold it, its printed log`,where(`info-${way}`),[true,logs[way],false]);
 for(const profile of ['default',MAIN]) await must('ask for DEBUG',manage(`/api/config?profile=${profile}`,{method:'PUT',body:{config:{logging:{level:'DEBUG'}}}}));
 forgetTurns(); await restartEngine(); serve();
 await until('the App in a chat',async()=>(await chat(['put'],'debug'))[0]==='ok');
 answer('S7 put, with the Engine\'s log level at DEBUG',where('debug-put'),[true,['agent.log'],false]);
 forgetTurns();
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
});
