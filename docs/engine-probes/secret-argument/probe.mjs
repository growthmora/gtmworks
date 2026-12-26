// The probe of #5331 (run.sh beside it, docs/engine-probes/secret-argument.md): a chat of the main Agent has a plugin's tool send a
// value to an App over HTTP, through the guard gtmworks sends a webhook's secret with (secret_call.py) and, to know that the search
// finds what is there, without it. Everything the Engine keeps or prints is then searched for that value.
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

/** One chat in which the tool is called once in each of `ways`, a name that starts with "bare-" without the guard; what the tool answered each. */
async function chat(ways,tag) {
 const conversation=randomUUID(), opened=await openTurns(conn,{conversation,session:null}); if(opened.state!=='open') fail('open the session',JSON.stringify(opened));
 const sent=await sendTurn({conversation,text:[...ways.map(tool=>`CALL tool_call ${JSON.stringify({name:'argprobe_send',arguments:{tool:tool.replace('bare-',''),way:`${tag}-${tool}`,bare:tool.startsWith('bare-')}})}`),'REPLY done'].join('\n')});
 if(sent.state!=='started') fail('send',JSON.stringify(sent));
 await until('the Turn\'s end',()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===sent.turn));
 const read=await must('read the session',manage(`/api/sessions/${encodeURIComponent(opened.session)}/messages?profile=${MAIN}&order=latest&limit=100`));
 return (read.messages??read).toSorted((a,b)=>a.id-b.id).filter(one=>one.role==='tool').map(one=>{ try { return JSON.parse(one.content).ended??one.content; } catch { return one.content; } });
}
/** Whether the value arrived, the Engine's files that hold it whole, those that hold only a piece of it (any 8 characters in a
 * row, as a log may cut what it prints), and what the container printed: nothing, a piece or the whole. */
const where=way=>{
 const value=inEngine('cat',`/tmp/probe-values/${way}`); if(value.length<40) fail('the value',way);
 const pieces=Array.from({length:value.length-7},(_,at)=>value.slice(at,at+8)), any=pieces.flatMap(piece=>['-e',piece]);
 const files=(...patterns)=>[...new Set(inEngine('grep','-rlaF',...patterns,'/opt/data').split('\n').filter(Boolean).map(path=>path.split('/').pop()))].sort();
 const whole=files('-e',value), printed=execFileSync('sh',['-c',`docker logs ${engine.container} 2>&1`],{encoding:'utf8',maxBuffer:1e8});
 if(process.env.SHOW) console.log(inEngine('grep','-rahF',...any,'/opt/data').replaceAll(value,'<VALUE>').slice(0,1500));
 return [inEngine('cat','/tmp/probe-arrived').includes(value),whole,files(...any).filter(name=>!whole.includes(name)),printed.includes(value)?'whole':pieces.some(piece=>printed.includes(piece))?'a piece':'nothing'];
};

await main(async()=>{
 console.log(`engine ${engine.image}`);
 docker('exec',engine.container,'sh','-c','mkdir -p /opt/data/cache/scratch && chown hermes /opt/data/cache/scratch');
 await makeProfile(MAIN); serve();
 await must('add the App',manage(`/api/mcp/servers?profile=${MAIN}`,{method:'POST',body:{name:'standin',url:'http://127.0.0.1:9777/mcp',auth:'none',profile:MAIN}}));
 await must('turn it on',manage(`/api/config?profile=${MAIN}`,{method:'PUT',body:{config:{mcp_servers:{standin:{enabled:true}}}}}));
 await until('the App in a chat',async()=>(await chat(['put'],'first'))[0]==='ok');
 // Three failures in a row and Hermes pauses the App, so no more than two stand together before an answer.
 const none=[true,[],[],'nothing'], both=['agent.log','errors.log'], refused=['refuse','reject','garble','cutreject'];
 const guarded=['put','refuse','reject','log','garble','cutreject','cutlog'], bare={'bare-log':[true,['agent.log'],[],'nothing'],'bare-garble':[true,[],both,'nothing'],'bare-refuse':none,'bare-put':none,'bare-reject':[true,both,[],'nothing']};
 const looked=async(tag,ways,wanted)=>{
  answer(`${tag}: how each call ended`,await chat(ways,tag),ways.map(way=>refused.includes(way.replace('bare-',''))?'error':'ok'));
  for(const way of ways) answer(`${tag} ${way}: it arrived, the files that hold it whole, those that hold a piece, what was printed`,where(`${tag}-${way}`),wanted(way));
 };
 await looked('default',[...guarded,...Object.keys(bare)],way=>bare[way]??none);
 // The searches above hold this process long enough for the Engine to close its connection, so the first ask may find it closed.
 for(const profile of ['default',MAIN]) await until('DEBUG',()=>must('ask for DEBUG',manage(`/api/config?profile=${profile}`,{method:'PUT',body:{config:{logging:{level:'DEBUG'}}}})).then(()=>true,()=>false));
 forgetTurns(); await restartEngine(); serve();
 await until('the App in a chat',async()=>(await chat(['bare-put'],'first-debug'))[0]==='ok');
 await looked('DEBUG',[...guarded,'bare-put'],way=>way==='bare-put'?[true,['agent.log'],[],'nothing']:none);
 forgetTurns();
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
});
